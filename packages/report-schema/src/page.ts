import { z } from 'zod';
import { CRAWL_SELECTION_REASONS, PAGE_TYPES } from '@scanner/config';
import { emptyImageSummary, headingNode, imageSummary } from './images.js';

export const headingCounts = z.object({
  h1: z.number().int().nonnegative(),
  h2: z.number().int().nonnegative(),
  h3: z.number().int().nonnegative(),
  h4: z.number().int().nonnegative(),
  h5: z.number().int().nonnegative(),
  h6: z.number().int().nonnegative(),
});

export const hreflangEntry = z.object({ hreflang: z.string(), href: z.string() });

export const structuredDataSummary = z.object({
  block_count: z.number().int().nonnegative(),
  types: z.array(z.string()),
  malformed_count: z.number().int().nonnegative(),
  malformed_samples: z.array(z.string()),
});

export const socialSummary = z.object({
  og_title: z.string().nullable(),
  og_description: z.string().nullable(),
  og_image: z.string().nullable(),
  og_type: z.string().nullable(),
  og_url: z.string().nullable(),
  twitter_card: z.string().nullable(),
  twitter_title: z.string().nullable(),
  twitter_description: z.string().nullable(),
  twitter_image: z.string().nullable(),
});

/**
 * One observation of a document. `raw` and `rendered` carry the *same* shape on purpose:
 * the raw/rendered finding class (ADR-0013) is a field-by-field comparison of two of these,
 * which only stays honest if both sides were measured by the same extractor.
 */
export const pageSnapshotSummary = z.object({
  fetched_at: z.string(),
  http_status: z.number().int(),
  content_type: z.string().nullable(),
  bytes: z.number().int().nonnegative(),
  title: z.string().nullable(),
  h1: z.string().nullable(),
  h1_count: z.number().int().nonnegative(),
  text_chars: z.number().int().nonnegative(),
  truncated: z.boolean(),

  title_length: z.number().int().nonnegative(),
  meta_description: z.string().nullable(),
  description_length: z.number().int().nonnegative(),
  meta_robots: z.string().nullable(),
  robots_directives: z.array(z.string()),
  canonical: z.string().nullable(),
  lang: z.string().nullable(),
  h1s: z.array(z.string()),
  heading_counts: headingCounts,
  hreflang: z.array(hreflangEntry),
  word_count: z.number().int().nonnegative(),
  internal_link_count: z.number().int().nonnegative(),
  external_link_count: z.number().int().nonnegative(),
  nofollow_link_count: z.number().int().nonnegative(),
  structured_data: structuredDataSummary,
  social: socialSummary,
  spa_markers: z.array(z.string()),
  script_count: z.number().int().nonnegative(),
  noscript_chars: z.number().int().nonnegative(),

  /** CP2. Defaulted so CP0/CP1 snapshots keep parsing after the schema bump. */
  headings: z.array(headingNode).default([]),
  images: imageSummary.default(emptyImageSummary),
});
export type PageSnapshotSummary = z.infer<typeof pageSnapshotSummary>;

/** ADR-0016: a generic document taxonomy. Site-specific naming belongs to the template. */
export const pageType = z.enum(PAGE_TYPES);
export type PageType = z.infer<typeof pageType>;

export const crawlSelectionReason = z.enum(CRAWL_SELECTION_REASONS);
export type CrawlSelectionReason = z.infer<typeof crawlSelectionReason>;

export const robotsState = z.enum(['allowed', 'disallowed', 'unknown']);
export type RobotsState = z.infer<typeof robotsState>;

export const canonicalState = z.enum(['self', 'other', 'missing', 'invalid']);
export type CanonicalState = z.infer<typeof canonicalState>;

export const renderState = z.enum(['rendered', 'not_selected', 'failed', 'skipped']);
export type RenderState = z.infer<typeof renderState>;

export const pageRenderRecord = z.object({
  state: renderState,
  /** Why the deterministic selector picked (or refused) this URL — CP1 § 7. */
  reason_code: z.string().nullable(),
  diff_codes: z.array(z.string()),
  error_code: z.string().nullable(),
  duration_ms: z.number().int().nonnegative().nullable(),
});

