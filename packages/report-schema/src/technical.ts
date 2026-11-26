import { z } from 'zod';
import { crawlLimit, robotsState } from './page.js';

export const crawlLimitsRecord = z.object({
  policy_version: z.string(),
  /**
   * `null` in the working profile: the crawl has no sampling budget, so there is no number to
   * print. A zero here would read as "the audit was allowed no pages at all".
   */
  max_pages: z.number().int().positive().nullable(),
  /**
   * The runaway guard. Reached only by a crawl the trap rules could not bring to an end. 0 is an
   * audit written before the guard was recorded: it had one, the file just does not say which.
   */
  safety_max_pages: z.number().int().nonnegative().default(0),
  max_depth: z.number().int().nonnegative(),
  max_render_pages: z.number().int().nonnegative(),
  concurrency: z.number().int().positive(),
  request_timeout_ms: z.number().int().positive(),
  max_response_bytes: z.number().int().positive(),
  max_redirects: z.number().int().nonnegative(),
  /** Ceiling of the site crawl alone; every other stage holds its own (`stage_budgets`). */
  wall_clock_ms: z.number().int().positive(),
  per_host_delay_ms: z.number().int().nonnegative(),
  retry_max_attempts: z.number().int().positive(),
});

export const crawlReport = z.object({
  seed_url: z.string(),
  host: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  duration_ms: z.number().int().nonnegative(),
  pages_requested: z.number().int().nonnegative(),
  pages_fetched: z.number().int().nonnegative(),
  pages_failed: z.number().int().nonnegative(),
  pages_blocked_by_robots: z.number().int().nonnegative(),
  urls_discovered: z.number().int().nonnegative(),
  urls_not_visited: z.number().int().nonnegative(),
  max_depth_reached: z.number().int().nonnegative(),
  retries: z.number().int().nonnegative(),
  limited_by: crawlLimit,
  limits: crawlLimitsRecord,
});

export const robotsReport = z.object({
  url: z.string(),
  status: z.number().int().nullable(),
  available: z.boolean(),
  fetched_at: z.string().nullable(),
  user_agent_token: z.string(),
  matched_user_agent: z.string().nullable(),
  crawl_delay_ms: z.number().int().nullable(),
  group_count: z.number().int().nonnegative(),
  rule_count: z.number().int().nonnegative(),
  sitemap_declarations: z.array(z.string()),
  parse_notes: z.array(z.string()),
  error_code: z.string().nullable(),
  states: z.record(robotsState, z.number().int().nonnegative()),
  /**
   * Disallowed URLs whose block cannot cost search traffic (/login, /admin, `?ref=` variants),
   * with the reason. Kept as data rather than a finding: a correct robots.txt has nothing to fix.
   */
  intentional_blocks: z
    .array(z.object({ url: z.string(), rule: z.string().nullable(), reason: z.string() }))
    .optional(),
});

export const sitemapDocumentRecord = z.object({
  url: z.string(),
  status: z.number().int().nullable(),
  kind: z.enum(['urlset', 'sitemapindex', 'unknown']),
  discovered_via: z.enum(['robots', 'convention', 'index']),
  available: z.boolean(),
  fetched_at: z.string().nullable(),
  url_count: z.number().int().nonnegative(),
  child_count: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  gzip: z.boolean(),
  parse_notes: z.array(z.string()),
  error_code: z.string().nullable(),
});

/**
 * What the sitemap's `<lastmod>` values say as a whole, by calendar date. `null` on audits that
 * never read them — not a sitemap without dates.
 */
export const sitemapLastmodStats = z.object({
  urls_total: z.number().int().nonnegative(),
  urls_with_lastmod: z.number().int().nonnegative(),
  distinct_dates: z.number().int().nonnegative(),
  most_common_date: z.string().nullable(),
  /** Share of the URLs that carry a lastmod, not of all URLs. */
  most_common_share: z.number().min(0).max(1).nullable(),
});
export type SitemapLastmodStats = z.infer<typeof sitemapLastmodStats>;

export const sitemapReport = z.object({
  documents: z.array(sitemapDocumentRecord),
  total_urls: z.number().int().nonnegative(),
  limited: z.boolean(),
  urls_crawled: z.number().int().nonnegative(),
  urls_not_crawled: z.number().int().nonnegative(),
  crawled_urls_missing_from_sitemap: z.number().int().nonnegative(),
  lastmod: sitemapLastmodStats.nullable().default(null),
});

export const duplicateGroup = z.object({
  value: z.string(),
  count: z.number().int().nonnegative(),
  urls: z.array(z.string()),
});

