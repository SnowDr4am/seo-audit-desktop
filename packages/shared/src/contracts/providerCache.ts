/**
 * Where a provider response is remembered between calls. The store is a port because the
 * cache is persistence's business: a provider must not know whether it is talking to SQLite,
 * to a map in a test, or to nothing at all (CP3 § 17).
 */
export type ProviderCacheEntry = {
  provider: string;
  operation: string;
  payload: unknown;
  fetchedAt: string;
  expiresAt: string;
};

export interface ProviderCachePort {
  /** `null` for a miss *and* for an expired entry: an expired answer is not an answer. */
  get(key: string): ProviderCacheEntry | null;
  set(key: string, entry: ProviderCacheEntry): void;
  /** Removes expired rows. Called once per audit, not per lookup. */
  prune(now: string): number;
}

/** A store that never remembers anything; used when caching is deliberately off. */
export const nullProviderCache: ProviderCachePort = {
  get: () => null,
  set: () => undefined,
  prune: () => 0,
};
