import { describe, expect, it } from 'vitest';
import type { CompetitorPageProfile, GeoPageSignals, PageRecord } from '@scanner/report-schema';
import { extractFromHtml } from '../src/html/extract.js';
import { analyzeContent, type ContentCluster } from '../src/content/analyze.js';
import { analyzeGeo } from '../src/content/geo.js';
import { measureGeo } from '../src/content/geoMeasure.js';
import { competitor, page, template, withRaw } from './contentFixtures.js';

const LONG = 'Сервис загружает снимок, находит лица и фон, выравнивает свет. '.repeat(12);

/** A product landing: a lead, three questions, a SoftwareApplication and an Organization. */
const LANDING = `<html><head><title>ФотоМастер — обработка фото онлайн</title>
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'SoftwareApplication',
      name: 'ФотоМастер',
      offers: { '@type': 'Offer', price: '99', priceCurrency: 'RUB' },
    },
    { '@type': 'Organization', name: 'ФотоМастер', url: 'https://target.example/' },
  ],
})}</script></head><body>
<header><nav><a href="/about">О компании</a> <a href="/contacts">Контакты</a></nav></header>
<main>
  <h1>Обработка фото онлайн</h1>
  <p>ФотоМастер улучшает снимки за минуту: убирает шум, выравнивает свет и цвет.</p>
  <h2>Какие форматы поддерживаются?</h2>
  <ul><li>JPG до 20 МБ</li><li>PNG до 20 МБ</li><li>HEIC до 50 МБ</li></ul>
  <h2>Сколько стоит обработка?</h2>
  <p>Первые 5 фото бесплатно, дальше 99 ₽ за снимок. Один снимок — около 30 сек.</p>
  <h2>Как это работает?</h2>
  <p>${LONG}</p>
  <h2>Можно ли вернуть деньги?</h2>
  <h2>Отзывы</h2><p>Хорошие отзывы.</p>
</main></body></html>`;

