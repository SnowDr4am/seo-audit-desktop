import { describe, expect, it } from 'vitest';
import { createCrawlPlanner } from '../src/planner.js';
import type { CrawlFetch, CrawlTask } from '../src/crawl.js';

const task = (
  path: string,
  depth: number | null = 1,
  via: CrawlTask['via'] = 'link',
): CrawlTask => ({
  url: `https://example.com${path}`,
  depth,
  via,
  from: null,
});

const fetchOf = (path: string, overrides: Partial<CrawlFetch> = {}): CrawlFetch =>
  ({
    url: `https://example.com${path}`,
    finalUrl: `https://example.com${path}`,
    depth: 1,
    discoveredVia: ['link'],
    discoveredFrom: null,
    robots: { state: 'allowed', rule: null, matchedUserAgent: null },
    attempts: 1,
    response: null,
    errorCode: null,
    errorMessage: null,
    errorDetails: null,
    selectionReason: 'sample',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
    ...overrides,
  }) as CrawlFetch;

/** Drains a frontier the way `crawlSite` does, so the order under test is the real one. */
const drain = (tasks: CrawlTask[], budget: number): { path: string; reason: string }[] => {
  const planner = createCrawlPlanner();
  const frontier = [...tasks];
  const taken: { path: string; reason: string }[] = [];
  while (taken.length < budget) {
    const plan = planner.pick(frontier);
    if (plan === null) break;
    const chosen = frontier.splice(plan.index, 1)[0]!;
    taken.push({ path: new URL(chosen.url).pathname, reason: plan.reason });
  }
  return taken;
};

