import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/database.js';
import {
  SettingsRepository,
  EMPTY_SETTINGS,
  normalizeSettingsInput,
} from '../src/settingsRepository.js';
import { decryptSecret, encryptSecret, loadOrCreateSecretKey } from '../src/secretBox.js';

describe('secret box', () => {
  const key = crypto.randomBytes(32);

  it('round-trips a value and rejects tampering or a wrong key', () => {
    const blob = encryptSecret('openrouter-secret-123', key);
    expect(blob).not.toContain('openrouter-secret-123');
    expect(decryptSecret(blob, key)).toBe('openrouter-secret-123');
    expect(decryptSecret(blob, crypto.randomBytes(32))).toBeNull();
    // A flipped byte in the ciphertext fails the GCM tag.
    const parts = blob.split(':');
    const data = Buffer.from(parts[3]!, 'base64');
    data[0] = data[0]! ^ 0xff;
    parts[3] = data.toString('base64');
    expect(decryptSecret(parts.join(':'), key)).toBeNull();
    expect(decryptSecret('garbage', key)).toBeNull();
  });

  it('creates a 0600 key file once and reuses it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-key-'));
    try {
      const file = path.join(dir, 'secret.key');
      const first = loadOrCreateSecretKey(file);
      const second = loadOrCreateSecretKey(file);
      expect(first.equals(second)).toBe(true);
      expect(first.length).toBe(32);
      if (process.platform !== 'win32') {
        expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('settings repository', () => {
  let dir: string;
  let db: Db;
  const key = crypto.randomBytes(32);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-settings-'));
    db = openDatabase(path.join(dir, 'scanner.db'));
  });

  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns empty settings before anything is saved', () => {
    expect(new SettingsRepository(db, key).getCredentials()).toEqual(EMPTY_SETTINGS);
  });

  it('stores credentials encrypted and reads them back', () => {
    const repo = new SettingsRepository(db, key);
    repo.setCredentials({
      openrouterApiKey: 'openrouter',
      yandexApiKey: 'ya',
      yandexFolderId: 'b1g',
      cruxApiKey: null,
    });
    expect(repo.getCredentials()).toEqual({
      openrouterApiKey: 'openrouter',
      yandexApiKey: 'ya',
      yandexFolderId: 'b1g',
      cruxApiKey: null,
    });
    // The stored value is ciphertext, never the plaintext key.
    const rows = db.prepare('SELECT value FROM settings').all() as { value: string }[];
    expect(rows.length).toBe(3);
    expect(rows.map((row) => row.value)).not.toContain('openrouter');
    expect(rows.map((row) => row.value)).not.toContain('ya');
  });

  it('removes a field cleared to blank rather than storing it empty', () => {
    const repo = new SettingsRepository(db, key);
    repo.setCredentials({ ...EMPTY_SETTINGS, openrouterApiKey: 'openrouter' });
    repo.setCredentials({ ...EMPTY_SETTINGS, openrouterApiKey: null });
    expect(repo.getCredentials().openrouterApiKey).toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });

  it('reads nothing with a different key instead of throwing', () => {
    new SettingsRepository(db, key).setCredentials({
      ...EMPTY_SETTINGS,
      openrouterApiKey: 'openrouter',
    });
    expect(new SettingsRepository(db, crypto.randomBytes(32)).getCredentials()).toEqual(
      EMPTY_SETTINGS,
    );
  });

  it('normalizes UI input, trimming and dropping blanks', () => {
    expect(
      normalizeSettingsInput({ openrouterApiKey: '  k  ', yandexApiKey: '', cruxApiKey: 5 }),
    ).toEqual({
      openrouterApiKey: 'k',
      yandexApiKey: null,
      yandexFolderId: null,
      cruxApiKey: null,
    });
  });
});
