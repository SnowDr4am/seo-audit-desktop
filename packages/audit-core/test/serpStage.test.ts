import { describe, expect, it } from 'vitest';
import { defaultSearchSettings, getProfile, getSearchBudget } from '@scanner/config';
import {
  nullLogger,
  type ProviderBudgetPort,
  type ProviderBudgetRefusal,
  type ProviderBudgetStage,
  type SearchProviderSession,
  type SearchResponse,
} from '@scanner/shared';
import { createSearchSerpStage, serpRunOf } from '../src/stages/search/serp.js';
import type { SearchContext } from '../src/stages/search/context.js';
import type { WorkingCluster } from '../src/stages/search/model.js';

/** The stage-clock half of the real guard, without the providers package. */
class BudgetGuard implements ProviderBudgetPort {
  private readonly deadlines = new Map<ProviderBudgetStage, number>();
  private readonly used = new Map<string, number>();
  private readonly refusals = new Map<string, ProviderBudgetRefusal>();

  constructor(
    private readonly limits: { calls: Record<string, number>; wallClockMs: number },
    private readonly now: () => number = () => 0,
  ) {}

  startStage(stage: ProviderBudgetStage, deadlineMs: number): void {
    this.deadlines.set(stage, this.now() + deadlineMs);
  }

  allows(operation: string): boolean {
    const deadline = this.deadlines.get(operation.startsWith('search.') ? 'serp' : 'demand');
    if (this.now() >= this.limits.wallClockMs) this.refusals.set(operation, 'global_deadline');
    else if (deadline !== undefined && this.now() >= deadline) {
      this.refusals.set(operation, 'stage_deadline_exhausted');
    } else if ((this.used.get(operation) ?? 0) >= (this.limits.calls[operation] ?? Infinity)) {
      this.refusals.set(operation, 'query_budget_exhausted');
    } else {
      this.refusals.delete(operation);
      return true;
    }
    return false;
  }

  refusalOf(operation: string): ProviderBudgetRefusal | null {
    return this.refusals.get(operation) ?? null;
  }

  consume(operation: string): void {
    this.used.set(operation, (this.used.get(operation) ?? 0) + 1);
  }

  remaining(): number {
    return 10;
  }

  note(): void {}

  state() {
    return { callsUsed: {}, costUsd: 0, elapsedMs: 0, limitReached: false, stoppedBy: [] };
  }
}

const usage: SearchProviderSession['usage'] = {
  record: () => undefined,
  totals: () => [],
  estimatedCostUsd: () => 0,
  estimatedCostRub: () => 0,
  pricingSnapshotVersion: 'test',
};

const cluster = (id: string, query: string): WorkingCluster =>
  ({
    clusterId: id,
    label: query,
    primaryKeyword: query,
    primaryNormalized: query,
    keywords: [],
    intent: 'tool_action',
    intentConfidence: 0.8,
    intentSource: 'rule',
    demand: {
      version: 'demand@1',
      primary_query_frequency: 1000,
      keyword_count: 1,
      cluster_demand_index: 1000,
      level: 'high',
      frequency_metric: 'shows',
    },
    dynamics: null,
    representativeQueries: [query],
    evidenceCodes: [],
    confidence: 0.8,
    serpQueries: [],
    bestRank: null,
    rankingUrls: [],
    notFoundWithinTop: null,
    landing: null,
    coverage: 'unknown',
    coverageReasons: [],
    cannibalization: null,
    relevance: {
      version: 'cluster_relevance@2',
      status: 'confirmed',
      confidence: 0.9,
      recommendation_eligible: true,
      signals: [],
      blockers: [],
      recommendation_blockers: [],
    },
    opportunityId: null,
    algorithmVersion: 'keyword_cluster@1',
  }) as WorkingCluster;

const response = (query: string, documents: SearchResponse['documents']): SearchResponse => ({
  query,
  mode: 'sync',
  documents,
  foundTotal: documents.length,
  depthChecked: documents.length,
  raw: null,
  cacheHit: false,
  collectedAt: '2026-09-14T10:00:00.000Z',
  latencyMs: 10,
});

