import { z } from 'zod';
import {
  COVERAGE_STATUSES,
  DEMAND_LEVELS,
  EFFORT_SIZES,
  LANDING_STATES,
  OPPORTUNITY_LEVELS,
  OPPORTUNITY_TYPES,
  PAGE_ARCHITECTURE_ACTIONS,
  SEARCH_ENGINES,
  SEARCH_INTENTS,
  SEARCH_LANGUAGES,
  SEARCH_MARKETS,
  SERP_INTENT_STATUSES,
  TECHNICAL_STATES,
  QUERY_QUALITY_CLASSES,
  SERP_CONTENT_CLASSES,
  TRENDS,
  VISIBILITY_BANDS,
  searchIndexPolicy,
} from '@scanner/config';
import { isoTimestamp } from './primitives.js';

export const searchEngine = z.enum(SEARCH_ENGINES);
export const searchMarket = z.enum(SEARCH_MARKETS);
export const searchLanguage = z.enum(SEARCH_LANGUAGES);
export const searchIntent = z.enum(SEARCH_INTENTS);
export const demandLevel = z.enum(DEMAND_LEVELS);
export const demandTrend = z.enum(TRENDS);
export const coverageStatus = z.enum(COVERAGE_STATUSES);
export const visibilityBand = z.enum(VISIBILITY_BANDS);
export const landingState = z.enum(LANDING_STATES);
export const technicalReadiness = z.enum(TECHNICAL_STATES);
export const opportunityLevel = z.enum(OPPORTUNITY_LEVELS);
export const opportunityType = z.enum(OPPORTUNITY_TYPES);
export const effortSize = z.enum(EFFORT_SIZES);

export type SearchIntent = z.infer<typeof searchIntent>;
export type DemandLevel = z.infer<typeof demandLevel>;
export type CoverageStatus = z.infer<typeof coverageStatus>;

export const searchRegion = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(['country', 'district', 'region', 'city']),
  market: searchMarket,
});
export type SearchRegionRecord = z.infer<typeof searchRegion>;

export const searchSettings = z.object({
  version: z.string(),
  engine: searchEngine,
  market: searchMarket,
  language: searchLanguage,
  region: searchRegion,
});
export type SearchSettingsRecord = z.infer<typeof searchSettings>;

/**
 * A topic the site itself states, read off titles, H1s, navigation and template labels. It
 * is an observation about the site, never a claim about search demand — demand only exists
 * once a provider has answered (CP3 § 5).
 */
export const siteTopic = z.object({
  id: z.string(),
  label: z.string(),
  normalized: z.string(),
  /** Stable codes: `homepage_title`, `landing_h1`, `template_label`, `nav_anchor`, … */
  sources: z.array(z.string()),
  source_pages: z.array(z.string()),
  source_templates: z.array(z.string()),
  terms: z.array(z.string()),
  support: z.number().int().nonnegative(),
  confidence: z.number().min(0).max(1),
});
export type SiteTopic = z.infer<typeof siteTopic>;

export const seedQuery = z.object({
  query: z.string(),
  normalized: z.string(),
  /** `topic`, `homepage`, `landing`, `template`, `nav`, `llm_refined`. */
  source: z.string(),
  topic_id: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  /**
   * `seed_validation@1`: why the phrase was allowed to cost a provider call — which site
   * signals ground it. Empty on an audit written before seeds were validated.
   */
  reason_codes: z.array(z.string()).default([]),
});
export type SeedQuery = z.infer<typeof seedQuery>;

/** A phrase the site offered that never reached the demand provider, and why. */
export const seedRejection = z.object({
  query: z.string(),
  source: z.string(),
  reason_codes: z.array(z.string()),
});
export type SeedRejection = z.infer<typeof seedRejection>;

export const relevanceVerdict = z.enum(['relevant', 'ambiguous', 'irrelevant']);

export const queryQualityClass = z.enum(QUERY_QUALITY_CLASSES);
export const serpContentClass = z.enum(SERP_CONTENT_CLASSES);

/**
 * What kind of phrase the query is (`query_quality@1`). `null` on an audit written before the
 * question was asked — which is not the same as a phrase that passed it.
 */
export const queryQuality = z.object({
  version: z.string(),
  class: queryQualityClass,
  reasons: z.array(z.string()).default([]),
});
export type QueryQuality = z.infer<typeof queryQuality>;

/**
 * One query as the demand provider reported it. `frequency` is deliberately not called
 * "traffic": Wordstat counts how often the phrase was asked in the last 30 days in the
 * selected region, which is neither sessions nor clicks (CP3 § 9).
 */
