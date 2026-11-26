import { describe, expect, it } from 'vitest';
import type { SerpResultClassification } from '@scanner/report-schema';
import { unknownArchetype } from '../src/competitors/archetype.js';
import { qualifyCompetitors } from '../src/competitors/qualify.js';
import { buildSiteVocabulary } from '../src/search/relevance.js';

const classification = (
  overrides: Partial<SerpResultClassification> & Pick<SerpResultClassification, 'domain' | 'url'>,
): SerpResultClassification => ({
  version: 'serp_result_classification@1',
  rank: 3,
  kind: 'product_business',
  confidence: 0.7,
  signals: [],
  blockers: [],
  source: 'serp',
  query: 'аренда велосипеда онлайн',
  cluster_id: 'c1',
  ...overrides,
});

const vocabulary = buildSiteVocabulary(
  [
    {
      id: 't1',
      label: 'аренда велосипедов',
      normalized: 'аренда велосипедов',
      sources: ['homepage_title'],
      source_pages: ['https://target.example/'],
      source_templates: [],
      terms: ['аренда', 'велосипед', 'велосипедов'],
      support: 3,
      confidence: 0.9,
    },
  ],
  ['аренда велосипедов онлайн', 'велосипед на сутки'],
);

const clusters = [
  {
    clusterId: 'c1',
    label: 'аренда велосипеда',
    intent: 'transactional',
    recommendationEligible: true,
  },
  {
    clusterId: 'c2',
    label: 'велосипед на сутки',
    intent: 'commercial',
    recommendationEligible: true,
  },
];

describe('competitor_qualification@4', () => {
  it('qualifies a product domain that keeps appearing across confirmed clusters', () => {
    const results = [
      classification({
        domain: 'rentbike.example',
        url: 'https://rentbike.example/arenda-velosipeda',
        rank: 2,
      }),
      classification({
        domain: 'rentbike.example',
        url: 'https://rentbike.example/pricing',
        rank: 4,
        cluster_id: 'c2',
        query: 'велосипед на сутки',
      }),
      classification({
        domain: 'rentbike.example',
        url: 'https://rentbike.example/',
        rank: 6,
        cluster_id: 'c2',
        query: 'велосипед на сутки',
      }),
    ];

    const [candidate] = qualifyCompetitors({
      classifications: results,
      serpText: new Map(
        results.map((entry) => [entry.url, 'Аренда велосипеда онлайн — тарифы и заказ']),
      ),
      clusters,
      vocabulary,
      targetArchetype: unknownArchetype('not_measured'),
      maxCandidates: 30,
      maxQualified: 5,
    });

    expect(candidate?.qualified).toBe(true);
    // SERP evidence alone never reaches `direct`: that is a claim about the business behind
    // the domain, and it is decided once its own pages have been read (@4).
    expect(candidate?.kind).toBe('adjacent_product_competitor');
    expect(candidate?.blockers).toContain('direct_requires_domain_evidence');
    expect(candidate?.signals.map((signal) => signal.code)).toEqual(
      expect.arrayContaining([
        'multi_cluster_presence',
        'repeated_in_serps',
        'commercial_intent_presence',
      ]),
    );
  });

  it('refuses a domain seen exactly once', () => {
    const results = [
      classification({ domain: 'once.example', url: 'https://once.example/arenda', rank: 5 }),
    ];

    const [candidate] = qualifyCompetitors({
      classifications: results,
      serpText: new Map([['https://once.example/arenda', 'Аренда велосипеда']]),
      clusters,
      vocabulary,
      targetArchetype: unknownArchetype('not_measured'),
      maxCandidates: 30,
      maxQualified: 5,
    });

    expect(candidate?.qualified).toBe(false);
    expect(candidate?.blockers).toContain('single_appearance');
  });

  it('keeps a content domain in the audit without making it a product benchmark', () => {
    const results = [
      classification({
        domain: 'techblog.example',
        url: 'https://techblog.example/articles/1',
        kind: 'content',
        rank: 1,
      }),
      classification({
        domain: 'techblog.example',
        url: 'https://techblog.example/articles/2',
        kind: 'content',
        rank: 2,
        cluster_id: 'c2',
        query: 'велосипед на сутки',
      }),
    ];

    const [candidate] = qualifyCompetitors({
      classifications: results,
      serpText: new Map(results.map((entry) => [entry.url, 'Как выбрать велосипед — инструкция'])),
      clusters,
      vocabulary,
      targetArchetype: unknownArchetype('not_measured'),
      maxCandidates: 30,
      maxQualified: 5,
    });

    expect(candidate?.kind).toBe('content_competitor');
    expect(candidate?.qualified).toBe(false);
    expect(candidate?.blockers.some((code) => code.startsWith('content_result_kind'))).toBe(true);
  });

  it('never qualifies the engine itself', () => {
    const results = [
      classification({
        domain: 'yandex.ru',
        url: 'https://yandex.ru/maps/1',
        kind: 'search_engine_owned',
      }),
      classification({
        domain: 'yandex.ru',
        url: 'https://yandex.ru/maps/2',
        kind: 'search_engine_owned',
        cluster_id: 'c2',
        query: 'велосипед на сутки',
      }),
    ];

    const [candidate] = qualifyCompetitors({
      classifications: results,
      serpText: new Map(results.map((entry) => [entry.url, 'Аренда велосипедов на карте'])),
      clusters,
      vocabulary,
      targetArchetype: unknownArchetype('not_measured'),
      maxCandidates: 30,
      maxQualified: 5,
    });

    expect(candidate?.qualified).toBe(false);
    expect(candidate?.kind).toBe('non_product_serp_presence');
  });

  it('states the budget as the reason when a qualified domain does not fit', () => {
    const domains = ['a', 'b', 'c'];
    const results = domains.flatMap((name) => [
      classification({
        domain: `${name}.example`,
        url: `https://${name}.example/arenda-velosipeda`,
        rank: 2,
      }),
      classification({
        domain: `${name}.example`,
        url: `https://${name}.example/pricing`,
        rank: 3,
        cluster_id: 'c2',
        query: 'велосипед на сутки',
      }),
    ]);

    const candidates = qualifyCompetitors({
      classifications: results,
      serpText: new Map(results.map((entry) => [entry.url, 'Аренда велосипеда онлайн — тарифы'])),
      clusters,
      vocabulary,
      targetArchetype: unknownArchetype('not_measured'),
      maxCandidates: 30,
      maxQualified: 1,
    });

    expect(candidates.filter((candidate) => candidate.qualified)).toHaveLength(1);
    const dropped = candidates.filter((candidate) => candidate.skip_reason === 'qualified_budget');
    expect(dropped).toHaveLength(2);
    expect(dropped[0]?.blockers).toContain('qualified_budget');
  });

  it('honours the candidate-domain ceiling', () => {
    const results = Array.from({ length: 12 }, (_, index) =>
      classification({
        domain: `d${index}.example`,
        url: `https://d${index}.example/arenda`,
        rank: index + 1,
      }),
    );

    const candidates = qualifyCompetitors({
      classifications: results,
      serpText: new Map(results.map((entry) => [entry.url, 'Аренда велосипеда'])),
      clusters,
      vocabulary,
      targetArchetype: unknownArchetype('not_measured'),
      maxCandidates: 4,
      maxQualified: 5,
    });

    expect(candidates).toHaveLength(4);
  });
});
