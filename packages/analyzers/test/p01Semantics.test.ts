import { describe, expect, it } from 'vitest';
import {
  buildSerpBrandLexicon,
  evidenceFamiliesOf,
  excludedVerticalOf,
  foreignBrandEvidenceOf,
  siteWordPredicate,
  type CompetitorCandidate,
  type CompetitorPageProfile,
  type FactorObservation,
  type PageRecord,
  type SiteTopic,
} from '@scanner/report-schema';
import type { LabPerformanceMeasurement } from '@scanner/shared';
import {
  buildSiteVocabulary,
  confirmClusterRelevance,
  contentTokens,
  mapClusterToLanding,
  normalizeQuery,
  type ClusterRelevanceInput,
} from '../src/search/index.js';
import { buildCompetitiveGaps } from '../src/competitors/gaps.js';
import { analyzePerformance, type LabOutcome } from '../src/performance/analyze.js';
import { competitor, page, template, withRaw } from './contentFixtures.js';

/**
 * P0.1 regressions from the fresh 2026-09-15 Lumee audit: foreign brands the static list did not
 * know, adult demand confirmed on its overlap with "photo", category queries sidelined by the
 * one-signal rule, a blog listing mapped instead of the landing, content gaps read off
 * application screens, and a CLS pattern on one template called site-wide.
 */

const serp = (results: [domain: string, title: string][]) => ({
  cluster_id: 'c1',
  results: results.map(([domain, title]) => ({ domain, title, is_target: false })),
});

const FILLER: [string, string][] = [
  ['fotor-com.example', 'Free AI Image Generator | Fotor'],
  ['deepai-org.example', 'AI Photo Editor'],
  ['bylo-ai.example', 'Free Online AI Image Generator & Photo Editor'],
  ['artguru-ai.example', 'AI Photo Enhancer - Enhance Image Quality'],
  ['habr.com', 'Нейросети для фото: обзор'],
  ['vc.ru', 'Лучшие нейросети для обработки изображений'],
  ['perchance-org.example', 'AI Photo Generator (realistic, free)'],
  ['beart-ai.example', 'BeArt AI: Free AI Tools for Photos'],
  ['facee-ru.example', 'ИИ редактирование фото онлайн'],
  ['sinonim-org.example', 'Генератор изображений - сгенерировать картинку'],
];

const brandOptions = {
  isSiteWord: siteWordPredicate([
    'фото',
    'нейросетью',
    'онлайн',
    'обработка',
    'редактор',
    'ai',
    'photo',
    'editor',
    'lumee',
  ]),
  ownBrands: ['lumee'],
};