export const duplicatesReport = z.object({
  titles: z.array(duplicateGroup),
  descriptions: z.array(duplicateGroup),
  h1: z.array(duplicateGroup),
  url_variants: z.array(duplicateGroup),
});

export const linkGraphReport = z.object({
  nodes: z.number().int().nonnegative(),
  edges: z.number().int().nonnegative(),
  internal_links_total: z.number().int().nonnegative(),
  external_links_total: z.number().int().nonnegative(),
  nofollow_internal: z.number().int().nonnegative(),
  broken_internal: z.number().int().nonnegative(),
  redirecting_internal: z.number().int().nonnegative(),
  depth_histogram: z.record(z.number().int().nonnegative()),
  /**
   * A SAMPLE (at most 10) of crawled URLs, entry URL excluded, that no link of the measured
   * graph pointed at. Never print its length as a count — that is
   * `pages_observed_no_inlinks_in_measured_graph`.
   */
  without_internal_inlinks: z.array(z.string()),
  most_linked: z.array(z.object({ url: z.string(), inlinks: z.number().int().nonnegative() })),
  /**
   * Crawled pages, entry URL excluded, that received no link from any crawled page. The same
   * definition as `site_intelligence.architecture.pages_without_inlinks`. `null` on older
   * audits, which only stored the capped sample above.
   */
  pages_observed_no_inlinks_in_measured_graph: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .default(null),
  /**
   * Crawled pages the link walk never reached (depth unknown) and that were fetched because a
   * sitemap listed them. They may still have inbound links from pages the crawl never opened;
   * this is a statement about reachability inside the crawl, not about inbound links.
   */
  pages_reached_only_via_sitemap: z.number().int().nonnegative().nullable().default(null),
  sitemap_inlinks: z
    .object({
      /**
       * `confirmed_orphans` only when the crawl was not limited and read every sitemap URL, so
       * the measured graph is the whole site. Otherwise `observed_no_inlinks_in_measured_graph`:
       * a URL with no inbound link among the pages we read may have one elsewhere.
       */
      state: z.enum(['confirmed_orphans', 'observed_no_inlinks_in_measured_graph']),
      sitemap_urls: z.number().int().nonnegative(),
      with_observed_inlinks: z.number().int().nonnegative(),
      without_observed_inlinks: z.number().int().nonnegative(),
      /** Share of the sitemap URLs the crawl fetched — how much the graph can speak for. */
      graph_coverage: z.number().min(0).max(1),
      sample_without_inlinks: z.array(z.string()),
    })
    .nullable()
    .default(null),
});

export const renderComparison = z.object({
  url: z.string(),
  reason_code: z.string(),
  status: z.enum(['rendered', 'failed']),
  error_code: z.string().nullable(),
  duration_ms: z.number().int().nonnegative().nullable(),
  raw: z.object({
    text_chars: z.number().int().nonnegative(),
    title: z.string().nullable(),
    h1: z.string().nullable(),
    canonical: z.string().nullable(),
    internal_links: z.number().int().nonnegative(),
    structured_data_types: z.array(z.string()),
    meta_robots: z.string().nullable(),
    /** H1–H6 count; `null` on audits recorded before headings were compared. */
    heading_count: z.number().int().nonnegative().nullable().default(null),
  }),
  rendered: z
    .object({
      text_chars: z.number().int().nonnegative(),
      title: z.string().nullable(),
      h1: z.string().nullable(),
      canonical: z.string().nullable(),
      internal_links: z.number().int().nonnegative(),
      structured_data_types: z.array(z.string()),
      meta_robots: z.string().nullable(),
      heading_count: z.number().int().nonnegative().nullable().default(null),
    })
    .nullable(),
  diff_codes: z.array(z.string()),
});

export const renderReport = z.object({
  available: z.boolean(),
  budget: z.number().int().nonnegative(),
  selected: z.number().int().nonnegative(),
  rendered: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  error_code: z.string().nullable(),
  comparisons: z.array(renderComparison),
});

export const indexabilityReport = z.object({
  indexable: z.number().int().nonnegative(),
  noindex: z.number().int().nonnegative(),
  robots_blocked: z.number().int().nonnegative(),
  canonicalized_away: z.number().int().nonnegative(),
  non_html: z.number().int().nonnegative(),
  error: z.number().int().nonnegative(),
});

export const canonicalReport = z.object({
  self: z.number().int().nonnegative(),
  other: z.number().int().nonnegative(),
  missing: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
  clusters: z.array(z.object({ canonical: z.string(), urls: z.array(z.string()) })),
});

