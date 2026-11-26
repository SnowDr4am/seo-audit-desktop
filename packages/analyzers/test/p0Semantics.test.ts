import { describe, expect, it } from 'vitest';
import { unsafeWordingReasons, type SiteTopic } from '@scanner/report-schema';
import type { LabPerformanceMeasurement } from '@scanner/shared';
import {
  addressedQueryReasons,
  buildSiteVocabulary,
  classifyRelevance,
  confirmClusterRelevance,
  demandOutlierIndexes,
  genericPhraseReasons,
  isForeignNavigationalQuery,
  normalizeQuery,
  validateSeedPhrase,
  type ClusterRelevanceInput,
} from '../src/search/index.js';
import { buildContentExpectations, isApplicationScreen } from '../src/content/benchmark.js';
import { analyzeContent, type ContentCluster } from '../src/content/analyze.js';
import { extractFromHtml } from '../src/html/extract.js';
import { analyzePerformance, type LabOutcome } from '../src/performance/analyze.js';
import { competitor, page, template, withRaw } from './contentFixtures.js';

/**
 * P0 regressions from the 2026-09-15 Lumee report: garbage semantics from a generic seed,
 * competitors' navigational queries as Title/H1, application UI labels as subtopics, and a
 * systemic CLS/LCP reported as one throttled load.
 */

const topic = (label: string, terms: string[]): SiteTopic => ({
  id: label,
  label,
  normalized: normalizeQuery(label),
  sources: ['landing_h1'],
  source_pages: [],
  source_templates: [],
  terms,
  support: 2,
  confidence: 0.9,
});

const TOPICS = [
  topic('ии фоторедактор', ['ии', 'фоторедактор']),
  topic('нейросеть для фото', ['нейросеть', 'для', 'фото']),
  topic('редактор фото онлайн', ['редактор', 'фото', 'онлайн']),
  topic('создать', ['создать']),
];

const vocabulary = buildSiteVocabulary(TOPICS, [
  'ИИ фоторедактор онлайн — создать фото нейросетью',
  'Нейросеть для фото онлайн',
  'Редактор фото онлайн',
  'Реставрация фото нейросетью',
  'Промт для нейросети, чтобы улучшить качество фото',
  'Создать аватар по фото',
]);

const confirm = (query: string, overrides: Partial<ClusterRelevanceInput> = {}) => {
  const normalized = normalizeQuery(query);
  return confirmClusterRelevance({
    headNormalized: normalized,
    headRelevance: 'relevant',
    headAssociation: false,
    seedSource: 'topic',
    intent: 'tool_action',
    vocabulary,
    topics: TOPICS,
    memberRelevanceShare: 1,
    landing: null,
    serpSitePresent: false,
    serpNeighbourOverlap: null,
    ...overrides,
  });
};

const grounding = {
  recurringTerms: new Set([
    'фоторедактор',
    'ии',
    'нейросеть',
    'фото',
    'редактор',
    'создать',
    'чтобы',
  ]),
  landingTerms: new Set([
    'фоторедактор',
    'ии',
    'нейросеть',
    'фото',
    'редактор',
    'создать',
    'чтобы',
  ]),
  brandTokens: new Set(['lumee']),
};

describe('P0 · seeds', () => {
  it('never spends a demand call on a lone generic verb or a function word', () => {
    for (const seed of ['создать', 'сделать', 'получить', 'использовать', 'чтобы', 'можно']) {
      expect(genericPhraseReasons(seed)).toContain('no_subject_terms');
      expect(validateSeedPhrase(seed, grounding).accepted).toBe(false);
    }
  });

  it('refuses a qualifier with no subject behind it', () => {
    for (const seed of ['бесплатно', 'онлайн', 'free online']) {
      expect(validateSeedPhrase(seed, grounding).accepted).toBe(false);
    }
  });

  it('keeps composite seeds that name what the product does', () => {
    for (const seed of [
      'создать фото',
      'редактор фото',
      'ии фоторедактор',
      'нейросеть для фото',
      'редактор фото онлайн',
    ]) {
      expect(validateSeedPhrase(seed, grounding)).toMatchObject({ accepted: true });
    }
  });
});

