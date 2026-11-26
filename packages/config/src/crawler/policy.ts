/**
 * Bounded crawl policy — SECURITY.md § 3 and § 5. Typed and versioned here, never in `.env`
 * (ENVIRONMENT.md § 1): these numbers change the meaning of an audit, so they belong to the
 * build and are recorded in `AuditResult.metadata.versions`.
 */
export const CRAWL_POLICY_VERSION = 'crawl@1';

export type RetryPolicy = {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Fraction of the backoff delay drawn at random, so a burst of retries desynchronises. */
  jitterRatio: number;
  retryStatuses: readonly number[];
};

export type SitemapPolicy = {
  maxDocuments: number;
  maxUrls: number;
  maxBytes: number;
  /**
   * One lastmod date on nearly every URL is a generator stamping the build time, not a record
   * of what changed. Below `lastmodUniformMinUrls` a shared date is plausible and not reported.
   */
  lastmodUniformMinUrls: number;
  lastmodUniformShare: number;
  /**
   * Share of the sitemap the crawl must have read before "no observed inbound link" is stated
   * about sitemap URLs at all. Below it the measured link graph describes too little of the site.
   */
  inlinkGraphMinCoverage: number;
};

/**
 * When a raw-vs-rendered difference is large enough to report. Both directions count: a page
 * that loses its text after hydration is as much a static-vs-runtime mismatch as one that
 * only gains it, and the small drift every SPA shows must stay silent.
 */
export type RenderDiffPolicy = {
  textGrowthFactor: number;
  textGrowthMinChars: number;
  /** Share of the raw text that must disappear, and the absolute floor under it. */
  textLossShare: number;
  textLossMinChars: number;
  linkGrowthFactor: number;
  linkGrowthMin: number;
  linkLossShare: number;
  linkLossMin: number;
  headingLossShare: number;
  headingLossMin: number;
};

export type RenderPolicy = {
  /** Raw pages below this visible-text length are render candidates (AUDIT_PIPELINE.md § 4). */
  minRawTextChars: number;
  /** Noscript text at or above this length marks a page whose runtime view may differ. */
  noscriptHeavyChars: number;
  /** A URL pattern with at least this many crawled pages gets one render of its own. */
  minPatternPages: number;
  diff: RenderDiffPolicy;
  timeoutMs: number;
  /** Rendered DOM is read after the network has been idle for this long. */
  settleMs: number;
  maxSubresources: number;
};

export type CrawlPolicy = {
  version: string;
  concurrency: number;
  /** Politeness gap between two requests to the same host, on top of `Crawl-delay`. */
  perHostDelayMs: number;
  maxCrawlDelayMs: number;
  retry: RetryPolicy;
  sitemap: SitemapPolicy;
  render: RenderPolicy;
};

export const crawlPolicy: CrawlPolicy = {
  version: CRAWL_POLICY_VERSION,
  concurrency: 4,
  perHostDelayMs: 120,
  maxCrawlDelayMs: 2_000,
  retry: {
    maxAttempts: 3,
    baseDelayMs: 400,
    maxDelayMs: 4_000,
    jitterRatio: 0.3,
    retryStatuses: [429, 500, 502, 503, 504],
  },
  sitemap: {
    // Sized for a crawl that reads the whole site: the sitemap is the site's own list of its
    // documents, and truncating it at 2 000 URLs made "discovered" a sample of the declaration
    // before the crawl had spent a single request. The byte ceiling still bounds the read.
    maxDocuments: 100,
    maxUrls: 50_000,
    maxBytes: 64 * 1024 * 1024,
    lastmodUniformMinUrls: 20,
    lastmodUniformShare: 0.9,
    inlinkGraphMinCoverage: 0.8,
  },
  render: {
    minRawTextChars: 200,
    noscriptHeavyChars: 200,
    minPatternPages: 3,
    diff: {
      textGrowthFactor: 2,
      textGrowthMinChars: 200,
      textLossShare: 0.25,
      textLossMinChars: 300,
      linkGrowthFactor: 1.5,
      linkGrowthMin: 5,
      linkLossShare: 0.3,
      linkLossMin: 5,
      headingLossShare: 0.5,
      headingLossMin: 3,
    },
    timeoutMs: 20_000,
    settleMs: 1_200,
    maxSubresources: 120,
  },
};

/**
 * Extensions a SEO crawl has nothing to learn from. Skipping them keeps the page budget
 * spent on documents rather than on assets.
 */
export const NON_CRAWLABLE_EXTENSIONS = new Set([
  '7z',
  'aac',
  'avi',
  'avif',
  'bmp',
  'bz2',
  'css',
  'csv',
  'dmg',
  'doc',
  'docx',
  'eot',
  'exe',
  'flv',
  'gif',
  'gz',
  'ico',
  'jpeg',
  'jpg',
  'js',
  'json',
  'm4a',
  'm4v',
  'mkv',
  'mov',
  'mp3',
  'mp4',
  'mpeg',
  'mpg',
  'msi',
  'odp',
  'ods',
  'odt',
  'ogg',
  'ogv',
  'otf',
  'pdf',
  'pkg',
  'png',
  'ppt',
  'pptx',
  'ps',
  'rar',
  'rss',
  'rtf',
  'svg',
  'swf',
  'tar',
  'tgz',
  'tif',
  'tiff',
  'ttf',
  'txt',
  'wasm',
  'wav',
  'webm',
  'webp',
  'wmv',
  'woff',
  'woff2',
  'xls',
  'xlsx',
  'xml',
  'zip',
]);

/** Query parameters that only ever identify a campaign or a session, never a document. */
export const TRACKING_QUERY_PARAMS = [
  /^utm_/i,
  /^ya?click(id)?$/i,
  /^gclid$/i,
  /^gclsrc$/i,
  /^dclid$/i,
  /^fbclid$/i,
  /^msclkid$/i,
  /^ttclid$/i,
  /^igshid$/i,
  /^mc_[ce]id$/i,
  /^_openstat$/i,
  /^from$/i,
  /^ref$/i,
  /^referrer$/i,
  /^sessionid$/i,
  /^phpsessid$/i,
];
