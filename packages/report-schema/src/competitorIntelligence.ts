import { z } from 'zod';
import {
  COMMERCIAL_FACTORS,
  COMPETITOR_BUSINESS_EVIDENCE,
  COMPETITOR_EVIDENCE_STATES,
  COMPETITOR_KINDS,
  COMPETITOR_PAGE_ROLES,
  CONTENT_TOPICS,
  FACTOR_STATES,
  GAP_DIMENSIONS,
  GAP_SEVERITIES,
  SERP_RESULT_KINDS,
} from '@scanner/config';
import { geoPageSignals } from './geoAeo.js';
import { pageType } from './page.js';
import { isoTimestamp } from './primitives.js';

export const serpResultKind = z.enum(SERP_RESULT_KINDS);
export const competitorKind = z.enum(COMPETITOR_KINDS);
export const competitorPageRole = z.enum(COMPETITOR_PAGE_ROLES);
export const factorState = z.enum(FACTOR_STATES);
export const competitorEvidenceState = z.enum(COMPETITOR_EVIDENCE_STATES);
export const competitorBusinessEvidence = z.enum(COMPETITOR_BUSINESS_EVIDENCE);
export const commercialFactorCode = z.enum(COMMERCIAL_FACTORS);
export const contentTopicCode = z.enum(CONTENT_TOPICS);
export const gapDimension = z.enum(GAP_DIMENSIONS);
export const gapSeverity = z.enum(GAP_SEVERITIES);

export type SerpResultKindValue = z.infer<typeof serpResultKind>;
export type CompetitorKindValue = z.infer<typeof competitorKind>;
export type FactorStateValue = z.infer<typeof factorState>;

/** One named reason behind a verdict, with the observation that produced it. */
export const competitorSignal = z.object({
  code: z.string(),
  weight: z.number(),
  detail: z.string().nullable().default(null),
});
export type CompetitorSignal = z.infer<typeof competitorSignal>;

/**
 * `serp_result_classification@1`. What one result on one checked result page is, decided
 * from its URL shape, the engine's own title and snippet and — once the page has been read —
 * its schema.org types. It says nothing about quality and nothing about competition.
 */
export const serpResultClassification = z.object({
  version: z.string(),
  url: z.string(),
  domain: z.string(),
  rank: z.number().int().positive(),
  kind: serpResultKind,
  confidence: z.number().min(0).max(1),
  signals: z.array(competitorSignal),
  /** Why the verdict is weaker than it looks: `low_margin`, `no_signal`, `snippet_missing`. */
  blockers: z.array(z.string()),
  /** `serp` before the page was fetched, `page` once its own markup was read. */
  source: z.enum(['serp', 'page', 'ai']),
  /** Where this result was seen — the provenance every downstream claim inherits. */
  query: z.string(),
  cluster_id: z.string().nullable(),
});
export type SerpResultClassification = z.infer<typeof serpResultClassification>;

/**
 * `competitor_qualification@1`. A domain, everything the checked result pages showed about
 * it, and whether it earned a crawl. `qualified: false` is a first-class answer: the domain
 * stays in the audit as SERP evidence and is kept out of the product comparison (CP4 § 3).
 */
export const competitorCandidate = z.object({
  version: z.string(),
  domain: z.string(),
  kind: competitorKind,
  /** The dominant `serp_result_classification` across this domain's results. */
  result_kind: serpResultKind,
  qualified: z.boolean(),
  confidence: z.number().min(0).max(1),
  score: z.number(),
  signals: z.array(competitorSignal),
  blockers: z.array(z.string()),
  cluster_ids: z.array(z.string()),
  queries: z.array(z.string()),
  ranking_urls: z.array(z.string()),
  appearances: z.number().int().nonnegative(),
  best_rank: z.number().int().positive().nullable(),
  avg_rank: z.number().nullable(),
  /** Sum of 1/rank over the checked queries. A visibility proxy, never a traffic estimate. */
  visibility_proxy: z.number(),
  /**
   * The SERP-level verdict: this domain earned a look. It says nothing about whether we
   * managed to look — that is `evidence_state` (CP4 calibration § 2).
   */
  crawled: z.boolean().default(false),
  /** How much of the domain the audit actually managed to read. */
  evidence_state: competitorEvidenceState.default('not_attempted'),
  /** What the domain's own front page said about the business behind the ranking page. */
  business_evidence: competitorBusinessEvidence.default('not_attempted'),
  /**
   * True only when the ranking page was read and confirmed. Gap denominators count these and
   * nothing else: a domain that refused the request must never be counted as a competitor
   * that "does not have" a price (CP4 calibration § 2, § 5).
   */
  comparable: z.boolean().default(false),
  pages_fetched: z.number().int().nonnegative().default(0),
  pages_failed: z.number().int().nonnegative().default(0),
  /** Why a qualified domain was still not crawled: `page_budget`, `wall_clock`, `blocked`. */
  skip_reason: z.string().nullable().default(null),
});
export type CompetitorCandidate = z.infer<typeof competitorCandidate>;

