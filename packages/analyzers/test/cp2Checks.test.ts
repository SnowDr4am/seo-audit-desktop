import { describe, expect, it } from 'vitest';
import { emptyImageSummary, type ImageSummary, type PageRecord } from '@scanner/report-schema';
import { analyzeHeadings } from '../src/technical/headings.js';
import { analyzeHreflang } from '../src/technical/hreflang.js';
import { analyzeImages } from '../src/technical/images.js';
import { analyzeRedirects } from '../src/technical/redirects.js';
import { analyzeSocial } from '../src/technical/social.js';

const normalize = (href: string, base: string): string | null => {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
};

const page = (
  url: string,
  overrides: Partial<PageRecord> = {},
  raw: Partial<NonNullable<PageRecord['raw']>> = {},
): PageRecord => ({
  url,
  final_url: url,
  normalized_url: url,
  http_status: 200,
  redirect_chain: [],
  depth: 1,
  discovered_via: ['link'],
  discovered_from: null,
  template_id: null,
  page_type: 'unknown',
  page_type_confidence: 0,
  page_type_reasons: [],
  screenshot_ref: null,
  raw: {
    fetched_at: '2026-09-07T10:00:00.000Z',
    http_status: 200,
    content_type: 'text/html',
    bytes: 1,
    title: 'T',
    h1: 'H',
    h1_count: 1,
    text_chars: 10,
    truncated: false,
    title_length: 1,
    meta_description: 'D',
    description_length: 1,
    meta_robots: null,
    robots_directives: [],
    canonical: url,
    lang: 'ru',
    h1s: ['H'],
    heading_counts: { h1: 1, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
    hreflang: [],
    word_count: 10,
    internal_link_count: 1,
    external_link_count: 0,
    nofollow_link_count: 0,
    structured_data: { block_count: 0, types: [], malformed_count: 0, malformed_samples: [] },
    social: {
      og_title: 'T',
      og_description: 'D',
      og_image: 'https://example.com/og.png',
      og_type: 'website',
      og_url: url,
      twitter_card: 'summary',
      twitter_title: null,
      twitter_description: null,
      twitter_image: null,
    },
    spa_markers: [],
    script_count: 0,
    noscript_chars: 0,
    headings: [{ level: 1, text: 'H', empty: false }],
    images: emptyImageSummary,
    ...raw,
  },
  rendered: null,
  indexable: { value: true, blocked_by: [], reason_code: null },
  robots: { state: 'allowed', rule: null, matched_user_agent: '*' },
  x_robots_tag: null,
  canonical: { raw: url, resolved: url, state: 'self', target_status: 200 },
  inlink_count: 1,
  outlink_count: 1,
  render: {
    state: 'not_selected',
    reason_code: null,
    diff_codes: [],
    error_code: null,
    duration_ms: null,
  },
  attempts: 1,
  duration_ms: 10,
  error_code: null,
  selection_reason: null,
  ...overrides,
});

describe('hreflang analysis', () => {
  it('accepts a correct reciprocal pair and reports nothing', () => {
    const ru = page(
      'https://example.com/',
      {},
      {
        hreflang: [
          { hreflang: 'ru', href: 'https://example.com/' },
          { hreflang: 'en', href: 'https://example.com/en' },
          { hreflang: 'x-default', href: 'https://example.com/' },
        ],
      },
    );
    const en = page(
      'https://example.com/en',
      {},
      {
        hreflang: [
          { hreflang: 'ru', href: 'https://example.com/' },
          { hreflang: 'en', href: 'https://example.com/en' },
          { hreflang: 'x-default', href: 'https://example.com/' },
        ],
      },
    );

    const report = analyzeHreflang({ pages: [ru, en], normalize });
    expect(report.missing_self).toEqual([]);
    expect(report.missing_reciprocal).toEqual([]);
    expect(report.duplicates).toEqual([]);
    expect(report.has_x_default).toBe(true);
    expect(report.languages).toEqual(['en', 'ru', 'x-default']);
  });

  it('reports an invalid language value', () => {
    const one = page(
      'https://example.com/',
      {},
      {
        hreflang: [{ hreflang: 'russian', href: 'https://example.com/' }],
      },
    );
    const report = analyzeHreflang({ pages: [one], normalize });
    expect(report.invalid.map((issue) => issue.value)).toEqual(['russian']);
  });

  it('reports a duplicate language but not an x-default sharing a target', () => {
    const one = page(
      'https://example.com/',
      {},
      {
        hreflang: [
          { hreflang: 'ru', href: 'https://example.com/' },
          { hreflang: 'ru', href: 'https://example.com/ru' },
          { hreflang: 'x-default', href: 'https://example.com/' },
        ],
      },
    );
    const report = analyzeHreflang({ pages: [one], normalize });
    expect(report.duplicates.map((issue) => issue.code)).toEqual(['duplicate_value']);
  });

  it('reports a missing self-reference', () => {
    const one = page(
      'https://example.com/a',
      {},
      {
        hreflang: [{ hreflang: 'en', href: 'https://example.com/b' }],
      },
    );
    const two = page(
      'https://example.com/b',
      {},
      {
        hreflang: [{ hreflang: 'en', href: 'https://example.com/b' }],
      },
    );
    const report = analyzeHreflang({ pages: [one, two], normalize });
    expect(report.missing_self).toEqual(['https://example.com/a']);
  });

  it('never claims a reciprocal is missing when the target was outside the crawl', () => {
    const one = page(
      'https://example.com/',
      {},
      {
        hreflang: [
          { hreflang: 'ru', href: 'https://example.com/' },
          { hreflang: 'de', href: 'https://example.com/de' },
        ],
      },
    );
    const report = analyzeHreflang({ pages: [one], normalize });
    expect(report.missing_reciprocal).toEqual([]);
    expect(report.unverified.map((issue) => issue.code)).toEqual(['target_outside_crawl_scope']);
  });

  it('reports a reciprocal only when both sides were fetched', () => {
    const one = page(
      'https://example.com/a',
      {},
      {
        hreflang: [
          { hreflang: 'ru', href: 'https://example.com/a' },
          { hreflang: 'en', href: 'https://example.com/b' },
        ],
      },
    );
    const two = page(
      'https://example.com/b',
      {},
      {
        hreflang: [{ hreflang: 'en', href: 'https://example.com/b' }],
      },
    );
    const report = analyzeHreflang({ pages: [one, two], normalize });
    expect(report.missing_reciprocal.map((issue) => issue.target)).toEqual([
      'https://example.com/b',
    ]);
  });

  it('reports a target that is not indexable and one that is not 200', () => {
    const one = page(
      'https://example.com/a',
      {},
      {
        hreflang: [
          { hreflang: 'ru', href: 'https://example.com/a' },
          { hreflang: 'en', href: 'https://example.com/b' },
          { hreflang: 'de', href: 'https://example.com/c' },
        ],
      },
    );
    const two = page(
      'https://example.com/b',
      {
        indexable: { value: false, blocked_by: ['meta'], reason_code: 'noindex' },
      },
      { hreflang: [{ hreflang: 'en', href: 'https://example.com/b' }] },
    );
    const three = page('https://example.com/c', { http_status: 404 });

    const report = analyzeHreflang({ pages: [one, two, three], normalize });
    expect(report.target_not_indexable.map((issue) => issue.target)).toEqual([
      'https://example.com/b',
    ]);
    expect(report.target_not_ok.map((issue) => issue.target)).toEqual(['https://example.com/c']);
  });

  it('reports a self-reference that disagrees with canonical', () => {
    const one = page(
      'https://example.com/a',
      {
        canonical: {
          raw: 'https://example.com/b',
          resolved: 'https://example.com/b',
          state: 'other',
          target_status: 200,
        },
      },
      { hreflang: [{ hreflang: 'ru', href: 'https://example.com/a' }] },
    );

    const report = analyzeHreflang({ pages: [one], normalize });
    expect(report.canonical_conflicts).toHaveLength(1);
  });
});

describe('open graph analysis', () => {
  it('counts what is missing', () => {
    const bare = page(
      'https://example.com/a',
      {},
      {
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
      },
    );
    const report = analyzeSocial({ pages: [bare], normalize });
    expect(report.og_title_missing).toBe(1);
    expect(report.og_image_missing).toBe(1);
    expect(report.twitter_card_missing).toBe(1);
  });

  it('reports og:url that disagrees with canonical', () => {
    const mismatched = page(
      'https://example.com/a',
      {},
      {
        social: { ...page('https://example.com/a').raw!.social, og_url: 'https://example.com/b' },
      },
    );
    expect(analyzeSocial({ pages: [mismatched], normalize }).og_url_mismatch).toBe(1);
  });

  it('reports prevalence of a shared image without calling it an error', () => {
    const pages = ['a', 'b', 'c'].map((slug) => page(`https://example.com/${slug}`));
    const report = analyzeSocial({ pages, normalize });
    expect(report.shared_og_images).toHaveLength(1);
    expect(report.shared_og_images[0]!.count).toBe(3);
  });
});

describe('image analysis', () => {
  const images = (overrides: Partial<ImageSummary>): ImageSummary => ({
    ...emptyImageSummary,
    ...overrides,
  });

  it('treats an empty alt as decorative, not as a missing alt', () => {
    const decorated = page(
      'https://example.com/a',
      {},
      {
        images: images({ total: 4, alt_empty: 4, alt_missing: 0 }),
      },
    );
    const report = analyzeImages([decorated]);
    expect(report.alt_empty).toBe(4);
    expect(report.pages_with_missing_alt).toEqual([]);
  });

  it('flags a page where most images have no alt at all', () => {
    const bare = page(
      'https://example.com/a',
      {},
      {
        images: images({ total: 4, alt_missing: 3 }),
      },
    );
    expect(analyzeImages([bare]).pages_with_missing_alt).toEqual(['https://example.com/a']);
  });

  it('flags a page whose images all lack dimensions', () => {
    const bare = page(
      'https://example.com/a',
      {},
      {
        images: images({ total: 3, without_dimensions: 3 }),
      },
    );
    expect(analyzeImages([bare]).pages_without_dimensions).toEqual(['https://example.com/a']);
  });

  it('never reports image weight, because no image was downloaded', () => {
    const report = analyzeImages([page('https://example.com/a')]);
    expect(report.probed).toBe(0);
    expect(report.large_images).toEqual([]);
  });
});

describe('heading hierarchy', () => {
  it('reports a skipped level', () => {
    const skipped = page(
      'https://example.com/a',
      {},
      {
        headings: [
          { level: 1, text: 'A', empty: false },
          { level: 2, text: 'B', empty: false },
          { level: 4, text: 'C', empty: false },
        ],
      },
    );
    const report = analyzeHeadings([skipped]);
    expect(report.skipped_levels).toHaveLength(1);
    expect(report.skipped_levels[0]!.detail).toBe('h2 → h4');
  });

  it('reports an empty heading and a document that starts below h1', () => {
    const odd = page(
      'https://example.com/a',
      {},
      {
        headings: [
          { level: 2, text: '', empty: true },
          { level: 3, text: 'C', empty: false },
        ],
      },
    );
    const report = analyzeHeadings([odd]);
    expect(report.empty_headings).toHaveLength(1);
    expect(report.starts_below_h1).toHaveLength(1);
  });

  it('reports a heading repeated several times on one page', () => {
    const repeated = page(
      'https://example.com/a',
      {},
      {
        headings: [
          { level: 1, text: 'A', empty: false },
          { level: 2, text: 'Отзывы', empty: false },
          { level: 2, text: 'Отзывы', empty: false },
          { level: 2, text: 'Отзывы', empty: false },
        ],
      },
    );
    expect(analyzeHeadings([repeated]).repeated_headings).toHaveLength(1);
  });

  it('says nothing about a well-formed outline', () => {
    const clean = page(
      'https://example.com/a',
      {},
      {
        headings: [
          { level: 1, text: 'A', empty: false },
          { level: 2, text: 'B', empty: false },
          { level: 3, text: 'C', empty: false },
          { level: 2, text: 'D', empty: false },
        ],
      },
    );
    const report = analyzeHeadings([clean]);
    expect(report.skipped_levels).toEqual([]);
    expect(report.empty_headings).toEqual([]);
    expect(report.starts_below_h1).toEqual([]);
  });
});

describe('redirect loops', () => {
  it('detects a two step loop', () => {
    const report = analyzeRedirects({
      pages: [],
      failures: [
        {
          url: 'https://example.com/a',
          errorCode: 'REDIRECT_LOOP',
          chain: ['https://example.com/a', 'https://example.com/b', 'https://example.com/a'],
        },
      ],
      maxRedirects: 5,
    });
    expect(report.loops).toHaveLength(1);
    expect(report.loops[0]!.kind).toBe('two_step');
    expect(report.loops[0]!.cycle_length).toBe(2);
  });

  it('detects a longer cycle', () => {
    const report = analyzeRedirects({
      pages: [],
      failures: [
        {
          url: 'https://example.com/a',
          errorCode: 'REDIRECT_LOOP',
          chain: ['a', 'b', 'c', 'd', 'b'].map((slug) => `https://example.com/${slug}`),
        },
      ],
      maxRedirects: 5,
    });
    expect(report.loops[0]!.kind).toBe('cycle');
    expect(report.loops[0]!.cycle_length).toBe(3);
  });

  it('tells a hop limit apart from a loop', () => {
    const report = analyzeRedirects({
      pages: [],
      failures: [
        {
          url: 'https://example.com/a',
          errorCode: 'REDIRECT_LIMIT_EXCEEDED',
          chain: ['a', 'b', 'c', 'd', 'e'].map((slug) => `https://example.com/${slug}`),
        },
      ],
      maxRedirects: 5,
    });
    expect(report.loops).toEqual([]);
    expect(report.chains_over_limit).toEqual([{ url: 'https://example.com/a', hops: 5 }]);
  });

  it('says nothing about a plain redirect that resolved', () => {
    const redirected = page('https://example.com/a', {
      final_url: 'https://example.com/b',
      redirect_chain: [{ url: 'https://example.com/a', status: 301 }],
    });
    const report = analyzeRedirects({ pages: [redirected], failures: [], maxRedirects: 5 });
    expect(report.loops).toEqual([]);
    expect(report.chains_over_limit).toEqual([]);
  });
});
