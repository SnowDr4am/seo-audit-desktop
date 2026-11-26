import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createAppPaths, resolveAppDataDir } from '../../packages/shared/src/paths.ts';
import { decryptSecret } from '../../packages/persistence/src/secretBox.ts';

const require = createRequire(new URL('../../packages/persistence/package.json', import.meta.url));
const FIELDS = {
  OPENROUTER_API_KEY: 'openrouter_api_key',
  CRUX_API_KEY: 'crux_api_key',
};

/** Read the same saved keys as the app, without migrating or changing the user's database. */
export function loadCredentials() {
  const paths = createAppPaths(process.env.SCANNER_DATA_DIR || resolveAppDataDir());
  if (!fs.existsSync(paths.databaseFile) || !fs.existsSync(paths.secretKeyFile)) return;
  const key = Buffer.from(fs.readFileSync(paths.secretKeyFile, 'utf8').trim(), 'base64');
  const Database = require('better-sqlite3');
  const db = new Database(paths.databaseFile, { readonly: true, fileMustExist: true });
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get())
      return;
    const read = db.prepare('SELECT value FROM settings WHERE key = ?');
    for (const [envName, storedName] of Object.entries(FIELDS)) {
      const row = read.get(storedName);
      const value = row ? decryptSecret(row.value, key) : null;
      if (value?.trim()) process.env[envName] = value.trim();
    }
  } finally {
    db.close();
  }
}