export const factorObservation = z.object({
  state: factorState,
  /** Rule codes that fired, so a `present` can always be traced to what the page said. */
  evidence: z.array(z.string()).default([]),
});
export type FactorObservation = z.infer<typeof factorObservation>;

export const pageHeading = z.object({ level: z.number().int().min(1).max(6), text: z.string() });

/**
 * `competitor_profile@1`. The compact, comparable description of one page — the audited
 * site's landing and a competitor's ranking URL are reduced to exactly the same shape, which
 * is the only thing that makes "target vs Top" an apples-to-apples statement (CP4 § 6).
 * Full HTML never leaves the crawler and is never sent to a model.
 */
export const competitorPageProfile = z.object({
  version: z.string(),
  url: z.string(),
  domain: z.string(),
  is_target: z.boolean(),
  role: competitorPageRole,
  cluster_id: z.string().nullable(),
  query: z.string().nullable(),
  rank: z.number().int().positive().nullable(),
  fetched_at: isoTimestamp.nullable(),
  http_status: z.number().int().nullable(),
  /** True when the profile was read from a rendered DOM rather than the raw response. */
  from_rendered: z.boolean().default(false),

  title: z.string().nullable(),
  h1: z.string().nullable(),
  headings: z.array(pageHeading).default([]),
  canonical: z.string().nullable(),
  schema_types: z.array(z.string()).default([]),
  breadcrumbs: z.boolean().default(false),
  /**
   * R5. What kind of document this is, decided by the same `classify@1` the audited site's
   * own pages go through — a card is compared against cards, not against whatever the domain
   * happened to rank with. `unknown` on an audit written before the comparison asked.
   */
  page_type: pageType.default('unknown'),
  page_type_confidence: z.number().min(0).max(1).default(0),

  word_count: z.number().int().nonnegative(),
  text_chars: z.number().int().nonnegative(),
  section_count: z.number().int().nonnegative(),
  /**
   * R6. The same counts taken inside the page's own body, with the chrome that repeats
   * across the domain's template excluded — the only form in which "how much content is
   * here" can be compared between two different sites. `0` on a profile written before the
   * body was told apart from the menus.
   */
  content_word_count: z.number().int().nonnegative().default(0),
  content_lists: z.number().int().nonnegative().default(0),
  content_tables: z.number().int().nonnegative().default(0),
  /**
   * R8. The page's GEO/AEO signals, measured by the same function as the audited pages.
   * `null` on a profile read before `competitor_profile@5` — that page is left out of every
   * GEO denominator rather than counted as a page without the signals.
   */
  geo: geoPageSignals.nullable().default(null),
  /** Content blocks the page states, each `present` / `absent` / `unknown`. */
  content: z.record(contentTopicCode, factorObservation).default({}),
  /** Commercial and trust elements, in the same three-state form. */
  commercial: z.record(commercialFactorCode, factorObservation).default({}),
  /** Prices as the page printed them. Extraction only — never converted, never averaged. */
  price_samples: z.array(z.string()).default([]),
  primary_cta: z.string().nullable().default(null),
  rating_value: z.number().nullable().default(null),

  /** Forms on the page — a language-neutral marker that it does something for the visitor. */
  form_count: z.number().int().nonnegative().default(0),
  image_count: z.number().int().nonnegative().default(0),
  has_video: z.boolean().default(false),
  internal_link_count: z.number().int().nonnegative().default(0),
  external_domain_count: z.number().int().nonnegative().default(0),
  /** Links this page offers that the comparison may follow, with the role they promise. */
  related_links: z
    .array(z.object({ url: z.string(), anchor: z.string(), role: competitorPageRole }))
    .default([]),
  /** Why the page could not be profiled, when it could not: `fetch_failed`, `not_html`. */
  error_code: z.string().nullable().default(null),
});
export type CompetitorPageProfile = z.infer<typeof competitorPageProfile>;

/**
 * One measured difference between the audited page and the qualified Top pages. It carries
 * its own denominator on purpose: the claim CP4 is allowed to make is "4 of 5 pages we read
 * state a price and this one does not", never "a price improves rankings" (CP4 § 10).
 */
