import type { PageRecord, RedirectLoopRecord, RedirectLoopsReport } from '@scanner/report-schema';

export type RedirectFailure = {
  url: string;
  errorCode: string;
  chain: string[];
};

export type RedirectInput = {
  pages: PageRecord[];
  /** Chains that never resolved: the fetch aborted on the redirect limit or on a loop. */
  failures: RedirectFailure[];
  maxRedirects: number;
};

const loopOf = (url: string, chain: string[]): RedirectLoopRecord | null => {
  const seen = new Map<string, number>();
  for (const [index, hop] of chain.entries()) {
    const first = seen.get(hop);
    if (first !== undefined) {
      const cycleLength = index - first;
      return {
        url,
        chain: chain.slice(0, index + 1),
        kind: cycleLength === 1 ? 'self' : cycleLength === 2 ? 'two_step' : 'cycle',
        cycle_length: cycleLength,
      };
    }
    seen.set(hop, index);
  }
  return null;
};

/**
 * A redirect loop is a different defect from "the chain was longer than the limit" (CP2 § 15):
 * one is a bug that can never resolve, the other is a chain the crawler chose to stop following.
 */
export function analyzeRedirects(input: RedirectInput): RedirectLoopsReport {
  const loops: RedirectLoopRecord[] = [];
  const chainsOverLimit: { url: string; hops: number }[] = [];

  for (const page of input.pages) {
    if (page.redirect_chain.length === 0) continue;
    const chain = [...page.redirect_chain.map((hop) => hop.url), page.final_url];
    const loop = loopOf(page.normalized_url, chain);
    if (loop !== null) loops.push(loop);
    else if (page.redirect_chain.length >= input.maxRedirects) {
      chainsOverLimit.push({ url: page.normalized_url, hops: page.redirect_chain.length });
    }
  }

  for (const failure of input.failures) {
    const loop = loopOf(failure.url, failure.chain);
    if (loop !== null) {
      loops.push(loop);
      continue;
    }
    if (failure.errorCode === 'REDIRECT_LIMIT_EXCEEDED') {
      chainsOverLimit.push({ url: failure.url, hops: failure.chain.length });
    }
  }

  const byUrl = new Map(loops.map((loop) => [loop.url, loop]));
  return {
    loops: [...byUrl.values()].sort((a, b) => (a.url < b.url ? -1 : 1)),
    chains_over_limit: chainsOverLimit.sort((a, b) => (a.url < b.url ? -1 : 1)),
  };
}