export const pageRecord = z.object({
  url: z.string(),
  final_url: z.string(),
  normalized_url: z.string(),
  http_status: z.number().int(),
  redirect_chain: z.array(z.object({ url: z.string(), status: z.number().int() })),
  /** `null` = the URL was never reached by an internal link inside the scanned crawl scope. */
  depth: z.number().int().nonnegative().nullable(),
  discovered_via: z.array(z.enum(['sitemap', 'link', 'seed', 'robots'])),
  discovered_from: z.string().nullable(),
  template_id: z.string().nullable(),
  page_type: pageType,
  /** 0..1, and `unknown` whenever the deterministic signals did not agree (CP2 § 3). */
  page_type_confidence: z.number().min(0).max(1).default(0),
  /** Stable reason codes behind the classification — the "why" the UI shows. */
  page_type_reasons: z.array(z.string()).default([]),
  screenshot_ref: z.string().nullable().default(null),
  raw: pageSnapshotSummary.nullable(),
  rendered: pageSnapshotSummary.nullable(),
  indexable: z.object({
    value: z.boolean(),
    blocked_by: z.array(z.enum(['robots', 'meta', 'header', 'canonical'])),
    reason_code: z.string().nullable(),
  }),
  robots: z.object({
    state: robotsState,
    rule: z.string().nullable(),
    matched_user_agent: z.string().nullable(),
  }),
  x_robots_tag: z.string().nullable(),
  canonical: z.object({
    raw: z.string().nullable(),
    resolved: z.string().nullable(),
    state: canonicalState,
    target_status: z.number().int().nullable(),
  }),
  inlink_count: z.number().int().nonnegative(),
  outlink_count: z.number().int().nonnegative(),
  render: pageRenderRecord,
  attempts: z.number().int().nonnegative(),
  duration_ms: z.number().int().nonnegative(),
  error_code: z.string().nullable(),
  /**
   * Why the crawl planner spent a page of the budget here (R3). `null` on audits produced
   * before the planner existed — those runs took whatever the queue offered next and
   * recorded no decision, which is not the same as having decided "sample".
   */
  selection_reason: crawlSelectionReason.nullable().default(null),
});
export type PageRecord = z.infer<typeof pageRecord>;

export const pageInventory = z.object({ pages: z.array(pageRecord) });

export const crawlLimit = z.enum([
  'profile_max_pages',
  'wall_clock',
  'max_depth',
  'cancelled',
  /** The runaway guard, not a page budget: a crawl the trap rules could not bring to an end. */
  'safety_cap',
  'not_limited',
]);
export type CrawlLimit = z.infer<typeof crawlLimit>;

/** R3. How the crawl planner spent the page budget, so the sample can be read as a sample. */
export const crawlPlan = z.object({
  version: z.string(),
  /** URL patterns derived from everything discovery and the crawl saw. */
  patterns_found: z.number().int().nonnegative(),
  /** …of which at least one page was fetched. The pair is the breadth of the sample. */
  patterns_sampled: z.number().int().nonnegative(),
  selected_by_reason: z.record(z.enum(CRAWL_SELECTION_REASONS), z.number().int().nonnegative()),
});
export type CrawlPlan = z.infer<typeof crawlPlan>;

/**
 * `crawl_coverage@1`. What the crawl found, read, could not read and deliberately refused —
 * the four numbers a sentence like «проверено 570 из 573» is built from. Kept apart from the
 * page counts above because "not fetched" and "not a document" are different facts, and a
 * reader who is told only the first assumes the audit ran out of time.
 */
export const crawlExclusion = z.object({
  reason: z.string(),
  count: z.number().int().nonnegative(),
  sample_urls: z.array(z.string()),
});
export type CrawlExclusionSummary = z.infer<typeof crawlExclusion>;

export const crawlSummary = z.object({
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  pages_requested: z.number().int().nonnegative(),
  pages_fetched: z.number().int().nonnegative(),
  pages_failed: z.number().int().nonnegative(),
  pages_rendered: z.number().int().nonnegative(),
  limited_by: crawlLimit,
  /**
   * Same-site URLs the crawl knew about, whatever it did with them. `null` on an audit written
   * before the number was recorded — never 0, which would read as a site with no URLs.
   */
  urls_discovered: z.number().int().nonnegative().nullable().default(null),
  /** URLs the trap rules refused, by rule. `[]` is "nothing was refused". */
  excluded: z.array(crawlExclusion).default([]),
  /** True only when the runaway guard, not a page budget, ended the crawl. */
  safety_cap_triggered: z.boolean().default(false),
  /**
   * `null` on audits crawled before the planner existed. Zeroes would read as "no pattern
   * found and nothing selected" on a run that fetched 40 pages.
   */
  plan: crawlPlan.nullable().default(null),
  /**
   * `key_pages@1`: the landing, pricing and legal pages discovery knew about, and how many the
   * crawl actually read. Measured on its own because a template-balanced sample of 40 pages
   * can be broad and still miss every landing a demand conclusion is drawn from. `null` on an
   * audit crawled before the lane existed.
   */
  key_pages: z
    .object({
      version: z.string(),
      lane_budget: z.number().int().nonnegative(),
      known: z.number().int().nonnegative(),
      crawled: z.number().int().nonnegative(),
      seo_landings_known: z.number().int().nonnegative(),
      seo_landings_crawled: z.number().int().nonnegative(),
      by_kind: z.array(
        z.object({
          kind: z.string(),
          known: z.number().int().nonnegative(),
          crawled: z.number().int().nonnegative(),
        }),
      ),
      not_crawled_sample: z.array(z.string()),
    })
    .nullable()
    .default(null),
});
export type CrawlKeyPages = NonNullable<z.infer<typeof crawlSummary>['key_pages']>;
