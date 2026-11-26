const SECRET_KEYS = [
  'apikey',
  'api_key',
  'authorization',
  'token',
  'access_token',
  'refresh_token',
  'secret',
  'client_secret',
  'password',
  'cookie',
  'set-cookie',
];

const SECRET_VALUE_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  // Yandex authenticates with `Authorization: Api-Key <value>`; the scheme name is the only
  // thing that marks the value, and the value itself looks like any other opaque token.
  /\bApi-Key\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /\b[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
];

export const REDACTED = '[redacted]';

export function redactString(value: string): string {
  let out = value;
  for (const pattern of SECRET_VALUE_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

/**
 * Mandatory transport-side layer (SECURITY.md § 6): a key must never reach a log line
 * even when someone passes a whole request object as context.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return REDACTED;
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEYS.includes(key.toLowerCase()) ? REDACTED : redact(item, depth + 1);
  }
  return out;
}
