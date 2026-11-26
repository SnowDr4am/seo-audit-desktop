import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawlSite, type CrawlPlanner, type CrawlTask } from '../src/index.js';
import { createCrawlPlanner } from '../src/planner.js';
import { emptyRobots } from '../src/robots.js';

/**
 * A site shaped like the ones the calibration audits hit: a home page that lists a long strip
 * of product cards next to a handful of navigation links, categories two clicks down, a blog,
 * and one broken page. A flat frontier spends its whole budget on the strip.
 */
const NAV = ['/about', '/contacts', '/pricing', '/delivery', '/blog', '/catalog'];
const CATEGORIES = ['tv', 'phones', 'audio', 'fridges', 'laptops', 'cameras'];
const CARDS_ON_HOME = Array.from({ length: 60 }, (_, i) => `/catalog/tv/p${i + 1}`);

let server: http.Server;
let origin: string;

const page = (links: string[]): string =>
  `<html><head><title>t</title></head><body>${links
    .map((href) => `<a href="${href}">l</a>`)
    .join('')}</body></html>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]!;

    const send = (links: string[], status = 200): void => {
      res.writeHead(status, { 'content-type': 'text/html' });
      res.end(page(links));
    };

    if (path === '/') return send([...NAV, ...CARDS_ON_HOME]);
    if (path === '/catalog') return send(CATEGORIES.map((slug) => `/catalog/${slug}`));
    if (path === '/blog') return send(Array.from({ length: 30 }, (_, i) => `/blog/post-${i + 1}`));
    if (path === '/about') return send(['/about/team', '/about/history']);
    if (path === '/pricing') return send(['/pricing/legacy']);
    if (path === '/pricing/legacy') {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('gone');
      return;
    }

    const category = /^\/catalog\/([a-z]+)$/.exec(path);
    if (category !== null) {
      return send(Array.from({ length: 40 }, (_, i) => `${path}/p${i + 1}`));
    }
    return send([]);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** The pre-R3 frontier: whatever arrived first. Kept here so the comparison is like for like. */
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

/** Every URL the fixture serves — the population both runs are a sample of. */
const ALL_PATHS = [
  '/',
  ...NAV,
  '/about/team',
  '/about/history',
  '/pricing/legacy',
  ...CATEGORIES.map((slug) => `/catalog/${slug}`),
  ...CATEGORIES.flatMap((slug) =>
    Array.from({ length: 40 }, (_, i) => `/catalog/${slug}/p${i + 1}`),
  ),
  ...Array.from({ length: 30 }, (_, i) => `/blog/post-${i + 1}`),
];

/**
 * Patterns measured against the whole site, not against what a run happened to fetch —
 * otherwise a crawl that read one branch scores "100 % of the patterns it saw".
 */
const siteIndex = createCrawlPlanner();
siteIndex.observe(ALL_PATHS.map((path) => `http://127.0.0.1${path}`));
const patternsIn = (paths: string[]): Set<string> =>
  new Set(paths.map((path) => siteIndex.patternOf(`http://127.0.0.1${path}`)));

const run = async (planner: CrawlPlanner, maxPages: number) => {
  const seeds: CrawlTask[] = [{ url: `${origin}/`, depth: 0, via: 'seed', from: null }];
  const outcome = await crawlSite({
    seeds,
    siteHost: '127.0.0.1',
    maxPages,
    maxDepth: 3,
    wallClockMs: 60_000,
    robots: emptyRobots('http://127.0.0.1/robots.txt'),
    userAgentToken: 'seoauditbot',
    fetchOptions: { allowPrivateTargets: true },
    planner,
    onFetched: (fetch) => {
      const body = fetch.response?.body ?? '';
      return {
        links: [...body.matchAll(/href="([^"]+)"/g)].map((match) =>
          new URL(match[1]!, fetch.finalUrl).toString(),
        ),
      };
    },
    sleep: async () => undefined,
  });

  const paths = outcome.fetches.map((fetch) => new URL(fetch.url).pathname);
  const depths = outcome.fetches
    .map((fetch) => fetch.depth)
    .filter((depth): depth is number => depth !== null);

  return {
    fetched: outcome.fetches.length,
    paths,
    maxDepth: Math.max(...depths),
    depths,
    reasons: outcome.fetches.map((fetch) => fetch.selectionReason),
  };
};

const BUDGET = 40;

describe('smart crawl against the flat frontier, same page budget', () => {
  it('covers more URL patterns without asking for more pages', async () => {
    const fifo = await run(fifoPlanner(), BUDGET);
    const smart = await run(createCrawlPlanner({ budget: BUDGET }), BUDGET);

    expect(smart.fetched).toBeLessThanOrEqual(BUDGET);
    expect(fifo.fetched).toBeLessThanOrEqual(BUDGET);
    expect(patternsIn(smart.paths).size).toBeGreaterThan(patternsIn(fifo.paths).size);
  });

  it('reaches past the first click, which the flat frontier never does here', async () => {
    const fifo = await run(fifoPlanner(), BUDGET);
    const smart = await run(createCrawlPlanner({ budget: BUDGET }), BUDGET);

    expect(fifo.maxDepth).toBe(1);
    expect(smart.maxDepth).toBeGreaterThan(1);
  });

  it('stops one branch from eating the budget', async () => {
    const fifo = await run(fifoPlanner(), BUDGET);
    const smart = await run(createCrawlPlanner({ budget: BUDGET }), BUDGET);

    const share = (result: { paths: string[] }): number =>
      result.paths.filter((path) => path.startsWith('/catalog/tv/')).length / result.paths.length;

    expect(share(fifo)).toBeGreaterThan(0.6);
    expect(share(smart)).toBeLessThan(share(fifo) / 2.5);
  });

  it("spreads the sample over the site's branches instead of one of them", async () => {
    const fifo = await run(fifoPlanner(), BUDGET);
    const smart = await run(createCrawlPlanner({ budget: BUDGET }), BUDGET);

    const branches = (paths: string[]): Set<string> =>
      new Set(paths.map((path) => path.replace(/\/[^/]*$/, '') || '/'));

    expect(branches(smart.paths).size).toBeGreaterThan(branches(fifo.paths).size * 2);
  });

  it('reads every section of the site the flat frontier never opens', async () => {
    const fifo = await run(fifoPlanner(), BUDGET);
    const smart = await run(createCrawlPlanner({ budget: BUDGET }), BUDGET);

    expect(smart.paths).toContain('/blog');
    expect(smart.paths.some((path) => path.startsWith('/blog/post-'))).toBe(true);
    expect(smart.paths.some((path) => path.startsWith('/about/'))).toBe(true);
    expect(fifo.paths.some((path) => path.startsWith('/blog/post-'))).toBe(false);
  });

  it('records why each page was chosen', async () => {
    const smart = await run(createCrawlPlanner({ budget: BUDGET }), BUDGET);

    expect(smart.reasons[0]).toBe('seed');
    expect(smart.reasons.filter((reason) => reason === 'new_pattern').length).toBeGreaterThan(3);
    expect(new Set(smart.reasons).size).toBeGreaterThan(2);
  });
});
