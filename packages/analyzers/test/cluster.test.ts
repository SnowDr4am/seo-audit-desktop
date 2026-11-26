import { describe, expect, it } from 'vitest';
import { emptyImageSummary, type PageRecord } from '@scanner/report-schema';
import { extractFromHtml, type HtmlExtraction } from '../src/html/extract.js';
import { clusterPages } from '../src/site/cluster.js';
import { matchesPattern, urlPatternsOf } from '../src/site/urlPattern.js';

const presetHtml = (slug: string, words: number): string => `<!doctype html>
<html lang="ru"><head><title>${slug}</title>
<link rel="canonical" href="https://example.com/preset/${slug}">
<script type="application/ld+json">{"@type":"Product","name":"${slug}"}</script>
</head><body>
<header class="hdr"><nav class="nav"><ul><li><a href="/">Дом</a></li></ul></nav></header>
<main class="preset"><h1>${slug}</h1>
<section class="block"><h2>Как</h2><p>${'слово '.repeat(words)}</p></section>
<section class="block"><h2>Что</h2><p>текст</p></section>
</main>
<footer class="ftr"><ul><li><a href="/terms">Условия</a></li></ul></footer>
</body></html>`;

const articleHtml = (slug: string): string => `<!doctype html>
<html lang="ru"><head><title>${slug}</title>
<script type="application/ld+json">{"@type":"BlogPosting","headline":"${slug}"}</script>
</head><body>
<header class="hdr"><nav class="nav"><ul><li><a href="/">Дом</a></li></ul></nav></header>
<main class="post"><article class="post-body"><h1>${slug}</h1><p>текст</p></article></main>
<aside class="rel"><ul><li><a href="/blog/a">a</a></li></ul></aside>
<footer class="ftr"><ul><li><a href="/terms">Условия</a></li></ul></footer>
</body></html>`;

const pageOf = (
  url: string,
  extraction: HtmlExtraction,
  overrides: Partial<PageRecord> = {},
): PageRecord => ({
  url,
  final_url: url,
  normalized_url: url,
  http_status: 200,
  redirect_chain: [],
  depth: 1,
  discovered_via: ['link'],
  discovered_from: 'https://example.com/',
  template_id: null,
  page_type: 'unknown',
  page_type_confidence: 0,
  page_type_reasons: [],
  screenshot_ref: null,
  raw: {
    fetched_at: '2026-09-07T10:00:00.000Z',
    http_status: 200,
    content_type: 'text/html',
    bytes: 900,
    title: extraction.title,
    h1: extraction.h1,
    h1_count: extraction.h1Count,
    text_chars: extraction.textChars,
    truncated: false,
    title_length: extraction.titleLength,
    meta_description: extraction.metaDescription,
    description_length: extraction.descriptionLength,
    meta_robots: null,
    robots_directives: [],
    canonical: extraction.canonical,
    lang: extraction.lang,
    h1s: extraction.h1s,
    heading_counts: extraction.headingCounts,
    hreflang: [],
    word_count: extraction.wordCount,
    internal_link_count: 2,
    external_link_count: 0,
    nofollow_link_count: 0,
    structured_data: {
      block_count: extraction.structuredData.blockCount,
      types: extraction.structuredData.types,
      malformed_count: 0,
      malformed_samples: [],
    },
    social: {
      og_title: null,
      og_description: null,
      og_image: null,
      og_type: null,
      og_url: null,
      twitter_card: null,
      twitter_title: null,
      twitter_description: null,
      twitter_image: null,
    },
    spa_markers: [],
    script_count: 1,
    noscript_chars: 0,
    headings: extraction.headings,
    images: emptyImageSummary,
  },
  rendered: null,
  indexable: { value: true, blocked_by: [], reason_code: null },
  robots: { state: 'allowed', rule: null, matched_user_agent: '*' },
  x_robots_tag: null,
  canonical: { raw: null, resolved: url, state: 'self', target_status: 200 },
  inlink_count: 1,
  outlink_count: 2,
  render: {
    state: 'not_selected',
    reason_code: null,
    diff_codes: [],
    error_code: null,
    duration_ms: null,
  },
  attempts: 1,
  duration_ms: 100,
  error_code: null,
  selection_reason: null,
  ...overrides,
});

const build = () => {
  const pages: PageRecord[] = [];
  const extractions = new Map<string, HtmlExtraction>();

  for (const [index, slug] of ['alpha', 'beta', 'gamma', 'delta'].entries()) {
    const url = `https://example.com/preset/${slug}`;
    const extraction = extractFromHtml(presetHtml(slug, 20 + index * 5));
    extractions.set(url, extraction);
    pages.push(pageOf(url, extraction));
  }
  for (const slug of ['one', 'two', 'three']) {
    const url = `https://example.com/blog/${slug}`;
    const extraction = extractFromHtml(articleHtml(slug));
    extractions.set(url, extraction);
    pages.push(pageOf(url, extraction));
  }

  return clusterPages({
    pages,
    extractions,
    discoveredUrls: [
      ...pages.map((page) => page.normalized_url),
      'https://example.com/preset/epsilon',
      'https://example.com/preset/zeta',
      'https://example.com/preset/eta',
    ],
    seedUrl: 'https://example.com/',
  });
};

