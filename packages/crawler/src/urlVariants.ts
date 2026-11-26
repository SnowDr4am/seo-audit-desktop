import { probeBudgets } from '@scanner/config';
import { AppError } from '@scanner/shared';
import type { TrailingSlashReport, TrailingSlashSample } from '@scanner/report-schema';
import { fetchRawPage, type FetchPageOptions } from './fetchPage.js';
import { normalizeUrl } from './url.js';

/** The same address with the trailing slash toggled; `null` for the root or a file-like path. */
export function trailingSlashVariantOf(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.pathname === '/' || parsed.search !== '') return null;
  parsed.pathname = parsed.pathname.endsWith('/')
    ? parsed.pathname.replace(/\/+$/, '')
    : `${parsed.pathname}/`;
  if (parsed.pathname === '') return null;
  return parsed.toString();
}

const CANONICAL_LINK = /<link\b[^>]*\brel\s*=\s*["']?[^"'>]*\bcanonical\b[^>]*>/i;
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

const canonicalOf = (html: string, base: string): string | null => {
  const tag = CANONICAL_LINK.exec(html)?.[0];
  if (tag === undefined) return null;
  const match = HREF.exec(tag);
  const href = match?.[1] ?? match?.[2] ?? match?.[3];
  return href === undefined ? null : normalizeUrl(href.trim(), base);
};

/**
 * Asks the other spelling of a few crawled pages what it does. Only the redirect chain and the
 * canonical of the answer are read: a 301 back to the crawled URL is the healthy outcome, a
 * 200 whose canonical points back is tolerable, and a 200 standing on its own is a duplicate.
 */
export async function probeTrailingSlash(
  urls: readonly string[],
  options: FetchPageOptions = {},
): Promise<TrailingSlashReport> {
  const budget = probeBudgets.trailingSlash;
  const deadline = Date.now() + budget.wallClockMs;
  const samples: TrailingSlashSample[] = [];

  for (const url of urls) {
    if (samples.length >= budget.maxRequests) break;
    const variant = trailingSlashVariantOf(url);
    if (variant === null) continue;
    if (Date.now() >= deadline) break;

    const base = {
      url,
      variant_url: variant,
      status: null,
      final_url: null,
      canonical: null,
      error_code: null,
    };
    try {
      const response = await fetchRawPage(variant, {
        ...options,
        limits: { ...(options.limits ?? {}), requestTimeoutMs: budget.timeoutMs } as never,
        retry: null,
      });
      const finalUrl = normalizeUrl(response.finalUrl) ?? response.finalUrl;
      const redirected = response.redirectChain.length > 0;
      const canonical =
        response.isHtml && response.status >= 200 && response.status < 300
          ? canonicalOf(response.body, response.finalUrl)
          : null;
      const state: TrailingSlashSample['state'] = redirected
        ? finalUrl === url
          ? 'redirects_to_original'
          : 'redirects_elsewhere'
        : response.status === 404 || response.status === 410
          ? 'not_found'
          : response.status >= 200 && response.status < 300
            ? canonical === url
              ? 'serves_200_canonical_to_original'
              : 'serves_200_duplicate'
            : 'error';
      samples.push({ ...base, state, status: response.status, final_url: finalUrl, canonical });
    } catch (error) {
      samples.push({ ...base, state: 'error', error_code: AppError.from(error).code });
    }
  }

  return {
    checked: samples.length > 0,
    budget: budget.maxRequests,
    samples,
    duplicates: samples.filter((sample) => sample.state === 'serves_200_duplicate').length,
  };
}
