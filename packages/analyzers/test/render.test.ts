import { describe, expect, it } from 'vitest';
import { compareRawRendered, selectRenderTargets } from '../src/technical/render.js';

const candidate = (overrides: Partial<Parameters<typeof selectRenderTargets>[0][number]>) => ({
  url: 'https://example.com/x',
  isHome: false,
  depth: 1,
  textChars: 5000,
  h1Count: 1,
  title: 'Страница',
  spaMarkers: [] as string[],
  noscriptChars: 0,
  indexable: true,
  ...overrides,
});

const options = { budget: 3, minRawTextChars: 200, homeTitle: 'Главная' };

describe('render selection', () => {
  it('always takes the homepage first', () => {
    const selection = selectRenderTargets(
      [
        candidate({ url: 'https://example.com/a' }),
        candidate({ url: 'https://example.com/', isHome: true, depth: 0 }),
      ],
      options,
    );
    expect(selection[0]).toEqual({ url: 'https://example.com/', reasonCode: 'homepage' });
  });

  it('opens one page of every URL pattern big enough to be a template', () => {
    const selection = selectRenderTargets(
      [
        candidate({ url: 'https://example.com/', isHome: true, depth: 0 }),
        candidate({ url: 'https://example.com/blog/a', depth: 2 }),
        candidate({ url: 'https://example.com/blog/b', depth: 2 }),
        candidate({ url: 'https://example.com/blog/c', depth: 2 }),
        candidate({ url: 'https://example.com/preset/1', depth: 2 }),
        candidate({ url: 'https://example.com/preset/2', depth: 2 }),
        candidate({ url: 'https://example.com/preset/3', depth: 2 }),
        candidate({ url: 'https://example.com/preset/4', depth: 2 }),
      ],
      { ...options, budget: 3 },
    );
    expect(selection).toEqual([
      { url: 'https://example.com/', reasonCode: 'homepage' },
      { url: 'https://example.com/preset/1', reasonCode: 'template_sample' },
      { url: 'https://example.com/blog/a', reasonCode: 'template_sample' },
    ]);
  });

  it('prefers pages whose raw HTML is suspiciously empty', () => {
    const selection = selectRenderTargets(
      [
        candidate({ url: 'https://example.com/full' }),
        candidate({ url: 'https://example.com/thin', textChars: 40 }),
      ],
      { ...options, budget: 1 },
    );
    expect(selection).toEqual([{ url: 'https://example.com/thin', reasonCode: 'low_raw_text' }]);
  });

  it('picks pages with SPA markers and no H1', () => {
    const selection = selectRenderTargets(
      [candidate({ url: 'https://example.com/spa', h1Count: 0, spaMarkers: ['#root'] })],
      { ...options, budget: 1 },
    );
    expect(selection[0]?.reasonCode).toBe('spa_markers_without_h1');
  });

  it('picks a non-home page whose title equals the homepage title', () => {
    const selection = selectRenderTargets(
      [candidate({ url: 'https://example.com/copy', title: 'Главная' })],
      { ...options, budget: 1 },
    );
    expect(selection[0]?.reasonCode).toBe('title_matches_homepage');
  });

  it('never exceeds the budget and never repeats a URL', () => {
    const selection = selectRenderTargets(
      [
        candidate({ url: 'https://example.com/', isHome: true, depth: 0, textChars: 10 }),
        candidate({ url: 'https://example.com/a', textChars: 10 }),
        candidate({ url: 'https://example.com/b', textChars: 10 }),
        candidate({ url: 'https://example.com/c', textChars: 10 }),
      ],
      { ...options, budget: 2 },
    );
    expect(selection).toHaveLength(2);
    expect(new Set(selection.map((entry) => entry.url)).size).toBe(2);
  });

  it('is deterministic: the same crawl yields the same sample', () => {
    const candidates = [
      candidate({ url: 'https://example.com/b', depth: 2 }),
      candidate({ url: 'https://example.com/a', depth: 2 }),
      candidate({ url: 'https://example.com/c', depth: 1 }),
    ];
    const first = selectRenderTargets(candidates, options);
    const second = selectRenderTargets([...candidates].reverse(), options);
    expect(first).toEqual(second);
  });

  it('spends a small budget on landings, pricing and legal pages before listings', () => {
    const selection = selectRenderTargets(
      [
        candidate({ url: 'https://example.com/', isHome: true, depth: 0 }),
        candidate({ url: 'https://example.com/blog', depth: 1 }),
        candidate({ url: 'https://example.com/about-us', depth: 1 }),
        candidate({ url: 'https://example.com/examples', depth: 1 }),
        candidate({ url: 'https://example.com/ru/ai-avatar', depth: 2 }),
        candidate({ url: 'https://example.com/ru/ozhivit-foto', depth: 2 }),
        candidate({ url: 'https://example.com/pricing', depth: 1 }),
        candidate({ url: 'https://example.com/terms', depth: 1 }),
      ],
      { ...options, budget: 5 },
    );
    expect(selection).toEqual([
      { url: 'https://example.com/', reasonCode: 'homepage' },
      { url: 'https://example.com/ru/ai-avatar', reasonCode: 'seo_landing' },
      { url: 'https://example.com/pricing', reasonCode: 'commercial_page' },
      { url: 'https://example.com/terms', reasonCode: 'trust_legal_page' },
      { url: 'https://example.com/ru/ozhivit-foto', reasonCode: 'seo_landing' },
    ]);
  });

  it('keeps representative pages for whatever budget the key pages leave', () => {
    const selection = selectRenderTargets(
      [
        candidate({ url: 'https://example.com/pricing' }),
        candidate({ url: 'https://example.com/blog' }),
        candidate({ url: 'https://example.com/odd', crawlSelectionReason: 'anomaly' }),
      ],
      { ...options, budget: 3 },
    );
    expect(selection.map((entry) => entry.reasonCode)).toEqual([
      'commercial_page',
      'anomalous_page',
      'representative_sample',
    ]);
  });

  it('renders nothing when the budget is zero', () => {
    expect(selectRenderTargets([candidate({})], { ...options, budget: 0 })).toEqual([]);
  });
});

