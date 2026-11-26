import { createHash } from 'node:crypto';
import { cacheTtlFor, providerCachePolicy } from '@scanner/config';
import type { ProviderCacheEntry, ProviderCachePort } from '@scanner/shared';

/**
 * The cache key is the whole request, not just the phrase: a frequency for Moscow is not a
 * frequency for Russia, and a v2 response is not a v3 response. Anything that changes the
 * answer has to change the key, or a report will quote yesterday's number for today's
 * question (CP3 § 17).
 */
export type CacheKeyInput = {
  provider: string;
  operation: string;
  apiVersion: string;
  params: Record<string, unknown>;
};

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${key}:${stableStringify(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

export function cacheKey(input: CacheKeyInput): string {
  const canonical = [
    providerCachePolicy.version,
    input.provider,
    input.operation,
    input.apiVersion,
    stableStringify(input.params),
  ].join('|');
  return createHash('sha256').update(canonical).digest('hex').slice(0, 40);
}

export type CachedCall<T> = { value: T; cacheHit: boolean; fetchedAt: string };

/**
 * Read-through cache around one provider call. A miss runs `load`; a hit never touches the
 * network, which is what makes reopening an audit — and re-running one ten minutes later —
 * free (CP3 § 17, § 44).
 */
export async function withProviderCache<T>(
  store: ProviderCachePort,
  key: CacheKeyInput,
  now: () => string,
  load: () => Promise<T>,
): Promise<CachedCall<T>> {
  const id = cacheKey(key);
  const hit = store.get(id);
  if (hit !== null) {
    return { value: hit.payload as T, cacheHit: true, fetchedAt: hit.fetchedAt };
  }

  const value = await load();
  const fetchedAt = now();
  const ttl = cacheTtlFor(key.provider, key.operation);
  const entry: ProviderCacheEntry = {
    provider: key.provider,
    operation: key.operation,
    payload: value,
    fetchedAt,
    expiresAt: new Date(Date.parse(fetchedAt) + ttl).toISOString(),
  };
  store.set(id, entry);
  return { value, cacheHit: false, fetchedAt };
}
