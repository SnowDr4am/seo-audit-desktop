import {
  opportunityPolicy,
  type CoverageStatus,
  type DemandLevel,
  type LandingState,
  type OpportunityLevel,
  type OpportunityType,
  type TechnicalReadiness,
  type VisibilityBand,
} from '@scanner/config';
import type { LandingMapping, SearchOpportunity } from '@scanner/report-schema';

/**
 * The opportunity model: demand × current visibility × landing coverage × technical
 * readiness, added up from named points. Deterministic and versioned, so the same audit
 * ranks the same way twice and the report can show *why* a number is what it is instead of
 * asking the reader to trust it (CP3 § 27).
 *
 * opportunity@2 makes relevance a **gate** rather than a weight. In @1 an unconfirmed
 * cluster with an enormous Wordstat number still cleared VERY HIGH, because demand was a
 * multiplier over a gap that is always large when the site has no page and does not rank —
 * the two things that are trivially true of semantics that has nothing to do with the site.
 * Now a cluster that is not recommendation-eligible produces no opportunity at all, and
 * among those that are, the *level* is capped by how confident the confirmation was and by
 * whether the conclusion rests on something we actually measured. Demand still orders the
 * survivors; it can no longer promote a stranger (polish § 5).
 */
export const OPPORTUNITY_VERSION = opportunityPolicy.version;

/**
 * A cluster whose SERP was never requested is not "not found": nobody looked. @1 collapsed
 * the two, which paid 45 visibility points for a question the audit never asked.
 */
export function visibilityFor(
  bestRank: number | null,
  notFoundWithinTop: number | null,
  serpChecked = true,
): VisibilityBand {
  if (bestRank !== null) {
    if (bestRank <= 3) return 'top_3';
    if (bestRank <= 10) return 'top_10';
    if (bestRank <= 20) return 'top_20';
    return 'top_50';
  }
  if (!serpChecked && notFoundWithinTop === null) return 'not_checked';
  return 'not_found';
}

/**
 * The page an action on this cluster lands on. A `secondary_only` mapping still names one — the
 * best of the candidates — and dropping it was how "optimize the existing page" came to be
 * printed next to "Где: новая страница".
 */
export function landingTargetOf(landing: LandingMapping | null): string | null {
  if (landing === null) return null;
  if (landing.status === 'primary') return landing.primary_url;
  if (landing.status === 'secondary_only') return landing.secondary_urls[0] ?? null;
  return null;
}

/**
 * Coverage is the reconciled verdict, so it decides first. Reading `landing.status` ahead of
 * it produced "resolve cannibalization" for clusters whose coverage had already concluded the
 * site has no page at all — a recommendation to disentangle two pages that are not there.
 */
export function landingStateFor(
  landing: LandingMapping | null,
  coverage: CoverageStatus,
): LandingState {
  if (coverage === 'observed_cannibalization') return 'conflicting';
  if (coverage === 'cannibalization_risk') return 'overlapping';
  if (coverage === 'no_dedicated_landing') return 'missing';
  if (landing === null || landing.status === 'none') return 'missing';
  if (landing.status === 'no_confident_landing') return 'missing';
  if (landing.status === 'ambiguous') return 'overlapping';
  if (landingTargetOf(landing) === null) return 'missing';
  if (landing.status === 'secondary_only') return 'weak';
  return coverage === 'covered_strong' ? 'strong' : 'weak';
}

export function technicalReadinessFor(
  landing: LandingMapping | null,
  landingFindings: { severity: string }[],
): TechnicalReadiness {
  if (landingTargetOf(landing) === null) return 'not_applicable';
  if (landing !== null && landing.indexability_block !== null) return 'blocked';
  const serious = landingFindings.some(
    (finding) => finding.severity === 'critical' || finding.severity === 'high',
  );
  return serious ? 'issues' : 'ready';
}

/**
 * The recommended action follows from the shape of the gap, not from a model's opinion. A
 * blocked page is an indexability fix whatever the demand; a missing page is a new page.
 */
export function opportunityTypeFor(input: {
  visibility: VisibilityBand;
  landing: LandingState;
  technical: TechnicalReadiness;
  demand: DemandLevel;
}): OpportunityType {
  if (input.technical === 'blocked') return 'fix_indexability';
  // Only an observed overlap in the result page earns the word "cannibalization"; a pair of
  // internal candidates earns a check of how their intents are split.
  if (input.landing === 'conflicting') return 'resolve_cannibalization';
  if (input.landing === 'overlapping') return 'separate_landing_intents';
  if (input.landing === 'missing') {
    return input.demand === 'low' ? 'expand_topic' : 'create_landing';
  }
  if (input.visibility === 'top_3') return 'monitor';
  if (input.visibility === 'top_20' || input.visibility === 'top_10') return 'push_near_top';
  return 'optimize_existing';
}

