import { describe, expect, it } from 'vitest';
import { serpSelectionPriorityFor } from '@scanner/analyzers';
import { getSearchBudget, opportunityPolicy, type SearchBudget } from '@scanner/config';
import { planSerpWave } from '../src/stages/search/serpSelection.js';
import type { WorkingCluster } from '../src/stages/search/model.js';

type ClusterSpec = {
  id: string;
  frequency?: number;
  level?: 'low' | 'medium' | 'high' | 'very_high';
  status?: 'confirmed' | 'ambiguous' | 'rejected';
  confidence?: number;
  queries?: string[];
};

const cluster = (spec: ClusterSpec): WorkingCluster =>
  ({
    clusterId: spec.id,
    label: spec.id,
    primaryKeyword: spec.id,
    primaryNormalized: spec.id,
    keywords: [],
    intent: 'commercial',
    intentConfidence: 0.9,
    intentSource: 'rule',
    demand: {
      version: 'demand@1',
      primary_query_frequency: spec.frequency ?? 1000,
      keyword_count: 3,
      cluster_demand_index: 10,
      level: spec.level ?? 'medium',
      frequency_metric: 'shows_30d',
    },
    dynamics: null,
    representativeQueries: spec.queries ?? [spec.id],
    evidenceCodes: [],
    confidence: 0.7,
    serpQueries: [],
    bestRank: null,
    rankingUrls: [],
    notFoundWithinTop: null,
    landing: null,
    coverage: 'no_dedicated_landing',
    coverageReasons: [],
    cannibalization: null,
    relevance: {
      version: 'cluster_relevance@2',
      status: spec.status ?? 'ambiguous',
      confidence: spec.confidence ?? 0.4,
      recommendation_eligible: (spec.status ?? 'ambiguous') === 'confirmed',
      signals: [],
      blockers: [],
      recommendation_blockers: [],
    },
    opportunityId: null,
    algorithmVersion: 'keyword_cluster@1',
  }) satisfies WorkingCluster;

const priorityOf = (item: WorkingCluster) =>
  serpSelectionPriorityFor({
    demand: item.demand.level,
    landing: 'missing',
    technical: 'ready',
    relevanceConfidence: item.relevance.confidence,
  });

const planFor = (clusters: WorkingCluster[], budget: SearchBudget) =>
  planSerpWave({
    clusters,
    priorities: new Map(clusters.map((item) => [item.clusterId, priorityOf(item)])),
    budget,
  });

const tiny = (overrides: Partial<SearchBudget> = {}): SearchBudget => ({
  ...getSearchBudget('quick'),
  maxSerpClusters: 4,
  maxSerpQueries: 4,
  serpQueriesPerCluster: 1,
  serpTierShares: { medium: 0.25, topup: 0.25 },
  ...overrides,
});

describe('SERP selection priority', () => {
  /**
   * The circularity R2 had to avoid: an unchecked cluster scores `visibility.not_checked`,
   * which is the low band, so ranking clusters by their unchecked score would let a cluster
   * stay unchecked because nobody checked it.
   */
  it('does not read the unchecked visibility band it is meant to resolve', () => {
    expect(opportunityPolicy.visibilityPoints.not_checked).toBeLessThan(
      opportunityPolicy.visibilityPoints.not_found,
    );

    const priority = serpSelectionPriorityFor({
      demand: 'high',
      landing: 'missing',
      technical: 'ready',
      relevanceConfidence: 0.75,
    });

    expect(priority.level).toBe('high');
  });

  /** Relevance is still a gate: a ceiling may not promote a cluster the audit is unsure of. */
  it('caps a cluster the confirmation model is unsure about', () => {
    expect(
      serpSelectionPriorityFor({
        demand: 'very_high',
        landing: 'missing',
        technical: 'ready',
        relevanceConfidence: 0.3,
      }).level,
    ).toBe('medium');
  });
});