export const keywordCandidate = z.object({
  query: z.string(),
  normalized: z.string(),
  frequency: z.number().int().nonnegative(),
  /** The provider's own name for the metric, kept so the report can state what it shows. */
  frequency_metric: z.string(),
  seed: z.string(),
  region_id: z.string(),
  provider: z.string(),
  collected_at: isoTimestamp,
  cache_hit: z.boolean(),
  /** True when the provider returned the phrase as a semantic association, not a substring. */
  association: z.boolean().default(false),
  relevance: relevanceVerdict,
  relevance_reasons: z.array(z.string()),
  relevance_source: z.enum(['rule', 'ai']),
  intent: searchIntent,
  intent_confidence: z.number().min(0).max(1),
  intent_source: z.enum(['rule', 'ai', 'serp_refined']),
  intent_reasons: z.array(z.string()),
  cluster_id: z.string().nullable(),
  quality: queryQuality.nullable().optional(),
});
export type KeywordCandidate = z.infer<typeof keywordCandidate>;

export const demandPoint = z.object({
  date: z.string(),
  count: z.number().int().nonnegative(),
  share: z.number().nullable(),
});

export const keywordDynamics = z.object({
  query: z.string(),
  period: z.string(),
  points: z.array(demandPoint),
  trend: demandTrend,
  trend_version: z.string(),
  /** Relative change between the compared windows; `null` when there was not enough data. */
  change_ratio: z.number().nullable(),
  collected_at: isoTimestamp,
  cache_hit: z.boolean(),
});
export type KeywordDynamics = z.infer<typeof keywordDynamics>;

export const regionShare = z.object({
  region_id: z.string(),
  region_label: z.string(),
  count: z.number().int().nonnegative(),
  share: z.number().nullable(),
  affinity_index: z.number().nullable(),
});

export const regionDistribution = z.object({
  query: z.string(),
  results: z.array(regionShare),
  collected_at: isoTimestamp,
  cache_hit: z.boolean(),
});

export const serpResult = z.object({
  rank: z.number().int().positive(),
  url: z.string(),
  domain: z.string(),
  title: z.string().nullable(),
  snippet: z.string().nullable(),
  /** True when the URL belongs to the audited site, host variants included. */
  is_target: z.boolean(),
});
export type SerpResult = z.infer<typeof serpResult>;

/**
 * What put a cluster on the SERP wave's list. Two-wave SERP (R2) buys result pages for the
 * clusters whose position can still change a conclusion, so "we checked 36 of 102" is only an
 * answer if the audit also records what chose those 36.
 */
export const serpSelectionReason = z.enum([
  'confirmed_cluster',
  'high_opportunity',
  'medium_opportunity',
  'budget_topup',
]);
export type SerpSelectionReason = z.infer<typeof serpSelectionReason>;

/** Why a cluster went unchecked. An unchecked cluster is a question nobody asked (CP3 § 21). */
export const serpSkipReason = z.enum([
  'relevance_rejected',
  'no_representative_query',
  'below_selection_budget',
  'budget_limit_reached',
  'provider_error',
  /** The SERP stage did not run at all — no provider, or it failed before the first call. */
  'serp_not_run',
  /** The stage's own clock ran out before this cluster's call was made. */
  'stage_deadline_exhausted',
  /** The configured number of SERP calls was spent before this cluster's turn. */
  'query_budget_exhausted',
  /** The provider throttled or refused on quota. */
  'rate_limited',
  /** The whole search block was stopped before the SERP stage could start. */
  'not_started_due_to_global_cancel',
  'provider_not_configured',
  /** The call was made and the engine answered with an empty result page. */
  'provider_returned_no_results',
]);
export type SerpSkipReason = z.infer<typeof serpSkipReason>;

/**
 * Why the SERP stage measured less than it planned, as one stated cause. "The provider returned
 * nothing" and "the stage never made a call" are different facts with different fixes, and a
 * report that cannot tell them apart blames the wrong party.
 */
export const SERP_RUN_REASONS = [
  'provider_returned_no_results',
  'provider_error',
  'quota_rate_limited',
  'stage_deadline_exhausted',
  'query_budget_exhausted',
  'not_started_due_to_global_cancel',
  'provider_not_configured',
  /** Every cluster was rejected or had no representative query: nothing was worth a call. */
  'no_eligible_clusters',
  /** An audit written before the run was recorded. */
  'not_recorded',
] as const;
export const serpRunReason = z.enum(SERP_RUN_REASONS);
export type SerpRunReason = z.infer<typeof serpRunReason>;

export const serpRun = z.object({
  /** `measured` — every planned call answered with results; `partial` — some did. */
  status: z.enum(['measured', 'partial', 'not_measured']),
  reason: serpRunReason.nullable(),
  planned: z.number().int().nonnegative(),
  /** Calls actually made, cache hits included. */
  executed: z.number().int().nonnegative(),
  with_results: z.number().int().nonnegative(),
  empty_results: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  stage_deadline_ms: z.number().int().nonnegative().nullable(),
  elapsed_ms: z.number().int().nonnegative().nullable(),
});
export type SerpRun = z.infer<typeof serpRun>;

