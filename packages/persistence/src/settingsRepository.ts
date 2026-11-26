import type { Db } from './database.js';
import { decryptSecret, encryptSecret } from './secretBox.js';

/**
 * Provider credentials the user enters in the Settings tab. This is the installed-app replacement
 * for the old `.env`: the values are stored encrypted in the `settings` table (secretBox.ts), the
 * key sits in a separate file, and nothing here is ever logged or written into an audit result.
 */
export type AppSettings = {
  openrouterApiKey: string | null;
  yandexApiKey: string | null;
  yandexFolderId: string | null;
  cruxApiKey: string | null;
};

export const EMPTY_SETTINGS: AppSettings = {
  openrouterApiKey: null,
  yandexApiKey: null,
  yandexFolderId: null,
  cruxApiKey: null,
};

/** Column key in the `settings` table for each credential. */
const FIELD_KEYS: Record<keyof AppSettings, string> = {
  openrouterApiKey: 'openrouter_api_key',
  yandexApiKey: 'yandex_search_api_key',
  yandexFolderId: 'yandex_folder_id',
  cruxApiKey: 'crux_api_key',
};

const clean = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

export class SettingsRepository {
  constructor(
    private readonly db: Db,
    private readonly key: Buffer,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  getCredentials(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as {
      key: string;
      value: string;
    }[];
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (field: keyof AppSettings): string | null => {
      const blob = stored.get(FIELD_KEYS[field]);
      if (blob === undefined) return null;
      return clean(decryptSecret(blob, this.key));
    };
    return {
      openrouterApiKey: read('openrouterApiKey'),
      yandexApiKey: read('yandexApiKey'),
      yandexFolderId: read('yandexFolderId'),
      cruxApiKey: read('cruxApiKey'),
    };
  }

  /** Empty fields are removed rather than stored blank, so `getCredentials` reads them as null. */
  setCredentials(settings: AppSettings): void {
    const now = this.now();
    const upsert = this.db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    const remove = this.db.prepare('DELETE FROM settings WHERE key = ?');
    const write = this.db.transaction(() => {
      for (const field of Object.keys(FIELD_KEYS) as (keyof AppSettings)[]) {
        const value = clean(settings[field]);
        if (value === null) remove.run(FIELD_KEYS[field]);
        else upsert.run(FIELD_KEYS[field], encryptSecret(value, this.key), now);
      }
    });
    write();
  }
}

/** Coerces UI input into the stored shape; unknown fields dropped, blanks become null. */
export function normalizeSettingsInput(input: unknown): AppSettings {
  const record =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  return {
    openrouterApiKey: clean(record['openrouterApiKey']),
    yandexApiKey: clean(record['yandexApiKey']),
    yandexFolderId: clean(record['yandexFolderId']),
    cruxApiKey: clean(record['cruxApiKey']),
  };
}
