import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawlSite } from '../src/crawl.js';
import { emptyRobots, parseRobotsTxt, type RobotsDocument } from '../src/robots.js';

let server: http.Server;
let origin: string;
let requests: string[] = [];
let flakyHits = 0;

const html = (links: string[]): string =>
  `<html><head><title>t</title></head><body>${links
    .map((href) => `<a href="${href}">l</a>`)
    .join('')}</body></html>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    requests.push(url);

    if (url === '/flaky') {
      flakyHits += 1;
      if (flakyHits < 3) {
        res.writeHead(503);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html([]));
      return;
    }
    if (url === '/permanent') {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('no');
      return;
    }

    // /d0 → /d1 → /d2 → /d3 …, plus a self-link and a duplicate to exercise dedup
    const match = /^\/d(\d+)$/.exec(url);
    if (match !== null || url === '/') {
      const depth = match === null ? 0 : Number(match[1]);
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html([`/d${depth + 1}`, `/d${depth + 1}?utm_source=x`, url, '/d1']));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const robots = (text?: string): RobotsDocument =>
  text === undefined
    ? emptyRobots('http://127.0.0.1/robots.txt')
    : {
        ...emptyRobots('http://127.0.0.1/robots.txt'),
        ...parseRobotsTxt(text),
        status: 200,
        available: true,
        fetchedAt: new Date().toISOString(),
      };

const run = (overrides: Partial<Parameters<typeof crawlSite>[0]> = {}) =>
  crawlSite({
    seeds: [{ url: `${origin}/`, depth: 0, via: 'seed', from: null }],
    siteHost: '127.0.0.1',
    maxPages: 20,
    maxDepth: 2,
    wallClockMs: 20_000,
    robots: robots(),
    userAgentToken: 'seoauditbot',
    fetchOptions: { allowPrivateTargets: true },
    onFetched: (fetch) => {
      const body = fetch.response?.body ?? '';
      const links = [...body.matchAll(/href="([^"]+)"/g)].map((m) =>
        new URL(m[1]!, fetch.finalUrl).toString(),
      );
      return { links };
    },
    sleep: async () => undefined,
    ...overrides,
  });

describe('bounded crawl', () => {
  it('stops at the configured depth', async () => {
    const outcome = await run({ maxDepth: 2 });
    const paths = outcome.fetches.map((fetch) => new URL(fetch.url).pathname).sort();

    expect(paths).toEqual(['/', '/d1', '/d2']);
    expect(outcome.fetches.find((f) => f.url.endsWith('/d2'))?.depth).toBe(2);
  });

  it('fetches each normalized URL exactly once', async () => {
    requests = [];
    const outcome = await run({ maxDepth: 1 });
    const documentRequests = requests.filter((path) => path === '/' || path.startsWith('/d'));

    expect(new Set(outcome.fetches.map((f) => f.url)).size).toBe(outcome.fetches.length);
    // `/d1`, `/d1?utm_source=x` and the duplicate `/d1` link collapse into one request
    expect(documentRequests.filter((path) => path === '/d1')).toHaveLength(1);
  });

  it('stops at the page budget and reports what limited it', async () => {
    const outcome = await run({ maxPages: 2, maxDepth: 10 });

    expect(outcome.fetches).toHaveLength(2);
    expect(outcome.limitedBy).toBe('profile_max_pages');
    expect(outcome.deferred.length).toBeGreaterThan(0);
  });

  it('reports the wall-clock limit rather than running past it', async () => {
    const outcome = await run({ maxPages: 50, maxDepth: 10, wallClockMs: 1 });
    expect(outcome.limitedBy).toBe('wall_clock');
  });

  it('does not fetch a URL robots.txt disallows, but records the refusal', async () => {
    const outcome = await run({
      robots: robots('User-agent: *\nDisallow: /d1'),
      maxDepth: 2,
    });

    const blocked = outcome.fetches.find((fetch) => fetch.url.endsWith('/d1'));
    expect(blocked?.response).toBeNull();
    expect(blocked?.errorCode).toBe('ROBOTS_DISALLOWED');
    expect(blocked?.robots.rule).toBe('Disallow: /d1');
  });

  it('retries a 503 and does not retry a 404', async () => {
    flakyHits = 0;
    requests = [];
    const outcome = await crawlSite({
      seeds: [
        { url: `${origin}/flaky`, depth: 0, via: 'seed', from: null },
        { url: `${origin}/permanent`, depth: 0, via: 'seed', from: null },
      ],
      siteHost: '127.0.0.1',
      maxPages: 5,
      maxDepth: 0,
      wallClockMs: 20_000,
      robots: robots(),
      userAgentToken: 'seoauditbot',
      fetchOptions: { allowPrivateTargets: true },
      onFetched: () => ({ links: [] }),
      sleep: async () => undefined,
    });

    expect(requests.filter((path) => path === '/flaky')).toHaveLength(3);
    expect(requests.filter((path) => path === '/permanent')).toHaveLength(1);
    expect(outcome.fetches.find((f) => f.url.endsWith('/flaky'))?.response?.status).toBe(200);
    expect(outcome.retries).toBe(2);
  });

  it('records how a URL was discovered and from where', async () => {
    const outcome = await run({ maxDepth: 1 });
    const child = outcome.fetches.find((fetch) => fetch.url.endsWith('/d1'));

    expect(child?.discoveredVia).toEqual(['link']);
    expect(child?.discoveredFrom).toBe(`${origin}/`);
  });
});