export const notRecordedSerpRun: SerpRun = {
  status: 'not_measured',
  reason: 'not_recorded',
  planned: 0,
  executed: 0,
  with_results: 0,
  empty_results: 0,
  failed: 0,
  stage_deadline_ms: null,
  elapsed_ms: null,
};

/**
 * Whether the engine holds the site at all, asked with its own operators: `site:` and `host:`
 * over the whole host and `url:` over a sample of key pages. A control query on the bare
 * domain separates "the engine has nothing" from "the engine did not answer": an empty set on
 * every query means the first only when the control came back with results.
 */
export const searchIndexCheck = z.object({
  status: z.enum(['checked', 'not_checked']),
  /** Why the check did not run, or what it could not settle. `null` on a clean run. */
  reason_code: z.string().nullable(),
  checked_urls: z.number().int().nonnegative(),
  in_index_urls: z.number().int().nonnegative(),
  /** `null` when that query was not answered — never 0, which is a measured empty index. */
  site_found_total: z.number().int().nonnegative().nullable(),
  host_found_total: z.number().int().nonnegative().nullable(),
  control_ok: z.boolean(),
  collected_at: isoTimestamp.nullable(),
  sample: z.array(z.object({ url: z.string(), in_index: z.boolean() })),
});
export type SearchIndexCheck = z.infer<typeof searchIndexCheck>;

/**
 * The result page of the site's own name. `own` is decided at collection time against every
 * host spelling of the audited site, so a reader never has to guess whether `www.` counted.
 */
export const searchBrandQuery = z.object({
  query: z.string(),
  /** `latin` — the domain's name; `cyrillic` — the same name as the homepage Title writes it. */
  spelling: z.enum(['latin', 'cyrillic']),
  own_rank: z.number().int().positive().nullable(),
  depth_checked: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      rank: z.number().int().positive(),
      url: z.string(),
      domain: z.string(),
      own: z.boolean(),
    }),
  ),
});
export type SearchBrandQuery = z.infer<typeof searchBrandQuery>;

export const searchBrandCheck = z.object({
  /** The domain's name the queries were built from (`lumee` for `lumee.example`). */
  label: z.string(),
  collected_at: isoTimestamp.nullable(),
  /** Only the queries the engine answered; an unanswered one says nothing about the brand. */
  queries: z.array(searchBrandQuery),
});
export type SearchBrandCheck = z.infer<typeof searchBrandCheck>;

export type SearchIndexVerdict = 'not_indexed' | 'partial' | 'indexed' | 'unknown';

/**
 * One reading of the index check for every consumer — the findings, the plan's urgency and the
 * visibility finding it replaces must never disagree about whether the site is indexed.
 */
export function searchIndexVerdictOf(index: SearchIndexCheck | null | undefined): {
  verdict: SearchIndexVerdict;
  share: number | null;
  /** Nothing indexed yet: moving a URL or renaming a page now costs nothing. */
  windowBeforeIndexing: boolean;
} {
  if (index === null || index === undefined || index.status !== 'checked') {
    return { verdict: 'unknown', share: null, windowBeforeIndexing: false };
  }
  if (index.checked_urls === 0) {
    return { verdict: 'unknown', share: null, windowBeforeIndexing: false };
  }
  const share = index.in_index_urls / index.checked_urls;
  const siteEmpty = index.site_found_total === 0 && index.host_found_total === 0;
  if (index.in_index_urls === 0 && index.control_ok && siteEmpty) {
    return { verdict: 'not_indexed', share, windowBeforeIndexing: true };
  }
  const answered = index.in_index_urls > 0 || index.control_ok || (index.site_found_total ?? 0) > 0;
  if (answered && share < searchIndexPolicy.partialShareBelow) {
    return {
      verdict: 'partial',
      share,
      windowBeforeIndexing: share < searchIndexPolicy.windowShareBelow,
    };
  }
  return answered
    ? { verdict: 'indexed', share, windowBeforeIndexing: false }
    : { verdict: 'unknown', share, windowBeforeIndexing: false };
}

/**
 * One checked query. A site that does not appear says exactly that — `best_rank` stays null
 * and `not_found_within_top` records how deep we actually looked, because a public audit
 * cannot distinguish "rank 51" from "not ranked at all" (CP3 § 21).
 */