export const competitiveGap = z.object({
  id: z.string(),
  code: z.string(),
  version: z.string(),
  /** The cluster the gap is stated against; the first of `cluster_ids` after merging. */
  cluster_id: z.string().nullable(),
  cluster_label: z.string(),
  /**
   * Every cluster the same observation was measured on. One missing contacts page is one
   * fact about the site, not eleven, and merging them here keeps the structured result from
   * teaching a downstream reader that it is eleven (CP4 calibration § 6).
   */
  cluster_ids: z.array(z.string()).default([]),
  cluster_labels: z.array(z.string()).default([]),
  target_url: z.string().nullable(),
  /**
   * R5. The page type both sides of the comparison share. `null` means the comparison was
   * drawn across types — either the audited page's own type is unknown, or too few competitor
   * pages of that type were read for a same-type denominator to be worth anything — and the
   * report must not word such a gap as "N of M cards".
   */
  page_type: pageType.nullable().default(null),
  dimension: gapDimension,
  factor: z.string(),
  target_state: factorState,
  competitor_present: z.number().int().nonnegative(),
  competitor_count: z.number().int().nonnegative(),
  competitor_prevalence: z.number().min(0).max(1),
  /** The competitor URLs the `present` count was read from. */
  evidence_urls: z.array(z.string()),
  competitor_domains: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  severity: gapSeverity,
  /** i18n codes; the renderer looks them up and adds no reasoning of its own (CP4 § 14). */
  explanation_code: z.string(),
  recommendation_code: z.string(),
  provenance: z.object({
    model_version: z.string(),
    queries: z.array(z.string()),
    /** `ranking_page` for content, `domain` for commercial and trust (CP4 § 7, § 8). */
    scope: z.enum(['ranking_page', 'domain']),
    /** How many per-cluster observations were merged into this one (CP4 calibration § 6). */
    merged_observations: z.number().int().positive().default(1),
    /** `page_type` when the denominator is one type of page, `mixed` when it is not (R5). */
    page_type_scope: z.enum(['page_type', 'mixed']).default('mixed'),
  }),
});
export type CompetitiveGap = z.infer<typeof competitiveGap>;

/**
 * R5. The distribution of one measurable page property across the Top pages the audit read.
 * A distribution, never a target: "the cards we read run 380–1 240 words, median 620" is a
 * fact about a sample, and the sample is named. Emitted only where enough pages of one type
 * were actually read — below that a median is arithmetic over noise.
 */
export const contentBenchmarkMetric = z.object({
  /** `word_count`, `heading_count`, `section_count`, `image_count`, `internal_link_count`. */
  code: z.string(),
  median: z.number(),
  p25: z.number(),
  p75: z.number(),
  min: z.number(),
  max: z.number(),
  /** The audited site's own value on the comparable page, when it has one. */
  target_value: z.number().nullable().default(null),
});
export type ContentBenchmarkMetric = z.infer<typeof contentBenchmarkMetric>;

export const contentBenchmark = z.object({
  version: z.string(),
  page_type: pageType,
  /** Readable competitor pages of this type the distribution was measured over. */
  pages_measured: z.number().int().nonnegative(),
  /** Distinct domains behind them — one site with five cards is not five opinions. */
  domains: z.array(z.string()),
  /** The audited site's own page the `target_value`s were read from, when there is one. */
  target_url: z.string().nullable().default(null),
  metrics: z.array(contentBenchmarkMetric),
});
export type ContentBenchmark = z.infer<typeof contentBenchmark>;

/** What CP4 was allowed to spend and what it actually spent. Both, always (CP4 § 4). */
export const competitorBudgetUsage = z.object({
  version: z.string(),
  representative_serps_allowed: z.number().int().nonnegative(),
  representative_serps_used: z.number().int().nonnegative(),
  extra_serp_queries_allowed: z.number().int().nonnegative(),
  extra_serp_queries_used: z.number().int().nonnegative(),
  candidate_domains_allowed: z.number().int().nonnegative(),
  candidate_domains_considered: z.number().int().nonnegative(),
  qualified_allowed: z.number().int().nonnegative(),
  qualified_used: z.number().int().nonnegative(),
  pages_per_domain_allowed: z.number().int().nonnegative(),
  total_pages_allowed: z.number().int().nonnegative(),
  total_pages_fetched: z.number().int().nonnegative(),
  total_pages_failed: z.number().int().nonnegative(),
  /** Browser renders spent rescuing a page that was empty without JavaScript. */
  rendered_probes_allowed: z.number().int().nonnegative().default(0),
  rendered_probes_used: z.number().int().nonnegative().default(0),
  limit_reached: z.boolean(),
  /** `page_budget`, `domain_budget`, `wall_clock`, `serp_budget`. */
  stopped_by: z.array(z.string()),
});
export type CompetitorBudgetUsage = z.infer<typeof competitorBudgetUsage>;

