import type { LlmProviderPort } from './llm.js';

/**
 * Provider-independent contracts. Nothing in these types names Yandex, OpenRouter or an HTTP shape:
 * the search pipeline is written against them, so replacing a provider is a new file in
 * `yandex/`'s neighbour directory rather than an edit to the analysis (CP3 § 2).
 */
export type ProviderMeta = {
  id: string;
  label: string;
  /** The API surface actually used, recorded so a report can say what produced its numbers. */
  apiVersion: string;
};

export type ProviderCallOutcome = {
  cacheHit: boolean;
  collectedAt: string;
  latencyMs: number;
};

export type DemandPhrase = {
  phrase: string;
  count: number;
  /**
   * True when the provider returned the phrase as a semantically related query rather than
   * one containing the seed. Kept because it changes how far the phrase may be trusted.
   */
  association: boolean;
};

export type ExpandSeedRequest = {
  phrase: string;
  regionId: string;
  limit: number;
};

export type ExpandSeedResult = ProviderCallOutcome & {
  phrase: string;
  /** Frequency of the seed phrase itself, when the provider reports it. */
  totalCount: number | null;
  phrases: DemandPhrase[];
};

export type DynamicsPeriod = 'monthly' | 'weekly' | 'daily';

export type DynamicsRequest = {
  phrase: string;
  regionId: string;
  period: DynamicsPeriod;
  fromDate: string;
  toDate: string;
};

export type DynamicsPoint = { date: string; count: number; share: number | null };

export type DynamicsResult = ProviderCallOutcome & {
  phrase: string;
  period: DynamicsPeriod;
  points: DynamicsPoint[];
};

export type RegionDistributionRequest = {
  phrase: string;
  /** `all`, `regions` or `cities` — the granularity the provider should break demand down by. */
  granularity: 'all' | 'regions' | 'cities';
};

export type RegionShare = {
  regionId: string;
  regionLabel: string;
  count: number;
  share: number | null;
  affinityIndex: number | null;
};

export type RegionDistributionResult = ProviderCallOutcome & {
  phrase: string;
  regions: RegionShare[];
};

export type RegionNode = {
  id: string;
  label: string;
  kind: 'country' | 'district' | 'region' | 'city';
  parentId: string | null;
};

/** What the pipeline needs from anything that can tell it how often a phrase is searched. */
export interface KeywordDemandProvider {
  readonly meta: ProviderMeta;
  /**
   * The provider's own name for what `count` measures, carried into the report so it is
   * never relabelled as traffic (CP3 § 9).
   */
  readonly frequencyMetric: string;
  expandSeed(request: ExpandSeedRequest): Promise<ExpandSeedResult>;
  getDynamics(request: DynamicsRequest): Promise<DynamicsResult>;
  getRegionDistribution(request: RegionDistributionRequest): Promise<RegionDistributionResult>;
  getRegions(): Promise<RegionNode[]>;
}

export type SearchMode = 'sync' | 'deferred';

export type SearchRequest = {
  query: string;
  regionId: string;
  language: string;
  /** Organic results wanted. Every position the audit reports is stated against this window. */
  depth: number;
  mode: SearchMode;
};

export type SearchDocument = {
  rank: number;
  url: string;
  domain: string;
  title: string | null;
  snippet: string | null;
};

export type SearchResponse = ProviderCallOutcome & {
  query: string;
  mode: SearchMode;
  documents: SearchDocument[];
  /** What the engine claims it found in total, when it says. Not a result count. */
  foundTotal: number | null;
  /** Results actually inspected — the honest denominator behind "not in the top N". */
  depthChecked: number;
  /** Sanitized provider payload kept as evidence, when the caller asked for it. */
  raw: string | null;
};

/** What the pipeline needs from anything that can show it a result page. */
export interface SearchResultsProvider {
  readonly meta: ProviderMeta;
  /** Deepest window the provider can return for one query. */
  readonly maxDepth: number;
  readonly supportsDeferred: boolean;
  search(request: SearchRequest): Promise<SearchResponse>;
  /** Runs a set of queries under the provider's own concurrency rules. */
  searchBatch(requests: SearchRequest[]): Promise<PromiseSettledResult<SearchResponse>[]>;
}

export type ProviderUsageEvent = {
  provider: string;
  operation: string;
  /** Price-list key; `null` when the operation is free or has no published price. */
  priceKey: string | null;
  cacheHit: boolean;
  failed: boolean;
  latencyMs: number;
  occurredAt: string;
};

/** Where a provider reports what it just did. Implemented by the accounting layer. */
export interface ProviderUsageSink {
  record(event: ProviderUsageEvent): void;
}

export type ProviderBudgetState = {
  callsUsed: Record<string, number>;
  costUsd: number;
  elapsedMs: number;
  limitReached: boolean;
  stoppedBy: string[];
};

/** A stage of the search block that owns its own clock. */
export type ProviderBudgetStage = 'demand' | 'serp';

/**
 * Why the last `allows` said no. The SERP stage turns this into the reason a reader sees, so
 * "the stage ran out of time before its first call" is never reported as "the provider
 * returned nothing".
 */
export type ProviderBudgetRefusal =
  'stage_deadline_exhausted' | 'query_budget_exhausted' | 'cost_ceiling' | 'global_deadline';

/**
 * The ceiling, as the pipeline sees it. `allows` never throws: running out of budget stops
 * enrichment and marks the section partial, it does not fail the audit (CP3 § 32).
 */
export interface ProviderBudgetPort {
  allows(operation: string, estimatedCostUsd?: number): boolean;
  consume(operation: string, costUsd?: number): void;
  remaining(operation: string): number;
  note(code: string): void;
  state(): ProviderBudgetState;
  /**
   * Starts the stage-local clock for every operation of that stage. Optional so a test double
   * without clocks stays valid; a real guard without it would let one stage's slowness
   * spend the next stage's time.
   */
  startStage?(stage: ProviderBudgetStage, deadlineMs: number): void;
  /** Why the most recent refusal for this operation happened, `null` if it was allowed. */
  refusalOf?(operation: string): ProviderBudgetRefusal | null;
}

export type ProviderUsageTotals = {
  provider: string;
  operation: string;
  requested: number;
  executed: number;
  cacheHits: number;
  failures: number;
  estimatedCostRub: number;
  estimatedCostUsd: number;
  latencyMsTotal: number;
};

/**
 * Everything the search stages need from the outside world, bound once in the composition
 * root. `audit-core` receives this object; it never learns which provider is behind it
 * (ARCHITECTURE.md § 4).
 */
export type SearchProviderSession = {
  demand: KeywordDemandProvider | null;
  serp: SearchResultsProvider | null;
  llm: LlmProviderPort | null;
  usage: ProviderUsageSink & {
    totals(): ProviderUsageTotals[];
    estimatedCostUsd(): number;
    estimatedCostRub(): number;
    readonly pricingSnapshotVersion: string;
  };
  budget: ProviderBudgetPort;
  /** Why a provider is absent, as a `reason_code` the report can show. */
  unavailableReason: string | null;
};
