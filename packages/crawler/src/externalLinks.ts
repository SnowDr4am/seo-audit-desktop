import { probeBudgets } from '@scanner/config';
import { AppError } from '@scanner/shared';
import type { ExternalLinkRecord, ExternalLinksReport } from '@scanner/report-schema';
import { fetchRawPage, type FetchPageOptions } from './fetchPage.js';

export type ExternalLinkCandidate = { url: string; from: string };

const SAMPLE_SOURCES = 3;

/**
 * Bounded status check of *outgoing* links (CP2 § 14). External sites are never crawled and
 * never rendered — one request per unique URL, a small budget, low concurrency. A timeout is
 * recorded as `unverified`, never as `broken`: the difference matters to whoever has to act
 * on the report.
 */
export async function verifyExternalLinks(
  candidates: ExternalLinkCandidate[],
  options: FetchPageOptions = {},
): Promise<ExternalLinksReport> {
  const budget = probeBudgets.externalLinks;
  const bySource = new Map<string, Set<string>>();
  for (const candidate of candidates) {
    const bucket = bySource.get(candidate.url) ?? new Set<string>();
    bucket.add(candidate.from);
    bySource.set(candidate.url, bucket);
  }

  // Deterministic pick: the most-linked URLs first, ties broken alphabetically, so a rerun
  // of the same crawl checks the same subset.
  const ranked = [...bySource.entries()].sort(
    (a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1),
  );
  const selected = ranked.slice(0, budget.maxRequests);

  const deadline = Date.now() + budget.wallClockMs;
  const records: ExternalLinkRecord[] = [];
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const entry = selected[index];
      if (entry === undefined) return;
      const [url, sources] = entry;
      const linkedFrom = [...sources].sort().slice(0, SAMPLE_SOURCES);

      if (Date.now() >= deadline) {
        records.push({
          url,
          status: null,
          state: 'unverified',
          error_code: 'PROBE_BUDGET_EXHAUSTED',
          final_url: null,
          linked_from: linkedFrom,
        });
        continue;
      }

      try {
        const response = await fetchRawPage(url, {
          ...options,
          limits: { ...(options.limits ?? {}), requestTimeoutMs: budget.timeoutMs } as never,
          retry: null,
        });
        records.push({
          url,
          status: response.status,
          state:
            response.status >= 500
              ? 'server_error'
              : response.status >= 400
                ? 'client_error'
                : response.redirectChain.length > 0
                  ? 'redirect'
                  : 'ok',
          error_code: null,
          final_url: response.finalUrl,
          linked_from: linkedFrom,
        });
      } catch (error) {
        records.push({
          url,
          status: null,
          state: 'unverified',
          error_code: AppError.from(error).code,
          final_url: null,
          linked_from: linkedFrom,
        });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(budget.concurrency, selected.length)) }, () =>
      worker(),
    ),
  );

  records.sort((a, b) => (a.url < b.url ? -1 : 1));
  return {
    unique_urls: bySource.size,
    checked: records.length,
    budget: budget.maxRequests,
    ok: records.filter((record) => record.state === 'ok').length,
    redirect: records.filter((record) => record.state === 'redirect').length,
    broken: records.filter(
      (record) => record.state === 'client_error' || record.state === 'server_error',
    ).length,
    unverified: records.filter((record) => record.state === 'unverified').length,
    records,
  };
}