describe('P0.1 · foreign brands from the result pages', () => {
  it('names «topaz» a brand when the results show topazlabs.com going by it', () => {
    const lexicon = buildSerpBrandLexicon([
      serp([
        ['topazlabs.com', 'Topaz Photo AI – Topaz Labs'],
        ['topazlabs.com', 'Professional photo enhancement powered by AI | Topaz Labs'],
        ...FILLER,
      ]),
    ]);
    expect(foreignBrandEvidenceOf('topaz photo ai', [lexicon], brandOptions)).toEqual([
      { token: 'topaz', kind: 'serp_domain', domain: 'topazlabs.com' },
    ]);
  });

  it('names «алиса» a brand when Yandex holds the titles that write it as a name', () => {
    const lexicon = buildSerpBrandLexicon([
      serp([
        ['alice.yandex.ru', 'Сделайте своё новое фото в чате с Алисой AI'],
        ['alice.yandex.ru', 'Редактировать фото в чате с Алисой AI — Справка'],
        ['yandex.ru', 'Нейросеть Алиса AI — бесплатный ии-чат Яндекса'],
        ['yandex.ru', 'В Алисе AI теперь можно редактировать изображения'],
        ['habr.com', '«Алиса» теперь может переделывать фото в разных стилях'],
        ...FILLER,
      ]),
    ]);
    expect(foreignBrandEvidenceOf('алиса редактор фото', [lexicon], brandOptions)).toEqual([
      { token: 'алиса', kind: 'serp_title_concentration', domain: 'yandex.ru' },
    ]);
  });

  it('does not block an unknown word nobody in the results goes by', () => {
    const lexicon = buildSerpBrandLexicon([serp(FILLER)]);
    expect(foreignBrandEvidenceOf('lumora photo editor', [lexicon], brandOptions)).toEqual([]);

    // A store concentrates app titles too; without the name spelled in its host it is no brand.
    const store = buildSerpBrandLexicon([
      serp([
        ['apps.apple.com', 'Приложение «Фоторедактор» — App Store'],
        ['apps.apple.com', 'Приложение «Фоторедактор» для iPhone'],
        ['apps.apple.com', 'Скачать «Фоторедактор» бесплатно'],
        ...FILLER,
      ]),
    ]);
    expect(foreignBrandEvidenceOf('фоторедактор нейросетью', [store], brandOptions)).toEqual([]);
  });

  it('never calls the audited site its own competitor', () => {
    const lexicon = buildSerpBrandLexicon(
      [serp([['lumee.example', 'Lumee — нейросеть для фото'], ...FILLER])],
      {
        domains: ['lumee.example'],
      },
    );
    expect(foreignBrandEvidenceOf('lumee фото онлайн', [lexicon], brandOptions)).toEqual([]);
    const withoutOwnDomain = buildSerpBrandLexicon([serp([['lumee.example', 'Lumee AI'], ...FILLER])]);
    expect(foreignBrandEvidenceOf('lumee фото онлайн', [withoutOwnDomain], brandOptions)).toEqual(
      [],
    );
  });
});

describe('P0.1 · excluded vertical', () => {
  it.each(['ai porno photo', 'ai nude photo', 'undress photo ai', 'nsfw photo ai free'])(
    'excludes «%s» as adult demand',
    (query) => {
      expect(excludedVerticalOf(query)).toBe('adult');
    },
  );

  it('leaves ordinary photo and AI queries alone', () => {
    for (const query of [
      'ai photo editor free',
      'фото на паспорт',
      'nudge photo',
      'откровенно говоря фото',
      'обнаружение объектов на фото',
      'обработка фото нейросетью без регистрации',
    ]) {
      expect(excludedVerticalOf(query)).toBeNull();
    }
  });
});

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

const LUMEE_TOPICS = [
  topic('фото нейросетью онлайн', ['нейросетью', 'онлайн', 'фото']),
  topic('ai photo', ['ai', 'photo']),
  topic('обработка фото нейросетью', ['нейросетью', 'обработка', 'фото']),
  topic('ии', ['ии']),
];

const lumeeVocabulary = buildSiteVocabulary(LUMEE_TOPICS, [
  'ИИ фотосессия онлайн — создать фото нейросетью | Lumee',
  'Обработка фото нейросетью онлайн | Lumee',
  'Редактирование фото онлайн | Lumee',
  'Нейросеть для фото онлайн — обработка и создание фото ИИ | Lumee',
  'Реставрация старых фотографий нейросетью',
  'Улучшить качество фото нейросетью',
  'AI Photo Editor — Edit and Generate Photos | Lumee',
]);

const confirmLumee = (query: string, overrides: Partial<ClusterRelevanceInput> = {}) =>
  confirmClusterRelevance({
    headNormalized: normalizeQuery(query),
    headRelevance: 'relevant',
    headAssociation: true,
    seedSource: null,
    intent: 'tool_action',
    vocabulary: lumeeVocabulary,
    topics: LUMEE_TOPICS,
    memberRelevanceShare: 1,
    landing: null,
    serpSitePresent: false,
    serpNeighbourOverlap: null,
    ...overrides,
  });