// ── CP2 sub-reports ──────────────────────────────────────────────────────────

export const hreflangIssue = z.object({
  url: z.string(),
  value: z.string(),
  target: z.string().nullable(),
  code: z.string(),
});

export const hreflangReport = z.object({
  pages_with_hreflang: z.number().int().nonnegative(),
  entries: z.number().int().nonnegative(),
  languages: z.array(z.string()),
  has_x_default: z.boolean(),
  invalid: z.array(hreflangIssue),
  duplicates: z.array(hreflangIssue),
  missing_self: z.array(z.string()),
  /** Reciprocal links the crawl could confirm are missing — both sides were fetched. */
  missing_reciprocal: z.array(hreflangIssue),
  /** Targets outside the crawl scope: not a defect, an unverified claim (CP2 § 7). */
  unverified: z.array(hreflangIssue),
  target_not_ok: z.array(hreflangIssue),
  target_not_indexable: z.array(hreflangIssue),
  canonical_conflicts: z.array(hreflangIssue),
});
export type HreflangReport = z.infer<typeof hreflangReport>;

export const emptyHreflangReport: HreflangReport = {
  pages_with_hreflang: 0,
  entries: 0,
  languages: [],
  has_x_default: false,
  invalid: [],
  duplicates: [],
  missing_self: [],
  missing_reciprocal: [],
  unverified: [],
  target_not_ok: [],
  target_not_indexable: [],
  canonical_conflicts: [],
};

export const socialReport = z.object({
  pages_checked: z.number().int().nonnegative(),
  og_title_missing: z.number().int().nonnegative(),
  og_description_missing: z.number().int().nonnegative(),
  og_image_missing: z.number().int().nonnegative(),
  og_url_missing: z.number().int().nonnegative(),
  og_url_mismatch: z.number().int().nonnegative(),
  twitter_card_missing: z.number().int().nonnegative(),
  /** Prevalence, not a verdict: one shared OG image can be a brand decision (CP2 § 8). */
  shared_og_images: z.array(
    z.object({
      image: z.string(),
      count: z.number().int().nonnegative(),
      urls: z.array(z.string()),
    }),
  ),
});
export type SocialReport = z.infer<typeof socialReport>;

export const emptySocialReport: SocialReport = {
  pages_checked: 0,
  og_title_missing: 0,
  og_description_missing: 0,
  og_image_missing: 0,
  og_url_missing: 0,
  og_url_mismatch: 0,
  twitter_card_missing: 0,
  shared_og_images: [],
};

export const imagesReport = z.object({
  pages_checked: z.number().int().nonnegative(),
  images_total: z.number().int().nonnegative(),
  alt_missing: z.number().int().nonnegative(),
  alt_empty: z.number().int().nonnegative(),
  without_dimensions: z.number().int().nonnegative(),
  lazy: z.number().int().nonnegative(),
  external: z.number().int().nonnegative(),
  data_uri: z.number().int().nonnegative(),
  pages_with_missing_alt: z.array(z.string()),
  pages_without_dimensions: z.array(z.string()),
  pages_with_excessive_images: z.array(z.string()),
  duplicate_alt: z.array(
    z.object({ alt: z.string(), count: z.number().int().nonnegative(), urls: z.array(z.string()) }),
  ),
  /** No image bytes were fetched in CP2; anything size-related stays unknown. */
  probed: z.number().int().nonnegative(),
  large_images: z.array(
    z.object({ url: z.string(), src: z.string(), bytes: z.number().int().nonnegative() }),
  ),
});
export type ImagesReport = z.infer<typeof imagesReport>;

export const emptyImagesReport: ImagesReport = {
  pages_checked: 0,
  images_total: 0,
  alt_missing: 0,
  alt_empty: 0,
  without_dimensions: 0,
  lazy: 0,
  external: 0,
  data_uri: 0,
  pages_with_missing_alt: [],
  pages_without_dimensions: [],
  pages_with_excessive_images: [],
  duplicate_alt: [],
  probed: 0,
  large_images: [],
};

export const headingIssue = z.object({
  url: z.string(),
  code: z.string(),
  detail: z.string(),
});

export const headingsReport = z.object({
  pages_checked: z.number().int().nonnegative(),
  headings_total: z.number().int().nonnegative(),
  level_counts: z.record(z.number().int().nonnegative()),
  skipped_levels: z.array(headingIssue),
  empty_headings: z.array(headingIssue),
  starts_below_h1: z.array(headingIssue),
  repeated_headings: z.array(headingIssue),
});
export type HeadingsReport = z.infer<typeof headingsReport>;