const run = (options: {
  pages: { record: PageRecord; html: string }[];
  competitors?: CompetitorPageProfile[];
  clusters?: ContentCluster[];
  siteKind?: 'commercial' | 'informational' | 'unknown';
  offerMarkupReported?: boolean;
}) => {
  const extractions = new Map(
    options.pages.map((entry) => [entry.record.normalized_url, extractFromHtml(entry.html)]),
  );
  const records = options.pages.map((entry) => entry.record);
  let counter = 0;
  const common = {
    templates: [{ ...template, urls: records.map((record) => record.normalized_url) }],
    seedUrl: records[0]!.normalized_url,
    clusters: options.clusters ?? [],
    competitorProfiles: options.competitors ?? [],
    evidenceForPage: () => ['ev1'],
    nextFindingId: () => `f${(counter += 1)}`,
    generatedAt: '2026-09-11T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  };
  const content = analyzeContent({ ...common, pages: records, extractions, links: [] });
  return analyzeGeo({
    ...common,
    contentPages: content.data.pages,
    pages: records,
    extractions,
    ...(options.siteKind === undefined ? {} : { siteKind: options.siteKind }),
    ...(options.offerMarkupReported === undefined
      ? {}
      : { offerMarkupReported: options.offerMarkupReported }),
  });
};

const landing = (): PageRecord =>
  withRaw(page('https://target.example/', { page_type: 'landing' }), 'ФотоМастер');

const signals = (overrides: Partial<GeoPageSignals> = {}): GeoPageSignals => ({
  version: 'geo_signals@2',
  questions: 0,
  questions_direct: 0,
  questions_long: 0,
  questions_unanswered: 0,
  faq_schema_questions: 0,
  lead_summary: false,
  schema_types: [],
  author_named: false,
  date_stated: false,
  organization_schema: false,
  tables: 0,
  ordered_lists: 0,
  definition_lists: 0,
  numeric_facts: 0,
  formats_named: 0,
  fact_topics: [],
  ...overrides,
});

describe('geo_signals@1 — measurement', () => {
  it('finds the answer under each question heading, and where there is none', () => {
    const { signals: measured, questions } = measureGeo(extractFromHtml(LANDING));

    const state = Object.fromEntries(questions.map((entry) => [entry.text, entry.answer]));
    expect(state['Какие форматы поддерживаются?']).toBe('direct');
    expect(state['Сколько стоит обработка?']).toBe('direct');
    expect(state['Как это работает?']).toBe('long');
    expect(state['Можно ли вернуть деньги?']).toBe('none');
    expect(state['Отзывы']).toBeUndefined();
    expect(measured.lead_summary).toBe(true);
  });

  it('counts the facts the body states and the entities the markup declares', () => {
    const { signals: measured } = measureGeo(extractFromHtml(LANDING));

    expect(measured.schema_types).toEqual(['Organization', 'SoftwareApplication']);
    expect(measured.organization_schema).toBe(true);
    expect(measured.numeric_facts).toBeGreaterThanOrEqual(3);
    expect(measured.formats_named).toBe(3);
    // Matched on headings only, with the competitor factors' own patterns.
    expect(measured.fact_topics).toEqual(['how_it_works', 'pricing_info']);
  });

  it('does not take query words scattered in the body for an answer', () => {
    const html = `<html><body><main><h1>Фото</h1>
      <p>Обработка фото и цены на обработку фото — всё здесь.</p></main></body></html>`;
    expect(measureGeo(extractFromHtml(html)).questions).toEqual([]);
  });
});

describe('geo_aeo@1 — a normal product landing', () => {
  it('holds the landing to no author, date or sources, and states what it measured', () => {
    const outcome = run({ pages: [{ record: landing(), html: LANDING }] });
    const codes = outcome.findings.map((finding) => finding.code);

    expect(outcome.data.pages[0]?.expects.authorship).toBe(false);
    expect(codes.some((code) => code.startsWith('GEO.TRUST'))).toBe(false);
    expect(codes).not.toContain('GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING');
    expect(codes).not.toContain('GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY');
    expect(outcome.data.pages[0]?.entities.every((entity) => entity.name_on_page !== false)).toBe(
      true,
    );
    expect(outcome.data.site.about_link).toBe(true);
  });

  it('reports questions without a direct answer as a contested reading with the questions in it', () => {
    const outcome = run({ pages: [{ record: landing(), html: LANDING }] });
    const finding = outcome.findings.find((entry) => entry.code === 'GEO.ANSWERS.NO_DIRECT_ANSWER');

    expect(finding?.section).toBe('geo_aeo');
    expect(finding?.impact.axis).toBe('geo_aeo');
    expect(finding?.inferences[0]?.contested).toBe(true);
    // The aggregate comes first: the finding counts pages that hold at least one unanswered
    // question, and the four numbers keep that from being retold as "no direct answers".
    const coverage = finding?.facts.find((entry) => entry.code === 'geo.answer_coverage')
      ?.value as Record<string, number | null>;
    expect(coverage['questions_total']).toBeGreaterThan(0);
    expect(coverage['questions_without_direct_answer']).toBe(2);
    const value = finding?.facts.find(
      (entry) => entry.code === 'geo.questions_without_direct_answer',
    )?.value as { questions: { text: string }[] }[];
    expect(value[0]?.questions.map((entry) => entry.text)).toEqual([
      'Как это работает?',
      'Можно ли вернуть деньги?',
    ]);
  });

  it('says it has nothing to compare against when no Top was read, and states no gap', () => {
    const outcome = run({ pages: [{ record: landing(), html: LANDING }] });

    expect(outcome.data.pages[0]?.scope).toBe('page_only');
    expect(outcome.data.pages[0]?.benchmark).toBeNull();
    expect(outcome.data.benchmark_reason_code).toBe('competitor_pages_not_read');
    expect(outcome.findings.map((finding) => finding.code)).not.toContain(
      'GEO.CITABILITY.FEWER_FACTS_THAN_TOP',
    );
    expect(outcome.data.summary.llm_requests).toBe(0);
    expect(outcome.data.summary.network_requests).toBe(0);
  });
});

describe('geo_aeo@1 — markup that can be proven wrong', () => {
  it('flags FAQ markup whose questions the page does not show', () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Можно ли вернуть деньги?',
          acceptedAnswer: { '@type': 'Answer', text: 'Да, в течение 14 дней.' },
        },
      ],
    })}</script></head><body><main><h1>Тарифы</h1><p>Три тарифа на выбор.</p></main></body></html>`;
    const outcome = run({ pages: [{ record: landing(), html }] });

    const finding = outcome.findings.find((entry) => entry.code === 'GEO.FAQ.SCHEMA_NOT_VISIBLE');
    expect(finding).toBeDefined();
    expect(finding?.inferences[0]?.contested).toBe(false);
  });

  it('flags an article without Article markup and an entity with no name or price', () => {
    const article = withRaw(
      page('https://target.example/blog/kak', { page_type: 'article' }),
      'Как обработать фото',
    );
    const product = withRaw(
      page('https://target.example/catalog/1', { page_type: 'product' }),
      'Карточка',
    );
    const productHtml = `<html><head><script type="application/ld+json">${JSON.stringify({
      '@type': 'Product',
      offers: { '@type': 'Offer', price: '10' },
    })}</script></head><body><main><h1>Карточка</h1><p>Товар.</p></main></body></html>`;
    const outcome = run({
      pages: [
        {
          record: article,
          html: '<html><body><main><h1>Как обработать фото</h1></main></body></html>',
        },
        { record: product, html: productHtml },
      ],
    });

    const missingType = outcome.findings.find(
      (entry) => entry.code === 'GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING',
    );
    expect(missingType?.scope.affected.sample_urls).toEqual(['https://target.example/blog/kak']);
    const incomplete = outcome.data.pages.find((row) => row.url === product.normalized_url);
    expect(incomplete?.entities[0]?.missing_fields).toEqual(['name', 'offers.priceCurrency']);
  });

  it('flags a site that names itself two ways in its Organization markup', () => {
    const org = (name: string): string =>
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'Organization',
        name,
      })}</script></head><body><main><h1>Страница</h1></main></body></html>`;
    const outcome = run({
      pages: [
        { record: landing(), html: org('ВелоШоп') },
        {
          record: withRaw(page('https://target.example/about', { page_type: 'landing' }), 'О нас'),
          html: org('Velo LLC'),
        },
      ],
    });

    expect(outcome.data.site.organization_names).toEqual(['Velo LLC', 'ВелоШоп']);
    expect(outcome.findings.map((finding) => finding.code)).toContain(
      'GEO.ENTITY.CONFLICTING_NAMES',
    );
  });
});

