import { describe, expect, it } from 'vitest';
import type { PageRecord, PageSnapshotSummary } from '@scanner/report-schema';
import { emptyImageSummary } from '@scanner/report-schema';
import {
  buildSiteVocabulary,
  classifyRelevance,
  extractSiteTopics,
  generateSeedPlan,
  genericPhraseReasons,
} from '../src/search/index.js';

const snapshot = (overrides: Partial<PageSnapshotSummary>): PageSnapshotSummary => ({
  fetched_at: '2026-09-14T09:00:00.000Z',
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
  path: string,
  pageType: PageRecord['page_type'],
  title: string,
  h1: string,
  types: string[] = [],
): PageRecord => {
  const url = `https://lumee.example${path}`;
  return {
    url,
    final_url: url,
    normalized_url: url,
    http_status: 200,
    redirect_chain: [],
    depth: 1,
    discovered_via: ['link'],
    discovered_from: null,
    template_id: null,
    page_type: pageType,
    page_type_confidence: 0.9,
    page_type_reasons: [],
    screenshot_ref: null,
    raw: snapshot({
      title,
      h1,
      h1s: [h1],
      structured_data: { block_count: 1, types, malformed_count: 0, malformed_samples: [] },
    }),
    rendered: null,
    indexable: { value: true, blocked_by: [], reason_code: null },
    robots: { state: 'allowed', rule: null, matched_user_agent: null },
    x_robots_tag: null,
    canonical: { raw: null, resolved: null, state: 'self', target_status: null },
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
  };
};

const crumbs = ['BreadcrumbList', 'ListItem', 'WebPage'];

/** The shape of the 2026-09-14 Lumee audit: product landings next to blog furniture and presets. */
const pages: PageRecord[] = [
  page(
    '/',
    'home',
    'ИИ фотосессия онлайн — создать фото и видео нейросетью | Lumee',
    'ИИ фотосессии и оживление фото нейросетью онлайн',
    ['SoftwareApplication', 'Organization'],
  ),
  page('/ru/ai-fotosessiya', 'landing', 'ИИ фотосессия по фото | Lumee', 'ИИ фотосессия', crumbs),
  page('/ru/ozhivit-foto', 'landing', 'Оживить фото нейросетью | Lumee', 'Оживить фото', crumbs),
  page(
    '/ru/restavraciya-foto',
    'landing',
    'Реставрация фото онлайн | Lumee',
    'Реставрация фото',
    crumbs,
  ),
  page(
    '/ru/obrabotka-foto-nejrosetyu',
    'landing',
    'Обработка фото нейросетью | Lumee',
    'Обработка фото',
    crumbs,
  ),
  page(
    '/ru/redaktirovanie-foto',
    'landing',
    'Редактирование фото онлайн | Lumee',
    'Редактирование фото',
    crumbs,
  ),
  page(
    '/ru/ai-foto-po-opisaniyu',
    'landing',
    'Фото по описанию нейросетью | Lumee',
    'Фото по описанию',
    crumbs,
  ),
  page('/blog', 'blog_listing', 'Статьи | Lumee', 'Статьи', crumbs),
  page('/blog/category/razbory', 'category', 'Разборы | Lumee', 'Разборы', crumbs),
  page('/blog/category/stati', 'category', 'Статьи о фото | Lumee', 'Статьи', crumbs),
  page('/en/blog', 'blog_listing', 'Articles | Lumee', 'Articles', crumbs),
  page('/about', 'utility', 'Что такое Lumee | Lumee', 'Что такое Lumee', crumbs),
  page('/preset/a-ya-ne-speshu', 'product', 'А я не спешу | Lumee', 'А я не спешу', ['Product']),
  page('/ru/kinoportret', 'landing', 'Кинопортрет | Lumee', 'Кинопортрет', crumbs),
  page('/presets/trending-photoshoots', 'category', 'Trending photoshoots', 'Trending photoshoots'),
];

const templates = [
  {
    template_id: 'tpl-presets',
    fingerprint: 'fp',
    algorithm_version: 'fp@1',
    label: '/presets/trending-photoshoots',
    page_type: 'category' as const,
    page_type_confidence: 0.9,
    page_type_reasons: [],
    url_patterns: ['/presets/*'],
    coverage: { observed: 2, discovered: 2, ratio: 1, rendered: 0, screenshots: 0 },
    indexable: 2,
    depth: { min: 1, max: 2, avg: 1.5 },
    inlinks: { min: 1, max: 4, avg: 2 },
    outlinks: { min: 1, max: 4, avg: 2 },
    characteristics: [],
    urls: [],
    representatives: [],
    findings: [],
    outliers: [],
    evidence_ids: [],
  },
];

const anchors = [
  { to: 'https://lumee.example/blog', anchor: 'Статьи' },
  { to: 'https://lumee.example/blog', anchor: 'Статьи' },
  { to: 'https://lumee.example/blog/category/razbory', anchor: 'Разборы' },
  { to: 'https://lumee.example/blog/category/razbory', anchor: 'Разборы' },
  { to: 'https://lumee.example/ru/ai-fotosessiya', anchor: 'ИИ фотосессия' },
  { to: 'https://lumee.example/ru/ai-fotosessiya', anchor: 'ИИ фотосессия' },
];

const seedUrl = 'https://lumee.example/';
const host = 'lumee.example';

const plan = (): ReturnType<typeof generateSeedPlan> => {
  const topics = extractSiteTopics({ pages, templates, anchors, seedUrl, host });
  return generateSeedPlan({ topics, pages, templates, seedUrl, host, maxSeeds: 30 });
};

describe('seed validation — Lumee regression', () => {
  it('never turns schema.org types, URL paths or section labels into topics', () => {
    const labels = extractSiteTopics({ pages, templates, anchors, seedUrl, host }).map(
      (topic) => topic.normalized,
    );
    for (const garbage of [
      'breadcrumblist',
      'listitem',
      'webpage',
      'статьи',
      'разборы',
      'articles',
      'что такое',
      'не спешу',
    ]) {
      expect(labels).not.toContain(garbage);
    }
    expect(labels.some((label) => label.includes('/'))).toBe(false);
  });

  it('sends no URL, no section label and no bare question form to the demand provider', () => {
    const seeds = plan().seeds.map((seed) => seed.normalized);
    for (const garbage of [
      'статьи',
      'articles',
      'разбор',
      'разборы',
      'что такое',
      'что такое lumee',
      'breadcrumblist',
      'listitem',
      '/presets/trending-photoshoots',
      'trending photoshoots',
      'а я не спешу',
    ]) {
      expect(seeds).not.toContain(garbage);
    }
    expect(seeds.every((seed) => !seed.includes('/'))).toBe(true);
  });

  it('keeps the product demand the site actually sells', () => {
    const seeds = plan().seeds.map((seed) => seed.normalized);
    for (const product of [
      'ии фотосессия',
      'оживить фото',
      'реставрация фото',
      'обработка фото',
      'редактирование фото',
      'фото по описанию',
    ]) {
      expect(seeds).toContain(product);
    }
  });

  it('records why a phrase was allowed and why one was refused', () => {
    const result = plan();
    expect(result.seeds.every((seed) => seed.reason_codes.length > 0)).toBe(true);
    const refused = result.rejections.map((entry) => entry.query.toLowerCase());
    expect(refused).toContain('кинопортрет');
    expect(result.rejections.every((entry) => entry.reason_codes.length > 0)).toBe(true);
  });

  it('classifies bare section labels and question forms as generic', () => {
    for (const phrase of [
      'Статьи',
      'Разборы',
      'Articles',
      'Что такое',
      'Статья 1',
      'Article your',
      'What does article',
      'BreadcrumbList',
      'ListItem',
      '/presets/trending-photoshoots',
      'trending-photoshoots',
    ]) {
      expect(genericPhraseReasons(phrase)).not.toEqual([]);
    }
    for (const phrase of [
      'ии фотосессия',
      'обработка фото',
      'редактирование фото',
      'реставрация фото',
      'оживить фото',
      'фото по описанию',
    ]) {
      expect(genericPhraseReasons(phrase)).toEqual([]);
    }
  });

  it('does not call a generic query relevant however much the site repeats a word of it', () => {
    const topics = extractSiteTopics({ pages, templates, anchors, seedUrl, host });
    const vocabulary = buildSiteVocabulary(
      topics,
      pages.map((entry) => `${entry.raw?.title ?? ''} ${entry.raw?.h1 ?? ''}`),
    );
    for (const query of ['что такое', 'статьи', 'разбор', 'articles', 'статья 1']) {
      expect(classifyRelevance(query, vocabulary, 'ru').verdict).toBe('irrelevant');
    }
    expect(classifyRelevance('оживить фото онлайн', vocabulary, 'ru').verdict).not.toBe(
      'irrelevant',
    );
  });
});
