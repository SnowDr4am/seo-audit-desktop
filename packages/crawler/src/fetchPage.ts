import { crawlerIdentity, crawlerLimits, crawlPolicy } from '@scanner/config';
import {
  AppError,
  isTransientError,
  safeFetch,
  withRetry,
  type SafeFetchOptions,
  type SafeFetchResponse,
} from '@scanner/shared';

export type FetchPageOptions = Partial<
  Pick<SafeFetchOptions, 'limits' | 'userAgent' | 'lookup' | 'allowPrivateTargets'>
> & {
  accept?: string;
  gunzipPayload?: boolean;
  /** Bounded retry for transient failures; `null` disables retrying entirely. */
  retry?: RetryHooks | null;
};

export type RetryHooks = {
  onAttempt?: (info: { url: string; attempt: number; delayMs: number; reasonCode: string }) => void;
  remainingMs?: () => number;
};

export type RawPageFetch = SafeFetchResponse & { contentType: string | null; isHtml: boolean };

const buildOptions = (options: FetchPageOptions): SafeFetchOptions => ({
  limits: options.limits ?? crawlerLimits,
  userAgent: options.userAgent ?? crawlerIdentity.userAgent,
  acceptLanguage: crawlerIdentity.acceptLanguage,
  ...(options.accept === undefined ? {} : { accept: options.accept }),
  ...(options.gunzipPayload === undefined ? {} : { gunzipPayload: options.gunzipPayload }),
  ...(options.lookup === undefined ? {} : { lookup: options.lookup }),
  ...(options.allowPrivateTargets === undefined
    ? {}
    : { allowPrivateTargets: options.allowPrivateTargets }),
});

const decorate = (response: SafeFetchResponse): RawPageFetch => {
  const contentType = response.headers['content-type'] ?? null;
  return {
    ...response,
    contentType,
    isHtml: contentType !== null && /\b(text\/html|application\/xhtml\+xml)\b/i.test(contentType),
  };
};

/**
 * The crawler's only way out to the network. It adds nothing to `safeFetch` except project
 * defaults and the retry policy, so the SSRF pipeline stays a single implementation.
 */
export async function fetchRawPage(
  url: string,
  options: FetchPageOptions = {},
): Promise<RawPageFetch> {
  const fetchOptions = buildOptions(options);
  const retry = options.retry;

  if (retry === null) return decorate(await safeFetch(url, fetchOptions));

  const policy = crawlPolicy.retry;
  const response = await withRetry(() => safeFetch(url, fetchOptions), {
    maxAttempts: policy.maxAttempts,
    baseDelayMs: policy.baseDelayMs,
    maxDelayMs: policy.maxDelayMs,
    jitterRatio: policy.jitterRatio,
    ...(retry?.remainingMs === undefined ? {} : { remainingMs: retry.remainingMs }),
    shouldRetry: ({ value, error }) => {
      if (error !== undefined) {
        return isTransientError(error)
          ? { retry: true, reasonCode: AppError.from(error).code }
          : { retry: false, reasonCode: 'permanent_error' };
      }
      const status = value?.status ?? 0;
      // 4xx other than 429 is the site's considered answer; repeating it only costs budget.
      return policy.retryStatuses.includes(status)
        ? { retry: true, reasonCode: `http_${status}` }
        : { retry: false, reasonCode: 'final_response' };
    },
    onRetry: (info) => retry?.onAttempt?.({ url, ...info }),
  });

  return decorate(response);
}
