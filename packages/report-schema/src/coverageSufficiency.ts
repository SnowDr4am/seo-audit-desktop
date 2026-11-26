import { coverageSufficiencyPolicy } from '@scanner/config';
import type { CoverageSufficiency } from './searchIntelligence.js';

export type CoverageSufficiencyCluster = {
  relevanceStatus: string;
  serpChecked: boolean;
  /** Landing mapping status, `null` when the cluster was never mapped. */
  mappingStatus: string | null;
};

export type CoverageSufficiencyInput = {
  clusters: CoverageSufficiencyCluster[];
  /** Key-page lane counts; `null` on a crawl that recorded none. */
  seoLandings: { known: number; crawled: number } | null;
  /** The crawl stopped at a limit rather than exhausting the site. */
  crawlCutShort: boolean;
};

const UNCERTAIN_MAPPING = new Set(['ambiguous', 'no_confident_landing']);

/**
 * Whether Search Coverage may be stated as a number, and why not when it may not. Pure, and in
 * this package rather than in the analyzers, so a stored audit migrated to the current schema
 * gets the verdict its own data earns by the same rule the pipeline applies.
 */
export function assessCoverageSufficiency(input: CoverageSufficiencyInput): CoverageSufficiency {
  const policy = coverageSufficiencyPolicy;
  const confirmed = input.clusters.filter((cluster) => cluster.relevanceStatus === 'confirmed');
  const scored = confirmed.length;
  const serpChecked = confirmed.filter((cluster) => cluster.serpChecked).length;
  const serpShare = scored === 0 ? 0 : serpChecked / scored;
  const landingShare =
    input.seoLandings === null || input.seoLandings.known === 0
      ? null
      : input.seoLandings.crawled / input.seoLandings.known;
  const uncertainShare =
    scored === 0
      ? null
      : confirmed.filter(
          (cluster) =>
            cluster.mappingStatus !== null && UNCERTAIN_MAPPING.has(cluster.mappingStatus),
        ).length / scored;

  const insufficient: string[] = [];
  const weak: string[] = [];

  if (scored < policy.minClustersScored) insufficient.push('too_few_confirmed_clusters');
  if (serpChecked === 0) insufficient.push('serp_not_measured');
  else if (serpShare < policy.lowConfidenceSerpShare) insufficient.push('serp_share_below_low_bar');
  else if (serpShare < policy.measuredSerpShare) weak.push('serp_share_below_bar');

  if (landingShare === null) {
    if (input.crawlCutShort) insufficient.push('landing_crawl_not_recorded_on_cut_crawl');
    else if (input.seoLandings === null) weak.push('landing_candidates_not_recorded');
  } else if (landingShare < policy.lowConfidenceLandingShare) {
    insufficient.push('landing_crawl_below_low_bar');
  } else if (landingShare < policy.measuredLandingShare) {
    weak.push('landing_crawl_below_bar');
  }

  if (uncertainShare !== null && uncertainShare > policy.maxMappingUncertainShare) {
    weak.push('landing_mapping_uncertain');
  }

  return {
    version: policy.version,
    state:
      insufficient.length > 0
        ? 'insufficient_evidence'
        : weak.length > 0
          ? 'low_confidence'
          : 'measured',
    reasons: [...insufficient, ...weak],
    clusters_scored: scored,
    serp_checked_clusters: serpChecked,
    serp_eligible_clusters: scored,
    landing_candidates_known: input.seoLandings?.known ?? null,
    landing_candidates_crawled: input.seoLandings?.crawled ?? null,
    mapping_uncertain_share: uncertainShare === null ? null : Number(uncertainShare.toFixed(3)),
  };
}
