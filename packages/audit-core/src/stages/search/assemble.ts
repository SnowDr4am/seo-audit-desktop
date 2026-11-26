import {
  CLUSTER_RELEVANCE_VERSION,
  CLUSTERING_VERSION,
  COVERAGE_VERSION,
  DEMAND_VERSION,
  INTENT_VERSION,
  LANDING_MAPPING_VERSION,
  NORMALIZATION_VERSION,
  OPPORTUNITY_VERSION,
  RELEVANCE_VERSION,
  SEEDS_VERSION,
  TOPICS_VERSION,
} from '@scanner/analyzers';
import { providerCachePolicy, SEARCH_BUDGET_VERSION } from '@scanner/config';
import type {
  CannibalizationRisk,
  DiscoveredCompetitor,
  KeywordCandidate,
  LandingMapping,
  ProviderCallSummary,
  SearchBrandCheck,
  SearchCoverageScore,
  SearchIndexCheck,
  SearchIntelligenceData,
  SearchOpportunity,
  SeedQuery,
  SeedRejection,
  SerpQueryRecord,
  SerpRun,
  SerpSelectionReason,
  SerpSkipReason,
  SiteTopic,
} from '@scanner/report-schema';
import type { ProviderUsageTotals } from '@scanner/shared';
import type { SearchContext } from './context.js';
import { toKeywordCluster, type WorkingCluster } from './model.js';
import type { SerpSkip } from './serpSelection.js';

export type AssembleInput = {
  search: SearchContext;
  topics: SiteTopic[];
  seeds: SeedQuery[];
  seedRejections: SeedRejection[];
  keywords: KeywordCandidate[];
  clusters: WorkingCluster[];
  serp: SerpQueryRecord[];
  serpRun: SerpRun;
  index: SearchIndexCheck | null;
  brand: SearchBrandCheck | null;
  mappings: LandingMapping[];
  cannibalization: CannibalizationRisk[];
  /** Why each cluster the SERP wave did not check went unchecked (R2). */
  serpSkipped: SerpSkip[];
  opportunities: SearchOpportunity[];
  competitors: DiscoveredCompetitor[];
  coverageScore: SearchCoverageScore | null;
  usage: ProviderUsageTotals[];
  pricingSnapshotVersion: string;
  seedsRequested: number;
  freshness: {
    collectedAt: string | null;
    oldest: string | null;
    newest: string | null;
    fromCache: boolean;
  };
};

const toProviderSummary = (
  totals: ProviderUsageTotals[],
  pricingSnapshotVersion: string,
): ProviderCallSummary[] =>
  totals.map((entry) => ({
    provider: entry.provider,
    operation: entry.operation,
    requested: entry.requested,
    executed: entry.executed,
    cache_hits: entry.cacheHits,
    failures: entry.failures,
    estimated_cost_rub: Number(entry.estimatedCostRub.toFixed(4)),
    estimated_cost_usd: Number(entry.estimatedCostUsd.toFixed(6)),
    // Yandex never reports what one call was charged, so this is our own arithmetic over
    // the published price list and says so rather than pretending to be a bill (CP3 § 31).
    cost_basis: 'estimated' as const,
    pricing_snapshot_version: pricingSnapshotVersion,
    avg_latency_ms: entry.executed === 0 ? null : Math.round(entry.latencyMsTotal / entry.executed),
  }));

/** Counts by code, largest first, so two summaries of the same run read the same way. */
const tally = <T extends string>(codes: T[]): { code: T; clusters: number }[] => {
  const counts = new Map<T, number>();
  for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  return [...counts.entries()]
    .map(([code, clusters]) => ({ code, clusters }))
    .sort((a, b) => b.clusters - a.clusters || (a.code < b.code ? -1 : 1));
};

