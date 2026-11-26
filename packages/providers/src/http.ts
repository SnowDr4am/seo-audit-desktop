import { AppError, withRetry, type Logger } from '@scanner/shared';

/**
 * Provider endpoints are fixed and allowlisted. Nothing a user types can become a provider
 * URL: the audit target goes to the crawler's `safeFetch`, and this client only ever talks
 * to the hosts listed here (SECURITY.md, CP3 § 48).
 */
export const PROVIDER_HOST_ALLOWLIST = [
  'searchapi.api.cloud.yandex.net',
  'operation.api.cloud.yandex.net',
  'openrouter.ai',
  'chromeuxreport.googleapis.com',
] as const;

export const isAllowedProviderHost = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (PROVIDER_HOST_ALLOWLIST as readonly string[]).includes(parsed.hostname)
    );
  } catch {
    return false;
  }
};

export type JsonRequest = {
  url: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs: number;
  /** Operation label used in logs and usage accounting. Never carries user input. */
  operation: string;
};

export type JsonResponse = {
  status: number;
  body: unknown;
  latencyMs: number;
};

export type RetryPolicy = {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
};

export const defaultRetryPolicy: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 700,
  maxDelayMs: 6_000,
  jitterRatio: 0.4,
};

/**
 * A minimum gap between two calls to the same provider. Yandex allows 10 rps; staying an
 * order of magnitude below that costs an audit nothing and keeps us a well-behaved client.
 */
export class RateLimiter {
  private next = 0;

  constructor(private readonly minIntervalMs: number) {}

  async wait(): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.minIntervalMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * The machine-readable half of an error body, in the three shapes the providers here answer
 * with: RFC 6749's flat `{"error":"invalid_grant"}` from a token endpoint, Google's nested
 * `{"error":{"status":"PERMISSION_DENIED","details":[{"reason":"..."}]}}`, and Yandex's
 * `{"error_code":"..."}`. Only codes are read — never a description, which is free text.
 */
export function providerErrorCodeOf(body: unknown): string | null {
  const record = asRecord(body);
  const error = record['error'];
  if (typeof error === 'string' && error !== '') return error;

  const nested = asRecord(error);
  // `details[].reason` is the current google.rpc shape; `errors[].reason` is the older one
  // the `webmasters/v3` endpoints still answer with. Both are read, current shape first.
  for (const key of ['details', 'errors']) {
    const entries = Array.isArray(nested[key]) ? (nested[key] as unknown[]) : [];
    for (const entry of entries) {
      const reason = asRecord(entry)['reason'];
      if (typeof reason === 'string' && reason !== '') return reason;
    }
  }
  for (const candidate of [nested['status'], record['error_code'], record['status']]) {
    if (typeof candidate === 'string' && candidate !== '') return candidate;
  }
  return null;
}

const providerMessageOf = (body: unknown, status: number): string => {
  const record = asRecord(body);
  for (const candidate of [asRecord(record['error'])['message'], record['message']]) {
    if (typeof candidate === 'string' && candidate !== '') return candidate;
  }
  return `HTTP ${status}`;
};

/** Names for "you are within your rights and out of allowance", which must not be retried. */
const QUOTA_REASONS = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
  'RESOURCE_EXHAUSTED',
  'QUOTA_EXCEEDED',
]);

/**
 * Turns a transport or HTTP failure into a code the pipeline can act on. The provider's own
 * message is kept because it is diagnostic (`Permission to ... denied` is exactly what an
 * operator needs), but it is passed through the redacting logger and never carries the key:
 * the key only ever lives in a request header, which is not part of any error we build.
 *
 * The reason code matters as much as the status. A 403 for a missing scope is a consent the
 * user can grant, and a 429 for an exhausted daily quota is not a wait of a few seconds —
 * retrying either is a loop that changes nothing, so each gets a code the retry policy
 * refuses.
 */