describe('SERP wave plan', () => {
  it('spends the budget on confirmed and high-priority clusters first', () => {
    const clusters = [
      cluster({ id: 'c_low', level: 'low' }),
      cluster({ id: 'c_medium', level: 'medium' }),
      cluster({ id: 'c_confirmed', level: 'low', status: 'confirmed', confidence: 0.7 }),
      cluster({ id: 'c_high', level: 'very_high', status: 'confirmed', confidence: 0.85 }),
    ];

    const plan = planFor(clusters, tiny({ maxSerpQueries: 2, maxSerpClusters: 2 }));

    expect(plan.entries.map((entry) => entry.cluster.clusterId)).toEqual(['c_high', 'c_confirmed']);
    expect(plan.entries[0]?.reason).toBe('confirmed_cluster');
    expect(plan.skipped.map((skip) => skip.clusterId).sort()).toEqual(['c_low', 'c_medium']);
    expect(plan.skipped.every((skip) => skip.reason === 'below_selection_budget')).toBe(true);
  });

  it('never spends a call on a cluster the confirmation model rejected', () => {
    const clusters = [
      cluster({ id: 'c_rejected', level: 'very_high', status: 'rejected' }),
      cluster({ id: 'c_ok', level: 'medium' }),
    ];

    const plan = planFor(clusters, tiny());

    expect(plan.entries.map((entry) => entry.cluster.clusterId)).toEqual(['c_ok']);
    expect(plan.skipped).toEqual([{ clusterId: 'c_rejected', reason: 'relevance_rejected' }]);
  });

  /**
   * The tiers below the top are capped rather than allowed to fill the ceiling: a site with
   * little proven demand spends less instead of buying guesses to the budget.
   */
  it('holds the unproven tiers to their share of the budget', () => {
    const clusters = Array.from({ length: 8 }, (_, index) =>
      cluster({ id: `c_m${index}`, level: 'medium', frequency: 1000 - index }),
    );

    const plan = planFor(clusters, tiny({ maxSerpQueries: 8, maxSerpClusters: 8 }));

    // 8 × 0.25 = 2 medium calls, and nothing tops up a tier that is already over its share.
    expect(plan.entries).toHaveLength(2);
    expect(plan.skipped).toHaveLength(6);
  });

  it('accounts for every cluster exactly once', () => {
    const clusters = [
      cluster({ id: 'c_a', level: 'high', status: 'confirmed', confidence: 0.8 }),
      cluster({ id: 'c_b', level: 'medium' }),
      cluster({ id: 'c_c', level: 'low' }),
      cluster({ id: 'c_d', level: 'very_high', status: 'rejected' }),
      cluster({ id: 'c_e', queries: [] }),
    ];

    const plan = planFor(clusters, tiny());
    const planned = new Set(plan.entries.map((entry) => entry.cluster.clusterId));
    const skipped = plan.skipped.map((skip) => skip.clusterId);

    expect(planned.size + skipped.length).toBe(clusters.length);
    expect(skipped.some((id) => id === 'c_e')).toBe(true);
    expect(plan.skipped.find((skip) => skip.clusterId === 'c_e')?.reason).toBe(
      'no_representative_query',
    );
  });

  it('produces the same plan twice', () => {
    const clusters = Array.from({ length: 12 }, (_, index) =>
      cluster({
        id: `c_${index}`,
        level: index % 2 === 0 ? 'high' : 'medium',
        status: index % 3 === 0 ? 'confirmed' : 'ambiguous',
        confidence: index % 3 === 0 ? 0.7 : 0.4,
        frequency: 500,
      }),
    );
    const budget = tiny({ maxSerpQueries: 6, maxSerpClusters: 6 });

    const first = planFor(clusters, budget);
    const second = planFor([...clusters].reverse(), budget);

    expect(first.entries.map((entry) => entry.query)).toEqual(
      second.entries.map((entry) => entry.query),
    );
  });
});
