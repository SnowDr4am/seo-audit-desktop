import { keyPageKindOf } from '@scanner/analyzers';
import { searchIndexPolicy as P } from '@scanner/config';
import {
  cyrillicBrandIn,
  domainBrandLabel,
  type Evidence,
  type PageRecord,
  type SearchBrandCheck,
  type SearchBrandQuery,
  type SearchIndexCheck,
  type Warning,
} from '@scanner/report-schema';
import { AppError, ulid, type SearchResponse } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import { normalizeDomain, type SearchContext } from './context.js';

export type IndexCheckInput = { pages: PageRecord[] };

export type IndexCheckOutput = {
  index: SearchIndexCheck;
  brand: SearchBrandCheck | null;
  evidence: Evidence[];
  fromCache: boolean;
};

const OPERATION = 'search.index';

/** Provider errors after which every further call would fail the same way. */
const FATAL_CODES = new Set([
  'PROVIDER_AUTH_FAILED',
  'PROVIDER_PERMISSION_DENIED',
  'PROVIDER_NOT_CONFIGURED',
  'PROVIDER_QUOTA_EXCEEDED',
]);

/** Host-level queries every run makes before the `url:` checks: control, `site:`, `host:`. */
const HOST_QUERIES = 3;

/**
 * One spelling per address: an engine answers `url:` with the URL it stored, which may differ
 * from ours by scheme, `www.` or a trailing slash and is still the same page.
 */
export const indexUrlKey = (url: string): string => {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${normalizeDomain(parsed.hostname)}${path}${parsed.search}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
};

const SAMPLE_RANK: Record<string, number> = {
  home: 0,
  landing: 1,
  seo_landing: 1,
  product: 1,
  pricing: 2,
  language_root: 3,
};

/**
 * The pages whose absence from the index would matter first: the homepage, then the landings
 * and pricing. Only pages the crawl read as indexable 200s — a page the site itself keeps out
 * of the index is not evidence that the engine missed it.
 */
export function indexSampleOf(
  pages: readonly PageRecord[],
  seedUrl: string,
  limit: number,
): string[] {
  const seedKey = indexUrlKey(seedUrl);
  const ranked: { url: string; rank: number }[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    if (page.error_code !== null || page.http_status !== 200 || !page.indexable.value) continue;
    const key = indexUrlKey(page.normalized_url);
    if (seen.has(key)) continue;
    const kind = keyPageKindOf(page.normalized_url)?.kind ?? null;
    const rank =
      key === seedKey
        ? 0
        : Math.min(
            SAMPLE_RANK[page.page_type] ?? Number.MAX_SAFE_INTEGER,
            kind === null
              ? Number.MAX_SAFE_INTEGER
              : (SAMPLE_RANK[kind] ?? Number.MAX_SAFE_INTEGER),
          );
    if (rank === Number.MAX_SAFE_INTEGER) continue;
    seen.add(key);
    ranked.push({ url: page.normalized_url, rank });
  }
  return ranked
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.url.length - b.url.length ||
        (a.url < b.url ? -1 : a.url > b.url ? 1 : 0),
    )
    .slice(0, limit)
    .map((entry) => entry.url);
}

export const notCheckedIndex = (reasonCode: string): SearchIndexCheck => ({
  status: 'not_checked',
  reason_code: reasonCode,
  checked_urls: 0,
  in_index_urls: 0,
  site_found_total: null,
  host_found_total: null,
  control_ok: false,
  collected_at: null,
  sample: [],
});

type BrandPlan = { label: string; queries: { query: string; spelling: 'latin' | 'cyrillic' }[] };

/**
 * The site's own name, as a reader would type it: the domain's name, and the same name in
 * Cyrillic when the homepage Title writes it so. A domain too short or too generic to be a name
 * (`ai.ru`) is not asked about at all.
 */
export function brandQueriesOf(
  host: string,
  pages: readonly PageRecord[],
  seedUrl: string,
): BrandPlan | null {
  const label = domainBrandLabel(normalizeDomain(host));
  if (label === null) return null;
  const seedKey = indexUrlKey(seedUrl);
  const home =
    pages.find((page) => indexUrlKey(page.normalized_url) === seedKey) ??
    pages.find((page) => page.page_type === 'home');
  const cyrillic = cyrillicBrandIn(home?.raw?.title ?? home?.rendered?.title ?? null, label);
  return {
    label,
    queries: [
      { query: label, spelling: 'latin' },
      ...(cyrillic === null ? [] : [{ query: cyrillic, spelling: 'cyrillic' as const }]),
    ],
  };
}

const domainOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

const foundTotalOf = (response: SearchResponse): number =>
  response.documents.length === 0
    ? 0
    : Math.max(response.foundTotal ?? 0, response.documents.length);