describe('geo_aeo@1 — what a commercial site sells, in markup', () => {
  const bare = `<html><head><title>ФотоМастер</title></head><body><main><h1>Обработка фото онлайн</h1>
<p>Первые 5 фото бесплатно, дальше 99 ₽ за снимок.</p></main></body></html>`;
  const codes = (outcome: ReturnType<typeof run>) =>
    outcome.findings.map((finding) => finding.code);

  it('asks a commercial site for a product with an offer, naming the Top that has one', () => {
    const outcome = run({
      pages: [{ record: landing(), html: bare }],
      siteKind: 'commercial',
      competitors: [
        competitor('a.example', ['Цены'], { schema_types: ['Offer', 'SoftwareApplication'] }),
        competitor('b.example', ['Цены'], { schema_types: ['Organization'] }),
      ],
    });
    const finding = outcome.findings.find((entry) => entry.code === 'GEO.PRODUCT_SCHEMA.MISSING')!;
    expect(finding.scope.type).toBe('site');
    expect(finding.facts.map((fact) => [fact.code, fact.value])).toEqual([
      ['geo.product_offer_markup_absent', { pages_checked: 1, key_pages: 1 }],
      ['geo.competitors_with_product_offer', { domains: ['a.example'], with_markup: 1, read: 2 }],
    ]);
  });

  it('is satisfied by an offer nested inside the product', () => {
    const outcome = run({ pages: [{ record: landing(), html: LANDING }], siteKind: 'commercial' });
    expect(codes(outcome)).not.toContain('GEO.PRODUCT_SCHEMA.MISSING');
  });

  it('asks nothing of an informational site, or twice for one edit', () => {
    expect(
      codes(run({ pages: [{ record: landing(), html: bare }], siteKind: 'informational' })),
    ).not.toContain('GEO.PRODUCT_SCHEMA.MISSING');
    expect(
      codes(
        run({
          pages: [{ record: landing(), html: bare }],
          siteKind: 'commercial',
          offerMarkupReported: true,
        }),
      ),
    ).not.toContain('GEO.PRODUCT_SCHEMA.MISSING');
  });
});

