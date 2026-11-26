import {
  extractFromHtml,
  computeIndexability,
  planKeyPageLane,
  selectKeyPages,
  type HtmlExtraction,
} from '@scanner/analyzers';
import {
  classifyLink,
  crawlSite,
  createCrawlPlanner,
  createCrawlTrapGuard,
  normalizeUrl,
  type CrawlFetch,
  type CrawlLimit,
  type CrawlPlannerStats,
  type CrawlTask,
  type CrawlTrapGuard,
  type FetchPageOptions,
} from '@scanner/crawler';
import { keyPagePolicy, type AuditProfile } from '@scanner/config';
import type {
  CanonicalState,
  CrawlKeyPages,
  Evidence,
  ImageSummary,
  PageRecord,
  PageSnapshotSummary,
} from '@scanner/report-schema';
import type { RedirectFailure } from '@scanner/analyzers';
import { AppError, nowIso, ulid } from '@scanner/shared';
import type { InternalLinkEdge } from '@scanner/analyzers';
import type { Stage, StageContext } from '../stage.js';
import type { DiscoveryOutput } from './discovery.js';

export type CrawlRawOutput = {
  pages: PageRecord[];
  extractions: Map<string, HtmlExtraction>;
  links: InternalLinkEdge[];
  externalLinkTotal: number;
  evidence: Evidence[];
  evidenceByUrl: Map<string, string[]>;
  limitedBy: CrawlLimit;
  startedAt: string;
  finishedAt: string;
  retries: number;
  urlsDiscovered: number;
  urlsNotVisited: number;
  /** Chains that never resolved, kept so a loop can be told from a hop-limit stop. */
  redirectFailures: RedirectFailure[];
  /** URLs the trap rules refused, by rule. Empty is "nothing was refused", never "not recorded". */
  excluded: { reason: string; count: number; sample_urls: string[] }[];
  /** True only when the runaway guard stopped a crawl that would not have ended on its own. */
  safetyCapTriggered: boolean;
  /** The guard's own number, so the report can state what the cap was. */
  safetyCap: number;
  /** `null` in the working profile: the crawl had no sampling budget to be limited by. */
  pageBudget: number | null;
  /** Unique off-site link targets and where they were seen — input to the CP2 probe. */
  externalLinks: { url: string; from: string }[];
  /** Whether the entry URL produced something worth auditing at all. */
  seedPageState: 'ok' | 'http_error' | 'not_html' | 'unreachable';
  /** How the page budget was spent across URL patterns (R3). */
  plan: CrawlPlannerStats;
  keyPages: CrawlKeyPages;
};

/** Share of the page budget kept for URLs a sitemap declares but no internal link reaches. */
const SITEMAP_BUDGET_SHARE = 0.25;

/** Image facts as the markup states them; CP2 downloads no image bytes (CP2 § 9). */
const imageSummaryFrom = (
  extraction: HtmlExtraction,
  baseUrl: string,
  host: string,
): ImageSummary => {
  const samples = extraction.images.map((image) => {
    const classified = image.src === '' ? null : classifyLink(image.src, baseUrl, host);
    const external = classified !== null && classified.kind === 'external';
    return {
      src: image.src,
      alt: image.alt,
      alt_empty: image.altEmpty,
      has_width: image.hasWidth,
      has_height: image.hasHeight,
      loading: image.loading,
      srcset: image.srcset,
      external,
      data_uri: image.dataUri,
    };
  });

  return {
    total: samples.length,
    alt_missing: samples.filter((image) => image.alt === null).length,
    alt_empty: samples.filter((image) => image.alt_empty).length,
    without_dimensions: samples.filter((image) => !image.has_width || !image.has_height).length,
    lazy: samples.filter((image) => image.loading === 'lazy').length,
    external: samples.filter((image) => image.external).length,
    data_uri: samples.filter((image) => image.data_uri).length,
    samples: samples.slice(0, 20),
    truncated: extraction.imagesTruncated,
  };
};