export const serpQuery = z.object({
  query: z.string(),
  normalized: z.string(),
  cluster_id: z.string().nullable(),
  /**
   * Null in an audit written before R2: those runs selected by head-query confidence and
   * never recorded a reason, and inventing one now would credit them with a decision they
   * did not make.
   */
  selection_reason: serpSelectionReason.nullable().default(null),
  engine: searchEngine,
  region_id: z.string(),
  mode: z.enum(['sync', 'deferred']),
  collected_at: isoTimestamp,
  cache_hit: z.boolean(),
  /** Organic results actually returned — the window every position is stated against. */
  depth_checked: z.number().int().nonnegative(),
  found_total: z.number().int().nonnegative().nullable(),
  results: z.array(serpResult),
  site_positions: z.array(z.object({ rank: z.number().int().positive(), url: z.string() })),
  best_rank: z.number().int().positive().nullable(),
  not_found_within_top: z.number().int().positive().nullable(),
  evidence_ref: z.string().nullable(),
});
export type SerpQueryRecord = z.infer<typeof serpQuery>;

export const landingSignal = z.object({
  code: z.string(),
  weight: z.number(),
  contribution: z.number(),
  detail: z.string().nullable(),
});

export const landingMapping = z.object({
  cluster_id: z.string(),
  /**
   * `no_confident_landing` (landing_map@2) is the answer the model owes the reader when the
   * best candidate contradicts the query's subject, or simply is not a confident answer.
   * Naming the least-bad page would read as a recommendation; this does not.
   */
  status: z.enum(['primary', 'secondary_only', 'none', 'ambiguous', 'no_confident_landing']),
  primary_url: z.string().nullable(),
  secondary_urls: z.array(z.string()),
  score: z.number().min(0).max(1),
  runner_up_url: z.string().nullable(),
  runner_up_score: z.number().min(0).max(1).nullable(),
  confidence: z.number().min(0).max(1),
  source: z.enum(['rule', 'ai', 'serp']),
  signals: z.array(landingSignal),
  /** Set when the mapped page cannot rank at all: noindex, canonical elsewhere, blocked. */
  indexability_block: z.string().nullable(),
  /**
   * The winner both misses a term the query discriminates on and leads with one of its own —
   * a video query answered by a photo page. Defaults to `false` so audits written before
   * landing_map@2 still parse; they simply never observed the conflict.
   */
  subject_conflict: z.boolean().default(false),
  /** The terms behind `subject_conflict`, so the reader can see the disagreement. */
  conflict_terms: z.array(z.string()).default([]),
  /**
   * The one mapping decision every section reads (`landing_map@4`). `rejected` — the cluster is
   * not this site's demand, so no page is proposed for it; `needs_manual_review` — candidates
   * exist but none may be named. `null` on older audits.
   */
  state: z
    .enum(['mapped', 'ambiguous', 'no_landing', 'rejected', 'needs_manual_review'])
    .nullable()
    .optional(),
  /**
   * Pages in contention, strongest first: the primary when there is one, then the alternatives.
   * The only candidate list a report section may print for this cluster.
   */
  candidate_urls: z.array(z.string()).optional(),
});
export type LandingMapping = z.infer<typeof landingMapping>;

export const cannibalizationRisk = z.object({
  cluster_id: z.string(),
  /**
   * `landing_overlap_risk` — several internal pages are equally plausible candidates, read
   * off the crawl. `observed_cannibalization` — two or more URLs of the site were actually
   * seen ranking for the cluster. Only the second is evidence that pages are competing in
   * the index, and CP3 can rarely produce it. The default keeps audits written before this
   * distinction honest: they only ever measured the risk (polish § 4).
   */
  kind: z
    .enum(['landing_overlap_risk', 'observed_cannibalization'])
    .default('landing_overlap_risk'),
  urls: z.array(z.string()),
  /**
   * `close_mapping_scores`, `multiple_ranking_urls`, `overlapping_titles`.
   */
  reason_codes: z.array(z.string()),
  score_gap: z.number().nullable(),
  /** URLs of the audited site actually observed in the checked result page. */
  ranking_urls: z.array(z.string()).default([]),
});
export type CannibalizationRisk = z.infer<typeof cannibalizationRisk>;

export const serpIntentStatus = z.enum(SERP_INTENT_STATUSES);
export type SerpIntentStatus = z.infer<typeof serpIntentStatus>;

export const pageArchitectureAction = z.enum(PAGE_ARCHITECTURE_ACTIONS);
export type PageArchitectureAction = z.infer<typeof pageArchitectureAction>;

/**
 * What the two result pages actually showed. The whole point of the record: `shared_intent` is
 * a claim about the search engine, and a reader must be able to check it without trusting us —
 * which queries were asked, how many results each side returned, which URLs and domains came
 * back on both, and when.
 */
