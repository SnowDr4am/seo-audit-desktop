/**
 * Search demand does not change between two runs ten minutes apart, and every provider call
 * is billed. Cached evidence carries the moment it was collected, so a report never presents
 * a month-old frequency as today's (CP3 § 17, § 43).
 */
export const PROVIDER_CACHE_VERSION = 'provider_cache@1';

export type ProviderCachePolicy = {
  version: string;
  /** TTL per `provider.operation`. Anything unlisted falls back to `defaultTtlMs`. */
  ttlMs: Record<string, number>;
  defaultTtlMs: number;
  /** Age past which the UI marks the evidence as stale even though it is still served. */
  stalenessWarningMs: number;
};

const DAY = 24 * 60 * 60 * 1000;

export const providerCachePolicy: ProviderCachePolicy = {
  version: PROVIDER_CACHE_VERSION,
  ttlMs: {
    // Wordstat aggregates the last 30 days; a week-old answer is the same answer.
    'yandex.wordstat.topRequests': 7 * DAY,
    'yandex.wordstat.dynamics': 7 * DAY,
    'yandex.wordstat.regions': 7 * DAY,
    'yandex.wordstat.regionsTree': 30 * DAY,
    // Rankings move; a day is the most a position may be reused for.
    'yandex.search.web': 1 * DAY,
  },
  defaultTtlMs: 1 * DAY,
  stalenessWarningMs: 14 * DAY,
};

export const cacheTtlFor = (provider: string, operation: string): number =>
  providerCachePolicy.ttlMs[`${provider}.${operation}`] ?? providerCachePolicy.defaultTtlMs;
