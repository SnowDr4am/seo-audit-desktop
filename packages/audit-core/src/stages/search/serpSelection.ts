import type { SerpSelectionPriority } from '@scanner/analyzers';
import type { SearchBudget } from '@scanner/config';
import type { SerpSelectionReason, SerpSkipReason } from '@scanner/report-schema';
import type { WorkingCluster } from './model.js';

export type SerpPlanEntry = {
  cluster: WorkingCluster;
  query: string;
  reason: SerpSelectionReason;
};

export type SerpSkip = { clusterId: string; reason: SerpSkipReason };

export type SerpPlan = {
  entries: SerpPlanEntry[];
  skipped: SerpSkip[];
  /** Distinct clusters the plan buys a result page for. */
  clustersPlanned: number;
};

export type SerpPlanInput = {
  clusters: WorkingCluster[];
  priorities: Map<string, SerpSelectionPriority>;
  budget: SearchBudget;
};

type Ranked = {
  cluster: WorkingCluster;
  priority: SerpSelectionPriority;
  reason: SerpSelectionReason;
  tier: number;
};

/**
 * Which clusters the SERP wave spends its budget on.
 *
 * Before R2 the order was confidence in the head query — the clusters the keyword filter was
 * surest about, which is not the same question as the clusters whose position would change a
 * conclusion. The order is now value: a cluster the confirmation model tied to the product,
 * or one whose opportunity ceiling still reaches HIGH, is checked before a cluster that can
 * at best turn out to be a medium one. The tiers below the top are capped by a share of the
 * budget rather than allowed to fill it, so a site with little proven demand spends less
 * instead of buying guesses to the ceiling.
 *
 * Deterministic: the same clusters produce the same plan twice, ties broken by demand and
 * then by cluster id.
 */
export function planSerpWave(input: SerpPlanInput): SerpPlan {
  const skipped: SerpSkip[] = [];
  const ranked: Ranked[] = [];

  for (const cluster of input.clusters) {
    if (cluster.relevance.status === 'rejected') {
      skipped.push({ clusterId: cluster.clusterId, reason: 'relevance_rejected' });
      continue;
    }
    if (cluster.representativeQueries.length === 0) {
      skipped.push({ clusterId: cluster.clusterId, reason: 'no_representative_query' });
      continue;
    }

    const priority = input.priorities.get(cluster.clusterId) ?? { score: 0, level: 'low' as const };
    const confirmed = cluster.relevance.status === 'confirmed';
    const high = priority.level === 'high' || priority.level === 'very_high';

    if (confirmed || high) {
      ranked.push({
        cluster,
        priority,
        reason: confirmed ? 'confirmed_cluster' : 'high_opportunity',
        tier: 0,
      });
    } else if (priority.level === 'medium') {
      ranked.push({ cluster, priority, reason: 'medium_opportunity', tier: 1 });
    } else {
      ranked.push({ cluster, priority, reason: 'budget_topup', tier: 2 });
    }
  }

  ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.priority.score - a.priority.score ||
      b.cluster.demand.primary_query_frequency - a.cluster.demand.primary_query_frequency ||
      (a.cluster.clusterId < b.cluster.clusterId ? -1 : 1),
  );

  const tierCap = [
    input.budget.maxSerpQueries,
    Math.ceil(input.budget.maxSerpQueries * input.budget.serpTierShares.medium),
    Math.ceil(input.budget.maxSerpQueries * input.budget.serpTierShares.topup),
  ];
  const tierUsed = [0, 0, 0];

  const entries: SerpPlanEntry[] = [];
  const clusters = new Set<string>();

  for (const item of ranked) {
    const queries = item.cluster.representativeQueries.slice(0, input.budget.serpQueriesPerCluster);
    const room = Math.min(
      input.budget.maxSerpQueries - entries.length,
      tierCap[item.tier]! - tierUsed[item.tier]!,
      clusters.size >= input.budget.maxSerpClusters ? 0 : queries.length,
    );
    if (room <= 0) {
      skipped.push({ clusterId: item.cluster.clusterId, reason: 'below_selection_budget' });
      continue;
    }

    for (const query of queries.slice(0, room)) {
      entries.push({ cluster: item.cluster, query, reason: item.reason });
    }
    tierUsed[item.tier] = tierUsed[item.tier]! + Math.min(room, queries.length);
    clusters.add(item.cluster.clusterId);
  }

  return { entries, skipped, clustersPlanned: clusters.size };
}