export const serpIntentEvidence = z.object({
  /** The checked queries the comparison was taken over, per side. */
  queries_a: z.array(z.string()).default([]),
  queries_b: z.array(z.string()).default([]),
  /** False when that side's result page was never bought. The commonest reason for silence. */
  serp_checked_a: z.boolean(),
  serp_checked_b: z.boolean(),
  /** Organic results each side carried — the two denominators behind the ratios. */
  results_a: z.number().int().nonnegative(),
  results_b: z.number().int().nonnegative(),
  /** `min(results_a, results_b)`: the window both sides were compared inside. */
  compared_results: z.number().int().nonnegative(),
  /** Result URLs present on both sides. The primary evidence; nothing substitutes for it. */
  shared_urls: z.array(z.string()).default([]),
  /** Domains present on both sides. Corroboration only — big domains rank for everything. */
  shared_domains: z.array(z.string()).default([]),
  url_jaccard: z.number().min(0).max(1),
  domain_jaccard: z.number().min(0).max(1),
  /**
   * Whether the two result sets are made of the same kind of page, where that was measured.
   * `unknown` whenever too few results carried a type — never `conflict`, which is a finding.
   */
  page_type_agreement: z.enum(['agree', 'conflict', 'unknown']).default('unknown'),
  intent_a: searchIntent,
  intent_b: searchIntent,
  /** `unknown` when either side's intent is itself unknown or mixed — not a disagreement. */
  intent_agreement: z.enum(['agree', 'conflict', 'unknown']).default('unknown'),
  /** SERP provider and the newest `collected_at` of the compared result pages. */
  provider: z.string().nullable().default(null),
  collected_at: isoTimestamp.nullable().default(null),
  /**
   * Why no verdict was reached: `serp_not_checked_a`, `serp_not_checked_b`,
   * `too_few_results`, `mixed_result_types`, `intent_conflict`, `overlap_between_thresholds`.
   * Empty on a pair that reached one.
   */
  blockers: z.array(z.string()).default([]),
});
export type SerpIntentEvidence = z.infer<typeof serpIntentEvidence>;

export const pageArchitectureRecommendation = z.object({
  action: pageArchitectureAction,
  /**
   * `one_landing_serves_both`, `two_landings_same_page_type`, `two_landings_differ_by_page_type`,
   * `observed_cannibalization`, `one_page_two_intents`, `landings_already_separate`,
   * `confidence_below_action_bar`, `no_landing_mapped`.
   */
  reason_codes: z.array(z.string()).default([]),
  /** Pages of the audited site the action is about. Every one of them exists in the crawl. */
  landing_urls: z.array(z.string()).default([]),
  /** The cluster whose landing stays, on a merge. `null` whenever nothing is being merged. */
  primary_cluster_id: z.string().nullable().default(null),
});
export type PageArchitectureRecommendation = z.infer<typeof pageArchitectureRecommendation>;

/**
 * R4. One pair of clusters, and what the search engine's own result pages say about whether
 * the site needs two pages for them.
 *
 * This is a fourth state next to the three the audit already had, and it replaces none of
 * them. `landing_overlap_risk` is about our pages (two candidates, read off the crawl).
 * `observed_cannibalization` is about our pages in the index (two of our URLs actually seen).
 * `shared_intent` is about the *demand*: the engine answers both queries with the same set of
 * pages, so a second landing is unlikely to earn its place — a conclusion that holds whether
 * or not the site has one page, two pages, or none.
 *
 * The pair is stored once, in canonical order (`cluster_a_id < cluster_b_id`), so A-B and B-A
 * cannot both appear and disagree.
 */
export const serpIntentRelation = z.object({
  cluster_a_id: z.string(),
  cluster_b_id: z.string(),
  status: serpIntentStatus,
  /** 0..1, reproducible from `evidence` and `serp_intent@1`'s stated weights. */
  confidence: z.number().min(0).max(1),
  evidence: serpIntentEvidence,
  recommendation: pageArchitectureRecommendation,
});
export type SerpIntentRelation = z.infer<typeof serpIntentRelation>;

export const clusterDemand = z.object({
  version: z.string(),
  /** Frequency the provider reported for the cluster's head query. A measured number. */
  primary_query_frequency: z.number().int().nonnegative(),
  keyword_count: z.number().int().nonnegative(),
  /**
   * Ordering index only. Related Wordstat frequencies overlap, so their sum is not a count
   * of anything; this damps the tail deliberately and must never be shown as searches.
   */
  cluster_demand_index: z.number().nonnegative(),
  level: demandLevel,
  frequency_metric: z.string(),
});
export type ClusterDemand = z.infer<typeof clusterDemand>;

/**
 * Why a cluster is, or is not, treated as this site's own. The report shows this instead of
 * quietly dropping doubtful semantics: a rejected cluster stays in the data as evidence of
 * what the expansion returned and why it was not acted on (polish § 2).
 */
