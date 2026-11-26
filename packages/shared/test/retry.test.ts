import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../src/errors.js';
import { isTransientError, withRetry } from '../src/retry.js';

const options = {
  maxAttempts: 3,
  baseDelayMs: 100,
  maxDelayMs: 1000,
  jitterRatio: 0.5,
  sleep: async () => undefined,
  random: () => 0,
};

describe('withRetry', () => {
  it('retries a transient failure and returns the eventual success', async () => {
    const attempts: number[] = [];
    const operation = vi.fn(async () => {
      attempts.push(attempts.length + 1);
      if (attempts.length < 3) throw new AppError('REQUEST_TIMEOUT', 'timeout');
      return 'ok';
    });

    const value = await withRetry(operation, {
      ...options,
      shouldRetry: ({ error }) =>
        isTransientError(error)
          ? { retry: true, reasonCode: 'timeout' }
          : { retry: false, reasonCode: 'permanent' },
    });

    expect(value).toBe('ok');
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('does not retry a permanent failure', async () => {
    const operation = vi.fn(async () => {
      throw new AppError('URL_ADDRESS_BLOCKED', 'blocked');
    });

    await expect(
      withRetry(operation, {
        ...options,
        shouldRetry: ({ error }) =>
          isTransientError(error)
            ? { retry: true, reasonCode: 'transient' }
            : { retry: false, reasonCode: 'permanent' },
      }),
    ).rejects.toMatchObject({ code: 'URL_ADDRESS_BLOCKED' });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('gives up at maxAttempts and rethrows the last error', async () => {
    const operation = vi.fn(async () => {
      throw new AppError('NETWORK_ERROR', 'reset');
    });

    await expect(
      withRetry(operation, { ...options, shouldRetry: () => ({ retry: true, reasonCode: 'x' }) }),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('backs off exponentially and applies jitter downwards', async () => {
    const delays: number[] = [];
    await withRetry(
      async () => {
        throw new AppError('REQUEST_TIMEOUT', 'timeout');
      },
      {
        ...options,
        random: () => 1,
        shouldRetry: () => ({ retry: true, reasonCode: 'x' }),
        onRetry: (info) => delays.push(info.delayMs),
      },
    ).catch(() => undefined);

    // full jitter at random()===1 removes the whole jitter share of each backoff step
    expect(delays).toEqual([50, 100]);
  });

  it('does not schedule a retry that would not fit the remaining budget', async () => {
    const operation = vi.fn(async () => {
      throw new AppError('REQUEST_TIMEOUT', 'timeout');
    });

    await expect(
      withRetry(operation, {
        ...options,
        remainingMs: () => 10,
        shouldRetry: () => ({ retry: true, reasonCode: 'x' }),
      }),
    ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('retries a retryable status code even though the call itself succeeded', async () => {
    let calls = 0;
    const value = await withRetry(
      async () => {
        calls += 1;
        return { status: calls < 2 ? 503 : 200 };
      },
      {
        ...options,
        shouldRetry: ({ value: outcome }) =>
          outcome !== undefined && outcome.status === 503
            ? { retry: true, reasonCode: 'http_503' }
            : { retry: false, reasonCode: 'final' },
      },
    );

    expect(value.status).toBe(200);
    expect(calls).toBe(2);
  });
});