const contextWith = (
  budget: BudgetGuard,
  search: (query: string) => Promise<SearchResponse>,
): SearchContext => {
  const session: SearchProviderSession = {
    demand: null,
    serp: {
      meta: { id: 'fake.serp', label: 'Fake', apiVersion: 'test' },
      maxDepth: 50,
      supportsDeferred: false,
      search: (request) => search(request.query),
      searchBatch: async () => [],
    },
    llm: null,
    usage,
    budget,
    unavailableReason: null,
  };
  return {
    settings: defaultSearchSettings,
    budget: getSearchBudget('quick'),
    profile: getProfile('quick'),
    session,
    logger: nullLogger,
    host: 'example.com',
    ownDomains: new Set(['example.com']),
    seedUrl: 'https://example.com/',
    now: () => '2026-09-14T10:00:00.000Z',
  };
};

const ctx = {
  auditId: '01TEST',
  profile: getProfile('quick'),
  logger: nullLogger,
  reportProgress: () => undefined,
};

const clusters = (): WorkingCluster[] => [
  cluster('c1', 'оживить фото'),
  cluster('c2', 'реставрация фото'),
];
const priorities = new Map([
  ['c1', { score: 80, level: 'high' as const }],
  ['c2', { score: 70, level: 'high' as const }],
]);

describe('SEARCH_SERP stage budget', () => {
  it('starts its own clock, so time spent before the stage does not refuse the first call', async () => {
    let now = 0;
    const guard = new BudgetGuard(
      { calls: { 'search.web.sync': 36 }, wallClockMs: 10_000_000 },
      () => now,
    );
    guard.startStage('demand', 180_000);
    now = 331_000; // the adjudication overran the old shared clock
    const stage = createSearchSerpStage(
      contextWith(guard, async (query) =>
        response(query, [
          { rank: 1, url: 'https://other.example/', domain: 'other.example', title: null, snippet: null },
        ]),
      ),
      () => 'artifact',
    );
    const outcome = await stage.run(ctx, { clusters: clusters(), priorities });
    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;
    expect(outcome.data.run.status).toBe('measured');
    expect(outcome.data.queries).toHaveLength(2);
  });

  it('says the stage deadline stopped it, never that the provider returned nothing', async () => {
    let now = 0;
    const guard = new BudgetGuard(
      { calls: { 'search.web.sync': 36 }, wallClockMs: 10_000_000 },
      () => now,
    );
    let calls = 0;
    const stage = createSearchSerpStage(
      contextWith(guard, async (query) => {
        calls += 1;
        return response(query, []);
      }),
      () => 'artifact',
    );
    // The clock is started inside the stage; moving time past it before the first call.
    const original = guard.startStage.bind(guard);
    guard.startStage = (stageName, deadline) => {
      original(stageName, deadline);
      now += deadline;
    };
    const outcome = await stage.run(ctx, { clusters: clusters(), priorities });
    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;
    expect(calls).toBe(0);
    expect(outcome.data.run).toMatchObject({
      status: 'not_measured',
      reason: 'stage_deadline_exhausted',
      executed: 0,
    });
    expect(outcome.data.skipped.map((skip) => skip.reason)).toEqual([
      'stage_deadline_exhausted',
      'stage_deadline_exhausted',
    ]);
    expect(outcome.warnings?.map((warning) => warning.code)).toContain(
      'SEARCH_SERP_STAGE_DEADLINE',
    );
  });

  it('reports an empty result page as the provider answer and leaves the cluster unchecked', async () => {
    const guard = new BudgetGuard({ calls: {}, wallClockMs: 10_000_000 });
    const stage = createSearchSerpStage(
      contextWith(guard, async (query) => response(query, [])),
      () => 'artifact',
    );
    const outcome = await stage.run(ctx, { clusters: clusters(), priorities });
    if (outcome.status !== 'completed') throw new Error('stage did not complete');
    expect(outcome.data.run.reason).toBe('provider_returned_no_results');
    expect(outcome.data.queries).toEqual([]);
    expect(outcome.data.clusters.every((entry) => entry.serpQueries.length === 0)).toBe(true);
  });
});

describe('serpRunOf', () => {
  it('names a throttled provider separately from a failing one', () => {
    const base = {
      planned: 4,
      executed: 0,
      withResults: 0,
      emptyResults: 0,
      stoppedBy: null,
      deadlineMs: 1,
      elapsedMs: 1,
    };
    expect(serpRunOf({ ...base, failed: 4, rateLimited: 4 }).reason).toBe('quota_rate_limited');
    expect(serpRunOf({ ...base, failed: 4, rateLimited: 1 }).reason).toBe('provider_error');
    expect(serpRunOf({ ...base, planned: 0, failed: 0, rateLimited: 0 }).reason).toBe(
      'no_eligible_clusters',
    );
  });
});
