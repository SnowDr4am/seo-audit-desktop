import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawlSite } from '../src/index.js';
import { createCrawlPlanner } from '../src/planner.js';
import { createCrawlTrapGuard } from '../src/traps.js';
import { emptyRobots } from '../src/robots.js';

/**
 * A site of a few hundred real documents with a filter trap and a calendar hung off it. The
 * working profile has no page budget, so the trap rules — not a cutoff at 40 URLs — are what
 * decides where the crawl ends, and the whole document set has to come back.
 */
const ARTICLES = Array.from({ length: 120 }, (_, i) => `/blog/post-${i + 1}`);
const LANDINGS = Array.from({ length: 80 }, (_, i) => `/ru/landing-${i + 1}`);
const FILTERS = Array.from(
  { length: 300 },
  (_, i) => `/catalog?color=c${i}&size=s${i}&brand=b${i}`,
);
const CALENDAR = Array.from({ length: 200 }, (_, i) => `/events/2026/${(i % 12) + 1}`);

const DOCUMENTS = ['/', '/catalog', '/blog', ...ARTICLES, ...LANDINGS];

let server: http.Server;
let origin: string;

const page = (links: string[]): string =>
  `<html><head><title>t</title></head><body>${links
    .map((href) => `<a href="${href}">l</a>`)
    .join('')}</body></html>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]!;
    const send = (links: string[]): void => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(page(links));
    };
    if (path === '/') return send(['/catalog', '/blog', ...LANDINGS]);
    if (path === '/catalog') return send([...FILTERS, ...CALENDAR]);
    if (path === '/blog') return send(ARTICLES);
    return send([]);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const run = async (safetyCap: number) => {
  const planner = createCrawlPlanner();
  const trapGuard = createCrawlTrapGuard({ patternOf: (url) => planner.patternOf(url) });
  const outcome = await crawlSite({
    seeds: [{ url: `${origin}/`, depth: 0, via: 'seed', from: null }],
    siteHost: '127.0.0.1',
    maxPages: safetyCap,
    budgetIsSafetyCap: true,
    maxDepth: 12,
    wallClockMs: 60_000,
    robots: emptyRobots('http://127.0.0.1/robots.txt'),
    userAgentToken: 'seoauditbot',
    fetchOptions: { allowPrivateTargets: true },
    planner,
    trapGuard,
    onFetched: (fetch) => ({
      links: [...(fetch.response?.body ?? '').matchAll(/href="([^"]+)"/g)].map((match) =>
        new URL(match[1]!, fetch.finalUrl).toString(),
      ),
    }),
    sleep: async () => undefined,
  });
  return {
    outcome,
    paths: new Set(outcome.fetches.map((fetch) => new URL(fetch.url).pathname)),
  };
};

describe('full crawl', () => {
  it('reads every document of the site rather than a representative sample', async () => {
    const { outcome, paths } = await run(20_000);

    expect(outcome.fetches.length).toBeGreaterThan(DOCUMENTS.length - 1);
    for (const document of DOCUMENTS) expect(paths.has(document)).toBe(true);
    expect(outcome.limitedBy).toBe('not_limited');
  }, 60_000);

  it('refuses the filter and calendar traps, and says which rule refused them', async () => {
    const { outcome } = await run(20_000);
    const reasons = outcome.excludedCounts;

    expect(reasons.faceted_navigation).toBeGreaterThan(0);
    expect(reasons.calendar_trap).toBeGreaterThan(0);
    expect(outcome.excluded.some((entry) => entry.reason === 'faceted_navigation')).toBe(true);
    // Every refusal names a URL a reader could open and check.
    for (const entry of outcome.excluded) expect(entry.url).toContain('http');
  }, 60_000);

  it('names the runaway guard as the limit when it is what ended the crawl', async () => {
    const { outcome } = await run(25);

    expect(outcome.limitedBy).toBe('safety_cap');
    expect(outcome.fetches.length).toBe(25);
  }, 60_000);
});