export const emptyHeadingsReport: HeadingsReport = {
  pages_checked: 0,
  headings_total: 0,
  level_counts: {},
  skipped_levels: [],
  empty_headings: [],
  starts_below_h1: [],
  repeated_headings: [],
};

export const externalLinkRecord = z.object({
  url: z.string(),
  status: z.number().int().nullable(),
  state: z.enum(['ok', 'redirect', 'client_error', 'server_error', 'unverified']),
  error_code: z.string().nullable(),
  final_url: z.string().nullable(),
  linked_from: z.array(z.string()),
});
export type ExternalLinkRecord = z.infer<typeof externalLinkRecord>;

export const externalLinksReport = z.object({
  unique_urls: z.number().int().nonnegative(),
  checked: z.number().int().nonnegative(),
  budget: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
  redirect: z.number().int().nonnegative(),
  broken: z.number().int().nonnegative(),
  /** Timeouts and DNS failures: not reachable *now*, which is not the same as broken. */
  unverified: z.number().int().nonnegative(),
  records: z.array(externalLinkRecord),
});
export type ExternalLinksReport = z.infer<typeof externalLinksReport>;

export const emptyExternalLinksReport: ExternalLinksReport = {
  unique_urls: 0,
  checked: 0,
  budget: 0,
  ok: 0,
  redirect: 0,
  broken: 0,
  unverified: 0,
  records: [],
};

export const redirectLoopRecord = z.object({
  url: z.string(),
  /** Normalized hops; the repeated URL is the last element. */
  chain: z.array(z.string()),
  kind: z.enum(['self', 'two_step', 'cycle']),
  cycle_length: z.number().int().positive(),
});
export type RedirectLoopRecord = z.infer<typeof redirectLoopRecord>;

export const redirectLoopsReport = z.object({
  loops: z.array(redirectLoopRecord),
  chains_over_limit: z.array(z.object({ url: z.string(), hops: z.number().int().nonnegative() })),
});
export type RedirectLoopsReport = z.infer<typeof redirectLoopsReport>;

export const emptyRedirectLoopsReport: RedirectLoopsReport = { loops: [], chains_over_limit: [] };

export const hostVariantRecord = z.object({
  url: z.string(),
  /** Status of the FINAL response, after redirects. Never the status of the first hop. */
  status: z.number().int().nullable(),
  final_url: z.string().nullable(),
  redirects: z.number().int().nonnegative(),
  state: z.enum(['ok', 'redirect', 'error', 'unverified']),
  error_code: z.string().nullable(),
  /**
   * The hops themselves. Without them the report could only print "http://site/ → 200 →
   * https://site/", which reads as though the HTTP address answered 200 itself. Empty on
   * audits written before this was kept — those must say the redirect was confirmed without
   * inventing a status code for it (polish § 11).
   */
  redirect_chain: z.array(z.object({ url: z.string(), status: z.number().int() })).default([]),
});
export type HostVariantRecord = z.infer<typeof hostVariantRecord>;

export const hostCanonicalizationReport = z.object({
  checked: z.boolean(),
  /** The host every checked variant ends on, or `null` when they disagree. */
  canonical_host: z.string().nullable(),
  canonical_scheme: z.string().nullable(),
  /**
   * `null` when the probe could not establish it. A request of ours that timed out says
   * nothing about whether the site serves HTTPS, and `false` there used to be reported as a
   * critical "HTTPS недоступен" over a site the same audit had just crawled over HTTPS.
   */
  https_available: z.boolean().nullable().default(null),
  http_redirects_to_https: z.boolean().nullable(),
  /** More than one variant answering 200 with no redirect between them. */
  multiple_live_variants: z.boolean(),
  variants: z.array(hostVariantRecord),
});
export type HostCanonicalizationReport = z.infer<typeof hostCanonicalizationReport>;

export const emptyHostReport: HostCanonicalizationReport = {
  checked: false,
  canonical_host: null,
  canonical_scheme: null,
  https_available: null,
  http_redirects_to_https: null,
  multiple_live_variants: false,
  variants: [],
};

export const tlsReport = z.object({
  checked: z.boolean(),
  /** `null` everywhere means "not observed" — CP2 never states a security guarantee. */
  valid: z.boolean().nullable(),
  hostname_match: z.boolean().nullable(),
  issuer: z.string().nullable(),
  subject: z.string().nullable(),
  valid_from: z.string().nullable(),
  valid_to: z.string().nullable(),
  days_until_expiry: z.number().int().nullable(),
  protocol: z.string().nullable(),
  error_code: z.string().nullable(),
});
export type TlsReport = z.infer<typeof tlsReport>;