export function createSearchIndexStage(
  search: SearchContext,
  writeEvidence: (relativePath: string, content: string) => string,
): Stage<IndexCheckInput, IndexCheckOutput> {
  return {
    id: 'SEARCH_INDEX',
    required: false,
    labelCode: 'stage.search_index',
    async run(ctx: StageContext, input: IndexCheckInput) {
      const provider = search.session.serp;
      if (provider === null) {
        return {
          status: 'skipped',
          reasonCode: search.session.unavailableReason ?? 'provider_not_configured',
        };
      }

      const host = normalizeDomain(search.host);
      const brand = brandQueriesOf(host, input.pages, search.seedUrl);
      const brandQueries = brand?.queries ?? [];
      const sample = indexSampleOf(
        input.pages,
        search.seedUrl,
        Math.max(
          0,
          Math.min(
            P.maxKeyPages,
            search.budget.maxIndexQueries - HOST_QUERIES - brandQueries.length,
          ),
        ),
      );
      // The brand queries go last: on a budget cut the index verdict is worth more than the
      // brand's result page.
      const planned: {
        kind: 'control' | 'site' | 'host' | 'url' | 'brand';
        query: string;
        url?: string;
        spelling?: SearchBrandQuery['spelling'];
      }[] = [
        { kind: 'control', query: P.controlQuery },
        { kind: 'site', query: `site:${host}` },
        { kind: 'host', query: `host:${host}` },
        ...sample.map((url) => ({ kind: 'url' as const, query: `url:${url}`, url })),
        ...brandQueries.map((entry) => ({
          kind: 'brand' as const,
          query: entry.query,
          spelling: entry.spelling,
        })),
      ];
      const depthOf = (kind: (typeof planned)[number]['kind']): number =>
        Math.min(kind === 'brand' ? P.brandDepth : P.depth, provider.maxDepth);

      const warnings: Warning[] = [];
      const evidence: Evidence[] = [];
      const answered = new Map<string, SearchResponse>();
      let stoppedBy: string | null = null;
      let fromCache = false;
      let newest: string | null = null;

      for (const [position, item] of planned.entries()) {
        ctx.reportProgress({
          current: position,
          total: planned.length,
          labelCode: 'stage.search_index.checking',
        });
        if (!search.session.budget.allows(OPERATION)) {
          stoppedBy = 'query_budget_exhausted';
          warnings.push({
            code: 'SEARCH_BUDGET_LIMIT_REACHED',
            stage: 'SEARCH_INDEX',
            message: 'Index checks stopped at the configured budget',
            details: { checked: position, planned: planned.length },
          });
          break;
        }
        try {
          const response = await provider.search({
            query: item.query,
            regionId: search.settings.region.id,
            language: search.settings.language,
            depth: depthOf(item.kind),
            mode: 'sync',
          });
          search.session.budget.consume(OPERATION);
          answered.set(item.query, response);
          fromCache = fromCache || response.cacheHit;
          if (newest === null || response.collectedAt > newest) newest = response.collectedAt;

          const artifactRef =
            response.raw === null
              ? null
              : writeEvidence(`search/index-${position + 1}.xml`, response.raw);
          evidence.push({
            id: ulid(),
            type: 'serp_result',
            source: `provider:${provider.meta.id}`,
            observed_at: response.collectedAt,
            keyword: item.query,
            value: {
              api_version: provider.meta.apiVersion,
              check: `index_${item.kind}`,
              region: search.settings.region.id,
              depth_checked: response.depthChecked,
              documents: response.documents.length,
              found_total: response.foundTotal,
              cache_hit: response.cacheHit,
            },
            ...(artifactRef === null ? {} : { artifact_ref: artifactRef }),
          });
        } catch (error) {
          const appError = AppError.from(error);
          warnings.push({
            code: appError.code,
            stage: 'SEARCH_INDEX',
            message: 'An index check could not be made',
          });
          if (FATAL_CODES.has(appError.code)) {
            stoppedBy = 'provider_error';
            break;
          }
        }
      }

      const responseOf = (kind: 'control' | 'site' | 'host'): SearchResponse | undefined =>
        answered.get(planned.find((item) => item.kind === kind)!.query);
      const control = responseOf('control');
      const site = responseOf('site');
      const hostResponse = responseOf('host');

      const rows = planned
        .filter((item) => item.kind === 'url' && answered.has(item.query))
        .map((item) => {
          const key = indexUrlKey(item.url!);
          const documents = answered.get(item.query)!.documents;
          return {
            url: item.url!,
            in_index: documents.some((document) => indexUrlKey(document.url) === key),
          };
        });

      const brandRows: SearchBrandQuery[] = planned
        .filter((item) => item.kind === 'brand' && answered.has(item.query))
        .map((item) => {
          const response = answered.get(item.query)!;
          const results = response.documents.map((document) => {
            const domain = normalizeDomain(
              document.domain === '' ? domainOf(document.url) : document.domain,
            );
            return {
              rank: document.rank,
              url: document.url,
              domain,
              own: search.ownDomains.has(domain),
            };
          });
          return {
            query: item.query,
            spelling: item.spelling!,
            own_rank: results.find((result) => result.own)?.rank ?? null,
            depth_checked: response.depthChecked,
            results,
          };
        });

      const measured = site !== undefined || hostResponse !== undefined || rows.length > 0;
      const controlOk = control !== undefined && control.documents.length > 0;
      const reasonCode = !measured
        ? (stoppedBy ?? 'provider_error')
        : (stoppedBy ??
          (!controlOk ? 'control_empty' : sample.length === 0 ? 'no_key_pages' : null));

      ctx.reportProgress({
        current: planned.length,
        total: planned.length,
        labelCode: 'stage.search_index.done',
      });

      return {
        status: 'completed',
        warnings,
        data: {
          index: measured
            ? {
                status: 'checked',
                reason_code: reasonCode,
                checked_urls: rows.length,
                in_index_urls: rows.filter((row) => row.in_index).length,
                site_found_total: site === undefined ? null : foundTotalOf(site),
                host_found_total: hostResponse === undefined ? null : foundTotalOf(hostResponse),
                control_ok: controlOk,
                collected_at: newest,
                sample: rows,
              }
            : notCheckedIndex(reasonCode ?? 'provider_error'),
          brand:
            brand === null || brandRows.length === 0
              ? null
              : { label: brand.label, collected_at: newest, queries: brandRows },
          evidence,
          fromCache,
        },
      };
    },
  };
}