export const clusterRelevanceRecord = z.object({
  version: z.string().default(''),
  status: z.enum(['confirmed', 'ambiguous', 'rejected']).default('ambiguous'),
  confidence: z.number().min(0).max(1).default(0),
  /** Confirmed AND confident enough to become a recommendation. */
  recommendation_eligible: z.boolean().default(false),
  signals: z
    .array(
      z.object({
        code: z.string(),
        weight: z.number(),
        detail: z.string().nullable().default(null),
      }),
    )
    .default([]),
  /** `no_product_signal`, `intent_unknown`, `head_query_irrelevant`, … */
  blockers: z.array(z.string()).default([]),
  /**
   * Why a confirmed cluster may not become an action: `single_strong_signal`,
   * `confidence_below_recommendation_bar`, `unknown_intent_confidence_bar`. Empty on a
   * cluster that passed, and — on an audit written before `cluster_relevance@2` — empty
   * because that run never asked the question, not because the cluster passed it.
   */
  recommendation_blockers: z.array(z.string()).default([]),
  /** `query_quality@1` class of the head query. */
  query_class: queryQualityClass.nullable().optional(),
  /** What kind of pages answered the head query, when a result page was checked. */
  serp_content: z
    .object({
      class: serpContentClass,
      results: z.number().int().nonnegative(),
      media_share: z.number().min(0).max(1),
      adult_share: z.number().min(0).max(1),
      tool_share: z.number().min(0).max(1),
      category_share: z.number().min(0).max(1),
      sample_domains: z.array(z.string()).default([]),
    })
    .nullable()
    .optional(),
});
export type ClusterRelevanceRecord = z.infer<typeof clusterRelevanceRecord>;

const defaultClusterRelevance = {
  version: '',
  status: 'ambiguous' as const,
  confidence: 0,
  recommendation_eligible: false,
  signals: [],
  blockers: [],
  recommendation_blockers: [],
};

export const keywordCluster = z.object({
  cluster_id: z.string(),
  label: z.string(),
  primary_keyword: z.string(),
  keywords: z.array(z.string()),
  representative_queries: z.array(z.string()),
  intent: searchIntent,
  intent_confidence: z.number().min(0).max(1),
  intent_source: z.enum(['rule', 'ai', 'serp_refined']),
  demand: clusterDemand,
  dynamics: keywordDynamics.nullable(),
  region_distribution: regionDistribution.nullable(),
  serp_queries: z.array(z.string()),
  best_rank: z.number().int().positive().nullable(),
  ranking_urls: z.array(z.string()),
  not_found_within_top: z.number().int().positive().nullable(),
  landing: landingMapping.nullable(),
  coverage: coverageStatus,
  coverage_reasons: z.array(z.string()),
  cannibalization: cannibalizationRisk.nullable(),
  /**
   * Audits written before cluster_relevance@1 carry the default: `ambiguous`, no signals.
   * That is the correct reading of them — they never asked the question.
   */
  relevance: clusterRelevanceRecord.default(defaultClusterRelevance),
  opportunity_id: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  /** `lexical`, `intent`, `serp_overlap`, `ai_adjudicated`. */
  evidence_codes: z.array(z.string()),
  algorithm_version: z.string(),
});
export type KeywordCluster = z.infer<typeof keywordCluster>;

export const opportunityReason = z.object({
  code: z.string(),
  params: z.record(z.unknown()).optional(),
});

export const searchOpportunity = z.object({
  id: z.string(),
  cluster_id: z.string(),
  cluster_label: z.string(),
  type: opportunityType,
  level: opportunityLevel,
  score: z.number().min(0).max(100),
  version: z.string(),
  inputs: z.object({
    demand: demandLevel,
    visibility: visibilityBand,
    landing: landingState,
    technical: technicalReadiness,
  }),
  /** Named points behind `score`; the UI renders this instead of an unexplained number. */
  breakdown: z.array(z.object({ code: z.string(), points: z.number() })),
  /**
   * The explainable inputs, each either measured or explicitly not measured. `known: false`
   * is the honest answer for a cluster whose result page was never requested — better than a
   * zero that reads as "the site does not rank" (opportunity@2).
   */
  components: z
    .array(
      z.object({
        code: z.string(),
        value: z.number().nullable(),
        label: z.string(),
        known: z.boolean(),
      }),
    )
    .default([]),
  /** Why the level was held below what the raw score would give: `relevance_confidence`, … */
  level_caps: z.array(z.string()).default([]),
  reasons: z.array(opportunityReason),
  effort: effortSize,
  primary_keyword: z.string(),
  primary_query_frequency: z.number().int().nonnegative(),
  landing_url: z.string().nullable(),
  best_rank: z.number().int().positive().nullable(),
  not_found_within_top: z.number().int().positive().nullable(),
});
export type SearchOpportunity = z.infer<typeof searchOpportunity>;

/**
 * Domains seen in the checked SERPs. Discovery only: CP3 does not crawl or judge them, so
 * nothing here says a competitor is better at anything (CP3 § 22).
 */