export const emptyTlsReport: TlsReport = {
  checked: false,
  valid: null,
  hostname_match: null,
  issuer: null,
  subject: null,
  valid_from: null,
  valid_to: null,
  days_until_expiry: null,
  protocol: null,
  error_code: null,
};

export const trailingSlashSample = z.object({
  url: z.string(),
  /** The same address with the trailing slash added or removed. */
  variant_url: z.string(),
  state: z.enum([
    'redirects_to_original',
    'redirects_elsewhere',
    'serves_200_canonical_to_original',
    'serves_200_duplicate',
    'not_found',
    'error',
  ]),
  status: z.number().int().nullable(),
  final_url: z.string().nullable(),
  canonical: z.string().nullable(),
  error_code: z.string().nullable(),
});
export type TrailingSlashSample = z.infer<typeof trailingSlashSample>;

export const trailingSlashReport = z.object({
  /** `false` means the probe never ran, which says nothing about the site. */
  checked: z.boolean(),
  budget: z.number().int().nonnegative(),
  samples: z.array(trailingSlashSample),
  duplicates: z.number().int().nonnegative(),
});
export type TrailingSlashReport = z.infer<typeof trailingSlashReport>;

export const emptyTrailingSlashReport: TrailingSlashReport = {
  checked: false,
  budget: 0,
  samples: [],
  duplicates: 0,
};

/** RDAP is deferred (ADR-0018): the shape exists, the values stay unknown in CP2. */
export const domainReport = z.object({
  checked: z.boolean(),
  registered_at: z.string().nullable(),
  age_days: z.number().int().nullable(),
  registrar: z.string().nullable(),
  expires_at: z.string().nullable(),
  source: z.enum(['rdap', 'none']),
  reason_code: z.string().nullable(),
});
export type DomainReport = z.infer<typeof domainReport>;

export const emptyDomainReport: DomainReport = {
  checked: false,
  registered_at: null,
  age_days: null,
  registrar: null,
  expires_at: null,
  source: 'none',
  reason_code: 'not_implemented_in_checkpoint',
};

/**
 * `/llms.txt` at the site's root: a plain-text map of the site written for language models.
 * `present` only for a text answer — an SPA that serves its HTML shell for every path answers
 * 200 to this address too, and that is not a file.
 */
export const llmsTxtReport = z.object({
  /** `false` means the probe never ran (a private host, a budget of zero), not "missing". */
  checked: z.boolean(),
  url: z.string().nullable(),
  state: z.enum(['present', 'missing', 'unknown']),
  status: z.number().int().nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  reason_code: z.string().nullable(),
});
export type LlmsTxtReport = z.infer<typeof llmsTxtReport>;

export const emptyLlmsTxtReport: LlmsTxtReport = {
  checked: false,
  url: null,
  state: 'unknown',
  status: null,
  bytes: null,
  reason_code: 'not_checked',
};

export const technicalData = z.object({
  ruleset_version: z.string(),
  crawl: crawlReport,
  robots: robotsReport,
  sitemaps: sitemapReport,
  status_distribution: z.record(z.number().int().nonnegative()),
  indexability: indexabilityReport,
  canonical: canonicalReport,
  duplicates: duplicatesReport,
  link_graph: linkGraphReport,
  render: renderReport,
  on_page: z.object({
    titles_missing: z.number().int().nonnegative(),
    titles_duplicated: z.number().int().nonnegative(),
    descriptions_missing: z.number().int().nonnegative(),
    descriptions_duplicated: z.number().int().nonnegative(),
    h1_missing: z.number().int().nonnegative(),
    h1_multiple: z.number().int().nonnegative(),
    hreflang_pages: z.number().int().nonnegative(),
    structured_data_pages: z.number().int().nonnegative(),
  }),

  hreflang: hreflangReport.default(emptyHreflangReport),
  social: socialReport.default(emptySocialReport),
  images: imagesReport.default(emptyImagesReport),
  headings: headingsReport.default(emptyHeadingsReport),
  external_links: externalLinksReport.default(emptyExternalLinksReport),
  redirect_loops: redirectLoopsReport.default(emptyRedirectLoopsReport),
  host: hostCanonicalizationReport.default(emptyHostReport),
  tls: tlsReport.default(emptyTlsReport),
  domain: domainReport.default(emptyDomainReport),
  trailing_slash: trailingSlashReport.default(emptyTrailingSlashReport),
  llms_txt: llmsTxtReport.default(emptyLlmsTxtReport),
});
export type TechnicalData = z.infer<typeof technicalData>;