export const representativeQuery = z.object({
  query: z.string(),
  cluster_id: z.string(),
  cluster_label: z.string(),
  intent: z.string(),
  /** `cp3_serp` when the result page was already paid for, `new_serp` when CP4 bought it. */
  source: z.enum(['cp3_serp', 'new_serp']),
  /** Why this query represents its cluster: `high_opportunity`, `distinct_intent`, … */
  reasons: z.array(z.string()),
});
export type RepresentativeQuery = z.infer<typeof representativeQuery>;

/**
 * What the audited site itself turned out to be, and how firmly. `kind: null` is a real
 * answer — the site's own pages did not agree on a form — and every compatibility rule falls
 * back to the pre-archetype behaviour when it appears. An audit written before
 * `competitor_qualification@3` carries the default and says `never_measured`, because that
 * run genuinely did not ask (`target_archetype@1`).
 */
export const targetArchetypeRecord = z.object({
  version: z.string().default(''),
  kind: serpResultKind.nullable().default(null),
  family: z.enum(['product', 'listing', 'publisher', 'none']).default('none'),
  support: z.number().min(0).max(1).default(0),
  pages_classified: z.number().int().nonnegative().default(0),
  observed: z
    .array(z.object({ kind: serpResultKind, pages: z.number().int().nonnegative() }))
    .default([]),
  reasons: z.array(z.string()).default([]),
});
export type TargetArchetypeRecord = z.infer<typeof targetArchetypeRecord>;

export const competitorIntelligenceData = z.object({
  versions: z.object({
    classification: z.string(),
    qualification: z.string(),
    profile: z.string(),
    content_gap: z.string(),
    commercial_gap: z.string(),
    trust_gap: z.string(),
    budget: z.string(),
    target_archetype: z.string().default(''),
    compatibility: z.string().default(''),
    content_benchmark: z.string().default(''),
  }),
  target_archetype: targetArchetypeRecord.default({
    version: '',
    kind: null,
    family: 'none',
    support: 0,
    pages_classified: 0,
    observed: [],
    reasons: ['never_measured'],
  }),
  representative_queries: z.array(representativeQuery),
  classifications: z.array(serpResultClassification),
  candidates: z.array(competitorCandidate),
  target_profiles: z.array(competitorPageProfile),
  competitor_profiles: z.array(competitorPageProfile),
  gaps: z.array(competitiveGap),
  /** R5. Empty on an audit that read too few pages of any one type to describe a spread. */
  content_benchmarks: z.array(contentBenchmark).default([]),
  budget: competitorBudgetUsage,
  freshness: z.object({
    collected_at: isoTimestamp.nullable(),
    /** True when at least one competitor page came out of an earlier response. */
    from_cache: z.boolean(),
  }),
  summary: z.object({
    representative_queries: z.number().int().nonnegative(),
    serp_results_classified: z.number().int().nonnegative(),
    /** Result counts per `serp_result_classification` kind — the transparency CP4 § 2 asks for. */
    kind_counts: z.record(serpResultKind, z.number().int().nonnegative()).default({}),
    candidates: z.number().int().nonnegative(),
    /** Domains the SERP evidence qualified for a look. */
    qualified: z.number().int().nonnegative(),
    /** Of those, the ones whose page confirmed the verdict and may be compared. */
    comparable: z.number().int().nonnegative().default(0),
    /** Qualified candidates whose pages could not be read at all. */
    inaccessible: z.number().int().nonnegative().default(0),
    section_competitors: z.number().int().nonnegative().default(0),
    direct_competitors: z.number().int().nonnegative(),
    adjacent_competitors: z.number().int().nonnegative(),
    content_competitors: z.number().int().nonnegative(),
    non_product_presence: z.number().int().nonnegative(),
    competitor_pages_fetched: z.number().int().nonnegative(),
    competitor_pages_failed: z.number().int().nonnegative(),
    /**
     * R5. Readable competitor pages by document type — the denominator every same-type gap
     * is measured against. Unreadable pages are not in it: their silence is ours.
     */
    pages_by_type: z.record(pageType, z.number().int().nonnegative()).default({}),
    gaps_total: z.number().int().nonnegative(),
    gaps_high: z.number().int().nonnegative(),
    clusters_compared: z.number().int().nonnegative(),
  }),
});
export type CompetitorIntelligenceData = z.infer<typeof competitorIntelligenceData>;