describe('geo_aeo@1 — against the read Top', () => {
  const measuredTop = [
    competitor('a.example', ['Цены'], {
      page_type: 'landing',
      geo: signals({ numeric_facts: 8, questions: 3, questions_direct: 3 }),
    }),
    competitor('b.example', ['Цены'], { page_type: 'landing', geo: signals({ numeric_facts: 5 }) }),
    competitor('c.example', ['Цены'], {
      page_type: 'landing',
      geo: signals({ numeric_facts: 1, faq_schema_questions: 4 }),
    }),
    // Read by a build that never measured GEO signals: out of every denominator.
    competitor('d.example', ['Цены'], { page_type: 'landing', geo: null }),
  ];

  it('counts each signal over measured domains only', () => {
    const outcome = run({
      pages: [{ record: landing(), html: LANDING }],
      competitors: measuredTop,
    });
    const benchmark = outcome.data.pages[0]?.benchmark;

    expect(benchmark?.pages_measured).toBe(3);
    expect(benchmark?.domains).toBe(3);
    const byCode = Object.fromEntries(
      (benchmark?.signals ?? []).map((signal) => [signal.code, [signal.present_on, signal.of]]),
    );
    expect(byCode['numeric_facts']).toEqual([2, 3]);
    expect(byCode['faq']).toEqual([2, 3]);
    expect(byCode['direct_answers']).toEqual([1, 3]);
  });

  it('says the Top is too small when the measured part of it is', () => {
    const outcome = run({
      pages: [{ record: landing(), html: LANDING }],
      competitors: [measuredTop[0]!, measuredTop[3]!, { ...measuredTop[3]!, domain: 'e.example' }],
    });

    expect(outcome.data.pages[0]?.benchmark).toBeNull();
    expect(outcome.data.benchmark_reason_code).toBe('top_sample_too_small');
  });

  it('flags a page with fewer quotable facts than most of the Top, as a contested reading', () => {
    const thin = `<html><body><main><h1>Обработка фото</h1><p>${'Сервис для фото и видео. '.repeat(40)}</p></main></body></html>`;
    const outcome = run({ pages: [{ record: landing(), html: thin }], competitors: measuredTop });
    const finding = outcome.findings.find(
      (entry) => entry.code === 'GEO.CITABILITY.FEWER_FACTS_THAN_TOP',
    );

    expect(finding?.inferences[0]?.contested).toBe(true);
    const value = finding?.facts[0]?.value as { top_present_on: number; top_of: number }[];
    expect(value[0]).toMatchObject({ top_present_on: 2, top_of: 3 });
  });
});

describe('geo_aeo@1 — the cluster’s own questions', () => {
  it('matches a cluster question to a question the page asks, never to loose words', () => {
    const cluster: ContentCluster = {
      clusterId: 'c1',
      label: 'обработка фото',
      headQuery: 'обработка фото',
      queries: ['сколько стоит обработка фото', 'как обработать фото ночью'],
      landingUrl: 'https://target.example/',
      overlapWith: [],
      sharedIntentWith: [],
      separateIntentWith: [],
      intent: 'tool_action',
      demand: 900,
      mappingConfidence: 0.8,
      subjectConflict: false,
    };
    const outcome = run({ pages: [{ record: landing(), html: LANDING }], clusters: [cluster] });
    const status = Object.fromEntries(
      (outcome.data.pages[0]?.cluster_questions ?? []).map((entry) => [entry.query, entry.status]),
    );

    expect(status['сколько стоит обработка фото']).toBe('answered_directly');
    expect(status['как обработать фото ночью']).toBe('not_found');
    expect(outcome.findings.map((finding) => finding.code)).toContain(
      'GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED',
    );
  });
});
