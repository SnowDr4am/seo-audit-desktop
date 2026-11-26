/**
 * Every CP2 network probe is bounded before it is written. A quick audit must not get
 * slower because the scanner learned to look at more things (CP2 § 29).
 */
export const PROBE_BUDGET_VERSION = 'probes@1';

export type ProbeBudget = {
  /** Hard cap on requests the probe may issue. */
  maxRequests: number;
  concurrency: number;
  timeoutMs: number;
  /** Whole-probe deadline; whatever is unfinished stays `unverified`, never `broken`. */
  wallClockMs: number;
};

export type ProbeBudgets = {
  version: string;
  externalLinks: ProbeBudget;
  hostVariants: ProbeBudget;
  /** Trailing-slash twins of a few crawled pages: does the other spelling redirect or duplicate. */
  trailingSlash: ProbeBudget;
  tls: ProbeBudget;
  images: ProbeBudget;
  screenshots: ProbeBudget;
  /**
   * The IANA bootstrap file plus up to two lookups of the registrable name. The bootstrap is
   * served slowly (7–8 s is common), so the timeout is far above the other probes'.
   */
  rdap: ProbeBudget;
  /** One request for `/llms.txt` at the site's root. */
  llmsTxt: ProbeBudget;
};

export const probeBudgets: ProbeBudgets = {
  version: PROBE_BUDGET_VERSION,
  externalLinks: { maxRequests: 25, concurrency: 3, timeoutMs: 8_000, wallClockMs: 30_000 },
  hostVariants: { maxRequests: 4, concurrency: 2, timeoutMs: 8_000, wallClockMs: 20_000 },
  trailingSlash: { maxRequests: 3, concurrency: 1, timeoutMs: 8_000, wallClockMs: 20_000 },
  tls: { maxRequests: 1, concurrency: 1, timeoutMs: 8_000, wallClockMs: 12_000 },
  images: { maxRequests: 0, concurrency: 0, timeoutMs: 0, wallClockMs: 0 },
  screenshots: { maxRequests: 4, concurrency: 1, timeoutMs: 20_000, wallClockMs: 60_000 },
  rdap: { maxRequests: 3, concurrency: 1, timeoutMs: 20_000, wallClockMs: 45_000 },
  llmsTxt: { maxRequests: 1, concurrency: 1, timeoutMs: 8_000, wallClockMs: 10_000 },
};

export type ImagePolicy = {
  /** Images read per page from the DOM; beyond this only the count is reported. */
  maxPerPage: number;
  /** Byte size above which a *known* image size is called out. Unknown sizes stay unknown. */
  largeImageBytes: number;
  /** Share of a template's images that may lack `alt` before the template is called out. */
  missingAltShare: number;
  /** Above this many images on one page the count itself is worth an informational note. */
  excessivePerPage: number;
};

export const imagePolicy: ImagePolicy = {
  maxPerPage: 120,
  largeImageBytes: 500 * 1024,
  missingAltShare: 0.3,
  excessivePerPage: 80,
};