describe('P0.1 · recommendation eligibility by evidence family', () => {
  it('makes «ии фоторедактор» eligible once a model confirmed what the wording suggests', () => {
    expect(confirmLumee('ии фоторедактор').recommendation_blockers).toContain(
      'single_strong_signal',
    );
    const confirmed = confirmLumee('ии фоторедактор', { headRelevanceSource: 'ai' });
    expect(confirmed.recommendation_eligible).toBe(true);
    expect(confirmed.signals.find((signal) => signal.code === 'evidence_families')?.detail).toBe(
      'lexical+model',
    );
  });

  it('makes «редактирование фото» eligible on its wording and a result page shared with confirmed demand', () => {
    const verdict = confirmLumee('редактирование фото', { serpNeighbourOverlap: 0.33 });
    expect(verdict.recommendation_eligible).toBe(true);
    expect(verdict.recommendation_blockers).toEqual([]);
  });

  it('does not let a foreign-brand or unnatural head win on its wording alone', () => {
    // Two wording signals are one observation: "topaz photo ai" names the site's topic and
    // one word the site never uses, and nothing else speaks for it.
    const topaz = confirmLumee('topaz photo ai');
    expect(topaz.recommendation_eligible).toBe(false);
    expect(topaz.recommendation_blockers).toContain('single_strong_signal');
    expect(
      confirmLumee('topaz photo ai', { headForeignBrand: 'topaz@topazlabs.com' }),
    ).toMatchObject({ status: 'rejected', blockers: ['head_query_names_a_competitor'] });

    const archive = confirmLumee('архив с местами улучшенной картинкой нейросети', {
      headRelevanceSource: 'ai',
      intent: 'informational',
      landing: {
        status: 'secondary_only',
        score: 0.35,
        confidence: 0.77,
        hasSubjectConflict: false,
      },
    });
    expect(archive.recommendation_eligible).toBe(false);
    expect(archive.recommendation_blockers).toContain('head_query_outside_site_vocabulary');
  });

  it('rejects an adult head outright, whatever confirmed it', () => {
    expect(confirmLumee('ai nude photo', { headRelevanceSource: 'ai' })).toMatchObject({
      status: 'rejected',
      blockers: ['head_query_excluded_vertical'],
    });
  });
});

const lead = (
  url: string,
  pageType: PageRecord['page_type'],
  title: string,
  h1: string,
  lang = 'ru',
): PageRecord => {
  const record = withRaw(page(url, { page_type: pageType }), title);
  return { ...record, raw: { ...record.raw!, h1, h1s: [h1], lang } };
};

const OBRABOTKA = 'https://w.example/ru/obrabotka-foto-nejrosetyu';
const CATEGORY = 'https://w.example/blog/category/photo-editing';

const SITE = [
  lead(
    OBRABOTKA,
    'landing',
    'Обработка фото нейросетью онлайн — AI-редактирование снимка | Lumee',
    'Обработка фото нейросетью',
  ),
  lead(
    CATEGORY,
    'category',
    'Обработка фото нейросетью — статьи и разборы | Lumee',
    'Обработка фото нейросетью: что можно изменить в готовом кадре',
  ),
  lead(
    'https://w.example/ru/ozhivit-foto',
    'landing',
    'Оживить фото онлайн — создать видео из фото нейросетью | Lumee',
    'Оживить фото нейросетью онлайн',
  ),
  lead(
    'https://w.example/ru/video-iz-foto',
    'landing',
    'Видео из фото онлайн — создать видео нейросетью из снимка | Lumee',
    'Видео из фото нейросетью онлайн',
  ),
  lead(
    'https://w.example/ru/restavraciya-foto',
    'landing',
    'Реставрация старых фотографий нейросетью | Lumee',
    'Реставрация фото нейросетью',
  ),
  lead(
    'https://w.example/ru/sozdat-ai-foto',
    'landing',
    'Генератор фотографий нейросетью — создать ИИ фото | Lumee',
    'Создать фото нейросетью',
  ),
];