describe('template clustering', () => {
  it('groups pages of one template and separates different ones', () => {
    const { clusters } = build();
    expect(clusters).toHaveLength(2);
    expect(clusters[0]!.coverage.observed).toBe(4);
    expect(clusters[0]!.url_patterns).toEqual(['/preset/*']);
    expect(clusters[1]!.url_patterns).toEqual(['/blog/*']);
    expect(clusters[1]!.coverage.observed).toBe(3);
  });

  it('is deterministic', () => {
    const first = build().clusters.map((cluster) => cluster.template_id);
    const second = build().clusters.map((cluster) => cluster.template_id);
    expect(first).toEqual(second);
  });

  it('counts the discovered population separately from what was crawled', () => {
    const cluster = build().clusters[0]!;
    expect(cluster.coverage.observed).toBe(4);
    expect(cluster.coverage.discovered).toBe(7);
    expect(cluster.coverage.ratio).toBeCloseTo(4 / 7, 2);
  });

  it('assigns a page type to the template and to every page', () => {
    const { clusters } = build();
    expect(clusters[0]!.page_type).toBe('product');
    expect(clusters[0]!.page_type_confidence).toBeGreaterThan(0);
    expect(clusters[1]!.page_type).toBe('article');
  });

  it('picks representative pages deterministically and bounds them', () => {
    const cluster = build().clusters[0]!;
    expect(cluster.representatives.length).toBeGreaterThan(0);
    expect(cluster.representatives.length).toBeLessThanOrEqual(5);
    expect(cluster.representatives.map((r) => r.reason_code)).toContain('shortest_url');
    expect(build().clusters[0]!.representatives).toEqual(cluster.representatives);
  });

  it('flags a page that breaks the habits of its own template', () => {
    const pages: PageRecord[] = [];
    const extractions = new Map<string, HtmlExtraction>();
    for (const [index, slug] of ['alpha', 'beta', 'gamma', 'delta'].entries()) {
      const url = `https://example.com/preset/${slug}`;
      const extraction = extractFromHtml(presetHtml(slug, 20));
      extractions.set(url, extraction);
      pages.push(
        pageOf(
          url,
          extraction,
          index === 3
            ? { indexable: { value: false, blocked_by: ['meta'], reason_code: 'noindex' } }
            : {},
        ),
      );
    }

    const { clusters } = clusterPages({
      pages,
      extractions,
      discoveredUrls: pages.map((page) => page.normalized_url),
      seedUrl: 'https://example.com/',
    });
    expect(clusters[0]!.outliers).toHaveLength(1);
    expect(clusters[0]!.outliers[0]!.reason_codes).toContain('indexability_differs');
  });

  it('leaves a page with no HTML out of every template but still names its type', () => {
    const extraction = extractFromHtml(presetHtml('alpha', 20));
    const html = pageOf('https://example.com/preset/alpha', extraction);
    const broken = pageOf('https://example.com/login', extraction, {
      raw: null,
      http_status: 0,
      error_code: 'NETWORK_ERROR',
    });

    const { clusters, unclustered } = clusterPages({
      pages: [html, broken],
      extractions: new Map([[html.normalized_url, extraction]]),
      discoveredUrls: [],
      seedUrl: 'https://example.com/',
    });
    expect(unclustered).toEqual(['https://example.com/login']);
    expect(clusters).toHaveLength(1);
    expect(broken.page_type).toBe('auth');
    expect(broken.template_id).toBeNull();
  });
});

describe('url patterns', () => {
  it('generalises a segment the cluster fills with many values', () => {
    expect(
      urlPatternsOf([
        'https://example.com/preset/a',
        'https://example.com/preset/b',
        'https://example.com/preset/c',
      ]),
    ).toEqual(['/preset/*']);
  });

  it('keeps a segment that never varies', () => {
    expect(urlPatternsOf(['https://example.com/pricing'])).toEqual(['/pricing']);
  });

  it('does not turn two unrelated paths into a wildcard that matches half the site', () => {
    expect(urlPatternsOf(['https://example.com/terms', 'https://example.com/offer'])).toEqual([
      '/offer',
      '/terms',
    ]);
  });

  it('matches an uncrawled URL against a pattern', () => {
    expect(matchesPattern('https://example.com/preset/zeta', '/preset/*')).toBe(true);
    expect(matchesPattern('https://example.com/blog/zeta', '/preset/*')).toBe(false);
    expect(matchesPattern('https://example.com/preset/a/b', '/preset/*')).toBe(false);
  });
});
