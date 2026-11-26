import {
  coveragePolicy,
  demandPolicy,
  landingMappingPolicy,
  type CoverageStatus,
  type DemandLevel,
} from '@scanner/config';
import type {
  CannibalizationRisk,
  CoverageSufficiency,
  LandingMapping,
  PageRecord,
  SearchCoverageScore,
} from '@scanner/report-schema';
import { containment, contentTokens, normalizeQuery } from './normalize.js';
import { stableSnapshotOf } from './snapshot.js';

/**
 * Coverage answers "does the site answer this demand", and it is careful about how much it
 * claims. `covered_strong` means the site has a page that is clearly *about* the cluster and
 * is visible for it — an internal judgement. CP3 does not read competitors, so it can never
 * mean "better than the alternatives" (CP3 § 25).
 */
export const COVERAGE_VERSION = coveragePolicy.version;

export type CoverageInput = {
  landing: LandingMapping | null;
  bestRank: number | null;
  notFoundWithinTop: number | null;
  cannibalization: CannibalizationRisk | null;
  /** True when the cluster got no SERP check at all, so visibility is genuinely unknown. */
  serpChecked: boolean;
};

export type CoverageResult = { status: CoverageStatus; reasons: string[] };

export function classifyCoverage(input: CoverageInput): CoverageResult {
  const reasons: string[] = [];

  if (input.cannibalization !== null) {
    // Two statuses, because two very different things were observed. Only a cluster where
    // several of the site's URLs were actually seen in the result page may be described as
    // cannibalization; everything else is the site holding two plausible candidates, which
    // is a risk worth checking and nothing more (search_coverage@2, polish § 4).
    return {
      status:
        input.cannibalization.kind === 'observed_cannibalization'
          ? 'observed_cannibalization'
          : 'cannibalization_risk',
      reasons: ['multiple_candidate_landings', ...input.cannibalization.reason_codes],
    };
  }

  const landing = input.landing;
  if (landing === null || landing.status === 'none') {
    return { status: 'no_dedicated_landing', reasons: ['no_page_matches_cluster'] };
  }

  if (landing.status === 'no_confident_landing') {
    return {
      status: 'no_dedicated_landing',
      reasons: landing.subject_conflict
        ? ['landing_subject_conflict', ...landing.conflict_terms.slice(0, 4)]
        : ['no_confident_page_for_cluster'],
    };
  }

  if (landing.status === 'ambiguous') {
    // An ambiguous mapping is only a conflict when both candidates are plausible answers.
    // Two weak pages scoring alike is the same thing the cannibalization detector concluded
    // about them: the site has no page for this cluster. Reporting it as a conflict would
    // both overstate the problem and contradict `cannibalization`, which stays empty here.
    return landing.score >= coveragePolicy.cannibalizationMinScore
      ? { status: 'cannibalization_risk', reasons: ['close_mapping_scores'] }
      : { status: 'no_dedicated_landing', reasons: ['no_clear_page_for_cluster'] };
  }

  if (landing.indexability_block !== null) {
    // A page the engine may not index cannot cover anything, however relevant it reads.
    return { status: 'wrong_landing', reasons: [`landing_${landing.indexability_block}`] };
  }

  if (landing.status === 'secondary_only') {
    reasons.push('weak_topical_match');
    return { status: 'covered_weak', reasons };
  }

  const strongScore = landing.score >= coveragePolicy.strongScore;
  const strongRank = input.bestRank !== null && input.bestRank <= coveragePolicy.strongRank;

  if (strongScore) reasons.push('strong_topical_match');
  if (strongRank) reasons.push('ranks_in_top_10');
  if (!input.serpChecked) reasons.push('visibility_not_checked');

  if (strongScore || strongRank) return { status: 'covered_strong', reasons };
  return { status: 'covered_weak', reasons: [...reasons, 'partial_topical_match'] };
}

export type CannibalizationInput = {
  clusterId: string;
  clusterTokens: string[];
  /** Every page scored against the cluster, best first. */
  scores: { url: string; score: number }[];
  pages: PageRecord[];
  /** URLs of the audited site that ranked for the cluster's checked queries. */
  rankingUrls: string[];
};

/**
 * Two findings, kept apart on purpose (polish § 4).
 *
 * `landing_overlap_risk` — several of the site's own pages are equally plausible answers to
 * one cluster. Read off the crawl, and all the crawl can support. CP3 has no ranking history,
 * so it may not say the pages are displacing each other.
 *
 * `observed_cannibalization` — two or more URLs of the audited site were actually seen in the
 * checked result page for the cluster. That is ranking evidence, and only that earns the word.
 */
