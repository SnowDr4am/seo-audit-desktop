import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Encryption at rest for the provider credentials the app stores. Values live in the database
 * (the `settings` table), the key lives in a separate file in the data directory, so a copy of the
 * database alone reveals nothing (SECURITY.md § 9). AES-256-GCM gives confidentiality and an
 * integrity tag; a random IV per value means the same key encrypted twice never repeats.
 *
 * This is encryption at rest, not protection from a local attacker who can already read the data
 * directory — that is what an OS keychain would add, and where this can grow later.
 */
const ALGO = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const PREFIX = 'v1';

/** Loads the data-directory key, creating a fresh random one on first use. Mode 0600. */
export function loadOrCreateSecretKey(keyFile: string): Buffer {
  try {
    const existing = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
    if (existing.length === KEY_BYTES) return existing;
  } catch {
    // No key yet, or an unreadable one — a new key is written below.
  }
  const key = crypto.randomBytes(KEY_BYTES);
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  const tmp = `${keyFile}.tmp`;
  fs.writeFileSync(tmp, key.toString('base64'), { mode: 0o600 });
  fs.renameSync(tmp, keyFile);
  return key;
}

export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

/** Returns `null` for anything that does not decrypt cleanly — a wrong key, a tampered value. */
export function decryptSecret(blob: string, key: Buffer): string | null {
  const parts = blob.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) return null;
  try {
    const iv = Buffer.from(parts[1]!, 'base64');
    const tag = Buffer.from(parts[2]!, 'base64');
    const data = Buffer.from(parts[3]!, 'base64');
    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