const snapshotFrom = (
  fetchedAt: string,
  status: number,
  contentType: string | null,
  bytes: number,
  truncated: boolean,
  extraction: HtmlExtraction,
  internalLinks: number,
  externalLinks: number,
  images: ImageSummary,
): PageSnapshotSummary => ({
  fetched_at: fetchedAt,
  http_status: status,
  content_type: contentType,
  bytes,
  title: extraction.title,
  h1: extraction.h1,
  h1_count: extraction.h1Count,
  text_chars: extraction.textChars,
  truncated,
  title_length: extraction.titleLength,
  meta_description: extraction.metaDescription,
  description_length: extraction.descriptionLength,
  meta_robots: extraction.metaRobots,
  robots_directives: extraction.robotsDirectives,
  canonical: extraction.canonical,
  lang: extraction.lang,
  h1s: extraction.h1s,
  heading_counts: extraction.headingCounts,
  hreflang: extraction.hreflang,
  word_count: extraction.wordCount,
  internal_link_count: internalLinks,
  external_link_count: externalLinks,
  nofollow_link_count: extraction.links.filter((link) => link.nofollow).length,
  structured_data: {
    block_count: extraction.structuredData.blockCount,
    types: extraction.structuredData.types,
    malformed_count: extraction.structuredData.malformedCount,
    malformed_samples: extraction.structuredData.malformedSamples,
  },
  social: {
    og_title: extraction.social.ogTitle,
    og_description: extraction.social.ogDescription,
    og_image: extraction.social.ogImage,
    og_type: extraction.social.ogType,
    og_url: extraction.social.ogUrl,
    twitter_card: extraction.social.twitterCard,
    twitter_title: extraction.social.twitterTitle,
    twitter_description: extraction.social.twitterDescription,
    twitter_image: extraction.social.twitterImage,
  },
  spa_markers: extraction.spaMarkers,
  script_count: extraction.scriptCount,
  noscript_chars: extraction.noscriptChars,
  headings: extraction.headings,
  images,
});

function resolveCanonical(
  raw: string | null,
  finalUrl: string,
  normalizedUrl: string,
): { raw: string | null; resolved: string | null; state: CanonicalState } {
  if (raw === null || raw.trim() === '') return { raw, resolved: null, state: 'missing' };
  const resolved = normalizeUrl(raw, finalUrl);
  if (resolved === null) return { raw, resolved: null, state: 'invalid' };
  return { raw, resolved, state: resolved === normalizedUrl ? 'self' : 'other' };
}

/**
 * CP1 CRAWL_RAW: a bounded same-site crawl (CP1 § 2) run in two passes. The first follows
 * internal links, the second spends the reserved remainder on sitemap URLs the first pass
 * never reached, so "declared but not linked" can be reported without claiming the page is
 * an orphan.
 *
 * Within each pass the order is the planner's, not the queue's (R3): the budget buys a
 * representative of every URL pattern before it buys a second page of any, which is what
 * keeps a site's widest branch from being the only thing the audit ever reads. Both passes
 * share one planner, because the quota belongs to the audit's page budget rather than to
 * whichever pass happens to spend it.
 */