describe('P0 · relevance and cluster confirmation', () => {
  it('does not turn «чтобы» into a cluster, even if a rule upstream called it relevant', () => {
    expect(classifyRelevance('чтобы', vocabulary, 'ru').verdict).toBe('irrelevant');
    const verdict = confirm('чтобы');
    expect(verdict.status).toBe('rejected');
    expect(verdict.recommendation_eligible).toBe(false);
    expect(verdict.blockers).toContain('head_query_without_subject');
  });

  it('does not confirm «создать» on its match with a Title word', () => {
    expect(classifyRelevance('создать', vocabulary, 'ru').verdict).toBe('irrelevant');
    expect(confirm('создать').status).toBe('rejected');
    expect(confirm('создать').signals.map((signal) => signal.code)).not.toContain(
      'distinctive_term_match',
    );
  });

  it('lets no inflected-verb garbage through', () => {
    for (const query of [
      'создаю создаваемое',
      '5 создав',
      'создавал 3',
      'созданы ли',
      'по настоящему',
    ]) {
      expect(classifyRelevance(normalizeQuery(query), vocabulary, 'ru').verdict).toBe('irrelevant');
      expect(confirm(query).status).toBe('rejected');
    }
  });

  it('sends a one-word query to the model instead of confirming it by rule', () => {
    const rule = classifyRelevance('реставрация', vocabulary, 'ru');
    expect(rule.verdict).toBe('ambiguous');
    expect(rule.reasons).toContain('single_term_needs_review');

    const byRule = confirm('реставрация');
    expect(byRule.status).toBe('ambiguous');
    expect(byRule.recommendation_eligible).toBe(false);
    expect(byRule.blockers).toContain('weak_head_requires_model_review');
    expect(confirm('реставрация', { headRelevanceSource: 'ai' }).status).toBe('confirmed');
  });

  it('flags a frequency orders of magnitude above the collected demand, not a strong head term', () => {
    const frequencies = [25_697_358, 1200, 900, 450, 3100, 800, 610, 2200, 1500, 700, 80_000];
    expect([...demandOutlierIndexes(frequencies)]).toEqual([0]);
    expect(demandOutlierIndexes([25_697_358, 1200, 900]).size).toBe(0);
  });

  it('holds an outlier head for review even when every lexical signal agrees', () => {
    const outlier = confirm('ии фоторедактор', { headDemandOutlier: true });
    expect(outlier.status).toBe('ambiguous');
    expect(outlier.blockers).toContain('weak_head_requires_model_review');
    expect(
      confirm('ии фоторедактор', { headDemandOutlier: true, headRelevanceSource: 'ai' }).status,
    ).toBe('confirmed');
  });

  it('keeps ordinary product semantics relevant and confirmed', () => {
    for (const query of ['ии фоторедактор', 'нейросеть для фото', 'редактор фото онлайн']) {
      expect(classifyRelevance(normalizeQuery(query), vocabulary, 'ru').verdict).toBe('relevant');
      expect(confirm(query).status).toBe('confirmed');
    }
  });
});

