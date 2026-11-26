import { canonicalCollapsePolicy, crawlPolicy, serviceUrlPolicy } from '@scanner/config';
import {
  emptyDomainReport,
  emptyExternalLinksReport,
  emptyHostReport,
  emptyLlmsTxtReport,
  emptyTlsReport,
  emptyTrailingSlashReport,
  findingDefinition,
  isFindingCode,
  seoTierOf,
  SEVERITY_ORDER,
  type DomainReport,
  type ExternalLinksReport,
  type Finding,
  type FindingCode,
  type FindingSeverity,
  type HostCanonicalizationReport,
  type LlmsTxtReport,
  type PageRecord,
  type TechnicalData,
  type TemplateCluster,
  type TemplateFinding,
  type TlsReport,
  type TrailingSlashReport,
  type VerifiedFact,
} from '@scanner/report-schema';
import { breakdownByTemplate } from '../site/aggregate.js';
import { analyzeHeadings } from './headings.js';
import { analyzeHreflang } from './hreflang.js';
import { analyzeImages } from './images.js';
import { analyzeRedirects, type RedirectFailure } from './redirects.js';
import {
  classifyRobotsBlock,
  type RobotsBlockContext,
  type RobotsBlockVerdict,
} from './robotsBlocks.js';
import { renderPatternOf } from './render.js';
import { analyzeSocial } from './social.js';

export type InternalLinkEdge = {
  from: string;
  to: string;
  nofollow: boolean;
  anchor: string;
};

export type TechnicalAnalysisInput = {
  pages: PageRecord[];
  links: InternalLinkEdge[];
  externalLinkTotal: number;
  crawl: TechnicalData['crawl'];
  robots: TechnicalData['robots'];
  sitemaps: {
    documents: TechnicalData['sitemaps']['documents'];
    urls: { loc: string; sitemap: string; lastmod?: string | null }[];
    limited: boolean;
  };
  render: TechnicalData['render'];
  /** CP2: templates the CLASSIFY stage produced, used to scope repeated findings. */
  templates: TemplateCluster[];
  /** Injected URL normalizer — analyzers never import the crawler (ARCHITECTURE.md § 3). */
  normalize: (href: string, base: string) => string | null;
  redirectFailures: RedirectFailure[];
  maxRedirects: number;
  /** CP2 network observations from SITE_PROBE; absent probes stay at their "unknown" shape. */
  probe?: {
    host?: HostCanonicalizationReport;
    tls?: TlsReport;
    externalLinks?: ExternalLinksReport;
    domain?: DomainReport;
    trailingSlash?: TrailingSlashReport;
    llmsTxt?: LlmsTxtReport;
  };
  rulesetVersion: string;
  generatedAt: string;
  /** Evidence already registered by the crawl, keyed by normalized URL. */
  evidenceForPage: (url: string) => string[];
  robotsEvidenceIds: string[];
  sitemapEvidenceIds: string[];
  renderEvidenceFor: (url: string) => string[];
  nextFindingId: () => string;
};

export type TechnicalAnalysis = {
  data: TechnicalData;
  findings: Finding[];
};

const SEVERITY_WEIGHT: Record<FindingSeverity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};
const CONFIDENCE_WEIGHT = { high: 1, medium: 0.7, low: 0.4 } as const;
const EFFORT_WEIGHT = { S: 1, M: 1.5, L: 2.5 } as const;

const SAMPLE_SIZE = 10;
/** Marker the crawler writes when robots.txt forbade the request (SECURITY.md § 5). */
const ROBOTS_DISALLOWED = 'ROBOTS_DISALLOWED';
const TITLE_MIN = 10;
const TITLE_MAX = 70;
const DEEP_PAGE_DEPTH = 4;

const PAGINATED_PATH = /\/page\/\d+\/?$/i;
const PAGINATED_QUERY = /[?&](page|paged|p)=\d+(&|$)/i;

/** Listing page N repeats what page 1 and the documents themselves carry; a sitemap omits it. */
const isPaginated = (page: PageRecord): boolean =>
  page.page_type === 'pagination' ||
  PAGINATED_PATH.test(page.normalized_url.split('?')[0]!) ||
  PAGINATED_QUERY.test(page.normalized_url);

const sample = (urls: string[]): string[] => [...urls].sort().slice(0, SAMPLE_SIZE);

const fact = (code: string, value: unknown, evidenceIds: string[]): VerifiedFact => ({
  kind: 'VERIFIED_FACT',
  code,
  value,
  measured_by: 'analyzer',
  evidence_ids: evidenceIds,
});

type CanonicalCollapse = {
  template: string;
  target: string;
  targetIsHome: boolean;
  urls: string[];
  /** Pages whose canonical moved to the target only after JavaScript ran. */
  renderedUrls: string[];
  /** Unrendered pages of the same template with the same raw canonical as a rendered one. */
  inferredUrls: string[];
  templatePages: number;
};

const pathKeyOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
};

/**
 * Templates whose pages hand their canonical to one other page. The rendered canonical counts
 * as well: a script that rewrites `<link rel="canonical">` to the homepage does so on every
 * page of the template, so the unrendered pages that share the rendered page's raw canonical
 * are counted with it, the way the render findings count pattern mates.
 */
function canonicalCollapsesOf(
  ok: PageRecord[],
  canonicalToOther: PageRecord[],
  comparisons: TechnicalAnalysisInput['render']['comparisons'],
): CanonicalCollapse[] {
  const P = canonicalCollapsePolicy;
  const templateOf = (page: PageRecord): string | null =>
    page.template_id ?? renderPatternOf(page.normalized_url);
  const templateSize = new Map<string, number>();
  for (const page of ok) {
    const key = templateOf(page);
    if (key !== null) templateSize.set(key, (templateSize.get(key) ?? 0) + 1);
  }
  const byUrl = new Map(ok.map((page) => [page.normalized_url, page]));
  const homeKey = ok.find((page) => page.page_type === 'home')?.normalized_url;
  const isHome = (target: string): boolean => {
    try {
      if (new URL(target).pathname.replace(/\/+$/, '') === '') return true;
    } catch {
      return false;
    }
    return homeKey !== undefined && pathKeyOf(homeKey) === pathKeyOf(target);
  };

  const entries = new Map<string, { target: string; source: 'raw' | 'rendered' | 'inferred' }>();
  for (const page of canonicalToOther) {
    if (page.canonical.resolved !== null) {
      entries.set(page.normalized_url, { target: page.canonical.resolved, source: 'raw' });
    }
  }
  const rendered = new Set(comparisons.map((comparison) => comparison.url));
  for (const comparison of comparisons) {
    const canonical = comparison.rendered?.canonical ?? null;
    const page = byUrl.get(comparison.url);
    if (comparison.status !== 'rendered' || canonical === null || page === undefined) continue;
    if (entries.has(comparison.url)) continue;
    let target: string;
    try {
      target = new URL(canonical, comparison.url).href;
    } catch {
      continue;
    }
    if (pathKeyOf(target) === pathKeyOf(comparison.url)) continue;
    entries.set(comparison.url, { target, source: 'rendered' });
    const key = templateOf(page);
    if (key === null || page.canonical.state === 'other') continue;
    for (const mate of ok) {
      if (
        !rendered.has(mate.normalized_url) &&
        !entries.has(mate.normalized_url) &&
        templateOf(mate) === key &&
        mate.canonical.state === page.canonical.state
      ) {
        entries.set(mate.normalized_url, { target, source: 'inferred' });
      }
    }
  }

  const groups = new Map<string, { template: string; target: string; urls: string[] }>();
  for (const [url, entry] of entries) {
    const page = byUrl.get(url);
    const template = page === undefined ? null : templateOf(page);
    if (template === null) continue;
    const key = `${template}\u0000${pathKeyOf(entry.target)}`;
    const group = groups.get(key) ?? { template, target: entry.target, urls: [] };
    group.urls.push(url);
    groups.set(key, group);
  }

  const collapses: CanonicalCollapse[] = [];
  for (const group of groups.values()) {
    const size = templateSize.get(group.template) ?? group.urls.length;
    const count = group.urls.length;
    const collapsed =
      count >= P.minPages ||
      (count >= 2 && size >= P.minTemplatePages && count / size >= P.minShare);
    if (!collapsed) continue;
    const urls = [...group.urls].sort();
    collapses.push({
      template: group.template,
      target: group.target,
      targetIsHome: isHome(group.target),
      urls,
      renderedUrls: urls.filter((url) => entries.get(url)!.source === 'rendered'),
      inferredUrls: urls.filter((url) => entries.get(url)!.source === 'inferred'),
      templatePages: size,
    });
  }
  return collapses.sort((a, b) =>
    a.template < b.template ? -1 : a.template > b.template ? 1 : a.target < b.target ? -1 : 1,
  );
}

const groupBy = <T>(items: T[], key: (item: T) => string | null): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const value = key(item);
    if (value === null) continue;
    const bucket = out.get(value);
    if (bucket === undefined) out.set(value, [item]);
    else bucket.push(item);
  }
  return out;
};

/**
 * The deterministic half of the audit (AUDIT_PIPELINE.md § 7). Every finding here is a
 * measurement plus a rule; nothing is generated by a model, and nothing claims a ranking
 * effect. Facts, inferences and recommendations stay in separate fields (DATA_MODEL.md § 3).
 */