export function providerErrorFor(
  provider: string,
  operation: string,
  status: number,
  body: unknown,
): AppError {
  const message = providerMessageOf(body, status);
  const reported = providerErrorCodeOf(body);
  const details = {
    provider,
    operation,
    status,
    providerMessage: message,
    ...(reported === null ? {} : { providerError: reported }),
  };

  if (status === 401) return new AppError('PROVIDER_AUTH_FAILED', message, details);
  if (status === 402) return new AppError('PROVIDER_PERMISSION_DENIED', message, details);
  // Both kinds of 403 keep one code — neither is retryable — and `providerError` in the
  // details is what tells a missing scope from a property this account may not read.
  if (status === 403) return new AppError('PROVIDER_PERMISSION_DENIED', message, details);
  if (status === 429) {
    return new AppError(
      reported !== null && QUOTA_REASONS.has(reported)
        ? 'PROVIDER_QUOTA_EXCEEDED'
        : 'PROVIDER_RATE_LIMITED',
      message,
      details,
    );
  }
  if (provider === 'openrouter' && (status === 404 || status === 422)) {
    return new AppError('PROVIDER_MODEL_UNAVAILABLE', message, details);
  }
  if (status === 400 || status === 404 || status === 422) {
    return new AppError('PROVIDER_INVALID_REQUEST', message, details);
  }
  if (status >= 500) return new AppError('PROVIDER_UNAVAILABLE', message, details);
  return new AppError('PROVIDER_UNAVAILABLE', message, details);
}

const RETRYABLE = new Set([
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_TIMEOUT',
  'NETWORK_ERROR',
]);

export type ProviderHttpOptions = {
  provider: string;
  logger: Logger;
  retry?: RetryPolicy;
  rateLimiter?: RateLimiter;
  /** Injected in tests so no test ever reaches the network. */
  fetchImpl?: typeof fetch;
};

export class ProviderHttp {
  private readonly retry: RetryPolicy;
  private readonly limiter: RateLimiter | null;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ProviderHttpOptions) {
    this.retry = options.retry ?? defaultRetryPolicy;
    this.limiter = options.rateLimiter ?? null;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async json(request: JsonRequest): Promise<JsonResponse> {
    if (!isAllowedProviderHost(request.url)) {
      throw new AppError('PROVIDER_INVALID_REQUEST', 'Provider endpoint is not allowlisted', {
        provider: this.options.provider,
        operation: request.operation,
      });
    }

    return await withRetry(
      async () => {
        await this.limiter?.wait();
        const startedAt = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), request.timeoutMs);

        let status: number;
        let text: string;
        try {
          const response = await this.fetchImpl(request.url, {
            method: request.method ?? 'POST',
            headers: { 'content-type': 'application/json', ...(request.headers ?? {}) },
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
            signal: controller.signal,
          });
          status = response.status;
          text = await response.text();
        } catch (cause) {
          const aborted = cause instanceof Error && cause.name === 'AbortError';
          throw aborted
            ? new AppError('PROVIDER_TIMEOUT', 'Provider request timed out', {
                provider: this.options.provider,
                operation: request.operation,
                timeoutMs: request.timeoutMs,
              })
            : new AppError('PROVIDER_UNAVAILABLE', 'Provider request failed', {
                provider: this.options.provider,
                operation: request.operation,
              });
        } finally {
          clearTimeout(timer);
        }

        const latencyMs = Date.now() - startedAt;
        let body: unknown = null;
        try {
          body = text === '' ? null : JSON.parse(text);
        } catch {
          if (status >= 200 && status < 300) {
            throw new AppError('PROVIDER_RESPONSE_INVALID', 'Provider returned invalid JSON', {
              provider: this.options.provider,
              operation: request.operation,
            });
          }
        }

        if (status < 200 || status >= 300) {
          throw providerErrorFor(this.options.provider, request.operation, status, body);
        }

        // The logger redacts, but the URL and operation are the only context worth keeping
        // anyway: the request body carries the user's site, never a credential.
        this.options.logger.debug('provider call', {
          provider: this.options.provider,
          operation: request.operation,
          status,
          latency_ms: latencyMs,
        });

        return { status, body, latencyMs };
      },
      {
        ...this.retry,
        shouldRetry: ({ error }) => {
          const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
          return { retry: RETRYABLE.has(code), reasonCode: code };
        },
        onRetry: (info) =>
          this.options.logger.warn('provider call retried', {
            provider: this.options.provider,
            operation: request.operation,
            attempt: info.attempt,
            reason: info.reasonCode,
          }),
      },
    );
  }
}