export function detectCannibalization(input: CannibalizationInput): CannibalizationRisk | null {
  const indexable = new Set(
    input.pages.filter((page) => page.indexable.value).map((page) => page.normalized_url),
  );
  // Both sides of a near-tie must be plausible answers, not merely above the floor.
  const candidates = input.scores.filter(
    (entry) => indexable.has(entry.url) && entry.score >= coveragePolicy.cannibalizationMinScore,
  );

  const reasons: string[] = [];
  const urls = new Set<string>();

  const [best, second] = candidates;
  if (
    best !== undefined &&
    second !== undefined &&
    best.score - second.score < landingMappingPolicy.ambiguityDelta
  ) {
    reasons.push('close_mapping_scores');
    urls.add(best.url);
    urls.add(second.url);
  }

  const ranking = [...new Set(input.rankingUrls)];
  if (ranking.length >= coveragePolicy.cannibalizationRankingUrls) {
    reasons.push('multiple_ranking_urls');
    for (const url of ranking) urls.add(url);
  }

  const titles = new Map<string, string[]>();
  for (const page of input.pages) {
    if (!indexable.has(page.normalized_url)) continue;
    const snapshot = stableSnapshotOf(page);
    if (snapshot === null || snapshot.title === null) continue;
    const tokens = contentTokens(normalizeQuery(snapshot.title));
    if (containment(input.clusterTokens, tokens) < 0.8) continue;
    const key = tokens.slice().sort().join(' ');
    titles.set(key, [...(titles.get(key) ?? []), page.normalized_url]);
  }
  for (const [, group] of titles) {
    if (group.length < 2) continue;
    reasons.push('overlapping_titles');
    for (const url of group) urls.add(url);
  }

  if (reasons.length === 0 || urls.size < 2) return null;

  const observed = reasons.includes('multiple_ranking_urls');

  return {
    cluster_id: input.clusterId,
    kind: observed ? 'observed_cannibalization' : 'landing_overlap_risk',
    urls: [...urls].sort(),
    reason_codes: [...new Set(reasons)].sort(),
    score_gap:
      best !== undefined && second !== undefined
        ? Number((best.score - second.score).toFixed(4))
        : null,
    ranking_urls: observed ? ranking.slice(0, 10) : [],
  };
}

export type ScoreClusterInput = {
  coverage: CoverageStatus;
  demandLevel: DemandLevel;
  bestRank: number | null;
  serpChecked: boolean;
  /** Confirmation verdict; only `confirmed` clusters are scored (search_coverage@2). */
  relevanceStatus: 'confirmed' | 'ambiguous' | 'rejected';
  /** Why an excluded cluster was excluded, so the report can show the denominator. */
  exclusionReason: string | null;
};

export type ScoreInput = {
  clusters: ScoreClusterInput[];
  /** `assessCoverageSufficiency`; `insufficient_evidence` leaves the score without a value. */
  sufficiency?: CoverageSufficiency | null;
};

const rankCreditFor = (rank: number | null): number => {
  if (rank === null) return 0;
  for (const band of coveragePolicy.rankCredit) {
    if (rank <= band.maxRank) return band.credit;
  }
  return 0;
};

/**
 * Search Coverage, 0..100, higher is better: of the demand we measured, how much does the
 * site actually answer. It is deliberately a *different* axis from the opportunity list — a
 * high coverage score and a high opportunity mean opposite things, so they never share a
 * number (CP3 § 29).
 *
 * search_coverage@2 fixes the denominator. @1 scored every cluster whose head query had
 * passed the (leaky) keyword filter, so semantics the audit could not tie to the product —
 * "фотографии наса" on a photo editor — counted as demand the site failed to cover and
 * pushed the score down. A site is not worse at SEO because Wordstat associated its words
 * with somebody else's subject. Only confirmed clusters are scored; the rest are listed as
 * excluded, with the reason, instead of silently disappearing (polish § 6).
 */
export function scoreSearchCoverage(input: ScoreInput): SearchCoverageScore {
  const scored = input.clusters.filter((cluster) => cluster.relevanceStatus === 'confirmed');
  const excluded = input.clusters.filter((cluster) => cluster.relevanceStatus !== 'confirmed');

  const exclusions = new Map<string, number>();
  for (const cluster of excluded) {
    const code = cluster.exclusionReason ?? `relevance_${cluster.relevanceStatus}`;
    exclusions.set(code, (exclusions.get(code) ?? 0) + 1);
  }
  const exclusionRows = [...exclusions.entries()]
    .map(([code, clusters]) => ({ code, clusters }))
    .sort((a, b) => b.clusters - a.clusters || (a.code < b.code ? -1 : 1));

  const sufficiency = input.sufficiency ?? null;

  // No confirmed cluster is no measurement: a zero here read as "the site covers none of its
  // demand" on an audit that had not established what its demand was.
  if (scored.length === 0) {
    return {
      version: COVERAGE_VERSION,
      value: null,
      sufficiency,
      contributions: [],
      clusters_scored: 0,
      clusters_total: input.clusters.length,
      clusters_excluded: excluded.length,
      exclusions: exclusionRows,
    };
  }

  const byStatus = new Map<CoverageStatus, { clusters: number; weight: number; credit: number }>();
  let weightTotal = 0;
  let creditTotal = 0;

  for (const cluster of scored) {
    const weight = demandPolicy.levelWeight[cluster.demandLevel];
    const statusCredit = coveragePolicy.credit[cluster.coverage];
    // Where visibility was never checked the score leans entirely on landing quality rather
    // than counting an unchecked query as "not ranking".
    const credit = cluster.serpChecked
      ? statusCredit * (1 - coveragePolicy.rankShare) +
        rankCreditFor(cluster.bestRank) * coveragePolicy.rankShare
      : statusCredit;

    weightTotal += weight;
    creditTotal += weight * credit;

    const entry = byStatus.get(cluster.coverage) ?? { clusters: 0, weight: 0, credit: 0 };
    entry.clusters += 1;
    entry.weight += weight;
    entry.credit += weight * credit;
    byStatus.set(cluster.coverage, entry);
  }

  return {
    version: COVERAGE_VERSION,
    value:
      weightTotal === 0 || sufficiency?.state === 'insufficient_evidence'
        ? null
        : Math.round((creditTotal / weightTotal) * 100),
    sufficiency,
    contributions: [...byStatus.entries()]
      .map(([code, entry]) => ({
        code,
        clusters: entry.clusters,
        weight: Number(entry.weight.toFixed(2)),
        credit: Number(entry.credit.toFixed(2)),
      }))
      .sort((a, b) => b.credit - a.credit || (a.code < b.code ? -1 : 1)),
    clusters_scored: scored.length,
    clusters_total: input.clusters.length,
    clusters_excluded: excluded.length,
    exclusions: exclusionRows,
  };
}