export function createCrawlRawStage(
  profile: AuditProfile,
  fetchOptions: FetchPageOptions = {},
  options: { preferredLanguage?: string | null } = {},
): Stage<DiscoveryOutput, CrawlRawOutput> {
  return {
    id: 'CRAWL_RAW',
    required: true,
    labelCode: 'stage.crawl_raw',
    async run(ctx: StageContext, input: DiscoveryOutput) {
      const startedAt = nowIso();
      const extractions = new Map<string, HtmlExtraction>();
      const links: InternalLinkEdge[] = [];
      const fetches: CrawlFetch[] = [];
      const evidence: Evidence[] = [];
      const evidenceByUrl = new Map<string, string[]>();
      let externalLinkTotal = 0;
      let retries = 0;
      const externalLinkTargets: { url: string; from: string }[] = [];

      const deadline = Date.now() + profile.crawlWallClockMs;

      const handleFetch = (fetch: CrawlFetch, follow: boolean): { links: string[] } => {
        const response = fetch.response;
        if (response === null || !response.isHtml) return { links: [] };

        const extraction = extractFromHtml(response.body);
        extractions.set(fetch.url, extraction);

        const discovered: string[] = [];
        for (const link of extraction.links) {
          const classified = classifyLink(link.href, response.finalUrl, input.host);
          if (classified.kind === 'external') {
            externalLinkTotal += 1;
            externalLinkTargets.push({ url: classified.url, from: fetch.url });
            continue;
          }
          if (classified.kind !== 'crawlable') continue;
          links.push({
            from: fetch.url,
            to: classified.url,
            nofollow: link.nofollow,
            anchor: link.anchor,
          });
          if (!link.nofollow) discovered.push(classified.url);
        }

        return { links: follow ? discovered : [] };
      };

      const onRetry = (info: {
        url: string;
        attempt: number;
        delayMs: number;
        reasonCode: string;
      }): void => {
        retries += 1;
        ctx.logger.warn('retrying request', {
          url_path: safePath(info.url),
          attempt: info.attempt,
          delay_ms: info.delayMs,
          reason: info.reasonCode,
        });
      };

      // One planner for both passes: the pattern quota is a property of the audit's page
      // budget, not of the pass that happens to spend it. Sitemap URLs are fed in before the
      // first fetch, so the pattern universe is known from the start instead of being
      // discovered one link at a time.
      const sitemapUrls = input.sitemaps.urls.map((entry) => entry.loc);
      const keyCandidates = selectKeyPages(sitemapUrls, input.normalizedUrl);
      /**
       * With no page budget there is nothing to ration: the lane, the sitemap reserve and the
       * pattern cap all exist to divide a sample fairly, and a crawl that reads every URL
       * divides nothing. The lane still runs first — it decides what is read *early*, which is
       * what matters when the clock, not the budget, is the thing that can run out.
       */
      const fullCrawl = profile.maxPages === null;
      const pageBudget = profile.maxPages ?? profile.safetyMaxPages;
      const laneBudget = fullCrawl
        ? keyCandidates.length
        : Math.floor(pageBudget * keyPagePolicy.crawlLaneShare);
      const lane = planKeyPageLane(keyCandidates, {
        budget: laneBudget,
        preferredLanguage: options.preferredLanguage ?? null,
      });
      const planner = createCrawlPlanner({
        ...(fullCrawl ? {} : { budget: pageBudget }),
        priorityUrls: lane.map((candidate) => candidate.url),
      });
      planner.observe(sitemapUrls);
      const trapGuard = createCrawlTrapGuard({ patternOf: (url) => planner.patternOf(url) });
      // The lane already reads the sitemap pages a conclusion depends on, so the reserve for
      // "declared but not linked" URLs shrinks by what the lane takes instead of stacking on it.
      const sitemapReserve = Math.max(
        0,
        Math.ceil(pageBudget * SITEMAP_BUDGET_SHARE) - lane.length,
      );
      const linkBudget =
        fullCrawl || sitemapUrls.length === 0
          ? pageBudget
          : Math.max(1, pageBudget - sitemapReserve);

      const laneUrls = new Set(lane.map((candidate) => candidate.url));
      const seeds: CrawlTask[] = [
        { url: input.normalizedUrl, depth: 0, via: 'seed', from: null },
        ...lane.map((candidate): CrawlTask => ({
          url: candidate.url,
          depth: null,
          via: 'sitemap',
          from: null,
        })),
        /**
         * A full crawl has one frontier. The second pass below exists to spend a *leftover*
         * budget on declared-but-unlinked URLs without letting them open a link frontier of
         * their own; with no budget to divide there is nothing to protect, and a single pass
         * is what makes a page reachable only from a sitemap page part of the link graph.
         */
        ...(fullCrawl
          ? sitemapUrls
              .filter((url) => !laneUrls.has(url) && url !== input.normalizedUrl)
              .map((url): CrawlTask => ({ url, depth: null, via: 'sitemap', from: null }))
          : []),
      ];

      const linkPass = await crawlSite({
        seeds,
        siteHost: input.host,
        maxPages: linkBudget,
        maxDepth: profile.maxDepth,
        wallClockMs: Math.max(1_000, deadline - Date.now()),
        robots: input.robots,
        userAgentToken: 'seoauditbot',
        fetchOptions,
        planner,
        trapGuard,
        budgetIsSafetyCap: fullCrawl,
        onFetched: (fetch) => handleFetch(fetch, true),
        onProgress: (state) =>
          ctx.reportProgress({
            current: state.fetched,
            total: Math.max(state.fetched + state.queued, 1),
            labelCode: 'stage.crawl_raw.fetching',
          }),
        onRetry,
      });
      fetches.push(...linkPass.fetches);

      const crawled = new Set(linkPass.fetches.map((fetch) => fetch.url));
      const remainingBudget = Math.max(0, pageBudget - linkPass.fetches.length);
      const sitemapOnly = sitemapUrls.filter((url) => !crawled.has(url));

      let sitemapPass: Awaited<ReturnType<typeof crawlSite>> | null = null;
      if (!fullCrawl && remainingBudget > 0 && sitemapOnly.length > 0 && Date.now() < deadline) {
        ctx.reportProgress({
          current: fetches.length,
          total: fetches.length + Math.min(remainingBudget, sitemapOnly.length),
          labelCode: 'stage.crawl_raw.sitemap_urls',
        });
        sitemapPass = await crawlSite({
          seeds: sitemapOnly.map((url) => ({ url, depth: null, via: 'sitemap', from: null })),
          siteHost: input.host,
          maxPages: remainingBudget,
          maxDepth: profile.maxDepth,
          wallClockMs: Math.max(1_000, deadline - Date.now()),
          robots: input.robots,
          userAgentToken: 'seoauditbot',
          fetchOptions,
          planner,
          trapGuard,
          budgetIsSafetyCap: fullCrawl,
          // Verification only: these URLs must not open a second, unbounded link frontier.
          onFetched: (fetch) => handleFetch(fetch, false),
          onRetry,
        });
        fetches.push(...sitemapPass.fetches);
      }

      if (fetches.length === 0) {
        return {
          status: 'failed',
          errors: [new AppError('NETWORK_ERROR', 'Crawl produced no responses').toJSON()],
        };
      }

      const sitemapSet = new Set(sitemapUrls);
      /**
       * Documents, not addresses. Everything the trap rules refused is an address the site
       * generates — a filter combination, a calendar cell, a loop — and counting it as a page
       * the audit failed to read would make «проверено 570 из 800» out of a crawl that read
       * every document there was. What was refused is reported on its own, by rule.
       */
      const discovered = new Set(
        [
          ...links.map((edge) => edge.to),
          ...sitemapUrls,
          input.normalizedUrl,
          ...fetches.map((fetch) => fetch.url),
        ].filter((url) => !trapGuard.wasExcluded(url)),
      );
      const pages: PageRecord[] = fetches.map((fetch) => {
        const response = fetch.response;
        const extraction = extractions.get(fetch.url) ?? null;
        const normalizedUrl = fetch.url;
        const discoveredVia = [...fetch.discoveredVia];
        if (sitemapSet.has(normalizedUrl) && !discoveredVia.includes('sitemap')) {
          discoveredVia.push('sitemap');
        }

        const internalLinks = links.filter((edge) => edge.from === normalizedUrl).length;
        const externalLinks =
          extraction === null
            ? 0
            : extraction.links.filter(
                (link) =>
                  classifyLink(link.href, response?.finalUrl ?? normalizedUrl, input.host).kind ===
                  'external',
              ).length;

        const canonical =
          extraction === null
            ? { raw: null, resolved: null, state: 'missing' as CanonicalState }
            : resolveCanonical(
                extraction.canonical,
                response?.finalUrl ?? normalizedUrl,
                normalizedUrl,
              );

        const xRobotsTag = response?.headers['x-robots-tag'] ?? null;
        const status = response?.status ?? 0;

        const indexable = computeIndexability({
          httpStatus: status,
          isHtml: response?.isHtml ?? false,
          robotsState: fetch.robots.state,
          metaDirectives: extraction?.robotsDirectives ?? [],
          xRobotsTag,
          canonicalState: canonical.state,
        });

        const raw =
          response === null || extraction === null
            ? null
            : snapshotFrom(
                fetch.fetchedAt,
                status,
                response.contentType,
                response.bytesDecoded,
                response.truncated,
                extraction,
                internalLinks,
                externalLinks,
                imageSummaryFrom(extraction, response.finalUrl, input.host),
              );

        return {
          url: fetch.url,
          final_url: fetch.finalUrl,
          normalized_url: normalizedUrl,
          http_status: status,
          redirect_chain: response?.redirectChain ?? [],
          depth: fetch.depth,
          discovered_via: discoveredVia,
          discovered_from: fetch.discoveredFrom,
          template_id: null,
          // CLASSIFY replaces this with a deterministic classification; until it runs the
          // honest answer is that the type is unknown (CP2 § 3).
          page_type: 'unknown',
          page_type_confidence: 0,
          page_type_reasons: [],
          screenshot_ref: null,
          raw,
          rendered: null,
          indexable,
          robots: {
            state: fetch.robots.state,
            rule: fetch.robots.rule,
            matched_user_agent: fetch.robots.matchedUserAgent,
          },
          x_robots_tag: xRobotsTag,
          canonical: { ...canonical, target_status: null },
          inlink_count: 0,
          outlink_count: internalLinks,
          render: {
            state: 'not_selected',
            reason_code: null,
            diff_codes: [],
            error_code: null,
            duration_ms: null,
          },
          attempts: fetch.attempts,
          duration_ms: fetch.durationMs,
          error_code: fetch.errorCode,
          selection_reason: fetch.selectionReason,
        } satisfies PageRecord;
      });

      const statusByUrl = new Map(pages.map((page) => [page.normalized_url, page.http_status]));
      const inlinks = new Map<string, number>();
      for (const edge of links) inlinks.set(edge.to, (inlinks.get(edge.to) ?? 0) + 1);

      // Click depth is the shortest path from the entry page through the links actually read.
      // Lane pages are fetched in parallel with the entry page, before its links are known, so
      // the depth recorded at fetch time would call a page one click from home unreachable.
      const clickDepth = clickDepthsOf(input.normalizedUrl, links);

      for (const page of pages) {
        page.depth = clickDepth.get(page.normalized_url) ?? null;
        page.inlink_count = inlinks.get(page.normalized_url) ?? 0;
        if (page.canonical.resolved !== null) {
          page.canonical.target_status = statusByUrl.get(page.canonical.resolved) ?? null;
        }
      }

      for (const fetch of fetches) {
        const page = pages.find((candidate) => candidate.normalized_url === fetch.url)!;
        const httpId = ulid();
        const ids = [httpId];
        evidence.push({
          id: httpId,
          type: 'http_observation',
          source: 'raw',
          url: page.final_url,
          observed_at: page.raw?.fetched_at ?? fetch.fetchedAt,
          value: {
            requested_url: page.url,
            final_url: page.final_url,
            status: page.http_status,
            redirect_chain: page.redirect_chain,
            content_type: page.raw?.content_type ?? null,
            bytes: page.raw?.bytes ?? 0,
            duration_ms: page.duration_ms,
            attempts: page.attempts,
            robots_state: page.robots.state,
            robots_rule: page.robots.rule,
            x_robots_tag: page.x_robots_tag,
            error_code: page.error_code,
          },
        });

        if (page.raw !== null) {
          const fieldsId = ulid();
          ids.push(fieldsId);
          evidence.push({
            id: fieldsId,
            type: 'extracted_field',
            source: 'raw',
            url: page.final_url,
            observed_at: page.raw.fetched_at,
            value: {
              title: page.raw.title,
              title_length: page.raw.title_length,
              meta_description: page.raw.meta_description,
              meta_robots: page.raw.meta_robots,
              canonical: page.canonical.raw,
              canonical_resolved: page.canonical.resolved,
              h1: page.raw.h1,
              h1_count: page.raw.h1_count,
              heading_counts: page.raw.heading_counts,
              lang: page.raw.lang,
              hreflang: page.raw.hreflang,
              text_chars: page.raw.text_chars,
              word_count: page.raw.word_count,
              internal_links: page.raw.internal_link_count,
              external_links: page.raw.external_link_count,
              structured_data: page.raw.structured_data,
              spa_markers: page.raw.spa_markers,
            },
          });
        }

        evidenceByUrl.set(page.normalized_url, ids);
      }

      const limitedBy: CrawlLimit =
        linkPass.limitedBy !== 'not_limited'
          ? linkPass.limitedBy
          : (sitemapPass?.limitedBy ?? 'not_limited');

      ctx.reportProgress({
        current: pages.length,
        total: pages.length,
        labelCode: 'stage.crawl_raw.done',
      });

      return {
        status: 'completed',
        data: {
          pages,
          extractions,
          links,
          externalLinkTotal,
          evidence,
          evidenceByUrl,
          limitedBy,
          startedAt,
          finishedAt: nowIso(),
          retries: retries + linkPass.retries + (sitemapPass?.retries ?? 0),
          urlsDiscovered: discovered.size,
          // Derived from the two sets rather than summed from each pass: the sitemap
          // remainder appears in both a pass's deferred list and its unfetched seeds,
          // and adding them up reported more unvisited URLs than were ever discovered.
          urlsNotVisited: Math.max(0, discovered.size - pages.length),
          redirectFailures: fetches
            .filter(
              (fetch) =>
                fetch.errorCode === 'REDIRECT_LOOP' ||
                fetch.errorCode === 'REDIRECT_LIMIT_EXCEEDED',
            )
            .map((fetch) => ({
              url: fetch.url,
              errorCode: fetch.errorCode!,
              chain: Array.isArray(fetch.errorDetails?.['chain'])
                ? (fetch.errorDetails['chain'] as string[])
                : [],
            })),
          excluded: exclusionSummaryOf(trapGuard),
          safetyCapTriggered: limitedBy === 'safety_cap',
          safetyCap: profile.safetyMaxPages,
          pageBudget: profile.maxPages,
          externalLinks: externalLinkTargets,
          seedPageState: seedState(pages, input.normalizedUrl),
          plan: planner.stats(),
          keyPages: keyPagesSummaryOf(keyCandidates, laneBudget, pages),
        },
      };
    },
  };
}

