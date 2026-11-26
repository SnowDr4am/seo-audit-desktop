import type { CoverageStatus } from '@scanner/config';
import type {
  CannibalizationRisk,
  ClusterDemand,
  ClusterRelevanceRecord,
  KeywordCandidate,
  KeywordCluster,
  KeywordDynamics,
  LandingMapping,
  SearchIntent,
} from '@scanner/report-schema';

/**
 * A cluster while the pipeline is still filling it in. Each stage adds what it measured and
 * nothing else, so a cluster whose SERP was never checked carries `null` rather than a zero
 * that would read as "not ranking" (CP3 § 21).
 */
export type WorkingCluster = {
  clusterId: string;
  label: string;
  primaryKeyword: string;
  primaryNormalized: string;
  keywords: KeywordCandidate[];
  intent: SearchIntent;
  intentConfidence: number;
  intentSource: 'rule' | 'ai' | 'serp_refined';
  demand: ClusterDemand;
  dynamics: KeywordDynamics | null;
  representativeQueries: string[];
  evidenceCodes: string[];
  confidence: number;
  serpQueries: string[];
  bestRank: number | null;
  rankingUrls: string[];
  notFoundWithinTop: number | null;
  landing: LandingMapping | null;
  coverage: CoverageStatus;
  coverageReasons: string[];
  cannibalization: CannibalizationRisk | null;
  /** Confirmation verdict; only the mapping stage may fill it in. */
  relevance: ClusterRelevanceRecord;
  opportunityId: string | null;
  algorithmVersion: string;
};

export const toKeywordCluster = (cluster: WorkingCluster): KeywordCluster => ({
  cluster_id: cluster.clusterId,
  label: cluster.label,
  primary_keyword: cluster.primaryKeyword,
  keywords: cluster.keywords.map((keyword) => keyword.normalized),
  representative_queries: cluster.representativeQueries,
  intent: cluster.intent,
  intent_confidence: cluster.intentConfidence,
  intent_source: cluster.intentSource,
  demand: cluster.demand,
  dynamics: cluster.dynamics,
  region_distribution: null,
  serp_queries: cluster.serpQueries,
  best_rank: cluster.bestRank,
  ranking_urls: cluster.rankingUrls,
  not_found_within_top: cluster.notFoundWithinTop,
  landing: cluster.landing,
  coverage: cluster.coverage,
  coverage_reasons: cluster.coverageReasons,
  cannibalization: cluster.cannibalization,
  relevance: cluster.relevance,
  opportunity_id: cluster.opportunityId,
  confidence: cluster.confidence,
  evidence_codes: cluster.evidenceCodes,
  algorithm_version: cluster.algorithmVersion,
});
