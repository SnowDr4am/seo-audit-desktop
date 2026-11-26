import { describe, expect, it } from 'vitest';
import type { CompetitorPageProfile } from '@scanner/report-schema';
import { buildContentBenchmarks } from '../src/competitors/benchmarks.js';

const profile = (
  overrides: Partial<CompetitorPageProfile> & Pick<CompetitorPageProfile, 'url' | 'domain'>,
): CompetitorPageProfile => ({
  version: 'competitor_profile@4',
  is_target: false,
  role: 'ranking',
  cluster_id: 'c1',
  query: null,
  rank: null,
  fetched_at: '2026-09-10T10:00:00.000Z',
  http_status: 200,
  from_rendered: false,
  title: 't',
  h1: 'h',
  headings: [],
  canonical: null,
  schema_types: [],
  page_type: 'product',
  page_type_confidence: 0.8,
  breadcrumbs: false,
  word_count: 500,
  text_chars: 3000,
  section_count: 4,
  content_word_count: 0,
  content_lists: 0,
  content_tables: 0,
  geo: null,
  content: {},
  commercial: {},
  price_samples: [],
  primary_cta: null,
  rating_value: null,
  form_count: 0,
  image_count: 5,
  has_video: false,
  internal_link_count: 20,
  external_domain_count: 0,
  related_links: [],
  error_code: null,
  ...overrides,
});

const cards = (words: number[]): CompetitorPageProfile[] =>
  words.map((count, index) =>
    profile({
      url: `https://d${index}.example/card`,
      domain: `d${index}.example`,
      word_count: count,
    }),
  );

describe('content_benchmark@1', () => {
  it('states the spread of the Top over pages of one type', () => {
    const benchmarks = buildContentBenchmarks({
      competitorProfiles: cards([200, 400, 600, 800]),
      targetProfiles: [],
    });

    const words = benchmarks[0]?.metrics.find((metric) => metric.code === 'word_count');
    expect(benchmarks[0]?.page_type).toBe('product');
    expect(benchmarks[0]?.pages_measured).toBe(4);
    expect(words?.min).toBe(200);
    expect(words?.max).toBe(800);
    // Nearest-rank: every number printed is a value some page actually had.
    expect([200, 400, 600, 800]).toContain(words?.median);
  });

  it('says nothing when too few pages of the type were read', () => {
    expect(
      buildContentBenchmarks({ competitorProfiles: cards([400, 600]), targetProfiles: [] }),
    ).toEqual([]);
  });

  it('says nothing when the whole sample is one domain', () => {
    const sameDomain = [400, 600, 800].map((count, index) =>
      profile({
        url: `https://one.example/card-${index}`,
        domain: 'one.example',
        word_count: count,
      }),
    );

    expect(buildContentBenchmarks({ competitorProfiles: sameDomain, targetProfiles: [] })).toEqual(
      [],
    );
  });

  it('keeps a page it could not read out of the distribution', () => {
    const benchmarks = buildContentBenchmarks({
      competitorProfiles: [
        ...cards([400, 600, 800]),
        profile({
          url: 'https://d9.example/card',
          domain: 'd9.example',
          text_chars: 0,
          word_count: 0,
          error_code: 'HTTP_403',
        }),
      ],
      targetProfiles: [],
    });

    expect(benchmarks[0]?.pages_measured).toBe(3);
    expect(benchmarks[0]?.metrics.find((m) => m.code === 'word_count')?.min).toBe(400);
  });

  it('names the audited page its own value came from when there is exactly one', () => {
    const benchmarks = buildContentBenchmarks({
      competitorProfiles: cards([400, 600, 800]),
      targetProfiles: [
        profile({
          url: 'https://target.example/card',
          domain: 'target.example',
          is_target: true,
          word_count: 120,
        }),
      ],
    });

    expect(benchmarks[0]?.target_url).toBe('https://target.example/card');
    expect(benchmarks[0]?.metrics.find((m) => m.code === 'word_count')?.target_value).toBe(120);
  });

  it('leaves the target value unset when the audit read no page of that type', () => {
    const benchmarks = buildContentBenchmarks({
      competitorProfiles: cards([400, 600, 800]),
      targetProfiles: [
        profile({
          url: 'https://target.example/blog',
          domain: 'target.example',
          is_target: true,
          page_type: 'article',
        }),
      ],
    });

    expect(benchmarks[0]?.target_url).toBeNull();
    expect(benchmarks[0]?.metrics.every((metric) => metric.target_value === null)).toBe(true);
  });

  it('never describes a type it could not name', () => {
    const benchmarks = buildContentBenchmarks({
      competitorProfiles: cards([400, 600, 800]).map((page) => ({
        ...page,
        page_type: 'unknown' as const,
      })),
      targetProfiles: [],
    });

    expect(benchmarks).toEqual([]);
  });
});
