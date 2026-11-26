import { AppError } from './errors.js';

export type RetryDecision = { retry: boolean; reasonCode: string };

export type RetryAttemptInfo = {
  attempt: number;
  delayMs: number;
  reasonCode: string;
};

export type RetryOptions<T> = {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
  /** Called with the outcome of an attempt; decides whether another one is allowed. */
  shouldRetry: (outcome: { value?: T; error?: unknown }) => RetryDecision;
  onRetry?: (info: RetryAttemptInfo) => void;
  /** Remaining crawl budget: a retry that cannot finish inside it is not scheduled. */
  remainingMs?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Exponential backoff with full-width jitter (SECURITY.md § 5). Transient failures get a
 * bounded second chance; permanent ones (4xx other than 429, blocked addresses) do not,
 * because retrying them only costs the target and the crawl budget.
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions<T>,
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    let value: T | undefined;
    let failed = false;
    try {
      value = await operation();
    } catch (error) {
      failed = true;
      lastError = error;
    }

    const decision = failed
      ? options.shouldRetry({ error: lastError })
      : options.shouldRetry({ value: value as T });

    if (!decision.retry || attempt === options.maxAttempts) {
      if (failed) throw lastError;
      return value as T;
    }

    const exponential = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempt - 1));
    const delayMs = Math.round(exponential * (1 - options.jitterRatio * random()));

    if (options.remainingMs !== undefined && options.remainingMs() <= delayMs) {
      if (failed) throw lastError;
      return value as T;
    }

    options.onRetry?.({ attempt, delayMs, reasonCode: decision.reasonCode });
    await sleep(delayMs);
  }

  throw AppError.from(lastError ?? new AppError('INTERNAL_ERROR', 'retry loop exhausted'));
}

const TRANSIENT_ERROR_CODES = new Set([
  'REQUEST_TIMEOUT',
  'NETWORK_ERROR',
  'DNS_RESOLUTION_FAILED',
]);

export const isTransientError = (error: unknown): boolean =>
  error instanceof AppError && TRANSIENT_ERROR_CODES.has(error.code);