const LEVEL_ORDER: OpportunityLevel[] = ['low', 'medium', 'high', 'very_high'];

const levelFor = (score: number): OpportunityLevel => {
  for (const entry of opportunityPolicy.levels) {
    if (score >= entry.minScore) return entry.level;
  }
  return 'low';
};

const capLevel = (level: OpportunityLevel, cap: OpportunityLevel): OpportunityLevel =>
  LEVEL_ORDER.indexOf(level) <= LEVEL_ORDER.indexOf(cap) ? level : cap;

const capForRelevance = (confidence: number): OpportunityLevel => {
  for (const entry of opportunityPolicy.levelCaps) {
    if (confidence >= entry.minRelevanceConfidence) return entry.maxLevel;
  }
  return 'medium';
};

/**
 * The gap arithmetic, shared by the scored opportunity and by the selection priority that
 * decides which clusters get a result page bought for them. One function, so the two can
 * never drift into two different opinions of what an opportunity is worth.
 */
const gapPointsFor = (input: {
  visibility: VisibilityBand;
  landing: LandingState;
  technical: TechnicalReadiness;
}): { code: string; points: number }[] => [
  { code: 'visibility_gap', points: opportunityPolicy.visibilityPoints[input.visibility] },
  { code: 'landing', points: opportunityPolicy.landingPoints[input.landing] },
  { code: 'technical', points: opportunityPolicy.technicalPoints[input.technical] },
];

const scoreOf = (gap: { points: number }[], demand: DemandLevel): number => {
  const gapTotal = Math.min(
    100,
    gap.reduce((sum, entry) => sum + entry.points, 0),
  );
  return Math.max(0, Math.min(100, Math.round(gapTotal * opportunityPolicy.demandFactor[demand])));
};

/** The most any visibility band is worth, so the priority below is an upper bound. */
const MAX_VISIBILITY_POINTS = Math.max(...Object.values(opportunityPolicy.visibilityPoints));

export type SerpSelectionPriority = { score: number; level: OpportunityLevel };

/**
 * Which clusters are worth the most expensive call in the audit, decided before that call is
 * made. Two-wave SERP (R2) has to rank clusters while visibility is still unknown, and the
 * scored level cannot do that job: `visibilityPoints.not_checked` is deliberately the low
 * band, so scoring an unchecked cluster and then selecting on the result would let the
 * unchecked-ness of a cluster be the reason it stays unchecked.
 *
 * So this scores the *ceiling* instead: the same arithmetic with visibility at the highest
 * band any result page could put it in. It answers "could this cluster still turn out to
 * matter", which is exactly the question a purchase decision asks, and it never depends on
 * the answer it is trying to buy. Relevance still caps it — a cluster the confirmation model
 * is unsure about is not promoted by a ceiling — but `unprovenConclusionMaxLevel` does not
 * apply: that cap exists to keep an unmeasured conclusion quiet in the report, and this
 * number never reaches the report.
 */
export function serpSelectionPriorityFor(input: {
  demand: DemandLevel;
  landing: LandingState;
  technical: TechnicalReadiness;
  relevanceConfidence: number;
}): SerpSelectionPriority {
  const gap = [
    { code: 'visibility_ceiling', points: MAX_VISIBILITY_POINTS },
    { code: 'landing', points: opportunityPolicy.landingPoints[input.landing] },
    { code: 'technical', points: opportunityPolicy.technicalPoints[input.technical] },
  ];
  const score = scoreOf(gap, input.demand);
  return {
    score,
    level: capLevel(levelFor(score), capForRelevance(input.relevanceConfidence)),
  };
}

export type OpportunityInput = {
  id: string;
  clusterId: string;
  clusterLabel: string;
  primaryKeyword: string;
  primaryFrequency: number;
  demand: DemandLevel;
  visibility: VisibilityBand;
  landing: LandingState;
  technical: TechnicalReadiness;
  landingUrl: string | null;
  bestRank: number | null;
  notFoundWithinTop: number | null;
  /** Confirmation confidence for the cluster. The gate has already been passed. */
  relevanceConfidence: number;
  /**
   * False when part of the conclusion was never measured — an unchecked result page, or a
   * landing the mapper itself would not commit to. Such an opportunity is still real; it is
   * just not allowed to be the loudest thing in the report.
   */
  conclusionProven: boolean;
  /** Search Coverage sufficiency of the audit this opportunity was built in. */
  evidenceSufficiency?: 'measured' | 'low_confidence' | 'insufficient_evidence';
  /** The crawl read too few of the known landings for "no page" to be the site's gap. */
  landingCrawlIncomplete?: boolean;
};