describe('crawl planner', () => {
  it('derives a slot only once the site fills a position with three values', () => {
    const planner = createCrawlPlanner();
    planner.observe(['https://example.com/terms', 'https://example.com/offer']);
    expect(planner.patternOf('https://example.com/terms')).toBe('/terms');

    planner.observe(['https://example.com/about']);
    expect(planner.patternOf('https://example.com/terms')).toBe('/*');
  });

  it('keeps positions literal per prefix, so two branches stay two patterns', () => {
    const planner = createCrawlPlanner();
    planner.observe([
      'https://example.com/catalog/a',
      'https://example.com/catalog/b',
      'https://example.com/catalog/c',
      'https://example.com/blog/one',
    ]);
    expect(planner.patternOf('https://example.com/catalog/a')).toBe('/catalog/*');
    expect(planner.patternOf('https://example.com/blog/one')).toBe('/blog/one');
  });

  it('gives every pattern a representative before any pattern gets a second page', () => {
    const mass = Array.from({ length: 30 }, (_, index) => task(`/catalog/p${index}`, 2));
    const taken = drain([...mass, task('/blog/a', 2), task('/blog/b', 2), task('/blog/c', 2)], 2);

    expect(new Set(taken.map((row) => row.path.split('/')[1])).size).toBe(2);
    expect(taken.every((row) => row.reason === 'new_pattern')).toBe(true);
  });

  it('caps a mass pattern instead of letting it drain the budget', () => {
    const mass = Array.from({ length: 200 }, (_, index) => task(`/catalog/p${index}`, 2));
    const nav = ['/about', '/contacts', '/pricing', '/delivery'].map((path) => task(path, 1));
    const taken = drain([...mass, ...nav], 8);

    const fromCatalog = taken.filter((row) => row.path.startsWith('/catalog/')).length;
    expect(fromCatalog).toBeLessThanOrEqual(4);
    expect(taken.filter((row) => nav.some((n) => n.url.endsWith(row.path))).length).toBeGreaterThan(
      0,
    );
  });

  it('fills each pattern to the systemic sample before spending on a fourth page', () => {
    const a = Array.from({ length: 10 }, (_, index) => task(`/a/p${index}`, 2));
    const b = Array.from({ length: 10 }, (_, index) => task(`/b/p${index}`, 2));
    const taken = drain([...a, ...b], 6);

    expect(taken.filter((row) => row.path.startsWith('/a/')).length).toBe(3);
    expect(taken.filter((row) => row.path.startsWith('/b/')).length).toBe(3);
  });

  it('returns a second look at a pattern whose first page answered badly', () => {
    const planner = createCrawlPlanner();
    const frontier = [
      task('/a/p1', 2),
      task('/a/p2', 2),
      task('/a/p3', 2),
      task('/b/p1', 2),
      task('/b/p2', 2),
      task('/b/p3', 2),
    ];
    planner.observe(frontier.map((entry) => entry.url));

    const first = planner.pick(frontier)!;
    const firstTask = frontier.splice(first.index, 1)[0]!;
    planner.record(fetchOf(new URL(firstTask.url).pathname, { errorCode: 'NETWORK_ERROR' }));

    // The other pattern still gets its first page — breadth is never traded away …
    const second = planner.pick(frontier)!;
    expect(second.reason).toBe('new_pattern');
    frontier.splice(second.index, 1);

    // … but the broken pattern is what the next page of the budget goes to.
    const third = planner.pick(frontier)!;
    expect(third.reason).toBe('anomaly');
    expect(frontier[third.index]!.url).toContain('/a/');
  });

  it('picks the same pages in the same order on a repeated run', () => {
    const tasks = [
      task('/catalog/a', 2),
      task('/catalog/b', 2),
      task('/catalog/c', 2),
      task('/about', 1),
      task('/blog/x', 2),
      task('/blog/y', 2),
    ];
    expect(drain(tasks, 5)).toEqual(drain(tasks, 5));
  });

  /**
   * Concurrent fetches append to the frontier in the order responses arrive, which differs
   * between runs. That arrival order is allowed to change *which URLs are pending*; for a given
   * pending set the choice must not depend on where each URL happens to sit.
   */
  it('picks the same pages whatever order the same frontier arrived in', () => {
    const tasks = [
      task('/catalog/a', 2),
      task('/catalog/b', 2),
      task('/catalog/c', 2),
      task('/catalog/d', 2),
      task('/about', 1),
      task('/blog/x', 2),
      task('/blog/y', 2),
      task('/blog/z', 2),
    ];
    const reference = drain(tasks, 6);
    const rotations = [
      [...tasks].reverse(),
      [...tasks.slice(3), ...tasks.slice(0, 3)],
      [tasks[5]!, tasks[1]!, tasks[7]!, tasks[0]!, tasks[4]!, tasks[2]!, tasks[6]!, tasks[3]!],
    ];
    for (const order of rotations) expect(drain(order, 6)).toEqual(reference);
  });

  it('counts the patterns it found and the ones it actually sampled', () => {
    const planner = createCrawlPlanner();
    const frontier = [task('/a/1', 2), task('/a/2', 2), task('/a/3', 2), task('/b/1', 2)];
    planner.observe(frontier.map((entry) => entry.url));

    const plan = planner.pick(frontier)!;
    frontier.splice(plan.index, 1);

    const stats = planner.stats();
    expect(stats.patternsFound).toBe(2);
    expect(stats.patternsSampled).toBe(1);
    expect(stats.byReason.new_pattern).toBe(1);
  });
});

describe('crawl planner key-page lane', () => {
  it('takes lane pages right after the entry page, ahead of pattern rotation', () => {
    const lane = ['/ru/ozhivit-foto', '/pricing', '/ru/restavraciya-foto'].map(
      (path) => `https://example.com${path}`,
    );
    const planner = createCrawlPlanner({ budget: 10, priorityUrls: lane });
    const frontier: CrawlTask[] = [
      task('/blog', 1),
      task('/about', 1),
      task('/preset/one', 1),
      task('/ru/restavraciya-foto', null, 'sitemap'),
      task('/', 0, 'seed'),
      task('/pricing', null, 'sitemap'),
      task('/ru/ozhivit-foto', null, 'sitemap'),
    ];
    const taken: { path: string; reason: string }[] = [];
    for (;;) {
      const plan = planner.pick(frontier);
      if (plan === null) break;
      const chosen = frontier.splice(plan.index, 1)[0]!;
      taken.push({ path: new URL(chosen.url).pathname, reason: plan.reason });
    }
    expect(taken.slice(0, 4)).toEqual([
      { path: '/', reason: 'seed' },
      { path: '/ru/ozhivit-foto', reason: 'key_page' },
      { path: '/pricing', reason: 'key_page' },
      { path: '/ru/restavraciya-foto', reason: 'key_page' },
    ]);
    expect(planner.stats().byReason.key_page).toBe(3);
  });
});