describe('P0 · navigational and address queries', () => {
  const english = buildSiteVocabulary(
    [topic('ai photo editor', ['ai', 'photo', 'editor'])],
    ['AI Photo Editor — Lumee', 'Photo editing with AI', 'AI photo editor online'],
  );
  const guard = (query: string) => ({
    query,
    normalized: normalizeQuery(query),
    vocabulary: english,
    ownBrands: new Set(['lumee']),
  });

  it('recognises a competitor brand query', () => {
    expect(addressedQueryReasons(guard('ezremove ai photo editor'))).toContain('competitor_brand');
    expect(
      addressedQueryReasons({ ...guard('lumora ai photo editor'), foreignBrands: ['lumora'] }),
    ).toContain('competitor_brand');
  });

  it('recognises "[unknown brand] + our category" once the intent is navigational', () => {
    expect(
      isForeignNavigationalQuery({ ...guard('lumora ai photo editor'), intent: 'navigational' }),
    ).toBe(true);
    expect(
      isForeignNavigationalQuery({ ...guard('lumora ai photo editor'), intent: 'tool_action' }),
    ).toBe(false);
    expect(
      isForeignNavigationalQuery({ ...guard('lumee ai photo editor'), intent: 'navigational' }),
    ).toBe(false);
  });

  it('never lets an address become a target keyword', () => {
    for (const query of [
      'https photo editor ai',
      'example.com photo editor',
      '/app/pictures/create',
    ]) {
      expect(addressedQueryReasons(guard(query))).toContain('url_fragment');
    }
    const verdict = confirmClusterRelevance({
      headNormalized: 'https photo editor ai',
      headRelevance: 'relevant',
      headRelevanceSource: 'ai',
      headAssociation: false,
      seedSource: 'landing',
      intent: 'tool_action',
      vocabulary: english,
      topics: [],
      memberRelevanceShare: 1,
      landing: null,
      serpSitePresent: false,
      serpNeighbourOverlap: null,
    });
    expect(verdict.status).toBe('rejected');
    expect(verdict.blockers).toEqual(['head_query_is_an_address']);
    expect(addressedQueryReasons(guard('ai photo editor online'))).toEqual([]);
  });
});

const HTML = (title: string, h1: string): string =>
  `<html><head><title>${title}</title></head><body><main><h1>${h1}</h1><p>${'слово '.repeat(60)}</p></main></body></html>`;

