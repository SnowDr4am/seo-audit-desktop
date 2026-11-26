import type { ProviderCacheEntry, ProviderCachePort } from '@scanner/shared';
import type { Db } from './database.js';

/**
 * SQLite-backed provider cache. It lives next to the audits rather than inside one, because
 * a frequency collected for yesterday's audit is still the right answer for today's — which
 * is the whole point of not paying for it twice (CP3 § 17).
 */
export class ProviderCacheRepository implements ProviderCachePort {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  get(key: string): ProviderCacheEntry | null {
    const row = this.db
      .prepare(
        'SELECT provider, operation, payload, fetched_at, expires_at FROM provider_cache WHERE cache_key = ?',
      )
      .get(key) as
      | {
          provider: string;
          operation: string;
          payload: string;
          fetched_at: string;
          expires_at: string;
        }
      | undefined;

    if (row === undefined) return null;
    // An expired answer is not an answer: it is served to nobody and deleted on the way out.
    if (row.expires_at <= this.now()) {
      this.db.prepare('DELETE FROM provider_cache WHERE cache_key = ?').run(key);
      return null;
    }

    try {
      return {
        provider: row.provider,
        operation: row.operation,
        payload: JSON.parse(row.payload),
        fetchedAt: row.fetched_at,
        expiresAt: row.expires_at,
      };
    } catch {
      this.db.prepare('DELETE FROM provider_cache WHERE cache_key = ?').run(key);
      return null;
    }
  }

  set(key: string, entry: ProviderCacheEntry): void {
    this.db
      .prepare(
        `INSERT INTO provider_cache (cache_key, provider, operation, payload, fetched_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (cache_key) DO UPDATE SET
           payload = excluded.payload,
           fetched_at = excluded.fetched_at,
           expires_at = excluded.expires_at`,
      )
      .run(
        key,
        entry.provider,
        entry.operation,
        JSON.stringify(entry.payload),
        entry.fetchedAt,
        entry.expiresAt,
      );
  }

  prune(now: string): number {
    return this.db.prepare('DELETE FROM provider_cache WHERE expires_at <= ?').run(now).changes;
  }
}
