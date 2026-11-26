import { describe, expect, it } from 'vitest';
import type { PageRecord, PageSnapshotSummary, TemplateCluster } from '@scanner/report-schema';
import { emptyImageSummary } from '@scanner/report-schema';
import { extractSiteTopics, generateSeedQueries } from '../src/search/index.js';

const snapshot = (overrides: Partial<PageSnapshotSummary> = {}): PageSnapshotSummary => ({
  fetched_at: '2026-09-08T09:00:00.000Z',
  http_status: 200,
  content_type: 'text/html',
  bytes: 1000,
  title: null,
  h1: null,
  h1_count: 1,
  text_chars: 1000,
  truncated: false,
  title_length: 0,
  meta_description: null,
  description_length: 0,
  meta_robots: null,
  robots_directives: [],
  canonical: null,
  lang: 'ru',
  h1s: [],
  heading_counts: { h1: 1, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
  hreflang: [],
  word_count: 200,
  internal_link_count: 5,
  external_link_count: 0,
  nofollow_link_count: 0,
  structured_data: { block_count: 0, types: [], malformed_count: 0, malformed_samples: [] },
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
  script_count: 3,
  noscript_chars: 0,
  headings: [],
  images: emptyImageSummary,
  ...overrides,
});

const page = (
  url: string,
  pageType: PageRecord['page_type'],
  overrides: Partial<PageSnapshotSummary>,
): PageRecord => ({
  url,
  final_url: url,
  normalized_url: url,
  http_status: 200,
  redirect_chain: [],
  depth: 1,
  discovered_via: ['link'],
  discovered_from: null,
  template_id: 'tpl-1',
  page_type: pageType,
  page_type_confidence: 0.9,
  page_type_reasons: [],
  screenshot_ref: null,
  raw: snapshot(overrides),
  rendered: null,
  indexable: { value: true, blocked_by: [], reason_code: null },
  robots: { state: 'allowed', rule: null, matched_user_agent: null },
  x_robots_tag: null,
  canonical: { raw: null, resolved: null, state: 'missing', target_status: null },
  inlink_count: 2,
  outlink_count: 4,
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
});

const template = (id: string, label: string, observed: number): TemplateCluster => ({
  template_id: id,
  fingerprint: 'fp',
  algorithm_version: 'fp@1',
  label,
  page_type: 'landing',
  page_type_confidence: 0.9,
  page_type_reasons: [],
  url_patterns: ['/ru/*'],
  coverage: { observed, discovered: observed, ratio: 1, rendered: 1, screenshots: 1 },
  indexable: observed,
  depth: { min: 1, max: 2, avg: 1.5 },
  inlinks: { min: 1, max: 4, avg: 2 },
  outlinks: { min: 1, max: 4, avg: 2 },
  characteristics: [],
  urls: [],
  representatives: [],
  findings: [],
  outliers: [],
  evidence_ids: [],
});

const input = {
  pages: [
    page('https://demo.example/', 'home', {
      title: 'Example — ИИ фотосессия и генерация фото нейросетью',
      h1: 'ИИ фотосессия',
      h1s: ['ИИ фотосессия'],
    }),
    page('https://demo.example/ru/ozhivit-foto', 'landing', {
      title: 'Оживить фото онлайн | Example',
      h1: 'Оживить фото',
      h1s: ['Оживить фото'],
    }),
    page('https://demo.example/ru/generaciya-video', 'landing', {
      title: 'Генерация видео нейросетью | Example',
      h1: 'Генерация видео',
      h1s: ['Генерация видео'],
    }),
    page('https://demo.example/ru/privacy', 'legal', {
      title: 'Политика конфиденциальности | Example',
      h1: 'Политика конфиденциальности',
      h1s: ['Политика конфиденциальности'],
    }),
  ],
  templates: [template('tpl-1', 'Лендинг /ru/*', 3)],
  anchors: [
    { to: 'https://demo.example/ru/ozhivit-foto', anchor: 'Оживить фото' },
    { to: 'https://demo.example/ru/ozhivit-foto', anchor: 'Оживить фото' },
  ],
  seedUrl: 'https://demo.example/',
  host: 'demo.example',
};

describe('extractSiteTopics', () => {
  it('reads the site subject off titles and H1s, ranking the homepage highest', () => {
    const topics = extractSiteTopics(input);
    const labels = topics.map((topic) => topic.normalized);

    expect(labels).toContain('ии фотосессия');
    expect(labels).toContain('оживить фото онлайн');
    expect(labels).toContain('генерация видео нейросетью');
  });

  it('never invents a phrase by jumping over a conjunction', () => {
    // The homepage says "ИИ фотосессия и генерация фото нейросетью". Building n-grams after
    // stop words are removed would produce "фотосессия генерация", which the site never says.
    const labels = extractSiteTopics(input).map((topic) => topic.normalized);
    expect(labels).not.toContain('фотосессия генерация');
    expect(labels.every((label) => !label.includes('фотосессия генерация'))).toBe(true);
  });

  it('drops the brand-only phrase, which names the company rather than a subject', () => {
    const topics = extractSiteTopics(input);
    expect(topics.map((topic) => topic.normalized)).not.toContain('example');
  });

  it('carries evidence back to the pages the topic came from', () => {
    const topics = extractSiteTopics(input);
    const photo = topics.find((topic) => topic.normalized === 'ии фотосессия');
    expect(photo?.source_pages).toContain('https://demo.example/');
    expect(photo?.sources).toContain('homepage_h1');
    expect(photo?.confidence).toBeGreaterThan(0);
  });

  it('stays inside the configured ceiling', () => {
    const topics = extractSiteTopics(input);
    expect(topics.length).toBeLessThanOrEqual(12);
  });

  it('returns nothing rather than guessing when there is nothing to read', () => {
    expect(extractSiteTopics({ ...input, pages: [], templates: [], anchors: [] })).toEqual([]);
  });
});

describe('generateSeedQueries', () => {
  it('produces a bounded, deduplicated list of seeds', () => {
    const topics = extractSiteTopics(input);
    const seeds = generateSeedQueries({
      topics,
      pages: input.pages,
      templates: input.templates,
      seedUrl: input.seedUrl,
      host: input.host,
      maxSeeds: 10,
    });

    expect(seeds.length).toBeGreaterThan(0);
    expect(seeds.length).toBeLessThanOrEqual(10);
    expect(new Set(seeds.map((seed) => seed.normalized)).size).toBe(seeds.length);
  });

  it('honours a tighter budget', () => {
    const topics = extractSiteTopics(input);
    const seeds = generateSeedQueries({
      topics,
      pages: input.pages,
      templates: input.templates,
      seedUrl: input.seedUrl,
      host: input.host,
      maxSeeds: 3,
    });
    expect(seeds).toHaveLength(3);
  });

  it('drops a page title that shares nothing with the site vocabulary', () => {
    // A preset landing named after a scene is a label, not a search query — and each one
    // would spend a paid provider call.
    const withPreset = {
      ...input,
      pages: [
        ...input.pages,
        page('https://demo.example/ru/arbuznoe-leto', 'landing', {
          title: 'Арбузное лето | Example',
          h1: 'Арбузное лето',
          h1s: ['Арбузное лето'],
        }),
      ],
    };

    const seeds = generateSeedQueries({
      topics: extractSiteTopics(withPreset),
      pages: withPreset.pages,
      templates: withPreset.templates,
      seedUrl: withPreset.seedUrl,
      host: withPreset.host,
      maxSeeds: 20,
    });

    expect(seeds.map((seed) => seed.normalized)).not.toContain('арбузное лето');
    expect(seeds.map((seed) => seed.normalized)).toContain('оживить фото');
  });

  it('records where each seed came from', () => {
    const topics = extractSiteTopics(input);
    const seeds = generateSeedQueries({
      topics,
      pages: input.pages,
      templates: input.templates,
      seedUrl: input.seedUrl,
      host: input.host,
      maxSeeds: 20,
    });
    expect(new Set(seeds.map((seed) => seed.source))).toContain('topic');
  });
});
