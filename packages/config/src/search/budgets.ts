import type { AuditProfileId } from '../profiles/quick.js';

/**
 * Every external call CP3 can make is bounded before it is written. Search Intelligence is
 * the first part of the audit that costs money per request, so the ceiling is a versioned
 * config value rather than a number chosen inside a loop (CP3 § 32).
 */
/**
 * `@2` keeps every ceiling in place and changes what the SERP ceiling is spent on. Until R2
 * the result pages were bought before anything downstream knew which clusters were worth a
 * position check, so the money went to the clusters whose head query the keyword filter was
 * most confident about. The budget is now addressed: a share of it is reserved for clusters
 * whose value is not yet proven, and the rest goes to confirmed and high-priority ones first.
 */
/**
 * `@4` adds the index check's own ceiling (`maxIndexQueries`). It is a separate operation so
 * the position checks cannot spend it, and it cannot spend theirs.
 */
/** `@5` makes room in the index check's ceiling for the queries on the site's own name. */
export const SEARCH_BUDGET_VERSION = 'search_budget@5';

export type SearchBudget = {
  /** Seed phrases sent to keyword expansion. */
  maxSeeds: number;
  /** Related queries requested per seed. */
  keywordsPerSeed: number;
  /** Hard ceiling on keyword-expansion calls, cache misses included. */
  maxExpansionCalls: number;
  /** Trend lookups; one representative query per cluster at most. */
  maxDynamicsCalls: number;
  /** Regional breakdown lookups. Zero by default: an online product rarely needs them. */
  maxRegionDistributionCalls: number;
  /** Clusters that get a SERP check at all. */
  maxSerpClusters: number;
  /** Representative queries per cluster sent to the SERP provider. */
  serpQueriesPerCluster: number;
  /** Hard ceiling on SERP calls, cache misses included. */
  maxSerpQueries: number;
  /** Organic results requested per SERP query — the "Top-N" every position is stated against. */
  serpResultsPerQuery: number;
  /**
   * Hard ceiling on the index check: `site:`, `host:`, one control query, up to two queries
   * on the site's own name and `url:` over the key pages. Paid at the sync SERP price.
   */
  maxIndexQueries: number;
  /**
   * Caps on the SERP tiers whose value is not yet proven, as a share of `maxSerpQueries`.
   * Confirmed and high-priority clusters are checked first and may take the whole budget;
   * these two shares are what is left available to the tiers below them, so a site with
   * little proven demand spends less rather than filling the ceiling with guesses.
   */
  serpTierShares: { medium: number; topup: number };
  /** Ceiling on the audit's external provider spend, in USD, before enrichment stops. */
  maxExternalCostUsd: number;
  /** Ceiling on LLM spend for ambiguity resolution, in USD. */
  maxLlmCostUsd: number;
  /** Concurrent provider requests. Provider-side limit is 10 rps; we stay well under it. */
  concurrency: number;
  requestTimeoutMs: number;
  /**
   * Clock of the demand stages (expansion, trends), counted from the moment they start.
   * Unfinished work degrades the section, never fails the audit.
   */
  demandStageDeadlineMs: number;
  /** Clock of the model adjudication inside keyword processing, counted from its start. */
  llmAdjudicationDeadlineMs: number;
  /**
   * Clock of the SERP stage, counted from its own start. It is not what remains of an earlier
   * stage's time: sharing one clock is how a slow adjudication left the result pages zero
   * seconds and a report that blamed the provider.
   */
  serpStageDeadlineMs: number;
  /** Ceiling on the whole search block — the audit-level stop above the stage clocks. */
  wallClockMs: number;
};

const quick: SearchBudget = {
  maxSeeds: 14,
  keywordsPerSeed: 60,
  maxExpansionCalls: 20,
  maxDynamicsCalls: 8,
  maxRegionDistributionCalls: 0,
  maxSerpClusters: 36,
  serpQueriesPerCluster: 1,
  // 36 sync calls ≈ 17.6 ₽ at the published price — the ×3 ceiling R2 was allowed, and the
  // reason the number is not the round 40: the cost of the run is a stated criterion.
  maxSerpQueries: 36,
  serpResultsPerQuery: 50,
  // 3 host-level queries + 9 key pages ≈ 5.9 ₽.
  maxIndexQueries: 14,
  serpTierShares: { medium: 0.4, topup: 0.1 },
  maxExternalCostUsd: 0.5,
  maxLlmCostUsd: 0.1,
  concurrency: 4,
  requestTimeoutMs: 20_000,
  demandStageDeadlineMs: 180_000,
  llmAdjudicationDeadlineMs: 90_000,
  // 36 sequential sync calls at the observed 1–3 s each, with room for provider retries.
  serpStageDeadlineMs: 180_000,
  wallClockMs: 600_000,
};

const deep: SearchBudget = {
  maxSeeds: 40,
  keywordsPerSeed: 120,
  maxExpansionCalls: 60,
  maxDynamicsCalls: 25,
  maxRegionDistributionCalls: 5,
  maxSerpClusters: 80,
  serpQueriesPerCluster: 2,
  maxSerpQueries: 140,
  serpResultsPerQuery: 50,
  maxIndexQueries: 20,
  serpTierShares: { medium: 0.4, topup: 0.1 },
  maxExternalCostUsd: 3,
  maxLlmCostUsd: 0.5,
  concurrency: 5,
  requestTimeoutMs: 30_000,
  demandStageDeadlineMs: 600_000,
  llmAdjudicationDeadlineMs: 180_000,
  serpStageDeadlineMs: 600_000,
  wallClockMs: 1_500_000,
};

export const searchBudgets: Record<AuditProfileId, SearchBudget> = { quick, deep };

export const getSearchBudget = (profile: AuditProfileId): SearchBudget => searchBudgets[profile];

/**
 * Prices Yandex publishes per 1000 requests, converted to a per-call figure. They are an
 * *estimate*: the provider does not report the charge for an individual call, so every
 * number derived from these is labelled as such and never as a billed amount (CP3 § 31).
 */
export const PRICING_SNAPSHOT_VERSION = 'yandex_pricing@2026-09';

export type ProviderPrice = { rub: number; note: string };

export const yandexPricing: Record<string, ProviderPrice> = {
  'wordstat.topRequests': { rub: 0.02, note: '20 ₽ / 1000 запросов' },
  'wordstat.dynamics': { rub: 0.02, note: '20 ₽ / 1000 запросов' },
  'wordstat.regions': { rub: 0.05, note: '50 ₽ / 1000 запросов' },
  'wordstat.regionsTree': { rub: 0, note: 'бесплатно' },
  'search.web.sync': { rub: 0.488, note: '488 ₽ / 1000 дневных синхронных запросов' },
  'search.web.deferred': { rub: 0.0305, note: '30,5 ₽ / 1000 дневных отложенных запросов' },
};

/** Fixed conversion for the cost estimate. Marked as an estimate everywhere it is shown. */
export const RUB_PER_USD = 95;