const snapshot = (overrides: Partial<Parameters<typeof compareRawRendered>[0]> = {}) => ({
  textChars: 1000,
  title: 'Заголовок',
  h1: 'H1',
  h1Count: 1,
  canonical: 'https://example.com/',
  metaDescription: 'Описание',
  metaRobots: null,
  internalLinks: 10,
  structuredDataTypes: ['WebPage'],
  ...overrides,
});

describe('raw vs rendered comparison', () => {
  it('reports nothing when the two agree', () => {
    expect(compareRawRendered(snapshot(), snapshot())).toEqual([]);
  });

  it('reports text that only appears after rendering', () => {
    expect(
      compareRawRendered(snapshot({ textChars: 50 }), snapshot({ textChars: 3000 })),
    ).toContain('text_only_after_render');
  });

  it('ignores a small text difference', () => {
    expect(
      compareRawRendered(snapshot({ textChars: 1000 }), snapshot({ textChars: 1100 })),
    ).toEqual([]);
  });

  it('reports title, H1, links and schema that appear only after rendering', () => {
    const codes = compareRawRendered(
      snapshot({ title: null, h1: null, h1Count: 0, internalLinks: 2, structuredDataTypes: [] }),
      snapshot({ internalLinks: 30 }),
    );
    expect(codes).toEqual(
      expect.arrayContaining([
        'title_only_after_render',
        'h1_only_after_render',
        'links_only_after_render',
        'structured_data_only_after_render',
      ]),
    );
  });

  it('reports text the client removes after rendering', () => {
    expect(
      compareRawRendered(snapshot({ textChars: 1514 }), snapshot({ textChars: 1069 })),
    ).toContain('text_lost_after_render');
  });

  it('ignores a small loss of text', () => {
    expect(compareRawRendered(snapshot({ textChars: 1000 }), snapshot({ textChars: 900 }))).toEqual(
      [],
    );
  });

  it('reports H1, headings and links that disappear after rendering', () => {
    const codes = compareRawRendered(
      snapshot({ internalLinks: 20, headingCount: 10 }),
      snapshot({ h1: null, h1Count: 0, internalLinks: 5, headingCount: 3 }),
    );
    expect(codes).toEqual(
      expect.arrayContaining([
        'h1_lost_after_render',
        'headings_lost_after_render',
        'links_lost_after_render',
      ]),
    );
    expect(codes).not.toContain('text_lost_after_render');
  });

  it('does not compare headings when a side did not count them', () => {
    expect(
      compareRawRendered(snapshot({ headingCount: 10 }), snapshot({ headingCount: null })),
    ).not.toContain('headings_lost_after_render');
  });

  it('reports a canonical the client rewrites', () => {
    expect(
      compareRawRendered(snapshot(), snapshot({ canonical: 'https://example.com/other' })),
    ).toContain('canonical_differs');
  });

  it('reports metadata rewritten on the client', () => {
    expect(compareRawRendered(snapshot(), snapshot({ title: 'Другой' }))).toContain(
      'metadata_differs',
    );
  });
});
