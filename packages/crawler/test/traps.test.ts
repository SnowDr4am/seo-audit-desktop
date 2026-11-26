import { describe, expect, it } from 'vitest';
import { createCrawlTrapGuard } from '../src/traps.js';
import { createCrawlPlanner } from '../src/planner.js';

const guardOf = () => {
  const planner = createCrawlPlanner();
  return createCrawlTrapGuard({ patternOf: (url) => planner.patternOf(url) });
};

const link = (guard: ReturnType<typeof guardOf>, path: string) =>
  guard.admit(`https://example.com${path}`, { fromSitemap: false });

describe('crawl trap rules', () => {
  /**
   * The page budget used to be the protection: whatever the frontier filled up with, the crawl
   * stopped after 40 URLs. A crawl that reads the whole site has to refuse the addresses that
   * are not documents, and say which rule refused them.
   */
  it('admits ordinary documents, including one with a single meaningful parameter', () => {
    const guard = guardOf();
    expect(link(guard, '/ru/ozhivit-foto')).toBeNull();
    expect(link(guard, '/blog/category/ai-photoshoot')).toBeNull();
    expect(link(guard, '/catalog?sort=price')).toBeNull();
  });

  it('refuses a filter combination and names it', () => {
    const guard = guardOf();
    const verdict = link(guard, '/catalog?color=red&size=xl&brand=acme&sort=price');
    expect(verdict?.reason).toBe('faceted_navigation');
    expect(guard.counts().faceted_navigation).toBe(1);
  });

  it('refuses a calendar, by parameter and by path shape', () => {
    const guard = guardOf();
    expect(link(guard, '/events?month=2026-09')?.reason).toBe('calendar_trap');
    expect(link(guard, '/events/2026/09/16')?.reason).toBe('calendar_trap');
  });

  it('refuses a self-referencing loop and a path deeper than any document tree', () => {
    const guard = guardOf();
    expect(link(guard, '/a/b/a/b/a/b')?.reason).toBe('repeating_path_segment');
    expect(link(guard, `/${Array.from({ length: 12 }, (_, i) => `s${i}`).join('/')}`)?.reason).toBe(
      'path_too_deep',
    );
  });

  it('stops after enough filter variants of one list, and keeps the rest of the site', () => {
    const guard = guardOf();
    for (let index = 0; index < 60; index += 1) {
      link(guard, `/catalog?filter=${index}`);
    }
    expect(guard.counts().query_combination_cap).toBeGreaterThan(0);
    // A different path is unaffected: the cap is per list, not per site.
    expect(link(guard, '/about?ref_id=7')).toBeNull();
  });

  /**
   * A sitemap URL is the site's own statement that the address is a document, so the rules
   * about filters and calendars do not apply to it — only the ones about addresses no crawl
   * can end on.
   */
  it('takes a sitemap URL the link rules would refuse, but not an endless path', () => {
    const guard = guardOf();
    const declared = (path: string) =>
      guard.admit(`https://example.com${path}`, { fromSitemap: true });
    expect(declared('/events/2026/09/16')).toBeNull();
    expect(declared('/catalog?a=1&b=2&c=3&d=4')).toBeNull();
    expect(declared('/a/b/a/b/a/b')?.reason).toBe('repeating_path_segment');
  });

  it('counts a refused URL once, however often it is met', () => {
    const guard = guardOf();
    link(guard, '/events/2026/09/16');
    link(guard, '/events/2026/09/16');
    expect(guard.counts().calendar_trap).toBe(1);
    expect(guard.exclusions()).toHaveLength(1);
  });
});