const VALUABLE_PAGE_TYPES: ReadonlySet<string> = new Set([
  'home',
  'landing',
  'product',
  'category',
  'pricing',
]);

export function analyzeTechnical(input: TechnicalAnalysisInput): TechnicalAnalysis {
  const pages = input.pages;
  const total = pages.length;
  const byUrl = new Map(pages.map((page) => [page.normalized_url, page]));
  const findings: Finding[] = [];

  const isServiceUrl = (url: string): boolean => {
    if (url.includes('?')) return true;
    if (byUrl.get(url)?.page_type === 'auth') return true;
    try {
      return new URL(url).pathname
        .split('/')
        .some((segment) => serviceUrlPolicy.segment.test(segment));
    } catch {
      return false;
    }
  };

  const emit = (
    code: FindingCode,
    options: {
      urls: string[];
      facts: VerifiedFact[];
      evidenceIds: string[];
      severity?: FindingSeverity;
      confidence?: 'high' | 'medium' | 'low';
      scopeType?: 'site' | 'url';
      totalOverride?: number;
      inference?: { code: string; basedOn: string[]; contested?: boolean };
      recommendation?: { code: string; params?: Record<string, unknown> };
    },
  ): void => {
    if (options.urls.length === 0 && options.scopeType !== 'site') return;
    // One URL affected once: grouped rules hand the same page in several times, and counting
    // it repeatedly would inflate both the coverage and the score penalty (CP2 § 19).
    const unique = [...new Set(options.urls)];
    const urls =
      seoTierOf(code) >= serviceUrlPolicy.minTier
        ? unique.filter((url) => !isServiceUrl(url))
        : unique;
    if (urls.length === 0 && unique.length > 0) return;
    const definition = findingDefinition(code);
    const severity = options.severity ?? definition.severity;
    const confidence = options.confidence ?? 'high';
    const affected = urls.length;
    const scopeTotal = options.totalOverride ?? Math.max(total, affected);
    const ratio = scopeTotal === 0 ? 1 : Math.max(affected, 1) / scopeTotal;

    // CP2: the same issue, seen per template. Page-level evidence is untouched — this is an
    // extra layer that lets the report say "systemic on this template" instead of listing
    // twenty identical rows (CP2 § 5).
    const breakdown: TemplateFinding[] = (
      options.scopeType === 'site' ? [] : breakdownByTemplate(urls, input.templates)
    ).map((row) => ({ ...row, code, severity }));
    const systemic = breakdown.some((row) => row.kind === 'systemic');
    const dominant =
      breakdown.length === 1 && breakdown[0]!.kind === 'systemic'
        ? breakdown[0]!.template_id
        : undefined;

    const scopeType =
      options.scopeType ?? (dominant !== undefined ? 'template' : affected === 1 ? 'url' : 'site');

    findings.push({
      id: input.nextFindingId(),
      code,
      section: definition.section,
      severity,
      confidence,
      scope: {
        type: scopeType,
        ...(dominant === undefined ? {} : { template_id: dominant }),
        affected: { count: affected, total: scopeTotal, sample_urls: sample(urls) },
      },
      template_breakdown: breakdown,
      systemic,
      // ADR-0006: a fact with no observation behind it is not a fact. A probe whose target
      // never entered the page inventory — a seed that redirected to another host — leaves
      // one, and the whole audit used to fail schema validation on it rather than the finding
      // simply carrying no fact.
      facts: options.facts.filter((entry) => entry.evidence_ids.length > 0),
      inferences:
        options.inference === undefined
          ? []
          : [
              {
                kind: 'SEO_INFERENCE',
                code: options.inference.code,
                confidence,
                based_on_fact_codes: options.inference.basedOn,
                knowledge_refs: [],
                contested: options.inference.contested ?? false,
              },
            ],
      recommendation:
        options.recommendation === undefined
          ? null
          : {
              code: options.recommendation.code,
              ...(options.recommendation.params === undefined
                ? {}
                : { params: options.recommendation.params }),
            },
      evidence_ids: options.evidenceIds,
      impact: {
        axis: definition.axis,
        estimate: definition.impact,
        rationale_code: `impact.${code}`,
      },
      effort: definition.effort,
      priority: {
        rank: 0,
        score:
          (SEVERITY_WEIGHT[severity] * CONFIDENCE_WEIGHT[confidence] * ratio) /
          EFFORT_WEIGHT[definition.effort.size],
        inputs: {
          severity: SEVERITY_WEIGHT[severity],
          confidence: CONFIDENCE_WEIGHT[confidence],
          affected_ratio: ratio,
          effort: EFFORT_WEIGHT[definition.effort.size],
        },
      },
      provenance: {
        produced_by: definition.producedBy,
        ruleset_version: input.rulesetVersion,
        generated_at: input.generatedAt,
      },
    });
  };

  const evidenceOf = (urls: string[]): string[] => [
    ...new Set(urls.flatMap((url) => input.evidenceForPage(url))),
  ];

  // ── HTTP ────────────────────────────────────────────────────────────────────
  const statusDistribution: Record<string, number> = {};
  for (const page of pages) {
    const bucket = page.error_code === null ? String(page.http_status) : `error:${page.error_code}`;
    statusDistribution[bucket] = (statusDistribution[bucket] ?? 0) + 1;
  }

  const fetched = pages.filter((p) => p.error_code !== ROBOTS_DISALLOWED);
  const clientErrors = fetched.filter((p) => p.http_status >= 400 && p.http_status < 500);
  const serverErrors = fetched.filter((p) => p.http_status >= 500);
  const failed = pages.filter((p) => p.error_code !== null && p.error_code !== ROBOTS_DISALLOWED);
  const redirected = pages.filter((p) => p.redirect_chain.length > 0);
  const longChains = pages.filter((p) => p.redirect_chain.length > 2);

  const urlsOf = (list: PageRecord[]): string[] => list.map((p) => p.normalized_url);

  emit('TECH.HTTP.CLIENT_ERROR', {
    urls: urlsOf(clientErrors),
    facts: [
      fact(
        'http.client_error_urls',
        clientErrors
          .map((p) => ({ url: p.normalized_url, status: p.http_status }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(clientErrors)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(clientErrors)),
  });

  emit('TECH.HTTP.SERVER_ERROR', {
    urls: urlsOf(serverErrors),
    facts: [
      fact(
        'http.server_error_urls',
        serverErrors
          .map((p) => ({ url: p.normalized_url, status: p.http_status }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(serverErrors)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(serverErrors)),
  });

  emit('TECH.HTTP.FETCH_FAILED', {
    urls: urlsOf(failed),
    facts: [
      fact(
        'http.fetch_error_codes',
        failed.map((p) => ({ url: p.normalized_url, code: p.error_code })).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(failed)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(failed)),
  });

  emit('TECH.HTTP.REDIRECT_CHAIN', {
    urls: urlsOf(redirected),
    facts: [
      fact(
        'http.redirect_chains',
        redirected
          .map((p) => ({
            url: p.normalized_url,
            hops: p.redirect_chain.length,
            final: p.final_url,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(redirected)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(redirected)),
  });

  emit('TECH.HTTP.EXCESSIVE_REDIRECTS', {
    urls: urlsOf(longChains),
    facts: [
      fact(
        'http.long_redirect_chains',
        longChains
          .map((p) => ({ url: p.normalized_url, hops: p.redirect_chain.length }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(longChains)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(longChains)),
  });

  // ── Indexability ────────────────────────────────────────────────────────────
  const html = pages.filter((p) => p.raw !== null && p.error_code === null);
  const ok = html.filter((p) => p.http_status >= 200 && p.http_status < 300);

  const noindex = ok.filter(
    (p) => p.indexable.blocked_by.includes('meta') || p.indexable.blocked_by.includes('header'),
  );
  const robotsBlocked = pages.filter((p) => p.robots.state === 'disallowed');
  const canonicalizedAway = ok.filter((p) => p.canonical.state === 'other');
  const conflicting = ok.filter(
    (p) => p.robots.state === 'disallowed' && p.indexable.blocked_by.includes('meta'),
  );
  const nofollowPages = ok.filter((p) =>
    (p.raw?.robots_directives ?? []).some((d) => d === 'nofollow' || d === 'none'),
  );

  emit('TECH.INDEXABILITY.NOINDEX', {
    urls: urlsOf(noindex),
    facts: [
      fact(
        'indexability.noindex_urls',
        noindex
          .map((p) => ({
            url: p.normalized_url,
            meta_robots: p.raw?.meta_robots ?? null,
            x_robots_tag: p.x_robots_tag,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(noindex)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(noindex)),
    inference: {
      code: 'inference.noindex_excludes_from_index',
      basedOn: ['indexability.noindex_urls'],
    },
    recommendation: { code: 'rec.remove_noindex_if_page_should_rank' },
  });

  const normalizedTargets = (entries: { href: string | null; base: string }[]): Set<string> =>
    new Set(
      entries
        .map((entry) => (entry.href === null ? null : input.normalize(entry.href, entry.base)))
        .filter((target): target is string => target !== null),
    );
  const robotsContext: RobotsBlockContext = {
    sitemapUrls: new Set(input.sitemaps.urls.map((entry) => entry.loc)),
    canonicalTargets: normalizedTargets(
      canonicalizedAway.map((p) => ({ href: p.canonical.resolved, base: p.final_url })),
    ),
    hreflangTargets: normalizedTargets(
      ok.flatMap((p) =>
        (p.raw?.hreflang ?? []).map((entry) => ({ href: entry.href, base: p.final_url })),
      ),
    ),
    allowedUrls: new Set(
      pages.filter((p) => p.robots.state === 'allowed').map((p) => p.normalized_url),
    ),
  };
  const robotsVerdicts = robotsBlocked.map((p) => ({
    page: p,
    verdict: classifyRobotsBlock(p, robotsContext),
  }));
  const robotsBlockRows = (kind: RobotsBlockVerdict['kind']) =>
    robotsVerdicts.filter((row) => row.verdict.kind === kind);
  const importantBlocked = robotsBlockRows('important');
  const unclassifiedBlocked = robotsBlockRows('unclassified').map((row) => row.page);
  const intentionalBlocks = robotsBlockRows('intentional').map((row) => ({
    url: row.page.normalized_url,
    rule: row.page.robots.rule,
    reason: row.verdict.reason ?? 'unknown',
  }));

  emit('TECH.ROBOTS.IMPORTANT_URL_BLOCKED', {
    urls: importantBlocked.map((row) => row.page.normalized_url),
    facts: [
      fact(
        'robots.important_blocked_urls',
        importantBlocked
          .map((row) => ({
            url: row.page.normalized_url,
            rule: row.page.robots.rule,
            block_reason: row.verdict.reason,
          }))
          .slice(0, SAMPLE_SIZE),
        input.robotsEvidenceIds,
      ),
    ],
    evidenceIds: input.robotsEvidenceIds,
    inference: {
      code: 'inference.robots_blocks_crawling_not_indexing',
      basedOn: ['robots.important_blocked_urls'],
    },
  });

  // A blocked URL has no HTML, so its type is read from the URL alone; when that says nothing
  // the block may be deliberate or not, and the finding stays a question at low confidence.
  emit('TECH.INDEXABILITY.ROBOTS_BLOCKED', {
    urls: urlsOf(unclassifiedBlocked),
    confidence: 'low',
    facts: [
      fact(
        'indexability.robots_blocked_urls',
        unclassifiedBlocked
          .map((p) => ({ url: p.normalized_url, rule: p.robots.rule }))
          .slice(0, SAMPLE_SIZE),
        input.robotsEvidenceIds,
      ),
    ],
    evidenceIds: input.robotsEvidenceIds,
    inference: {
      code: 'inference.robots_blocks_crawling_not_indexing',
      basedOn: ['indexability.robots_blocked_urls'],
    },
  });

  emit('TECH.INDEXABILITY.CONFLICTING_SIGNALS', {
    urls: urlsOf(conflicting),
    facts: [
      fact(
        'indexability.conflicting_urls',
        conflicting.map((p) => p.normalized_url).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(conflicting)),
      ),
    ],
    evidenceIds: [...evidenceOf(urlsOf(conflicting)), ...input.robotsEvidenceIds],
    inference: {
      code: 'inference.blocked_page_noindex_is_unreachable',
      basedOn: ['indexability.conflicting_urls'],
    },
  });

  emit('TECH.INDEXABILITY.NOFOLLOW_PAGE', {
    urls: urlsOf(nofollowPages),
    facts: [
      fact(
        'indexability.nofollow_pages',
        nofollowPages.map((p) => p.normalized_url).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(nofollowPages)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(nofollowPages)),
  });

  // ── Canonical ───────────────────────────────────────────────────────────────
  const canonicalMissing = ok.filter((p) => p.canonical.state === 'missing');
  const canonicalInvalid = ok.filter((p) => p.canonical.state === 'invalid');
  const canonicalNon200 = ok.filter(
    (p) =>
      p.canonical.state === 'other' &&
      p.canonical.target_status !== null &&
      (p.canonical.target_status < 200 || p.canonical.target_status >= 300),
  );

  emit('TECH.CANONICAL.MISSING', {
    urls: urlsOf(canonicalMissing),
    facts: [
      fact(
        'canonical.missing_urls',
        canonicalMissing.map((p) => p.normalized_url).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(canonicalMissing)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(canonicalMissing)),
    recommendation: { code: 'rec.add_self_referencing_canonical' },
  });

  // Only cross-*path* canonicals are reported. A canonical that drops query parameters
  // (`/studio?tab=x` → `/studio`) is the intended way to handle parameter variants, and
  // calling it a problem would be a false alarm; it stays visible in the canonical clusters.
  const canonicalToOtherPage = canonicalizedAway.filter((page) => {
    if (page.canonical.resolved === null) return true;
    try {
      return new URL(page.canonical.resolved).pathname !== new URL(page.normalized_url).pathname;
    } catch {
      return true;
    }
  });

  const collapses = canonicalCollapsesOf(ok, canonicalToOtherPage, input.render.comparisons);
  const collapsedUrls = new Set(collapses.flatMap((collapse) => collapse.urls));
  for (const collapse of collapses) {
    const evidenceIds = [
      ...evidenceOf(collapse.urls),
      ...collapse.renderedUrls.flatMap((url) => input.renderEvidenceFor(url)),
    ];
    emit('TECH.CANONICAL.TEMPLATE_COLLAPSED', {
      urls: collapse.urls,
      totalOverride: Math.max(collapse.templatePages, collapse.urls.length),
      // Pages counted from a rendered sibling were not read with the canonical themselves.
      confidence: collapse.inferredUrls.length > 0 ? 'medium' : 'high',
      facts: [
        fact(
          'canonical.template_collapsed',
          {
            template_id: collapse.template,
            pattern: renderPatternOf(collapse.urls[0]!) ?? null,
            target: collapse.target,
            target_is_home: collapse.targetIsHome,
            pages: collapse.urls.length,
            template_pages: collapse.templatePages,
            ...(collapse.renderedUrls.length === 0
              ? {}
              : { only_after_render: collapse.renderedUrls.length + collapse.inferredUrls.length }),
          },
          evidenceIds,
        ),
      ],
      evidenceIds,
      recommendation: { code: 'rec.canonical_template_self' },
    });
  }

  const canonicalToOtherOutsideCollapses = canonicalToOtherPage.filter(
    (page) => !collapsedUrls.has(page.normalized_url),
  );

  emit('TECH.CANONICAL.POINTS_TO_OTHER', {
    urls: urlsOf(canonicalToOtherOutsideCollapses),
    facts: [
      fact(
        'canonical.target_urls',
        canonicalToOtherOutsideCollapses
          .map((p) => ({ url: p.normalized_url, canonical: p.canonical.resolved }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(canonicalToOtherOutsideCollapses)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(canonicalToOtherOutsideCollapses)),
    inference: {
      code: 'inference.canonical_delegates_indexing',
      basedOn: ['canonical.target_urls'],
    },
  });

  emit('TECH.CANONICAL.NON_200_TARGET', {
    urls: urlsOf(canonicalNon200),
    facts: [
      fact(
        'canonical.non_200_targets',
        canonicalNon200
          .map((p) => ({
            url: p.normalized_url,
            canonical: p.canonical.resolved,
            status: p.canonical.target_status,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(canonicalNon200)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(canonicalNon200)),
  });

  emit('TECH.CANONICAL.INVALID', {
    urls: urlsOf(canonicalInvalid),
    facts: [
      fact(
        'canonical.invalid_values',
        canonicalInvalid
          .map((p) => ({ url: p.normalized_url, value: p.canonical.raw }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(canonicalInvalid)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(canonicalInvalid)),
  });

  // ── Meta and headings ───────────────────────────────────────────────────────
  const indexableHtml = ok.filter((p) => p.indexable.value);

  const titleMissing = indexableHtml.filter((p) => p.raw?.title === null);
  const titleEmpty = indexableHtml.filter((p) => (p.raw?.title ?? 'x').trim() === '');
  const titleShort = indexableHtml.filter(
    (p) => p.raw !== null && p.raw.title !== null && p.raw.title_length < TITLE_MIN,
  );
  const titleLong = indexableHtml.filter((p) => p.raw !== null && p.raw.title_length > TITLE_MAX);
  const descriptionMissing = indexableHtml.filter(
    (p) => p.raw?.meta_description === null || p.raw?.meta_description === '',
  );
  const h1Missing = indexableHtml.filter((p) => (p.raw?.h1_count ?? 0) === 0);
  const h1Multiple = indexableHtml.filter((p) => (p.raw?.h1_count ?? 0) > 1);

  const duplicateGroups = <K extends 'title' | 'meta_description' | 'h1'>(field: K) =>
    [
      ...groupBy(indexableHtml, (p) => {
        const value = p.raw?.[field] ?? null;
        return value === null || value === '' ? null : value;
      }).entries(),
    ]
      .filter(([, group]) => group.length > 1)
      .map(([value, group]) => ({
        value,
        count: group.length,
        urls: sample(group.map((p) => p.normalized_url)),
      }))
      .sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1));

  const duplicateTitles = duplicateGroups('title');
  const duplicateDescriptions = duplicateGroups('meta_description');
  const duplicateH1 = duplicateGroups('h1');

  emit('TECH.META.TITLE_MISSING', {
    urls: urlsOf(titleMissing),
    facts: [
      fact(
        'meta.title_missing_urls',
        urlsOf(titleMissing).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(titleMissing)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(titleMissing)),
  });
  emit('TECH.META.TITLE_EMPTY', {
    urls: urlsOf(titleEmpty),
    facts: [
      fact(
        'meta.title_empty_urls',
        urlsOf(titleEmpty).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(titleEmpty)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(titleEmpty)),
  });
  emit('TECH.META.TITLE_TOO_SHORT', {
    urls: urlsOf(titleShort),
    facts: [
      fact(
        'meta.short_titles',
        titleShort
          .map((p) => ({ url: p.normalized_url, length: p.raw?.title_length ?? 0 }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(titleShort)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(titleShort)),
  });
  emit('TECH.META.TITLE_TOO_LONG', {
    urls: urlsOf(titleLong),
    facts: [
      fact(
        'meta.long_titles',
        titleLong
          .map((p) => ({ url: p.normalized_url, length: p.raw?.title_length ?? 0 }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(titleLong)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(titleLong)),
    inference: {
      code: 'inference.long_title_is_truncated_in_serp',
      basedOn: ['meta.long_titles'],
      contested: true,
    },
  });

  const duplicateTitleUrls = duplicateTitles.flatMap((group) => group.urls);
  emit('TECH.META.TITLE_DUPLICATE', {
    urls: duplicateTitleUrls,
    facts: [
      fact(
        'meta.duplicate_titles',
        duplicateTitles.slice(0, SAMPLE_SIZE),
        evidenceOf(duplicateTitleUrls),
      ),
    ],
    evidenceIds: evidenceOf(duplicateTitleUrls),
  });

  emit('TECH.META.DESCRIPTION_MISSING', {
    urls: urlsOf(descriptionMissing),
    facts: [
      fact(
        'meta.description_missing_urls',
        urlsOf(descriptionMissing).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(descriptionMissing)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(descriptionMissing)),
  });

  const duplicateDescriptionUrls = duplicateDescriptions.flatMap((group) => group.urls);
  emit('TECH.META.DESCRIPTION_DUPLICATE', {
    urls: duplicateDescriptionUrls,
    facts: [
      fact(
        'meta.duplicate_descriptions',
        duplicateDescriptions.slice(0, SAMPLE_SIZE),
        evidenceOf(duplicateDescriptionUrls),
      ),
    ],
    evidenceIds: evidenceOf(duplicateDescriptionUrls),
  });

  emit('TECH.HEADINGS.H1_MISSING', {
    urls: urlsOf(h1Missing),
    facts: [
      fact(
        'headings.h1_missing_urls',
        urlsOf(h1Missing).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(h1Missing)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(h1Missing)),
  });
  emit('TECH.HEADINGS.H1_MULTIPLE', {
    urls: urlsOf(h1Multiple),
    facts: [
      fact(
        'headings.h1_counts',
        h1Multiple
          .map((p) => ({ url: p.normalized_url, count: p.raw?.h1_count ?? 0 }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(h1Multiple)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(h1Multiple)),
  });

  // ── robots.txt ──────────────────────────────────────────────────────────────
  if (!input.robots.available) {
    emit('TECH.ROBOTS.UNAVAILABLE', {
      urls: [input.robots.url],
      scopeType: 'site',
      totalOverride: 1,
      facts: [
        fact(
          'robots.fetch_result',
          {
            url: input.robots.url,
            status: input.robots.status,
            error_code: input.robots.error_code,
          },
          input.robotsEvidenceIds,
        ),
      ],
      evidenceIds: input.robotsEvidenceIds,
    });
  } else if (input.robots.sitemap_declarations.length === 0) {
    emit('TECH.ROBOTS.NO_SITEMAP_DECLARATION', {
      urls: [input.robots.url],
      scopeType: 'site',
      totalOverride: 1,
      facts: [fact('robots.sitemap_declarations', [], input.robotsEvidenceIds)],
      evidenceIds: input.robotsEvidenceIds,
      recommendation: { code: 'rec.declare_sitemap_in_robots' },
    });
  }

  const declaredButBroken = input.sitemaps.documents.filter(
    (document) =>
      document.discovered_via === 'robots' &&
      (document.error_code !== null || (document.status !== null && document.status >= 400)),
  );
  emit('TECH.ROBOTS.SITEMAP_DECLARATION_UNREACHABLE', {
    urls: declaredButBroken.map((document) => document.url),
    totalOverride: Math.max(1, input.robots.sitemap_declarations.length),
    facts: [
      fact(
        'robots.unreachable_sitemap_declarations',
        declaredButBroken.map((d) => ({ url: d.url, status: d.status, error_code: d.error_code })),
        input.robotsEvidenceIds,
      ),
    ],
    evidenceIds: [...input.robotsEvidenceIds, ...input.sitemapEvidenceIds],
  });

  // ── Sitemaps ────────────────────────────────────────────────────────────────
  const sitemapUrlSet = new Set(input.sitemaps.urls.map((entry) => entry.loc));
  const anySitemap = input.sitemaps.documents.some((document) => document.available);

  if (!anySitemap) {
    emit('TECH.SITEMAP.MISSING', {
      urls: input.sitemaps.documents.map((document) => document.url),
      scopeType: 'site',
      totalOverride: 1,
      facts: [
        fact(
          'sitemap.attempted_locations',
          input.sitemaps.documents.map((d) => ({
            url: d.url,
            status: d.status,
            error_code: d.error_code,
          })),
          input.sitemapEvidenceIds,
        ),
      ],
      evidenceIds: input.sitemapEvidenceIds,
      recommendation: { code: 'rec.publish_xml_sitemap' },
    });
  }

  const brokenSitemaps = input.sitemaps.documents.filter((d) => d.error_code !== null);
  emit('TECH.SITEMAP.FETCH_FAILED', {
    urls: brokenSitemaps.map((d) => d.url),
    totalOverride: Math.max(1, input.sitemaps.documents.length),
    facts: [
      fact(
        'sitemap.fetch_errors',
        brokenSitemaps.map((d) => ({ url: d.url, error_code: d.error_code })),
        input.sitemapEvidenceIds,
      ),
    ],
    evidenceIds: input.sitemapEvidenceIds,
  });

  const invalidSitemaps = input.sitemaps.documents.filter(
    (d) => d.error_code === null && d.status !== null && d.status < 400 && !d.available,
  );
  emit('TECH.SITEMAP.INVALID_XML', {
    urls: invalidSitemaps.map((d) => d.url),
    totalOverride: Math.max(1, input.sitemaps.documents.length),
    facts: [
      fact(
        'sitemap.parse_notes',
        invalidSitemaps.map((d) => ({ url: d.url, notes: d.parse_notes })),
        input.sitemapEvidenceIds,
      ),
    ],
    evidenceIds: input.sitemapEvidenceIds,
  });

  if (input.sitemaps.limited) {
    emit('TECH.SITEMAP.TRUNCATED', {
      urls: input.sitemaps.documents.map((d) => d.url).slice(0, 1),
      scopeType: 'site',
      totalOverride: 1,
      facts: [
        fact(
          'sitemap.truncated',
          { total_urls: input.sitemaps.urls.length, documents: input.sitemaps.documents.length },
          input.sitemapEvidenceIds,
        ),
      ],
      evidenceIds: input.sitemapEvidenceIds,
    });
  }

  const sitemapPagesCrawled = pages.filter((p) => sitemapUrlSet.has(p.normalized_url));
  const sitemapNotOk = sitemapPagesCrawled.filter(
    (p) => p.error_code !== null || p.http_status < 200 || p.http_status >= 300,
  );
  emit('TECH.SITEMAP.URL_NOT_OK', {
    urls: urlsOf(sitemapNotOk),
    totalOverride: Math.max(1, sitemapPagesCrawled.length),
    facts: [
      fact(
        'sitemap.urls_with_bad_response',
        sitemapNotOk
          .map((p) => ({ url: p.normalized_url, status: p.http_status, error_code: p.error_code }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(sitemapNotOk)),
      ),
    ],
    evidenceIds: [...evidenceOf(urlsOf(sitemapNotOk)), ...input.sitemapEvidenceIds],
  });

  const sitemapNotIndexable = sitemapPagesCrawled.filter(
    (p) =>
      p.error_code === null && p.http_status >= 200 && p.http_status < 300 && !p.indexable.value,
  );
  emit('TECH.SITEMAP.URL_NOT_INDEXABLE', {
    urls: urlsOf(sitemapNotIndexable),
    totalOverride: Math.max(1, sitemapPagesCrawled.length),
    facts: [
      fact(
        'sitemap.non_indexable_urls',
        sitemapNotIndexable
          .map((p) => ({ url: p.normalized_url, blocked_by: p.indexable.blocked_by }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(sitemapNotIndexable)),
      ),
    ],
    evidenceIds: [...evidenceOf(urlsOf(sitemapNotIndexable)), ...input.sitemapEvidenceIds],
  });

  // Only claimed when the sitemap was read in full: with a truncated sitemap the URL may
  // simply live in the part we never downloaded.
  const missingFromSitemap =
    anySitemap && !input.sitemaps.limited
      ? indexableHtml.filter((p) => !sitemapUrlSet.has(p.normalized_url) && !isPaginated(p))
      : [];
  // A landing or a product card left out of the map is a page people should arrive on that the
  // engine is not told about; an unlisted tag page is barely worth a line.
  const valuableMissing = missingFromSitemap.filter((p) => VALUABLE_PAGE_TYPES.has(p.page_type));
  emit('TECH.SITEMAP.PAGE_NOT_LISTED', {
    urls: urlsOf(missingFromSitemap),
    totalOverride: Math.max(1, indexableHtml.length),
    facts: [
      fact(
        'sitemap.indexable_urls_not_listed',
        urlsOf(missingFromSitemap).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(missingFromSitemap)),
      ),
      ...(valuableMissing.length === 0
        ? []
        : [
            fact(
              'sitemap.valuable_pages_not_listed',
              {
                pages: valuableMissing.length,
                by_type: Object.fromEntries(
                  [...groupBy(valuableMissing, (p) => p.page_type).entries()].map(
                    ([type, group]) => [type, group.length],
                  ),
                ),
                sample: urlsOf(valuableMissing).slice(0, SAMPLE_SIZE),
              },
              evidenceOf(urlsOf(valuableMissing)),
            ),
          ]),
    ],
    evidenceIds: [...evidenceOf(urlsOf(missingFromSitemap)), ...input.sitemapEvidenceIds],
    confidence: 'medium',
    ...(valuableMissing.length === 0 ? {} : { severity: 'medium' as const }),
  });

  const lastmodDates = input.sitemaps.urls
    .map((entry) => (entry.lastmod ?? '').trim().slice(0, 10))
    .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
  const lastmodCounts = new Map<string, number>();
  for (const date of lastmodDates) lastmodCounts.set(date, (lastmodCounts.get(date) ?? 0) + 1);
  const [commonDate, commonCount] = [...lastmodCounts.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
  )[0] ?? [null, 0];
  const lastmodStats = anySitemap
    ? {
        urls_total: input.sitemaps.urls.length,
        urls_with_lastmod: lastmodDates.length,
        distinct_dates: lastmodCounts.size,
        most_common_date: commonDate,
        most_common_share:
          lastmodDates.length === 0 ? null : Number((commonCount / lastmodDates.length).toFixed(3)),
      }
    : null;
  if (
    lastmodStats !== null &&
    lastmodStats.urls_with_lastmod >= crawlPolicy.sitemap.lastmodUniformMinUrls &&
    (lastmodStats.most_common_share ?? 0) >= crawlPolicy.sitemap.lastmodUniformShare
  ) {
    emit('TECH.SITEMAP.LASTMOD_UNIFORM', {
      urls: input.sitemaps.documents.filter((d) => d.available).map((d) => d.url),
      scopeType: 'site',
      totalOverride: 1,
      facts: [fact('sitemap.lastmod_distribution', lastmodStats, input.sitemapEvidenceIds)],
      evidenceIds: input.sitemapEvidenceIds,
      confidence: 'medium',
    });
  }

  // ── Internal links and architecture ─────────────────────────────────────────
  const inlinks = new Map<string, number>();
  const outlinks = new Map<string, number>();
  const brokenEdges: InternalLinkEdge[] = [];
  const redirectingEdges: InternalLinkEdge[] = [];
  const nofollowEdges: InternalLinkEdge[] = [];

  for (const edge of input.links) {
    outlinks.set(edge.from, (outlinks.get(edge.from) ?? 0) + 1);
    inlinks.set(edge.to, (inlinks.get(edge.to) ?? 0) + 1);
    if (edge.nofollow) nofollowEdges.push(edge);

    const target = byUrl.get(edge.to);
    if (target === undefined) continue;
    // A URL we deliberately did not fetch is not a broken link: robots.txt blocks are judged
    // on their own (`classifyRobotsBlock`), and counting them here would blame the site for
    // our own crawl policy.
    if (target.error_code === ROBOTS_DISALLOWED) continue;
    if (target.error_code !== null || target.http_status >= 400) brokenEdges.push(edge);
    else if (target.redirect_chain.length > 0) redirectingEdges.push(edge);
  }

  const depthHistogram: Record<string, number> = {};
  let maxDepth = 0;
  for (const page of pages) {
    const key = page.depth === null ? 'unlinked' : String(page.depth);
    depthHistogram[key] = (depthHistogram[key] ?? 0) + 1;
    if (page.depth !== null && page.depth > maxDepth) maxDepth = page.depth;
  }

  const deepPages = pages.filter((p) => p.depth !== null && p.depth >= DEEP_PAGE_DEPTH);
  const withoutInlinksAll = pages
    .filter(
      (p) =>
        (inlinks.get(p.normalized_url) ?? 0) === 0 && p.normalized_url !== input.crawl.seed_url,
    )
    .map((p) => p.normalized_url);
  const reachedOnlyViaSitemap = pages.filter(
    (p) => p.depth === null && p.discovered_via.includes('sitemap'),
  ).length;

  const sitemapCandidates = [...sitemapUrlSet].filter((url) => url !== input.crawl.seed_url);
  const sitemapWithoutInlinks = sitemapCandidates
    .filter((url) => (inlinks.get(url) ?? 0) === 0)
    .sort();
  const graphCoverage =
    sitemapUrlSet.size === 0 ? 0 : Math.min(1, sitemapPagesCrawled.length / sitemapUrlSet.size);
  // The graph is the whole site only when nothing stopped the crawl and every sitemap URL was
  // read; anything less leaves room for a link on a page we never opened.
  const graphComplete =
    input.crawl.limited_by === 'not_limited' &&
    !input.sitemaps.limited &&
    sitemapUrlSet.size > 0 &&
    sitemapPagesCrawled.length === sitemapUrlSet.size;
  const sitemapInlinkFinding =
    anySitemap &&
    sitemapWithoutInlinks.length > 0 &&
    (graphComplete || graphCoverage >= crawlPolicy.sitemap.inlinkGraphMinCoverage);
  const sitemapInlinkSet = new Set(sitemapInlinkFinding ? sitemapWithoutInlinks : []);
  // Partitioned so one URL is never reported under both architecture codes.
  const withoutInlinks = withoutInlinksAll.filter((url) => !sitemapInlinkSet.has(url));

  emit('TECH.LINKS.BROKEN_INTERNAL', {
    urls: [...new Set(brokenEdges.map((edge) => edge.to))],
    facts: [
      fact(
        'links.broken_internal_edges',
        brokenEdges
          .map((edge) => ({ from: edge.from, to: edge.to, anchor: edge.anchor }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf([...new Set(brokenEdges.map((edge) => edge.from))]),
      ),
    ],
    evidenceIds: evidenceOf([...new Set(brokenEdges.flatMap((edge) => [edge.from, edge.to]))]),
  });

  emit('TECH.LINKS.REDIRECTING_INTERNAL', {
    urls: [...new Set(redirectingEdges.map((edge) => edge.to))],
    facts: [
      fact(
        'links.redirecting_internal_edges',
        redirectingEdges.map((edge) => ({ from: edge.from, to: edge.to })).slice(0, SAMPLE_SIZE),
        evidenceOf([...new Set(redirectingEdges.map((edge) => edge.from))]),
      ),
    ],
    evidenceIds: evidenceOf([...new Set(redirectingEdges.map((edge) => edge.from))]),
  });

  emit('TECH.LINKS.NOFOLLOW_INTERNAL', {
    urls: [...new Set(nofollowEdges.map((edge) => edge.to))],
    facts: [
      fact(
        'links.nofollow_internal_edges',
        nofollowEdges.map((edge) => ({ from: edge.from, to: edge.to })).slice(0, SAMPLE_SIZE),
        evidenceOf([...new Set(nofollowEdges.map((edge) => edge.from))]),
      ),
    ],
    evidenceIds: evidenceOf([...new Set(nofollowEdges.map((edge) => edge.from))]),
  });

  emit('TECH.ARCHITECTURE.DEEP_PAGES', {
    urls: urlsOf(deepPages),
    facts: [
      fact(
        'architecture.deep_urls',
        deepPages.map((p) => ({ url: p.normalized_url, depth: p.depth })).slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(deepPages)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(deepPages)),
  });

  emit('TECH.ARCHITECTURE.NO_INTERNAL_INLINKS', {
    urls: withoutInlinks,
    facts: [
      fact(
        'architecture.urls_without_observed_inlinks',
        withoutInlinks.slice(0, SAMPLE_SIZE),
        evidenceOf(withoutInlinks),
      ),
    ],
    evidenceIds: evidenceOf(withoutInlinks),
    // Bounded crawl: absence of an inlink inside the scanned scope is not proof of an orphan.
    confidence: graphComplete ? 'high' : 'medium',
  });

  if (sitemapInlinkFinding) {
    const crawledEvidence = evidenceOf(sitemapWithoutInlinks.filter((url) => byUrl.has(url)));
    emit('TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS', {
      urls: sitemapWithoutInlinks,
      totalOverride: Math.max(1, sitemapCandidates.length),
      facts: [
        fact(
          'architecture.sitemap_urls_without_observed_inlinks',
          {
            state: graphComplete ? 'confirmed_orphans' : 'observed_no_inlinks_in_measured_graph',
            urls: sitemapWithoutInlinks.slice(0, SAMPLE_SIZE),
            count: sitemapWithoutInlinks.length,
            graph_coverage: Number(graphCoverage.toFixed(3)),
          },
          [...crawledEvidence, ...input.sitemapEvidenceIds],
        ),
      ],
      evidenceIds: [...crawledEvidence, ...input.sitemapEvidenceIds],
      confidence: graphComplete ? 'high' : 'medium',
    });
  }

  // ── URL variants ────────────────────────────────────────────────────────────
  const variantGroups = [...groupBy(pages, (p) => variantKeyOf(p.normalized_url)).entries()]
    .filter(([, group]) => group.length > 1)
    .map(([value, group]) => ({
      value,
      count: group.length,
      urls: sample(group.map((p) => p.normalized_url)),
    }));

  emit('TECH.DUPLICATES.URL_VARIANTS', {
    urls: variantGroups.flatMap((group) => group.urls),
    facts: [
      fact(
        'duplicates.url_variant_groups',
        variantGroups.slice(0, SAMPLE_SIZE),
        evidenceOf(variantGroups.flatMap((group) => group.urls)),
      ),
    ],
    evidenceIds: evidenceOf(variantGroups.flatMap((group) => group.urls)),
  });

  // ── Structured data ─────────────────────────────────────────────────────────
  const malformedSchema = ok.filter((p) => (p.raw?.structured_data.malformed_count ?? 0) > 0);
  emit('TECH.STRUCTURED_DATA.MALFORMED_JSON_LD', {
    urls: urlsOf(malformedSchema),
    facts: [
      fact(
        'structured_data.malformed_blocks',
        malformedSchema
          .map((p) => ({
            url: p.normalized_url,
            malformed: p.raw?.structured_data.malformed_count ?? 0,
            samples: p.raw?.structured_data.malformed_samples ?? [],
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(malformedSchema)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(malformedSchema)),
  });

  // ── Raw vs rendered ─────────────────────────────────────────────────────────
  const byDiff = (code: string): string[] =>
    input.render.comparisons.filter((c) => c.diff_codes.includes(code)).map((c) => c.url);

  /**
   * A render budget reads one page of a URL pattern, but a template serves every page of it
   * the same way. Pages of the rendered page's pattern whose raw HTML shows the same gap are
   * counted with it — otherwise «153 preset pages are empty to the robot» printed as «1 page».
   */
  const renderedUrls = new Set(input.render.comparisons.map((c) => c.url));
  const RAW_GAP: Partial<Record<string, (page: (typeof pages)[number]) => boolean>> = {
    text_only_after_render: (page) =>
      (page.raw?.text_chars ?? Number.MAX_SAFE_INTEGER) < crawlPolicy.render.minRawTextChars,
    h1_only_after_render: (page) => page.raw !== null && page.raw.h1_count === 0,
  };
  const patternMatesOf = (urls: string[], diffCode: string): string[] => {
    const gap = RAW_GAP[diffCode];
    if (gap === undefined) return [];
    const keys = new Set(urls.map(renderPatternOf).filter((key) => key !== null));
    if (keys.size === 0) return [];
    return pages
      .filter(
        (page) =>
          !renderedUrls.has(page.normalized_url) &&
          page.http_status === 200 &&
          keys.has(renderPatternOf(page.normalized_url) ?? '') &&
          gap(page),
      )
      .map((page) => page.normalized_url);
  };

  const renderFinding = (code: FindingCode, diffCode: string): void => {
    const rendered = byDiff(diffCode);
    if (rendered.length === 0) return;
    const mates = patternMatesOf(rendered, diffCode);
    const urls = [...rendered, ...mates];
    const comparisons = input.render.comparisons.filter((c) => rendered.includes(c.url));
    emit(code, {
      urls,
      totalOverride: Math.max(1, input.render.rendered + mates.length),
      facts: [
        fact(
          `render.${diffCode}`,
          comparisons.map((c) => ({
            url: c.url,
            raw: c.raw,
            rendered: c.rendered,
          })),
          rendered.flatMap((url) => input.renderEvidenceFor(url)),
        ),
        ...(mates.length === 0
          ? []
          : [
              fact(
                'render.same_pattern_raw_gap',
                {
                  patterns: [...new Set(rendered.map(renderPatternOf))].filter(Boolean),
                  pages: mates.length,
                  sample: mates.slice(0, SAMPLE_SIZE),
                },
                rendered.flatMap((url) => input.renderEvidenceFor(url)),
              ),
            ]),
      ],
      evidenceIds: rendered.flatMap((url) => input.renderEvidenceFor(url)),
      inference: {
        code: 'inference.client_rendered_content_may_be_missed',
        basedOn: [`render.${diffCode}`],
        contested: true,
      },
    });
  };

  renderFinding('TECH.RENDER.CONTENT_ONLY_IN_DOM', 'text_only_after_render');
  renderFinding('TECH.RENDER.TITLE_ONLY_IN_DOM', 'title_only_after_render');
  renderFinding('TECH.RENDER.H1_ONLY_IN_DOM', 'h1_only_after_render');
  renderFinding('TECH.RENDER.LINKS_ONLY_IN_DOM', 'links_only_after_render');
  renderFinding('TECH.RENDER.CANONICAL_DIFFERS', 'canonical_differs');
  renderFinding('TECH.RENDER.METADATA_DIFFERS', 'metadata_differs');
  renderFinding('TECH.RENDER.STRUCTURED_DATA_ONLY_IN_DOM', 'structured_data_only_after_render');
  renderFinding('TECH.RENDER.CONTENT_LOST_IN_DOM', 'text_lost_after_render');
  renderFinding('TECH.RENDER.H1_LOST_IN_DOM', 'h1_lost_after_render');
  renderFinding('TECH.RENDER.HEADINGS_LOST_IN_DOM', 'headings_lost_after_render');
  renderFinding('TECH.RENDER.LINKS_LOST_IN_DOM', 'links_lost_after_render');

  // ── CP2: hreflang ───────────────────────────────────────────────────────────
  const hreflang = analyzeHreflang({ pages, normalize: input.normalize });
  // Reciprocity is owed between the URLs a site wants indexed. A page canonicalized elsewhere,
  // or a query-string state of a page that was crawled on its own (`/studio?tab=animation`
  // next to `/studio`), is not one of them: fixing its return link changes nothing in search.
  const isAlternateState = (url: string): boolean => {
    const record = byUrl.get(url);
    if (record?.canonical.state === 'other') return true;
    const queryAt = url.indexOf('?');
    return queryAt !== -1 && byUrl.has(url.slice(0, queryAt));
  };
  hreflang.missing_reciprocal = hreflang.missing_reciprocal.filter(
    (issue) =>
      !isAlternateState(issue.url) && (issue.target === null || !isAlternateState(issue.target)),
  );
  const hreflangPages = ok.filter((p) => (p.raw?.hreflang.length ?? 0) > 0).length;

  const emitHreflang = (
    code: FindingCode,
    issues: { url: string; value: string; target: string | null; code: string }[],
    factCode: string,
    confidence?: 'high' | 'medium' | 'low',
  ): void => {
    const urls = [...new Set(issues.map((issue) => issue.url))];
    emit(code, {
      urls,
      totalOverride: Math.max(1, hreflangPages),
      facts: [fact(factCode, issues.slice(0, SAMPLE_SIZE), evidenceOf(urls))],
      evidenceIds: evidenceOf(urls),
      ...(confidence === undefined ? {} : { confidence }),
    });
  };

  emitHreflang('TECH.HREFLANG.INVALID_VALUE', hreflang.invalid, 'hreflang.invalid_values');
  emitHreflang('TECH.HREFLANG.DUPLICATE_VALUE', hreflang.duplicates, 'hreflang.duplicate_values');
  emitHreflang('TECH.HREFLANG.TARGET_NOT_OK', hreflang.target_not_ok, 'hreflang.targets_not_ok');
  emitHreflang(
    'TECH.HREFLANG.TARGET_NOT_INDEXABLE',
    hreflang.target_not_indexable,
    'hreflang.targets_not_indexable',
  );
  emitHreflang(
    'TECH.HREFLANG.CANONICAL_CONFLICT',
    hreflang.canonical_conflicts,
    'hreflang.canonical_conflicts',
  );
  // Only reciprocals both sides of which were fetched are claimed missing; everything else
  // is listed as "could not verify within crawl scope" and never becomes a finding.
  emitHreflang(
    'TECH.HREFLANG.MISSING_RECIPROCAL',
    hreflang.missing_reciprocal,
    'hreflang.missing_reciprocal',
    'medium',
  );

  emit('TECH.HREFLANG.MISSING_SELF', {
    urls: hreflang.missing_self,
    totalOverride: Math.max(1, hreflangPages),
    facts: [
      fact(
        'hreflang.missing_self',
        hreflang.missing_self.slice(0, SAMPLE_SIZE),
        evidenceOf(hreflang.missing_self),
      ),
    ],
    evidenceIds: evidenceOf(hreflang.missing_self),
  });

  if (
    hreflang.languages.filter((value) => value !== 'x-default').length > 1 &&
    !hreflang.has_x_default
  ) {
    emit('TECH.HREFLANG.NO_X_DEFAULT', {
      urls: [input.crawl.seed_url],
      scopeType: 'site',
      totalOverride: 1,
      facts: [fact('hreflang.languages', hreflang.languages, evidenceOf([input.crawl.seed_url]))],
      evidenceIds: evidenceOf([input.crawl.seed_url]),
    });
  }

  // ── CP2: Open Graph ─────────────────────────────────────────────────────────
  const social = analyzeSocial({ pages, normalize: input.normalize });
  const socialPages = ok.filter((p) => p.raw !== null);
  const withoutOg = (pick: (page: PageRecord) => string | null): string[] =>
    socialPages.filter((p) => pick(p) === null || pick(p) === '').map((p) => p.normalized_url);

  const emitSocial = (code: FindingCode, urls: string[], factCode: string): void => {
    emit(code, {
      urls,
      totalOverride: Math.max(1, socialPages.length),
      facts: [fact(factCode, urls.slice(0, SAMPLE_SIZE), evidenceOf(urls))],
      evidenceIds: evidenceOf(urls),
    });
  };

  emitSocial(
    'TECH.SOCIAL.OG_TITLE_MISSING',
    withoutOg((p) => p.raw?.social.og_title ?? null),
    'social.og_title_missing',
  );
  emitSocial(
    'TECH.SOCIAL.OG_DESCRIPTION_MISSING',
    withoutOg((p) => p.raw?.social.og_description ?? null),
    'social.og_description_missing',
  );
  emitSocial(
    'TECH.SOCIAL.OG_IMAGE_MISSING',
    withoutOg((p) => p.raw?.social.og_image ?? null),
    'social.og_image_missing',
  );
  emitSocial(
    'TECH.SOCIAL.OG_URL_MISSING',
    withoutOg((p) => p.raw?.social.og_url ?? null),
    'social.og_url_missing',
  );
  emitSocial(
    'TECH.SOCIAL.TWITTER_CARD_MISSING',
    withoutOg((p) => p.raw?.social.twitter_card ?? null),
    'social.twitter_card_missing',
  );

  const ogMismatch = socialPages.filter((p) => {
    const value = p.raw?.social.og_url ?? null;
    if (value === null || value === '') return false;
    const resolved = input.normalize(value, p.final_url);
    return resolved !== null && resolved !== (p.canonical.resolved ?? p.normalized_url);
  });
  emit('TECH.SOCIAL.OG_URL_MISMATCH', {
    urls: urlsOf(ogMismatch),
    totalOverride: Math.max(1, socialPages.length),
    facts: [
      fact(
        'social.og_url_mismatch',
        ogMismatch
          .map((p) => ({
            url: p.normalized_url,
            og_url: p.raw?.social.og_url ?? null,
            canonical: p.canonical.resolved,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(urlsOf(ogMismatch)),
      ),
    ],
    evidenceIds: evidenceOf(urlsOf(ogMismatch)),
  });

  // Prevalence only: one OG image across a whole template can be a deliberate brand choice.
  const sharedImageUrls = social.shared_og_images.flatMap((group) => group.urls);
  emit('TECH.SOCIAL.SHARED_OG_IMAGE', {
    urls: sharedImageUrls,
    totalOverride: Math.max(1, socialPages.length),
    facts: [
      fact(
        'social.shared_og_images',
        social.shared_og_images.slice(0, SAMPLE_SIZE),
        evidenceOf(sharedImageUrls),
      ),
    ],
    evidenceIds: evidenceOf(sharedImageUrls),
    confidence: 'medium',
  });

  // ── CP2: images ─────────────────────────────────────────────────────────────
  const images = analyzeImages(pages);
  emit('TECH.IMAGES.ALT_MISSING', {
    urls: images.pages_with_missing_alt,
    facts: [
      fact(
        'images.alt_missing',
        { pages: images.pages_with_missing_alt.slice(0, SAMPLE_SIZE), total: images.alt_missing },
        evidenceOf(images.pages_with_missing_alt),
      ),
    ],
    evidenceIds: evidenceOf(images.pages_with_missing_alt),
  });
  emit('TECH.IMAGES.NO_DIMENSIONS', {
    urls: images.pages_without_dimensions,
    facts: [
      fact(
        'images.without_dimensions',
        {
          pages: images.pages_without_dimensions.slice(0, SAMPLE_SIZE),
          total: images.without_dimensions,
        },
        evidenceOf(images.pages_without_dimensions),
      ),
    ],
    evidenceIds: evidenceOf(images.pages_without_dimensions),
  });
  const duplicateAltUrls = images.duplicate_alt.flatMap((group) => group.urls);
  emit('TECH.IMAGES.DUPLICATE_ALT', {
    urls: duplicateAltUrls,
    facts: [
      fact(
        'images.duplicate_alt',
        images.duplicate_alt.slice(0, SAMPLE_SIZE),
        evidenceOf(duplicateAltUrls),
      ),
    ],
    evidenceIds: evidenceOf(duplicateAltUrls),
    confidence: 'medium',
  });
  emit('TECH.IMAGES.EXCESSIVE_COUNT', {
    urls: images.pages_with_excessive_images,
    facts: [
      fact(
        'images.excessive_count',
        images.pages_with_excessive_images.slice(0, SAMPLE_SIZE),
        evidenceOf(images.pages_with_excessive_images),
      ),
    ],
    evidenceIds: evidenceOf(images.pages_with_excessive_images),
  });

  // ── CP2: heading hierarchy ──────────────────────────────────────────────────
  const headings = analyzeHeadings(pages);
  const emitHeading = (
    code: FindingCode,
    issues: { url: string; code: string; detail: string }[],
    factCode: string,
  ): void => {
    const urls = [...new Set(issues.map((issue) => issue.url))];
    emit(code, {
      urls,
      totalOverride: Math.max(1, headings.pages_checked),
      facts: [fact(factCode, issues.slice(0, SAMPLE_SIZE), evidenceOf(urls))],
      evidenceIds: evidenceOf(urls),
    });
  };
  emitHeading('TECH.HEADINGS.SKIPPED_LEVEL', headings.skipped_levels, 'headings.skipped_levels');
  emitHeading('TECH.HEADINGS.EMPTY_HEADING', headings.empty_headings, 'headings.empty');
  emitHeading(
    'TECH.HEADINGS.STARTS_BELOW_H1',
    headings.starts_below_h1,
    'headings.starts_below_h1',
  );
  emitHeading('TECH.HEADINGS.REPEATED_HEADING', headings.repeated_headings, 'headings.repeated');

  // ── CP2: redirect loops ─────────────────────────────────────────────────────
  const redirectLoops = analyzeRedirects({
    pages,
    failures: input.redirectFailures,
    maxRedirects: input.maxRedirects,
  });
  const loopUrls = redirectLoops.loops.map((loop) => loop.url);
  emit('TECH.HTTP.REDIRECT_LOOP', {
    urls: loopUrls,
    facts: [
      fact('http.redirect_loops', redirectLoops.loops.slice(0, SAMPLE_SIZE), evidenceOf(loopUrls)),
    ],
    evidenceIds: evidenceOf(loopUrls),
  });

  // ── CP2: host canonicalization and TLS ──────────────────────────────────────
  const host = input.probe?.host ?? emptyHostReport;
  const tls = input.probe?.tls ?? emptyTlsReport;
  const externalLinks = input.probe?.externalLinks ?? emptyExternalLinksReport;
  const domain = input.probe?.domain ?? emptyDomainReport;
  const trailingSlash = input.probe?.trailingSlash ?? emptyTrailingSlashReport;
  const llmsTxt = input.probe?.llmsTxt ?? emptyLlmsTxtReport;

  if (llmsTxt.checked && llmsTxt.state === 'missing') {
    emit('GEO.LLMS_TXT.MISSING', {
      urls: [input.crawl.seed_url],
      scopeType: 'site',
      totalOverride: 1,
      facts: [
        fact(
          'geo.llms_txt',
          { url: llmsTxt.url, status: llmsTxt.status, reason: llmsTxt.reason_code },
          evidenceOf([input.crawl.seed_url]),
        ),
      ],
      evidenceIds: evidenceOf([input.crawl.seed_url]),
      recommendation: { code: 'geo.publish_llms_txt' },
    });
  }

  const slashDuplicates = trailingSlash.samples.filter(
    (sample) => sample.state === 'serves_200_duplicate',
  );
  if (slashDuplicates.length > 0) {
    emit('TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE', {
      urls: slashDuplicates.map((sample) => sample.url),
      scopeType: 'site',
      totalOverride: Math.max(1, trailingSlash.samples.length),
      facts: [
        fact(
          'duplicates.trailing_slash_samples',
          trailingSlash.samples.map((sample) => ({
            url: sample.url,
            variant: sample.variant_url,
            state: sample.state,
            status: sample.status,
            canonical: sample.canonical,
          })),
          evidenceOf(slashDuplicates.map((sample) => sample.url)),
        ),
      ],
      evidenceIds: evidenceOf(slashDuplicates.map((sample) => sample.url)),
    });
  }

  if (host.checked) {
    /**
     * The audit's own crawl outranks the probe. Forty pages read over `https://` is a stronger
     * statement about the site than one request of ours that did not come back, and a report
     * that contradicts its own page inventory teaches the reader to distrust all of it.
     */
    const crawledOverHttps = pages.some(
      (page) => page.error_code === null && page.final_url.startsWith('https://'),
    );

    if (host.https_available === false && !crawledOverHttps) {
      emit('TECH.HOST.HTTPS_UNAVAILABLE', {
        urls: [input.crawl.seed_url],
        scopeType: 'site',
        totalOverride: 1,
        facts: [fact('host.variants', host.variants, evidenceOf([input.crawl.seed_url]))],
        evidenceIds: evidenceOf([input.crawl.seed_url]),
      });
    } else if (host.https_available !== false && host.http_redirects_to_https === false) {
      emit('TECH.HOST.NO_HTTPS_REDIRECT', {
        urls: [input.crawl.seed_url],
        scopeType: 'site',
        totalOverride: 1,
        facts: [fact('host.variants', host.variants, evidenceOf([input.crawl.seed_url]))],
        evidenceIds: evidenceOf([input.crawl.seed_url]),
        recommendation: { code: 'rec.redirect_http_to_https' },
      });
    }
    if (host.multiple_live_variants) {
      emit('TECH.HOST.MULTIPLE_LIVE_VARIANTS', {
        urls: host.variants.filter((v) => v.state === 'ok').map((v) => v.url),
        scopeType: 'site',
        totalOverride: Math.max(1, host.variants.length),
        facts: [fact('host.live_variants', host.variants, evidenceOf([input.crawl.seed_url]))],
        evidenceIds: evidenceOf([input.crawl.seed_url]),
        recommendation: { code: 'rec.pick_one_canonical_host' },
      });
    }
  }

  if (tls.checked) {
    if (tls.valid === false) {
      emit('TECH.TLS.INVALID_CERTIFICATE', {
        urls: [input.crawl.seed_url],
        scopeType: 'site',
        totalOverride: 1,
        facts: [fact('tls.certificate', tls, evidenceOf([input.crawl.seed_url]))],
        evidenceIds: evidenceOf([input.crawl.seed_url]),
      });
    }
    if (tls.hostname_match === false) {
      emit('TECH.TLS.HOSTNAME_MISMATCH', {
        urls: [input.crawl.seed_url],
        scopeType: 'site',
        totalOverride: 1,
        facts: [fact('tls.certificate', tls, evidenceOf([input.crawl.seed_url]))],
        evidenceIds: evidenceOf([input.crawl.seed_url]),
      });
    }
    if (tls.days_until_expiry !== null && tls.days_until_expiry <= 30) {
      emit('TECH.TLS.EXPIRING_SOON', {
        urls: [input.crawl.seed_url],
        scopeType: 'site',
        totalOverride: 1,
        facts: [fact('tls.expiry', { valid_to: tls.valid_to, days: tls.days_until_expiry }, [])],
        evidenceIds: evidenceOf([input.crawl.seed_url]),
      });
    }
  }

  // ── CP2: external links ─────────────────────────────────────────────────────
  const brokenExternal = externalLinks.records.filter(
    (record) => record.state === 'client_error' || record.state === 'server_error',
  );
  emit('TECH.EXTERNAL_LINKS.BROKEN', {
    urls: brokenExternal.map((record) => record.url),
    totalOverride: Math.max(1, externalLinks.checked),
    facts: [
      fact(
        'external_links.broken',
        brokenExternal.slice(0, SAMPLE_SIZE),
        evidenceOf(brokenExternal.flatMap((record) => record.linked_from)),
      ),
    ],
    evidenceIds: evidenceOf(brokenExternal.flatMap((record) => record.linked_from)),
  });
  const redirectingExternal = externalLinks.records.filter((record) => record.state === 'redirect');
  emit('TECH.EXTERNAL_LINKS.REDIRECT', {
    urls: redirectingExternal.map((record) => record.url),
    totalOverride: Math.max(1, externalLinks.checked),
    facts: [
      fact(
        'external_links.redirect',
        redirectingExternal.slice(0, SAMPLE_SIZE),
        evidenceOf(redirectingExternal.flatMap((record) => record.linked_from)),
      ),
    ],
    evidenceIds: evidenceOf(redirectingExternal.flatMap((record) => record.linked_from)),
  });

  // ── CP2: pages no template could describe ───────────────────────────────────
  // Only meaningful once CLASSIFY has actually run: without templates every page is
  // trivially "unknown", and reporting that would blame the site for a stage we skipped.
  const unclassified =
    input.templates.length === 0
      ? []
      : pages
          .filter((page) => page.page_type === 'unknown' && page.raw !== null)
          .map((page) => page.normalized_url);
  emit('TECH.TEMPLATES.UNCLASSIFIED_PAGES', {
    urls: unclassified,
    facts: [
      fact('templates.unclassified', unclassified.slice(0, SAMPLE_SIZE), evidenceOf(unclassified)),
    ],
    evidenceIds: evidenceOf(unclassified),
    confidence: 'medium',
  });

  // ── Ranking ─────────────────────────────────────────────────────────────────
  findings.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      b.priority.score - a.priority.score ||
      (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
  );
  findings.forEach((finding, index) => {
    finding.priority.rank = index + 1;
  });

  const canonicalClusters = [...groupBy(ok, (p) => p.canonical.resolved).entries()]
    .filter(([, group]) => group.length > 1)
    .map(([canonical, group]) => ({ canonical, urls: sample(group.map((p) => p.normalized_url)) }));

  const data: TechnicalData = {
    ruleset_version: input.rulesetVersion,
    crawl: input.crawl,
    robots: {
      ...input.robots,
      states: {
        allowed: pages.filter((p) => p.robots.state === 'allowed').length,
        disallowed: robotsBlocked.length,
        unknown: pages.filter((p) => p.robots.state === 'unknown').length,
      },
      intentional_blocks: intentionalBlocks,
    },
    sitemaps: {
      documents: input.sitemaps.documents,
      total_urls: input.sitemaps.urls.length,
      limited: input.sitemaps.limited,
      urls_crawled: sitemapPagesCrawled.length,
      urls_not_crawled: Math.max(0, sitemapUrlSet.size - sitemapPagesCrawled.length),
      crawled_urls_missing_from_sitemap: missingFromSitemap.length,
      lastmod: lastmodStats,
    },
    status_distribution: statusDistribution,
    indexability: {
      indexable: indexableHtml.length,
      noindex: noindex.length,
      robots_blocked: robotsBlocked.length,
      canonicalized_away: canonicalizedAway.length,
      non_html: pages.filter((p) => p.raw === null && p.error_code === null).length,
      error: failed.length,
    },
    canonical: {
      self: ok.filter((p) => p.canonical.state === 'self').length,
      other: canonicalizedAway.length,
      missing: canonicalMissing.length,
      invalid: canonicalInvalid.length,
      clusters: canonicalClusters,
    },
    duplicates: {
      titles: duplicateTitles,
      descriptions: duplicateDescriptions,
      h1: duplicateH1,
      url_variants: variantGroups,
    },
    link_graph: {
      nodes: pages.length,
      edges: input.links.length,
      internal_links_total: input.links.length,
      external_links_total: input.externalLinkTotal,
      nofollow_internal: nofollowEdges.length,
      broken_internal: brokenEdges.length,
      redirecting_internal: redirectingEdges.length,
      depth_histogram: depthHistogram,
      without_internal_inlinks: sample(withoutInlinksAll),
      most_linked: [...inlinks.entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, 10)
        .map(([url, count]) => ({ url, inlinks: count })),
      pages_observed_no_inlinks_in_measured_graph: withoutInlinksAll.length,
      pages_reached_only_via_sitemap: reachedOnlyViaSitemap,
      sitemap_inlinks: anySitemap
        ? {
            state: graphComplete ? 'confirmed_orphans' : 'observed_no_inlinks_in_measured_graph',
            sitemap_urls: sitemapCandidates.length,
            with_observed_inlinks: sitemapCandidates.length - sitemapWithoutInlinks.length,
            without_observed_inlinks: sitemapWithoutInlinks.length,
            graph_coverage: Number(graphCoverage.toFixed(3)),
            sample_without_inlinks: sitemapWithoutInlinks.slice(0, SAMPLE_SIZE),
          }
        : null,
    },
    render: input.render,
    on_page: {
      titles_missing: titleMissing.length + titleEmpty.length,
      titles_duplicated: duplicateTitleUrls.length,
      descriptions_missing: descriptionMissing.length,
      descriptions_duplicated: duplicateDescriptionUrls.length,
      h1_missing: h1Missing.length,
      h1_multiple: h1Multiple.length,
      hreflang_pages: hreflangPages,
      structured_data_pages: ok.filter((p) => (p.raw?.structured_data.block_count ?? 0) > 0).length,
    },
    hreflang,
    social,
    images,
    headings,
    external_links: externalLinks,
    redirect_loops: redirectLoops,
    host,
    tls,
    domain,
    trailing_slash: trailingSlash,
    llms_txt: llmsTxt,
  };

  return { data, findings };
}

/** Local copy of the crawler's grouping key so analyzers stay free of crawler imports. */
function variantKeyOf(normalized: string): string {
  try {
    const url = new URL(normalized);
    const path = url.pathname.replace(/\/+$/, '').toLowerCase();
    return `${url.hostname.replace(/^www\./, '')}${path === '' ? '/' : path}${url.search}`;
  } catch {
    return normalized;
  }
}

export { isFindingCode };