const mapQuery = (query: string, pages = SITE, rankingUrls: string[] = []) =>
  mapClusterToLanding({
    clusterId: 'c1',
    clusterTokens: contentTokens(normalizeQuery(query)),
    intent: 'tool_action',
    pages,
    rankingUrls,
    searchLanguage: 'ru',
  });

const candidatesOf = (mapping: ReturnType<typeof mapClusterToLanding>): string[] => [
  ...(mapping.primary_url === null ? [] : [mapping.primary_url]),
  ...mapping.secondary_urls,
];

describe('P0.1 · existing landing', () => {
  it('considers the processing landing for «обработка фотографий нейросетью», not nothing', () => {
    const mapping = mapQuery('обработка фотографий нейросетью онлайн бесплатно');
    expect(mapping.status).not.toBe('none');
    expect(candidatesOf(mapping)[0]).toBe(OBRABOTKA);
    expect(mapping.subject_conflict).toBe(false);
  });

  it('prefers the landing to a blog listing that shares the title words', () => {
    const mapping = mapQuery('обработка фото нейросетью онлайн');
    expect(candidatesOf(mapping)[0]).toBe(OBRABOTKA);
    expect(candidatesOf(mapping)[0]).not.toBe(CATEGORY);
  });

  it('does not switch a Russian cluster to an English page ranked in the Russian results', () => {
    const russian = lead(
      'https://w.example/ru/redaktor-foto',
      'landing',
      'Редактор фото с ИИ онлайн | Lumee',
      'Редактор фото с ИИ',
    );
    const english = lead(
      'https://w.example/en/ai-photo-editor',
      'landing',
      'AI Photo Editor | Lumee',
      'AI Photo Editor',
      'en',
    );
    const mapping = mapQuery(
      'редактор фото ии',
      [...SITE, russian, english],
      [english.normalized_url],
    );
    expect(candidatesOf(mapping)[0]).toBe(russian.normalized_url);
    expect(mapping.source).toBe('rule');
  });
});

const found: FactorObservation = { state: 'present', evidence: ['heading'] };
const missing: FactorObservation = { state: 'absent', evidence: [] };

const candidate = (domain: string): CompetitorCandidate =>
  ({
    version: 'competitor_qualification@4',
    domain,
    kind: 'direct_product_competitor',
    result_kind: 'product_business',
    qualified: true,
    confidence: 0.8,
    score: 8,
    signals: [],
    blockers: [],
    cluster_ids: ['c1'],
    queries: ['нейросеть фото'],
    ranking_urls: [],
    appearances: 3,
    best_rank: 2,
    avg_rank: 3,
    visibility_proxy: 0.8,
    crawled: true,
    evidence_state: 'confirmed',
    business_evidence: 'confirmed',
    comparable: true,
    pages_fetched: 2,
    pages_failed: 0,
    skip_reason: null,
  }) as CompetitorCandidate;

const TARGET = 'https://w.example/ru/nejroset-dlya-foto';

const gapsFor = (
  profiles: CompetitorPageProfile[],
  targetType: CompetitorPageProfile['page_type'] = 'landing',
) =>
  buildCompetitiveGaps({
    clusters: [
      {
        clusterId: 'c1',
        label: 'нейросеть фото',
        targetUrl: TARGET,
        queries: [],
        landingMissing: false,
      },
    ],
    targetProfiles: [
      competitor('w.example', [], {
        url: TARGET,
        is_target: true,
        page_type: targetType,
        content: { faq: missing },
      }),
    ],
    competitorProfiles: profiles,
    competitors: [...new Set(profiles.map((profile) => profile.domain))].map(candidate),
  });

const faqGap = (gaps: ReturnType<typeof gapsFor>) => gaps.find((gap) => gap.factor === 'faq');