const plannedPage = (options: {
  cluster: ContentCluster;
  html: string;
  competitors: ReturnType<typeof competitor>[];
}) => {
  const target = withRaw(page(options.cluster.landingUrl!), 'target');
  let counter = 0;
  return analyzeContent({
    pages: [target],
    extractions: new Map([[target.normalized_url, extractFromHtml(options.html)]]),
    templates: [{ ...template, urls: [target.normalized_url] }],
    seedUrl: 'https://lumee.example/',
    clusters: [options.cluster],
    competitorProfiles: options.competitors,
    links: [],
    evidenceForPage: () => ['ev1'],
    nextFindingId: () => `f${(counter += 1)}`,
    generatedAt: '2026-09-15T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  }).data.pages[0]!;
};

const cluster = (overrides: Partial<ContentCluster>): ContentCluster => ({
  clusterId: 'c1',
  label: 'улучшить качество фото',
  headQuery: 'улучшить качество фото',
  queries: ['улучшить качество фото'],
  landingUrl: 'https://lumee.example/ru/uluchshit-kachestvo-foto',
  overlapWith: [],
  sharedIntentWith: [],
  separateIntentWith: [],
  intent: 'commercial',
  demand: 1200,
  mappingConfidence: 0.8,
  subjectConflict: false,
  ...overrides,
});

describe('P0 · Title and H1 wording', () => {
  const top = [
    competitor('lumora.example', ['Как улучшить качество старого фото']),
    competitor('b.example', ['Как улучшить качество старого фото']),
    competitor('c.example', ['Как улучшить качество старого фото']),
  ];

  it('never proposes https in a Title or H1', () => {
    const analysed = plannedPage({
      cluster: cluster({
        label: 'Https photo editor ai',
        headQuery: 'https photo editor ai',
        queries: ['https photo editor ai'],
        landingUrl: 'https://lumee.example/en/ai-photo-editor',
      }),
      html: HTML('Photo tools — Lumee', 'Photo tools'),
      competitors: top,
    });
    expect(analysed.plan?.title?.action).toBe('refine');
    expect(analysed.plan?.title?.value).toBeNull();
    expect(analysed.plan?.title?.risk_codes).toContain('head_query_not_nameable');
    expect(analysed.plan?.h1?.value).toBeNull();
    expect(unsafeWordingReasons('Https photo editor ai — Lumee')).toEqual(['url_fragment']);
  });

  it('never names a competitor seen in the Top, nor a navigational cluster', () => {
    const branded = plannedPage({
      cluster: cluster({
        label: 'Lumora photo editor',
        headQuery: 'lumora photo editor',
        queries: ['lumora photo editor'],
        landingUrl: 'https://lumee.example/en/photo-editor',
      }),
      html: HTML('Photo tools — Lumee', 'Photo tools'),
      competitors: top,
    });
    expect(branded.plan?.title?.value).toBeNull();
    expect(branded.plan?.title?.risk_codes).toContain('head_query_not_nameable');

    const navigational = plannedPage({
      cluster: cluster({ intent: 'navigational' }),
      html: HTML('Каталог — Lumee', 'Каталог'),
      competitors: top,
    });
    // P1.1: somebody looking for another site is not a name for this page — the Title stays and
    // no wording is proposed at all.
    expect(navigational.plan?.title).toMatchObject({
      action: 'keep',
      value: null,
      reason_code: 'primary_intent_preserved',
    });
    expect(navigational.plan?.supporting_content?.length).toBe(1);
  });
});

describe('P0 · competitor subtopics', () => {
  const UI = [
    'Аналитика',
    'Результат:',
    'Не хватает 0',
    'Загрузить фото',
    'Что вы получаете',
    'Далее',
    '3. Передача третьим лицам',
  ];

  it('takes no widget label as a subtopic, however many domains repeat it', () => {
    const { topics } = buildContentExpectations({
      basis: 'cluster_ranking_pages',
      pageType: 'product',
      competitorProfiles: [
        competitor('a.example', UI),
        competitor('b.example', UI),
        competitor('c.example', UI),
      ],
    });
    expect(topics).toEqual([]);
  });

  it('reads no subtopic off an application screen', () => {
    const screen = competitor('pagecraft.example', ['Как улучшить качество старого фото'], {
      url: 'https://pagecraft.example/ru/app/pictures/create/photoshoot',
    });
    expect(isApplicationScreen(screen)).toBe(true);
    expect(isApplicationScreen(competitor('b.example', []))).toBe(false);
    expect(
      isApplicationScreen(competitor('c.example', [], { form_count: 2, content_word_count: 40 })),
    ).toBe(true);
  });

  it('does not count one domain — or two — as the Top', () => {
    const heading = 'Как улучшить качество старого фото';
    const oneDomain = buildContentExpectations({
      basis: 'cluster_ranking_pages',
      pageType: 'product',
      competitorProfiles: [
        competitor('a.example', [heading], { url: 'https://a.example/1' }),
        competitor('a.example', [heading], { url: 'https://a.example/2' }),
        competitor('shop.a.example', [heading], { url: 'https://shop.a.example/3' }),
        competitor('b.example', ['Отзывы клиентов о сервисе']),
        competitor('c.example', ['Тарифы сервиса']),
      ],
    });
    expect(oneDomain.topics).toEqual([]);

    const twoDomains = buildContentExpectations({
      basis: 'cluster_ranking_pages',
      pageType: 'product',
      competitorProfiles: [
        competitor('a.example', [heading]),
        competitor('b.example', [heading]),
        competitor('c.example', ['Тарифы сервиса']),
      ],
    });
    expect(twoDomains.topics).toEqual([]);
  });

  it('keeps a related subtopic three domains share, and only a related one', () => {
    const shared = ['Как улучшить качество старого фото', 'Доставка и оплата'];
    const analysed = plannedPage({
      cluster: cluster({}),
      html: HTML('Фоторедактор — Lumee', 'Фоторедактор'),
      competitors: [
        competitor('a.example', shared),
        competitor('b.example', shared),
        competitor('c.example', shared),
      ],
    });
    const topics = analysed.benchmark?.expectations.map((entry) => entry.topic) ?? [];
    expect(topics).toEqual(['Как улучшить качество старого фото']);
    expect(analysed.plan?.blocks_to_add.map((block) => block.present_on)).toEqual([3]);
    expect(analysed.plan?.questions_to_answer.map((entry) => entry.text)).toEqual([
      'Как улучшить качество старого фото',
    ]);
  });
});

const measurement = (url: string, lcpMs: number, cls: number): LabPerformanceMeasurement => ({
  url,
  finalUrl: url,
  status: 200,
  measuredAt: '2026-09-15T00:00:00.000Z',
  conditions: {
    profile: 'mobile_slow_4g',
    viewport: { width: 412, height: 823 },
    deviceScaleFactor: 1.75,
    cpuSlowdown: 4,
    downloadKbps: 1638,
    uploadKbps: 750,
    latencyMs: 150,
    cache: 'cold',
    observedAfterLoadMs: 3000,
  },
  metrics: {
    lcpMs,
    cls,
    fcpMs: 1200,
    ttfbMs: 900,
    tbtMs: 120,
    domContentLoadedMs: 1500,
    loadMs: 2000,
  },
  lcpElement: null,
  resources: [],
  totalBytes: 800_000,
  requests: 20,
  largestImages: [],
  largestScripts: [],
  renderBlocking: [{ url: 'https://a.example/assets/index.css', type: 'stylesheet' }],
  blockedRequests: 0,
  durationMs: 4000,
});

const outcome = (url: string, templateId: string, lcpMs: number, cls: number): LabOutcome => ({
  page: { url, reason: 'landing', templateId, pageType: 'landing' },
  measurement: measurement(url, lcpMs, cls),
  errorCode: null,
  started: true,
});

describe('P0 · Core Web Vitals on every measured page', () => {
  let counter = 0;
  const analysis = analyzePerformance({
    sample: {
      selected: [],
      candidates: 10,
      unmeasuredPages: 7,
    },
    budget: 3,
    lab: {
      provider: 'lab:chromium',
      status: 'measured',
      reasonCode: null,
      outcomes: [
        outcome('https://a.example/', 'tpl-home', 2276, 0.2771),
        outcome('https://a.example/ru/restavraciya-foto', 'tpl-landing', 5572, 0.4277),
        outcome('https://a.example/ru/uluchshit-kachestvo-foto', 'tpl-landing', 4388, 0.4628),
      ],
    },
    field: {
      provider: null,
      status: 'provider_not_configured',
      reasonCode: 'provider_not_configured',
      outcomes: [],
    },
    providerRequests: 0,
    templates: [template],
    seedUrl: 'https://a.example/',
    nextId: () => `id${(counter += 1)}`,
    generatedAt: '2026-09-15T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
  const findingOf = (code: string) => analysis.findings.find((entry) => entry.code === code)!;

  it('states CLS poor on 3 of 3 pages as a systemic, high-priority, confident finding', () => {
    const cls = findingOf('PERFORMANCE.CLS.HIGH');
    expect(cls.severity).toBe('high');
    expect(cls.confidence).toBe('high');
    expect(cls.systemic).toBe(true);
    expect(cls.inferences[0]).toMatchObject({
      code: 'performance.cls_poor_across_measured_pages',
      contested: false,
    });
    const spread = cls.facts.find((fact) => fact.code === 'performance.lab_cls_spread');
    expect(spread?.value).toMatchObject({
      poor: 3,
      measured: 3,
      scope: 'site',
      shared_render_blocking: ['https://a.example/assets/index.css'],
    });
  });

  it('states LCP poor on every measured page of one template as systemic for that template', () => {
    const lcp = findingOf('PERFORMANCE.LCP.SLOW');
    expect(lcp.severity).toBe('high');
    expect(lcp.confidence).not.toBe('low');
    expect(lcp.systemic).toBe(true);
    expect(lcp.inferences[0]?.code).toBe('performance.lcp_poor_across_template');
    expect(
      lcp.facts.find((fact) => fact.code === 'performance.lab_lcp_spread')?.value,
    ).toMatchObject({ poor: 2, measured: 3, scope: 'template', templates: ['tpl-landing'] });
  });
});