export function assembleSearchIntelligence(input: AssembleInput): SearchIntelligenceData {
  const budgetState = input.search.session.budget.state();
  const clusters = input.clusters.map(toKeywordCluster);

  const checked = input.serp;
  const serpMeasured = input.serpRun.status !== 'not_measured' && checked.length > 0;
  const inTop = (limit: number): number | null =>
    serpMeasured
      ? checked.filter((query) => query.best_rank !== null && query.best_rank <= limit).length
      : null;

  /**
   * SERP coverage, counted over the clusters that survived into the report rather than over
   * the plan: clusters merged away by `refineBySerpOverlap` are no longer rows a reader can
   * look for. The two numbers add up to `clusters` by construction, and every skipped cluster
   * carries the reason it was skipped — an unchecked cluster is a question nobody asked, not
   * a site that does not rank (CP3 § 21).
   */
  const checkedClusters = new Set(
    checked.map((query) => query.cluster_id).filter((id): id is string => id !== null),
  );
  const skipReasons = new Map(input.serpSkipped.map((skip) => [skip.clusterId, skip.reason]));
  const selectionReasons = new Map(
    checked
      .filter((query) => query.cluster_id !== null && query.selection_reason !== null)
      .map((query) => [query.cluster_id!, query.selection_reason!]),
  );
  // Both tallies are counted per cluster, not per query, so they add up to the two numbers
  // printed next to them; a profile that buys two queries for one cluster must not make the
  // breakdown larger than the coverage it explains.
  const selected = clusters
    .filter((cluster) => checkedClusters.has(cluster.cluster_id))
    .map((cluster) => selectionReasons.get(cluster.cluster_id))
    .filter((reason): reason is SerpSelectionReason => reason !== undefined);
  const skipped = clusters
    .filter((cluster) => !checkedClusters.has(cluster.cluster_id))
    .map((cluster): SerpSkipReason => skipReasons.get(cluster.cluster_id) ?? 'serp_not_run');

  return {
    settings: {
      version: input.search.settings.version,
      engine: input.search.settings.engine,
      market: input.search.settings.market,
      language: input.search.settings.language,
      region: {
        id: input.search.settings.region.id,
        label: input.search.settings.region.label,
        kind: input.search.settings.region.kind,
        market: input.search.settings.region.market,
      },
    },
    versions: {
      topics: TOPICS_VERSION,
      seeds: SEEDS_VERSION,
      normalization: NORMALIZATION_VERSION,
      relevance: RELEVANCE_VERSION,
      cluster_relevance: CLUSTER_RELEVANCE_VERSION,
      intent: INTENT_VERSION,
      clustering: CLUSTERING_VERSION,
      demand: DEMAND_VERSION,
      landing_mapping: LANDING_MAPPING_VERSION,
      // R4 runs after the competitor block — it needs the document types CP4 measured — so
      // the search stage leaves this empty and `attachSerpIntent` stamps it when it runs.
      // Empty means "the pairs were never compared", which is the true state at this point.
      serp_intent: '',
      coverage: COVERAGE_VERSION,
      opportunity: OPPORTUNITY_VERSION,
      provider_cache: providerCachePolicy.version,
    },
    topics: input.topics,
    seeds: input.seeds,
    seed_rejections: input.seedRejections,
    keywords: input.keywords,
    clusters,
    serp: input.serp,
    serp_run: input.serpRun,
    index: input.index,
    brand: input.brand,
    landing_mappings: input.mappings,
    cannibalization: input.cannibalization,
    intent_relations: [],
    opportunities: input.opportunities,
    competitors: input.competitors,
    coverage_score: input.coverageScore,
    provider_summary: toProviderSummary(input.usage, input.pricingSnapshotVersion),
    freshness: {
      collected_at: input.freshness.collectedAt,
      oldest_evidence_at: input.freshness.oldest,
      newest_evidence_at: input.freshness.newest,
      from_cache: input.freshness.fromCache,
    },
    limits: {
      budget_version: SEARCH_BUDGET_VERSION,
      seeds_requested: input.seedsRequested,
      seeds_used: input.seeds.length,
      expansion_calls_allowed: input.search.budget.maxExpansionCalls,
      serp_queries_allowed: input.search.budget.maxSerpQueries,
      serp_depth: input.search.budget.serpResultsPerQuery,
      budget_limit_reached: budgetState.limitReached,
      stopped_by: budgetState.stoppedBy,
    },
    summary: {
      topics: input.topics.length,
      seeds: input.seeds.length,
      keywords_collected: input.keywords.length,
      keywords_relevant: input.keywords.filter((k) => k.relevance === 'relevant').length,
      keywords_ambiguous: input.keywords.filter((k) => k.relevance === 'ambiguous').length,
      keywords_irrelevant: input.keywords.filter((k) => k.relevance === 'irrelevant').length,
      clusters: clusters.length,
      clusters_high_demand: clusters.filter(
        (cluster) => cluster.demand.level === 'high' || cluster.demand.level === 'very_high',
      ).length,
      clusters_confirmed: clusters.filter((cluster) => cluster.relevance.status === 'confirmed')
        .length,
      clusters_ambiguous: clusters.filter((cluster) => cluster.relevance.status === 'ambiguous')
        .length,
      clusters_rejected: clusters.filter((cluster) => cluster.relevance.status === 'rejected')
        .length,
      clusters_recommendation_eligible: clusters.filter(
        (cluster) => cluster.relevance.recommendation_eligible,
      ).length,
      serp_queries_checked: checked.length,
      serp_clusters_checked: clusters.filter((cluster) => checkedClusters.has(cluster.cluster_id))
        .length,
      serp_clusters_skipped: skipped.length,
      serp_selection: tally(selected),
      serp_skipped_reasons: tally(skipped),
      queries_in_top_3: inTop(3),
      queries_in_top_10: inTop(10),
      queries_in_top_20: inTop(20),
      queries_not_found: serpMeasured
        ? checked.filter((query) => query.best_rank === null).length
        : null,
      // The single highest frequency the provider reported, never a sum of overlapping
      // frequencies dressed up as an audience (CP3 § 14, § 36).
      max_primary_frequency: clusters.reduce(
        (max, cluster) => Math.max(max, cluster.demand.primary_query_frequency),
        0,
      ),
      landings_strong: clusters.filter((cluster) => cluster.coverage === 'covered_strong').length,
      landings_weak: clusters.filter((cluster) => cluster.coverage === 'covered_weak').length,
      landings_missing: clusters.filter((cluster) => cluster.coverage === 'no_dedicated_landing')
        .length,
      // Counted off the risk records, the same population the overlap table prints.
      landings_conflicting: clusters.filter((cluster) => cluster.cannibalization !== null).length,
      landing_overlap_risks: clusters.filter(
        (cluster) => cluster.cannibalization?.kind === 'landing_overlap_risk',
      ).length,
      observed_cannibalization: clusters.filter(
        (cluster) => cluster.cannibalization?.kind === 'observed_cannibalization',
      ).length,
      shared_intent_pairs: 0,
      separate_intent_pairs: 0,
      insufficient_intent_pairs: 0,
      opportunities_high: input.opportunities.filter(
        (opportunity) => opportunity.level === 'high' || opportunity.level === 'very_high',
      ).length,
    },
  };
}
