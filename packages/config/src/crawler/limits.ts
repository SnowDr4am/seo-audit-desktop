import type { SafeFetchLimits } from '@scanner/shared/net';

/** SECURITY.md § 3. Tuning lives here, never in `.env` (ENVIRONMENT.md § 1). */
export const crawlerLimits: SafeFetchLimits = {
  maxResponseBytes: 5 * 1024 * 1024,
  maxDecompressedBytes: 20 * 1024 * 1024,
  maxCompressionRatio: 100,
  maxRedirects: 5,
  requestTimeoutMs: 15_000,
};

export const crawlerIdentity = {
  /** Honest, contactable UA — SECURITY.md § 5. Overridden per distribution build, not per env. */
  userAgent:
    'Mozilla/5.0 (compatible; SeoAuditBot/0.1; +https://example.com/seo-audit-bot) ceo-scanner',
  acceptLanguage: 'ru,en;q=0.8',
};