describe('P0.1 · content gap evidence', () => {
  const documentWith = (domain: string, faq: FactorObservation) =>
    competitor(domain, [], {
      url: `https://${domain}/tool`,
      page_type: 'landing',
      content: { faq },
    });

  it('reads no content gap off application screens', () => {
    const screen = (domain: string) =>
      competitor(domain, [], {
        url: `https://${domain}/ru/app/pictures/create/photoshoot`,
        page_type: 'landing',
        content: { faq: found },
      });
    const gaps = gapsFor([
      screen('pagecraft.example'),
      screen('metricbird.example'),
      documentWith('c.example', missing),
      documentWith('d.example', missing),
    ]);
    expect(faqGap(gaps)).toBeUndefined();
  });

  it('counts sister sites on one template as one source, not three', () => {
    // Section names independent sites share («Частые вопросы») are not a template; these are.
    const sharedHeadings = [
      'Цели обработки персональных данных',
      'Сроки хранения персональных данных',
      'Передача данных третьим лицам',
      'Удаление аккаунта и данных',
      'Запрещённый контент и модерация',
      'Условия возврата денежных средств',
    ];
    const sister = (domain: string) =>
      competitor(domain, sharedHeadings, {
        url: `https://${domain}/tool`,
        page_type: 'landing',
        content: { faq: found },
      });
    const profiles = [
      sister('pagecraft.example'),
      sister('metricbird.example'),
      sister('homiwork.example'),
      documentWith('d.example', missing),
    ];
    const families = evidenceFamiliesOf(profiles);
    expect(new Set([...families.values()]).size).toBe(2);
    expect(faqGap(gapsFor(profiles))).toBeUndefined();
  });

  it('commissions no content block on a blog listing', () => {
    const profiles = ['a', 'b', 'c'].map((name) => documentWith(`${name}.example`, found));
    expect(faqGap(gapsFor(profiles, 'landing'))).toBeDefined();
    expect(gapsFor(profiles, 'category').some((gap) => gap.dimension === 'content')).toBe(false);
  });
});

const measurement = (url: string, cls: number): LabPerformanceMeasurement => ({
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
    lcpMs: 2000,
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
  renderBlocking: [],
  blockedRequests: 0,
  durationMs: 4000,
});

const outcome = (url: string, cls: number): LabOutcome => ({
  page: { url, reason: 'landing', templateId: 'tpl-landing', pageType: 'landing' },
  measurement: measurement(url, cls),
  errorCode: null,
  started: true,
});

describe('P0.1 · CWV scope', () => {
  it('states CLS poor on 2 of 2 pages of one template as systemic for that template, not the site', () => {
    let counter = 0;
    const analysis = analyzePerformance({
      sample: { selected: [], candidates: 3, unmeasuredPages: 1 },
      budget: 3,
      lab: {
        provider: 'lab:chromium',
        status: 'partial',
        reasonCode: 'render_failed',
        outcomes: [
          outcome('https://w.example/ru/restavraciya-foto', 0.4277),
          outcome('https://w.example/ru/uluchshit-kachestvo-foto', 0.4278),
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
      seedUrl: 'https://w.example/',
      nextId: () => `id${(counter += 1)}`,
      generatedAt: '2026-09-15T00:00:00.000Z',
      rulesetVersion: 'ruleset@1',
    });
    const cls = analysis.findings.find((finding) => finding.code === 'PERFORMANCE.CLS.HIGH')!;
    expect(cls.systemic).toBe(true);
    expect(cls.confidence).toBe('high');
    expect(cls.scope).toMatchObject({ type: 'template', template_id: 'tpl-landing' });
    expect(cls.inferences[0]?.code).toBe('performance.cls_poor_across_template');
    expect(
      cls.facts.find((fact) => fact.code === 'performance.lab_cls_spread')?.value,
    ).toMatchObject({ scope: 'template', templates_measured: 1 });
  });
});
