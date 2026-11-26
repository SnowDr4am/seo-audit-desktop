/**
 * The opportunity model. Deterministic and versioned: the same audit must produce the same
 * ranking twice, and the report has to be able to explain each number as a sum of named
 * inputs rather than as a model's opinion (CP3 § 27).
 */
/**
 * `@3` changes nothing about how an opportunity is scored and everything about which
 * clusters reach the scorer. `@2` accepted every cluster the confirmation model marked
 * recommendation-eligible, and that mark was a restatement of "confirmed"; under
 * `cluster_relevance@2` it is a separate, stricter judgement, so a stored `@2` opportunity
 * list is not comparable with an `@3` one and must not be silently read as though it were.
 */
export const OPPORTUNITY_VERSION = 'opportunity@4';

export const VISIBILITY_BANDS = [
  'top_3',
  'top_10',
  'top_20',
  'top_50',
  'not_found',
  /**
   * The cluster never got a SERP call, so where the site stands is unknown. opportunity@1
   * reported these as `not_found`, which turned an unpaid-for question into a stated gap
   * (polish § 5).
   */
  'not_checked',
] as const;
export type VisibilityBand = (typeof VISIBILITY_BANDS)[number];

export const LANDING_STATES = [
  'strong',
  'weak',
  'missing',
  /** Two of the site's own pages are equally plausible candidates. A risk, not an observation. */
  'overlapping',
  /** Two URLs of the site were observed ranking for the cluster. */
  'conflicting',
] as const;
export type LandingState = (typeof LANDING_STATES)[number];

/**
 * `not_applicable` — there is no page to be technically ready: "technically ready" next to
 * "create a landing" described a page that does not exist.
 */
export const TECHNICAL_STATES = ['ready', 'issues', 'blocked', 'not_applicable'] as const;
export type TechnicalReadiness = (typeof TECHNICAL_STATES)[number];

export const OPPORTUNITY_LEVELS = ['low', 'medium', 'high', 'very_high'] as const;
export type OpportunityLevel = (typeof OPPORTUNITY_LEVELS)[number];

export const OPPORTUNITY_TYPES = [
  'create_landing',
  'optimize_existing',
  'push_near_top',
  'fix_indexability',
  /** Only for observed cannibalization: two URLs of the site actually ranked for the cluster. */
  'resolve_cannibalization',
  /**
   * For landing overlap risk the SERP showed to be two intents: the pages may be told apart.
   * Only the intent layer may leave an opportunity in this state (`reconcileIntentActions`).
   */
  'separate_landing_intents',
  'expand_topic',
  'monitor',
  /** Overlap on demand the SERP answers as one intent: one page, the other's signals merged in. */
  'consolidate_landing',
  /** Overlap the SERP did not settle: say which page answers the cluster, split nothing yet. */
  'clarify_landing_targeting',
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const EFFORT_SIZES = ['s', 'm', 'l'] as const;
export type EffortSize = (typeof EFFORT_SIZES)[number];

export type OpportunityPolicy = {
  version: string;
  /**
   * Demand scales the gap; it does not add to it. Adding demand as points would make a page
   * that already ranks third for a popular query look like a big opportunity, when in fact
   * there is almost nothing left to win there. An opportunity is *unrealized* potential, so
   * the model is `demand × gap` (CP3 § 27).
   */
  demandFactor: Record<'low' | 'medium' | 'high' | 'very_high', number>;
  /**
   * Points for the gap between where the site is and where it could be. A page already in
   * the Top-3 scores lowest; one sitting just outside the first page scores highest, because
   * that is where a push actually pays.
   */
  visibilityPoints: Record<VisibilityBand, number>;
  /** Points for how much work the gap represents. */
  landingPoints: Record<LandingState, number>;
  technicalPoints: Record<TechnicalReadiness, number>;
  /** Score at or above which each level starts. */
  levels: { level: OpportunityLevel; minScore: number }[];
  /** Effort attached to a recommendation type; shown, never folded into the score. */
  effort: Record<OpportunityType, EffortSize>;
  /** Opportunities carried into the report. The rest stay in the data. */
  /** Rows the report shows: a set of decisions, not a backlog. */
  maxReported: number;
  /**
   * Rows kept in the stored audit. Wider than `maxReported` on purpose — the data holds the
   * whole shortlist so a reader can look past the report — and bounded, so a site with a
   * thousand clusters cannot grow the audit without limit.
   */
  maxStored: number;
  /**
   * Cluster relevance confidence at or above which a level is not capped. Relevance is a
   * gate, not a weight: below the gate there is no opportunity at all, and just above it the
   * conclusion is still too soft to call VERY HIGH however large the demand (opportunity@2).
   */
  levelCaps: { minRelevanceConfidence: number; maxLevel: OpportunityLevel }[];
  /**
   * Ceiling applied when the conclusion behind the opportunity rests on something we did not
   * measure: an unchecked SERP, or a landing the mapper itself called ambiguous.
   */
  unprovenConclusionMaxLevel: OpportunityLevel;
  /**
   * Ceiling when Search Coverage itself was judged `insufficient_evidence`, or when "no page
   * for this cluster" was stated on a crawl that read too few of the known landings: the gap
   * may be the audit's, not the site's.
   */
  insufficientEvidenceMaxLevel: OpportunityLevel;
};

export const opportunityPolicy: OpportunityPolicy = {
  version: OPPORTUNITY_VERSION,
  demandFactor: { low: 0.25, medium: 0.5, high: 0.8, very_high: 1 },
  visibilityPoints: {
    not_found: 45,
    not_checked: 22,
    top_50: 40,
    top_20: 45,
    top_10: 25,
    top_3: 3,
  },
  landingPoints: { missing: 30, conflicting: 27, overlapping: 24, weak: 32, strong: 18 },
  technicalPoints: { blocked: 25, issues: 18, ready: 10, not_applicable: 10 },
  levels: [
    { level: 'very_high', minScore: 75 },
    { level: 'high', minScore: 58 },
    { level: 'medium', minScore: 38 },
    { level: 'low', minScore: 0 },
  ],
  effort: {
    create_landing: 'l',
    optimize_existing: 'm',
    push_near_top: 'm',
    fix_indexability: 's',
    resolve_cannibalization: 'm',
    separate_landing_intents: 's',
    expand_topic: 'l',
    monitor: 's',
    consolidate_landing: 'm',
    clarify_landing_targeting: 's',
  },
  maxReported: 15,
  maxStored: 50,
  levelCaps: [
    { minRelevanceConfidence: 0.8, maxLevel: 'very_high' },
    { minRelevanceConfidence: 0.62, maxLevel: 'high' },
    { minRelevanceConfidence: 0, maxLevel: 'medium' },
  ],
  unprovenConclusionMaxLevel: 'high',
  insufficientEvidenceMaxLevel: 'medium',
};

/**
 * What demand a landing has to answer to be worth keeping as it is. A landing whose own cluster
 * is asked fewer times a month than this is a page built for nobody: it earns more re-aimed at
 * live demand next to it than rewritten for the demand it was built for.
 */
export const landingDemandPolicy = {
  /** Head-query frequency (Wordstat, per month) below which a landing has no demand of its own. */
  landingMinDemand: 300,
  /** Unserved clusters named as candidates for the page to be re-aimed at. */
  maxNeighbourClusters: 3,
};
