import { probeBudgets } from '@scanner/config';
import { AppError } from '@scanner/shared';
import type { LlmsTxtReport } from '@scanner/report-schema';
import { fetchRawPage, type FetchPageOptions } from './fetchPage.js';
import { isPublicName } from './rdap.js';

export type LlmsTxtFetcher = (
  url: string,
) => Promise<{ status: number; contentType: string | null; body: string }>;

export const defaultLlmsTxtFetcher =
  (options: FetchPageOptions = {}): LlmsTxtFetcher =>
  async (url) => {
    const response = await fetchRawPage(url, {
      ...options,
      accept: 'text/plain, text/markdown;q=0.9, */*;q=0.1',
      limits: {
        ...(options.limits ?? {}),
        requestTimeoutMs: probeBudgets.llmsTxt.timeoutMs,
      } as never,
      retry: null,
    });
    return { status: response.status, contentType: response.contentType, body: response.body };
  };

const unknown = (url: string | null, reason: string, checked = false): LlmsTxtReport => ({
  checked,
  url,
  state: 'unknown',
  status: null,
  bytes: null,
  reason_code: reason,
});

/**
 * Whether the site publishes `/llms.txt`. One request, never on a host with no public name —
 * the same line the RDAP probe draws, so a test server or an intranet address is never asked.
 */
export async function probeLlmsTxt(
  seedUrl: string,
  fetcher: LlmsTxtFetcher,
): Promise<LlmsTxtReport> {
  let origin: URL;
  try {
    origin = new URL(seedUrl);
  } catch {
    return unknown(null, 'invalid_seed_url');
  }
  if (probeBudgets.llmsTxt.maxRequests < 1) return unknown(null, 'probe_disabled');
  if (!isPublicName(origin.hostname)) return unknown(null, 'not_a_public_domain');
  const url = new URL('/llms.txt', origin).toString();

  try {
    const response = await fetcher(url);
    const bytes = Buffer.byteLength(response.body, 'utf8');
    const base = { checked: true, url, status: response.status, bytes };
    if (response.status === 404 || response.status === 410) {
      return { ...base, state: 'missing', reason_code: 'not_found' };
    }
    if (response.status < 200 || response.status >= 300) {
      return { ...base, state: 'unknown', reason_code: `http_${response.status}` };
    }
    const html =
      /\b(text\/html|application\/xhtml\+xml)\b/i.test(response.contentType ?? '') ||
      /^\s*<(!doctype|html)\b/i.test(response.body);
    if (html) return { ...base, state: 'missing', reason_code: 'html_served' };
    if (response.body.trim() === '') return { ...base, state: 'missing', reason_code: 'empty' };
    return { ...base, state: 'present', reason_code: null };
  } catch (error) {
    return unknown(url, AppError.from(error).code, true);
  }
}
