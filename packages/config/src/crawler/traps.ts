/**
 * Crawl traps. A bounded crawl was protected from them by its own page budget: whatever the
 * frontier filled up with, it stopped after 40 pages. A crawl that reads the whole site has no
 * such accident to rely on, so the rules a trap breaks are written down here.
 *
 * Every rule answers one question — "is this URL another document, or the same document under
 * another address?" — and every exclusion carries the reason it fired, so a page missing from
 * the audit is a fact with a cause rather than a silent gap. A URL a sitemap declares is the
 * site's own statement that it is a document, and only the hardest rules apply to it.
 */
export const CRAWL_TRAP_POLICY_VERSION = 'crawl_traps@1';

/** Why a discovered URL was not fetched. Client-facing through `coverage.excluded[]`. */
export const CRAWL_EXCLUSION_REASONS = [
  /** Same document under another address: normalization folded it onto one already queued. */
  'duplicate_url',
  'robots_disallowed',
  'non_crawlable_extension',
  'off_site',
  'unsupported_scheme',
  /** More query parameters than a document address carries — a filter combination. */
  'faceted_navigation',
  /** One path with many query combinations: the same list under different filters. */
  'query_combination_cap',
  /** A date-shaped parameter or segment on an endlessly generated calendar. */
  'calendar_trap',
  /** Path deeper than any real document tree — usually a self-referencing relative link. */
  'path_too_deep',
  /** The same path segment repeated: `/a/b/a/b/a/b`. */
  'repeating_path_segment',
  /** A single URL pattern producing more addresses than the site can plausibly hold. */
  'pattern_url_cap',
  'max_depth',
  'safety_cap',
] as const;
export type CrawlExclusionReason = (typeof CRAWL_EXCLUSION_REASONS)[number];

export type CrawlTrapPolicy = {
  version: string;
  /**
   * Query parameters a real document address carries. Beyond this the URL is a combination of
   * filters, and a crawl that follows them reads the same list once per combination.
   */
  maxQueryParams: number;
  /**
   * Distinct query strings allowed under one path before the rest are read as filter
   * combinations of a list already crawled.
   */
  maxQueryVariantsPerPath: number;
  /** Path segments beyond which a URL is a link-resolution artefact rather than a document. */
  maxPathSegments: number;
  /** Times one segment may repeat inside a path before the path is a loop. */
  maxRepeatedSegment: number;
  /**
   * URLs of one derived URL pattern the crawl will read. Sized for a large real section
   * (a catalogue, a blog archive); a generator that exceeds it is producing addresses, not
   * documents. Sitemap URLs are exempt — the site declared those itself.
   */
  maxUrlsPerPattern: number;
  /** Query parameter names that page through a list rather than select a document. */
  paginationParams: readonly RegExp[];
  /** Query parameter names that name a calendar cell. */
  calendarParams: readonly RegExp[];
  /** Path shapes that name a calendar cell: `/2026/09/16`, `/events/2026-09`. */
  calendarPathPattern: RegExp;
  /** Pages of one paginated list the crawl will read before it stops adding more. */
  maxPaginationPages: number;
};

export const crawlTrapPolicy: CrawlTrapPolicy = {
  version: CRAWL_TRAP_POLICY_VERSION,
  maxQueryParams: 2,
  maxQueryVariantsPerPath: 40,
  maxPathSegments: 10,
  maxRepeatedSegment: 2,
  maxUrlsPerPattern: 5_000,
  paginationParams: [/^page$/i, /^p$/i, /^offset$/i, /^start$/i, /^from$/i, /^pagen(um)?$/i],
  calendarParams: [/^(year|month|day|date|week)$/i, /^(y|m|d)$/i, /^calendar/i],
  calendarPathPattern:
    /\/(?:19|20)\d{2}(?:[-/](?:0?[1-9]|1[0-2]))(?:[-/](?:0?[1-9]|[12]\d|3[01]))?\/?$/,
  maxPaginationPages: 500,
};