export function buildOpportunity(input: OpportunityInput): SearchOpportunity {
  const gap = gapPointsFor(input);
  const gapTotal = Math.min(
    100,
    gap.reduce((sum, entry) => sum + entry.points, 0),
  );
  const score = scoreOf(gap, input.demand);

  // The breakdown still adds up to the score, so the UI can show the arithmetic instead of
  // asking the reader to trust a number: the gap first, then what demand did to it.
  const points = [
    ...gap,
    { code: 'demand_scaling', points: Number((score - gapTotal).toFixed(2)) },
  ];

  const type = opportunityTypeFor({
    visibility: input.visibility,
    landing: input.landing,
    technical: input.technical,
    demand: input.demand,
  });

  const scoreLevel = levelFor(score);
  const relevanceCap = capForRelevance(input.relevanceConfidence);
  const cappedByRelevance = capLevel(scoreLevel, relevanceCap);
  const cappedByProof = input.conclusionProven
    ? cappedByRelevance
    : capLevel(cappedByRelevance, opportunityPolicy.unprovenConclusionMaxLevel);
  const createsPage = type === 'create_landing' || type === 'expand_topic';
  const evidenceShort =
    input.evidenceSufficiency === 'insufficient_evidence' ||
    (createsPage && input.landingCrawlIncomplete === true);
  const level = evidenceShort
    ? capLevel(cappedByProof, opportunityPolicy.insufficientEvidenceMaxLevel)
    : cappedByProof;

  const caps: string[] = [];
  if (cappedByRelevance !== scoreLevel) caps.push('relevance_confidence');
  if (cappedByProof !== cappedByRelevance) caps.push('conclusion_not_measured');
  if (level !== cappedByProof) {
    caps.push(
      createsPage && input.landingCrawlIncomplete === true
        ? 'landing_crawl_incomplete'
        : 'coverage_evidence_insufficient',
    );
  }

  const reasons: SearchOpportunity['reasons'] = [
    { code: `demand_${input.demand}`, params: { frequency: input.primaryFrequency } },
    {
      code: `visibility_${input.visibility}`,
      ...(input.bestRank === null
        ? input.notFoundWithinTop === null
          ? {}
          : { params: { checked_top: input.notFoundWithinTop } }
        : { params: { rank: input.bestRank } }),
    },
    {
      code: `landing_${input.landing}`,
      ...(input.landingUrl === null ? {} : { params: { url: input.landingUrl } }),
    },
    // No page, no technical state to report: "технически страница готова" beside "create a
    // landing" described a page that does not exist.
    ...(input.technical === 'not_applicable' ? [] : [{ code: `technical_${input.technical}` }]),
    ...caps.map((code) => ({ code: `capped_${code}` })),
  ];

  /**
   * Named components rather than one opaque number. Each is either a measurement or an
   * explicit "not measured"; nothing here invents precision the audit does not have.
   */
  const components: SearchOpportunity['components'] = [
    {
      code: 'relevance_confidence',
      value: input.relevanceConfidence,
      label: input.relevanceConfidence.toFixed(2),
      known: true,
    },
    { code: 'demand', value: null, label: input.demand, known: true },
    {
      code: 'visibility_gap',
      value: opportunityPolicy.visibilityPoints[input.visibility],
      label: input.visibility,
      known: input.visibility !== 'not_checked',
    },
    {
      code: 'landing_coverage',
      value: opportunityPolicy.landingPoints[input.landing],
      label: input.landing,
      known: true,
    },
    {
      code: 'technical_readiness',
      value:
        input.technical === 'not_applicable'
          ? null
          : opportunityPolicy.technicalPoints[input.technical],
      label: input.technical,
      known: input.technical !== 'not_applicable',
    },
    { code: 'effort', value: null, label: opportunityPolicy.effort[type], known: true },
    { code: 'final_priority', value: score, label: level, known: true },
  ];

  return {
    id: input.id,
    cluster_id: input.clusterId,
    cluster_label: input.clusterLabel,
    type,
    level,
    score,
    version: OPPORTUNITY_VERSION,
    inputs: {
      demand: input.demand,
      visibility: input.visibility,
      landing: input.landing,
      technical: input.technical,
    },
    breakdown: points,
    components,
    level_caps: caps,
    reasons,
    effort: opportunityPolicy.effort[type],
    primary_keyword: input.primaryKeyword,
    primary_query_frequency: input.primaryFrequency,
    landing_url: input.landingUrl,
    best_rank: input.bestRank,
    not_found_within_top: input.notFoundWithinTop,
  };
}
