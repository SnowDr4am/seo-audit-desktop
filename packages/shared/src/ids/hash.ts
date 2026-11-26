import { createHash } from 'node:crypto';

/**
 * Order-independent JSON serialisation. Two objects that mean the same thing have to hash the
 * same, or a cache key would miss on nothing more than key order — which is how an audit ends
 * up paying twice for the same answer (CP3 § 17).
 */
export const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${key}:${stableStringify(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/** Content hash over anything JSON-serialisable. Used for cache keys, never for identity. */
export const hashJson = (value: unknown, length = 40): string =>
  createHash('sha256').update(stableStringify(value)).digest('hex').slice(0, length);