export const discoveredCompetitor = z.object({
  domain: z.string(),
  appearances: z.number().int().nonnegative(),
  queries: z.array(z.string()),
  cluster_ids: z.array(z.string()),
  best_rank: z.number().int().positive(),
  avg_rank: z.number(),
  /** Sum of 1/rank over the checked queries. A visibility proxy, not a traffic estimate. */
  visibility_proxy: z.number(),
});
export type DiscoveredCompetitor = z.infer<typeof discoveredCompetitor>;

export const providerCallSummary = z.object({
  provider: z.string(),
  operation: z.string(),
  requested: z.number().int().nonnegative(),
  executed: z.number().int().nonnegative(),
  cache_hits: z.number().int().nonnegative(),
  failures: z.number().int().nonnegative(),
  estimated_cost_rub: z.number(),
  estimated_cost_usd: z.number(),
  cost_basis: z.enum(['provider_reported', 'estimated']),
  pricing_snapshot_version: z.string(),
  avg_latency_ms: z.number().nullable(),
});
export type ProviderCallSummary = z.infer<typeof providerCallSummary>;

/**
 * Whether the evidence behind Search Coverage is enough to state it as a number.
 * `insufficient_evidence` carries no value at all: a coverage figure built on unchecked result
 * pages and uncrawled landings describes the gaps in the audit, not the site.
 */
export const coverageSufficiency = z.object({
  version: z.string(),
  state: z.enum(['measured', 'low_confidence', 'insufficient_evidence']),
  /** `serp_not_measured`, `serp_share_below_bar`, `landing_crawl_below_bar`, … */
  reasons: z.array(z.string()),
  clusters_scored: z.number().int().nonnegative(),
  serp_checked_clusters: z.number().int().nonnegative(),
  /** Confirmed clusters that were eligible for a SERP call — the SERP denominator. */
  serp_eligible_clusters: z.number().int().nonnegative(),
  /** `null` when the crawl recorded no key-page lane (audits before `key_pages@1`). */
  landing_candidates_known: z.number().int().nonnegative().nullable(),
  landing_candidates_crawled: z.number().int().nonnegative().nullable(),
  /** Share of scored clusters whose landing mapping would not commit to a page. */
  mapping_uncertain_share: z.number().min(0).max(1).nullable(),
});
export type CoverageSufficiency = z.infer<typeof coverageSufficiency>;

export const searchCoverageScore = z.object({
  version: z.string(),
  /**
   * 0..100, higher is better: how much of the measured demand the site actually covers.
   * `null` whenever `sufficiency.state` is `insufficient_evidence`.
   */
  value: z.number().min(0).max(100).nullable(),
  sufficiency: coverageSufficiency.nullable().default(null),
  contributions: z.array(
    z.object({
      code: z.string(),
      clusters: z.number().int().nonnegative(),
      weight: z.number(),
      credit: z.number(),
    }),
  ),
  /** Clusters the score was computed from; a score over three clusters is not a verdict. */
  clusters_scored: z.number().int().nonnegative(),
  clusters_total: z.number().int().nonnegative(),
  /**
   * Clusters left out of the denominator because their relevance was never confirmed.
   * Unconfirmed semantics must not lower a site's coverage: the site is not failing to serve
   * demand that was never shown to be its own (search_coverage@2).
   */
  clusters_excluded: z.number().int().nonnegative().default(0),
  exclusions: z
    .array(z.object({ code: z.string(), clusters: z.number().int().nonnegative() }))
    .default([]),
});
export type SearchCoverageScore = z.infer<typeof searchCoverageScore>;

export const searchFreshness = z.object({
  collected_at: isoTimestamp.nullable(),
  oldest_evidence_at: isoTimestamp.nullable(),
  newest_evidence_at: isoTimestamp.nullable(),
  /** True when at least one piece of evidence came out of the cache. */
  from_cache: z.boolean(),
});

export const searchLimits = z.object({
  budget_version: z.string(),
  seeds_requested: z.number().int().nonnegative(),
  seeds_used: z.number().int().nonnegative(),
  expansion_calls_allowed: z.number().int().nonnegative(),
  serp_queries_allowed: z.number().int().nonnegative(),
  serp_depth: z.number().int().nonnegative(),
  /** True when enrichment stopped early; the audit stays valid and says so (CP3 § 32). */
  budget_limit_reached: z.boolean(),
  /** Stable codes for what was cut short: `serp_budget`, `cost_ceiling`, `wall_clock`, … */
  stopped_by: z.array(z.string()),
});

