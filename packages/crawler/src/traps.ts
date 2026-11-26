import { crawlTrapPolicy, type CrawlExclusionReason, type CrawlTrapPolicy } from '@scanner/config';

export type { CrawlExclusionReason };

export type CrawlExclusion = { url: string; reason: CrawlExclusionReason; detail: string | null };

export type CrawlTrapGuard = {
  /**
   * Whether this URL is another document. `null` admits it; a reason excludes it, and the
   * guard remembers the URL so the same address is not counted twice.
   */
  admit: (url: string, options: { fromSitemap: boolean }) => CrawlExclusion | null;
  exclusions: () => CrawlExclusion[];
  counts: () => Record<CrawlExclusionReason, number>;
  /** Whether this URL was refused. Lets a caller count documents rather than addresses. */
  wasExcluded: (url: string) => boolean;
};

const segmentsOf = (pathname: string): string[] =>
  pathname.split('/').filter((part) => part !== '');

/** Path with its trailing slash folded away — the key a query family hangs off. */
const pathKeyOf = (url: URL): string => {
  const path = url.pathname.replace(/\/+$/, '');
  return path === '' ? '/' : path;
};

const MAX_SAMPLES_PER_REASON = 10;

/**
 * The rules a URL has to survive before the crawl spends a request on it. Stateful on purpose:
 * "the fortieth filter combination under this path" and "the six-thousandth address of one
 * pattern" are facts about the crawl so far, not about the URL in isolation.
 *
 * `patternOf` is the planner's own pattern function, so a trap is counted against exactly the
 * grouping the rest of the crawl reasons in.
 */
export function createCrawlTrapGuard(options: {
  patternOf: (url: string) => string;
  policy?: CrawlTrapPolicy;
}): CrawlTrapGuard {
  const policy = options.policy ?? crawlTrapPolicy;
  const queryVariants = new Map<string, number>();
  const patternCounts = new Map<string, number>();
  const paginationPages = new Map<string, number>();
  const recorded: CrawlExclusion[] = [];
  const seenExcluded = new Set<string>();
  const counts = Object.fromEntries(
    (
      [
        'duplicate_url',
        'robots_disallowed',
        'non_crawlable_extension',
        'off_site',
        'unsupported_scheme',
        'faceted_navigation',
        'query_combination_cap',
        'calendar_trap',
        'path_too_deep',
        'repeating_path_segment',
        'pattern_url_cap',
        'max_depth',
        'safety_cap',
      ] as CrawlExclusionReason[]
    ).map((reason) => [reason, 0]),
  ) as Record<CrawlExclusionReason, number>;

  const exclude = (url: string, reason: CrawlExclusionReason, detail: string | null) => {
    if (seenExcluded.has(url)) return { url, reason, detail };
    seenExcluded.add(url);
    counts[reason] += 1;
    if (recorded.filter((entry) => entry.reason === reason).length < MAX_SAMPLES_PER_REASON) {
      recorded.push({ url, reason, detail });
    }
    return { url, reason, detail };
  };

  return {
    admit(url, { fromSitemap }) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return exclude(url, 'duplicate_url', 'unparseable');
      }

      const segments = segmentsOf(parsed.pathname);

      // A path no document tree reaches. Applies to sitemap URLs too: a declared address that
      // deep is a generator's output, and following it opens the loop it came from.
      if (segments.length > policy.maxPathSegments) {
        return exclude(url, 'path_too_deep', `${segments.length} segments`);
      }

      const repeats = new Map<string, number>();
      for (const segment of segments) {
        const seen = (repeats.get(segment) ?? 0) + 1;
        repeats.set(segment, seen);
        if (seen > policy.maxRepeatedSegment) {
          return exclude(url, 'repeating_path_segment', segment);
        }
      }

      // Everything below distinguishes a document from an address the site generates on
      // demand. A sitemap URL is the site's own statement that it is a document.
      if (fromSitemap) return null;

      const params = [...parsed.searchParams.keys()];
      if (params.length > policy.maxQueryParams) {
        return exclude(url, 'faceted_navigation', `${params.length} params`);
      }

      const calendarParam = params.find((key) =>
        policy.calendarParams.some((pattern) => pattern.test(key)),
      );
      if (calendarParam !== undefined) {
        return exclude(url, 'calendar_trap', calendarParam);
      }
      if (policy.calendarPathPattern.test(parsed.pathname)) {
        return exclude(url, 'calendar_trap', parsed.pathname);
      }

      const pathKey = pathKeyOf(parsed);
      const paginationParam = params.find((key) =>
        policy.paginationParams.some((pattern) => pattern.test(key)),
      );
      if (paginationParam !== undefined) {
        const pages = (paginationPages.get(pathKey) ?? 0) + 1;
        paginationPages.set(pathKey, pages);
        if (pages > policy.maxPaginationPages) {
          return exclude(url, 'query_combination_cap', `pagination:${pathKey}`);
        }
      }

      if (parsed.search !== '') {
        const variants = (queryVariants.get(pathKey) ?? 0) + 1;
        queryVariants.set(pathKey, variants);
        if (variants > policy.maxQueryVariantsPerPath) {
          return exclude(url, 'query_combination_cap', pathKey);
        }
      }

      const pattern = options.patternOf(url);
      const seen = (patternCounts.get(pattern) ?? 0) + 1;
      patternCounts.set(pattern, seen);
      if (seen > policy.maxUrlsPerPattern) {
        return exclude(url, 'pattern_url_cap', pattern);
      }

      return null;
    },
    exclusions: () => [...recorded],
    counts: () => ({ ...counts }),
    wasExcluded: (url) => seenExcluded.has(url),
  };
}