/**
 * What the crawl refused, by rule and with examples. A rule that fired zero times is left out
 * rather than printed as "0 excluded": the list is what happened, not a catalogue of rules.
 */
function exclusionSummaryOf(
  guard: CrawlTrapGuard,
): { reason: string; count: number; sample_urls: string[] }[] {
  const samples = guard.exclusions();
  return Object.entries(guard.counts())
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([reason, count]) => ({
      reason,
      count,
      sample_urls: samples
        .filter((entry) => entry.reason === reason)
        .slice(0, 5)
        .map((entry) => entry.url),
    }));
}

function clickDepthsOf(seedUrl: string, links: InternalLinkEdge[]): Map<string, number> {
  const outgoing = new Map<string, string[]>();
  for (const edge of links) {
    if (edge.nofollow) continue;
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
  }
  const depths = new Map<string, number>([[seedUrl, 0]]);
  const queue = [seedUrl];
  for (let head = 0; head < queue.length; head += 1) {
    const url = queue[head]!;
    const next = depths.get(url)! + 1;
    for (const target of outgoing.get(url) ?? []) {
      if (depths.has(target)) continue;
      depths.set(target, next);
      queue.push(target);
    }
  }
  return depths;
}

function keyPagesSummaryOf(
  candidates: { url: string; kind: string }[],
  laneBudget: number,
  pages: PageRecord[],
): CrawlKeyPages {
  const read = new Set(
    pages
      .filter(
        (page) => page.error_code === null && page.http_status >= 200 && page.http_status < 400,
      )
      .map((page) => page.normalized_url),
  );
  const kinds = [...new Set(candidates.map((candidate) => candidate.kind))];
  const crawled = candidates.filter((candidate) => read.has(candidate.url));
  const landings = candidates.filter((candidate) => candidate.kind === 'seo_landing');
  return {
    version: keyPagePolicy.version,
    lane_budget: laneBudget,
    known: candidates.length,
    crawled: crawled.length,
    seo_landings_known: landings.length,
    seo_landings_crawled: landings.filter((candidate) => read.has(candidate.url)).length,
    by_kind: kinds.map((kind) => ({
      kind,
      known: candidates.filter((candidate) => candidate.kind === kind).length,
      crawled: crawled.filter((candidate) => candidate.kind === kind).length,
    })),
    not_crawled_sample: candidates
      .filter((candidate) => !read.has(candidate.url))
      .map((candidate) => candidate.url)
      .slice(0, 10),
  };
}

function seedState(pages: PageRecord[], seedUrl: string): CrawlRawOutput['seedPageState'] {
  const page = pages.find((candidate) => candidate.normalized_url === seedUrl);
  if (page === undefined || page.error_code !== null) return 'unreachable';
  if (page.http_status >= 400 || page.http_status < 200) return 'http_error';
  return page.raw === null ? 'not_html' : 'ok';
}

/** Logs carry the path only: SECURITY.md § 6 keeps full target URLs out of log files. */
const safePath = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return '/';
  }
};