export const searchIntelligenceData = z.object({
  settings: searchSettings,
  versions: z.object({
    topics: z.string(),
    seeds: z.string(),
    normalization: z.string(),
    relevance: z.string(),
    cluster_relevance: z.string().default(''),
    intent: z.string(),
    clustering: z.string(),
    demand: z.string(),
    landing_mapping: z.string(),
    /**
     * `serp_intent@1` (R4). Empty on an audit written before it: that run compared no result
     * pages against each other, so its empty `intent_relations` means "never asked", and the
     * report must say so rather than showing a site with no overlapping demand.
     */
    serp_intent: z.string().default(''),
    coverage: z.string(),
    opportunity: z.string(),
    provider_cache: z.string(),
  }),
  topics: z.array(siteTopic),
  seeds: z.array(seedQuery),
  seed_rejections: z.array(seedRejection).default([]),
  keywords: z.array(keywordCandidate),
  clusters: z.array(keywordCluster),
  serp: z.array(serpQuery),
  serp_run: serpRun.default(notRecordedSerpRun),
  /** `null` on an audit that did not run the index check, or ran before it existed. */
  index: searchIndexCheck.nullable().default(null),
  /** `null` when the brand was not asked: no usable name, no provider, or an older audit. */
  brand: searchBrandCheck.nullable().default(null),
  landing_mappings: z.array(landingMapping),
  cannibalization: z.array(cannibalizationRisk),
  /** R4. Pairs of clusters the SERP was asked about, in canonical order. */
  intent_relations: z.array(serpIntentRelation).default([]),
  opportunities: z.array(searchOpportunity),
  competitors: z.array(discoveredCompetitor),
  coverage_score: searchCoverageScore.nullable(),
  provider_summary: z.array(providerCallSummary),
  freshness: searchFreshness,
  limits: searchLimits,
  /** Counts the report quotes instead of re-deriving them from the arrays. */
  summary: z.object({
    topics: z.number().int().nonnegative(),
    seeds: z.number().int().nonnegative(),
    keywords_collected: z.number().int().nonnegative(),
    keywords_relevant: z.number().int().nonnegative(),
    keywords_ambiguous: z.number().int().nonnegative(),
    keywords_irrelevant: z.number().int().nonnegative(),
    clusters: z.number().int().nonnegative(),
    clusters_high_demand: z.number().int().nonnegative(),
    /** The confirmation ladder, so the report can state the denominator it used. */
    clusters_confirmed: z.number().int().nonnegative().default(0),
    clusters_ambiguous: z.number().int().nonnegative().default(0),
    clusters_rejected: z.number().int().nonnegative().default(0),
    clusters_recommendation_eligible: z.number().int().nonnegative().default(0),
    serp_queries_checked: z.number().int().nonnegative(),
    /**
     * SERP coverage over the clusters the report shows. The two add up to `clusters`, and
     * `serp_skipped_reasons` says why each unchecked one was not checked.
     */
    serp_clusters_checked: z.number().int().nonnegative().default(0),
    serp_clusters_skipped: z.number().int().nonnegative().default(0),
    serp_selection: z
      .array(z.object({ code: serpSelectionReason, clusters: z.number().int().nonnegative() }))
      .default([]),
    serp_skipped_reasons: z
      .array(z.object({ code: serpSkipReason, clusters: z.number().int().nonnegative() }))
      .default([]),
    /** `null` when no result page was measured: "0 in the Top-10" would be a claim. */
    queries_in_top_3: z.number().int().nonnegative().nullable(),
    queries_in_top_10: z.number().int().nonnegative().nullable(),
    queries_in_top_20: z.number().int().nonnegative().nullable(),
    queries_not_found: z.number().int().nonnegative().nullable(),
    /** Highest single provider-reported frequency among the head queries. Never a sum. */
    max_primary_frequency: z.number().int().nonnegative(),
    landings_strong: z.number().int().nonnegative(),
    landings_weak: z.number().int().nonnegative(),
    landings_missing: z.number().int().nonnegative(),
    landings_conflicting: z.number().int().nonnegative(),
    /** Clusters where several internal pages are candidates — a risk, not an observation. */
    landing_overlap_risks: z.number().int().nonnegative().default(0),
    /** Clusters where two URLs of the site were actually seen ranking. */
    observed_cannibalization: z.number().int().nonnegative().default(0),
    /**
     * R4. Cluster pairs by what the compared result pages supported. The three add up to
     * `intent_relations.length`, and all three are 0 on an audit that never compared any —
     * which `versions.serp_intent === ''` is what distinguishes from a site with no overlaps.
     */
    shared_intent_pairs: z.number().int().nonnegative().default(0),
    separate_intent_pairs: z.number().int().nonnegative().default(0),
    insufficient_intent_pairs: z.number().int().nonnegative().default(0),
    opportunities_high: z.number().int().nonnegative(),
  }),
});
export type SearchIntelligenceData = z.infer<typeof searchIntelligenceData>;
