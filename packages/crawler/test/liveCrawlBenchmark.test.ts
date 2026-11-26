import { describe, expect, it } from 'vitest';
import { crawlSite, fetchRobots, type CrawlPlanner } from '../src/index.js';
import { createCrawlPlanner } from '../src/planner.js';

/**
 * Smart crawl measured against the frontier it replaced, on real sites. Opt-in: it makes
 * `BENCH_BUDGET` ordinary HTTP requests per host per strategy and nothing else — no provider
 * is involved and nothing is charged — but a test suite must not reach the network by
 * default. Run it as:
 *
 *   BENCH_HOSTS=www.catalog.example,lumee.example npx vitest run packages/crawler/test/liveCrawlBenchmark.test.ts
 */
const HOSTS = (process.env['BENCH_HOSTS'] ?? '').split(',').filter((host) => host !== '');
const BUDGET = Number(process.env['BENCH_BUDGET'] ?? '40');

const fifoPlanner = (): CrawlPlanner => {
  const smart = createCrawlPlanner();
  return {
    observe: (urls) => smart.observe(urls),
    patternOf: (url) => smart.patternOf(url),
    pick: (tasks) => (tasks.length === 0 ? null : { index: 0, reason: 'sample' }),
    record: () => undefined,
    stats: () => smart.stats(),
  };
};

const run = async (host: string, planner: CrawlPlanner) => {
  const origin = `https://${host}`;
  const robots = await fetchRobots(origin);
  const started = Date.now();
  const outcome = await crawlSite({
    seeds: [{ url: `${origin}/`, depth: 0, via: 'seed', from: null }],
    siteHost: host,
    maxPages: BUDGET,
    maxDepth: 3,
    wallClockMs: 180_000,
    robots,
    userAgentToken: 'seoauditbot',
    planner,
    onFetched: (fetch) => {
      const body = fetch.response?.body ?? '';
      const links: string[] = [];
      for (const match of body.matchAll(/href="([^"#?]+)"/g)) {
        try {
          const url = new URL(match[1]!, fetch.finalUrl);
          if (url.hostname === host && /^https?:$/.test(url.protocol)) links.push(url.toString());
        } catch {
          /* not a link */
        }
      }
      return { links };
    },
  });

  const paths = outcome.fetches.map((f) => new URL(f.url).pathname);
  const depths = outcome.fetches.map((f) => f.depth).filter((d): d is number => d !== null);
  return {
    wallMs: Date.now() - started,
    paths,
    outcome,
    maxDepth: depths.length === 0 ? 0 : Math.max(...depths),
    deep: depths.filter((d) => d >= 2).length,
    branches: new Set(paths.map((p) => p.replace(/\/[^/]*$/, '') || '/')),
    reasons: outcome.fetches.map((f) => f.selectionReason),
  };
};

describe.skipIf(HOSTS.length === 0).each(HOSTS.length === 0 ? ['none'] : HOSTS)(
  'live crawl benchmark: %s',
  (host) => {
    it('smart crawl versus the flat frontier at the same page budget', async () => {
      const fifo = await run(host, fifoPlanner());
      const smartPlanner = createCrawlPlanner({ budget: BUDGET });
      const smart = await run(host, smartPlanner);

      const index = createCrawlPlanner();
      index.observe([...fifo.paths, ...smart.paths].map((p) => `https://${host}${p}`));
      const patterns = (paths: string[]): Set<string> =>
        new Set(paths.map((p) => index.patternOf(`https://${host}${p}`)));

      const reasonCounts: Record<string, number> = {};
      for (const reason of smart.reasons) reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;

      console.log(
        JSON.stringify(
          {
            host,
            budget: BUDGET,
            fifo: {
              pages: fifo.paths.length,
              patterns: patterns(fifo.paths).size,
              branches: fifo.branches.size,
              maxDepth: fifo.maxDepth,
              atDepth2Plus: fifo.deep,
              wallMs: fifo.wallMs,
            },
            smart: {
              pages: smart.paths.length,
              patterns: patterns(smart.paths).size,
              branches: smart.branches.size,
              maxDepth: smart.maxDepth,
              atDepth2Plus: smart.deep,
              wallMs: smart.wallMs,
              plannerStats: smartPlanner.stats(),
              reasonCounts,
            },
          },
          null,
          2,
        ),
      );

      expect(smart.paths.length).toBeLessThanOrEqual(BUDGET);
    }, 600_000);
  },
);
