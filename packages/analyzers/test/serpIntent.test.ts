import { describe, expect, it } from 'vitest';
import { serpIntentPolicy } from '@scanner/config';
import {
  analyzeSerpIntent,
  decidePageArchitecture,
  type IntentCluster,
  type IntentSerpResult,
} from '../src/search/serpIntent.js';

/**
 * R4. The layer's whole value is that it refuses three tempting wrong answers: that the same
 * big domains mean the same intent, that an unmeasured pair is a measured difference, and that
 * two differently worded queries need two pages. Every case below is one of those refusals or
 * the conclusion it protects.
 */

const results = (urls: string[]): IntentSerpResult[] =>
  urls.map((url, index) => ({
    rank: index + 1,
    url,
    domain: new URL(url).host,
  }));

const cluster = (over: Partial<IntentCluster> & { clusterId: string }): IntentCluster => ({
  label: over.clusterId,
  headQuery: 'аренда офиса',
  intent: 'commercial',
  demand: 1000,
  queries: ['аренда офиса'],
  serpChecked: true,
  results: [],
  collectedAt: '2026-09-14T00:00:00.000Z',
  landingUrl: null,
  landingPageType: null,
  observedCannibalization: false,
  ...over,
});

const TEN = [
  'https://a.example/1',
  'https://b.example/2',
  'https://c.example/3',
  'https://d.example/4',
  'https://e.example/5',
  'https://f.example/6',
  'https://g.example/7',
  'https://h.example/8',
  'https://i.example/9',
  'https://j.example/10',
];

/** The same ten hosts, different pages — the shape that must never read as one intent. */
const TEN_OTHER_PAGES = TEN.map((url) => url.replace(/\/\d+$/, '/other'));

const pair = (a: Partial<IntentCluster>, b: Partial<IntentCluster>) =>
  analyzeSerpIntent({
    clusters: [
      cluster({ clusterId: 'c_a', headQuery: 'аренда офиса', ...a }),
      cluster({ clusterId: 'c_b', headQuery: 'аренда офиса недорого', ...b }),
    ],
    provider: 'yandex',
  });

describe('serp_intent@1 — what the result pages support', () => {
  it('calls two queries one intent when the engine answers them with the same URLs', () => {
    const [relation] = pair(
      { results: results(TEN) },
      { results: results([...TEN.slice(0, 8), 'https://x.example/1', 'https://y.example/2']) },
    );

    expect(relation?.status).toBe('shared_intent');
    expect(relation?.evidence.shared_urls).toHaveLength(8);
    expect(relation?.evidence.compared_results).toBe(10);
    expect(relation?.confidence).toBeGreaterThanOrEqual(serpIntentPolicy.actionableConfidence);
  });

  it('refuses shared intent when only the domains overlap and every ranking URL differs', () => {
    const [relation] = pair({ results: results(TEN) }, { results: results(TEN_OTHER_PAGES) });

    expect(relation?.status).not.toBe('shared_intent');
    expect(relation?.evidence.shared_urls).toEqual([]);
    expect(relation?.evidence.domain_jaccard).toBe(1);
    // The domain overlap caps how far the opposite conclusion may be pushed, too: "the same
    // sites, different pages" is weaker evidence of two intents than two disjoint result sets.
    expect(relation?.confidence).toBeLessThanOrEqual(serpIntentPolicy.domainOnlyMaxConfidence);
    expect(relation?.recommendation.action).not.toBe('merge_landings');
  });

  it('calls two queries separate intents when the overlap is low over a full sample', () => {
    const [relation] = pair(
      { results: results(TEN) },
      {
        results: results([
          'https://k.example/1',
          'https://l.example/2',
          'https://m.example/3',
          'https://n.example/4',
          'https://o.example/5',
          'https://p.example/6',
          'https://q.example/7',
          'https://r.example/8',
          'https://s.example/9',
          'https://t.example/10',
        ]),
      },
    );

    expect(relation?.status).toBe('separate_intent');
    expect(relation?.evidence.blockers).toEqual([]);
    expect(relation?.confidence).toBeGreaterThan(serpIntentPolicy.separationConfidence);
  });

  it('says insufficient — never "different" — when one result page was never checked', () => {
    const [relation] = pair(
      { results: results(TEN) },
      { serpChecked: false, queries: [], results: [] },
    );

    expect(relation?.status).toBe('insufficient_serp_evidence');
    expect(relation?.evidence.blockers).toContain('serp_not_checked_b');
    expect(relation?.confidence).toBe(0);
    expect(relation?.recommendation.action).toBe('insufficient_evidence');
  });

  it('withholds a verdict on a mixed result page instead of merging on the overlap', () => {
    // Neither side is about one kind of answer — articles, product pages and categories in
    // roughly equal measure. The engine itself has not decided what the query wants, so an
    // overlap between two such result pages says nothing about intent.
    const kinds = ['article', 'product', 'category'];
    const mixed = new Map<string, string>();
    TEN.forEach((url, index) => mixed.set(url, kinds[index % 3]!));

    const relations = analyzeSerpIntent({
      clusters: [
        cluster({ clusterId: 'c_a', results: results(TEN) }),
        cluster({
          clusterId: 'c_b',
          headQuery: 'аренда офиса недорого',
          results: results([...TEN.slice(0, 8), 'https://x.example/1', 'https://y.example/2']),
        }),
      ],
      provider: 'yandex',
      pageTypeOf: (url) => mixed.get(url) ?? 'article',
    });

    expect(relations[0]?.status).toBe('insufficient_serp_evidence');
    expect(relations[0]?.evidence.blockers).toContain('mixed_result_types');
    expect(relations[0]?.recommendation.action).toBe('insufficient_evidence');
  });

  it('withholds a verdict when the two result pages are of very different depth', () => {
    // 6 results against 14: Jaccard's denominator is the union, so the shallower side scores
    // low however completely it sits inside the deeper one. That is our sample, not the demand.
    const deep = [
      ...TEN,
      'https://u.example/11',
      'https://v.example/12',
      'https://w.example/13',
      'https://z.example/14',
    ];
    const [relation] = pair({ results: results(deep) }, { results: results(TEN.slice(0, 6)) });

    expect(relation?.status).toBe('insufficient_serp_evidence');
    expect(relation?.evidence.blockers).toContain('result_depth_mismatch');
  });

  it('withholds a verdict — with the reason — when the overlap falls between the thresholds', () => {
    // Observed on the stored 102-cluster audit: pairs sharing 15–21 of 50 result URLs. The
    // engine has not answered clearly enough to move a page over, and rounding that to the
    // nearer verdict would turn "we cannot tell" into a conclusion.
    const [relation] = pair(
      { results: results(TEN) },
      {
        results: results([
          ...TEN.slice(0, 2),
          'https://k.example/1',
          'https://l.example/2',
          'https://m.example/3',
          'https://n.example/4',
          'https://o.example/5',
          'https://p.example/6',
          'https://q.example/7',
          'https://r.example/8',
        ]),
      },
    );

    expect(relation?.status).toBe('insufficient_serp_evidence');
    expect(relation?.evidence.url_jaccard).toBeGreaterThan(serpIntentPolicy.separateUrlJaccard);
    expect(relation?.evidence.url_jaccard).toBeLessThan(serpIntentPolicy.sharedUrlJaccard);
    // A refusal with no reason under it reads as an unexplained silence.
    expect(relation?.evidence.blockers).toEqual(['overlap_between_thresholds']);
  });

  it('keeps the pairs it can settle when most result pages were never bought', () => {
    // A profile that buys a dozen windows for a hundred clusters produces far more unmeasured
    // pairs than settled ones. Without their own budget they fill the cap, and the report
    // becomes sixty rows saying "we did not check" and none of the conclusions.
    const settled = [
      cluster({ clusterId: 'c_a', headQuery: 'аренда офиса', results: results(TEN), demand: 10 }),
      cluster({
        clusterId: 'c_b',
        headQuery: 'аренда офиса недорого',
        results: results(TEN),
        demand: 10,
      }),
    ];
    const unmeasured = Array.from({ length: 40 }, (_, index) =>
      cluster({
        clusterId: `c_u${String(index).padStart(2, '0')}`,
        headQuery: `аренда офиса вариант ${index}`,
        serpChecked: false,
        queries: [],
        results: [],
        demand: 9000,
      }),
    );

    const relations = analyzeSerpIntent({
      clusters: [...unmeasured, ...settled],
      provider: 'yandex',
    });
    const measured = relations.filter(
      (relation) => relation.status !== 'insufficient_serp_evidence',
    );

    expect(measured).toHaveLength(1);
    expect(
      relations.filter((relation) => relation.evidence.blockers.includes('serp_not_checked_a'))
        .length,
    ).toBeLessThanOrEqual(serpIntentPolicy.maxUnmeasuredRelations);
  });

  it('withholds a verdict when the two queries state conflicting intents', () => {
    const [relation] = pair(
      { results: results(TEN), intent: 'transactional' },
      {
        results: results([...TEN.slice(0, 8), 'https://x.example/1', 'https://y.example/2']),
        intent: 'informational',
      },
    );

    expect(relation?.status).toBe('insufficient_serp_evidence');
    expect(relation?.evidence.blockers).toContain('intent_conflict');
  });

  it('stores each pair once, in canonical order', () => {
    const relations = analyzeSerpIntent({
      clusters: [
        cluster({ clusterId: 'c_zz', results: results(TEN) }),
        cluster({ clusterId: 'c_aa', headQuery: 'аренда офиса недорого', results: results(TEN) }),
      ],
      provider: 'yandex',
    });

    expect(relations).toHaveLength(1);
    expect(relations[0]?.cluster_a_id).toBe('c_aa');
    expect(relations[0]?.cluster_b_id).toBe('c_zz');
  });

  it('does not compare clusters about unrelated subjects', () => {
    const relations = analyzeSerpIntent({
      clusters: [
        cluster({ clusterId: 'c_a', headQuery: 'аренда офиса', results: results(TEN) }),
        cluster({
          clusterId: 'c_b',
          headQuery: 'купить кофемашину',
          results: results([
            'https://k.example/1',
            'https://l.example/2',
            'https://m.example/3',
            'https://n.example/4',
            'https://o.example/5',
          ]),
        }),
      ],
      provider: 'yandex',
    });

    expect(relations).toEqual([]);
  });
});

describe('page architecture — what to do about the site’s own pages', () => {
  const side = (
    over: Partial<{
      landingUrl: string | null;
      landingPageType: string | null;
      landingLead: string | null;
    }>,
  ) => ({
    clusterId: 'c_a',
    demand: 1000,
    landingUrl: null,
    landingPageType: null,
    ...over,
  });

  it('keeps one landing when the shared demand already sits on one page', () => {
    const decision = decidePageArchitecture({
      status: 'shared_intent',
      confidence: 0.8,
      a: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_a' },
      b: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_b', demand: 500 },
      observedCannibalization: false,
    });

    expect(decision.action).toBe('keep_single_landing');
    expect(decision.reason_codes).toContain('one_landing_serves_both');
    expect(decision.primary_cluster_id).toBe('c_a');
  });

  it('proposes a merge only when both pages do the same product job', () => {
    const sameJob = decidePageArchitecture({
      status: 'shared_intent',
      confidence: 0.8,
      a: {
        ...side({
          landingUrl: 'https://t.example/rent',
          landingPageType: 'category',
          landingLead: 'Аренда квартир посуточно',
        }),
        clusterId: 'c_a',
      },
      b: {
        ...side({
          landingUrl: 'https://t.example/rent-cheap',
          landingPageType: 'category',
          landingLead: 'Посуточная аренда квартир',
        }),
        clusterId: 'c_b',
        demand: 500,
      },
      observedCannibalization: false,
    });
    expect(sameJob.action).toBe('merge_landings');
    expect(sameJob.landing_urls).toHaveLength(2);

    const differentJob = decidePageArchitecture({
      status: 'shared_intent',
      confidence: 0.8,
      a: {
        ...side({ landingUrl: 'https://t.example/rent', landingPageType: 'category' }),
        clusterId: 'c_a',
      },
      b: {
        ...side({ landingUrl: 'https://t.example/rent-guide', landingPageType: 'article' }),
        clusterId: 'c_b',
        demand: 500,
      },
      observedCannibalization: false,
    });
    expect(differentJob.action).toBe('clarify_targeting');
    expect(differentJob.reason_codes).toContain('two_landings_differ_by_page_type');
  });

  it('never merges text-to-image generation with editing an uploaded photo', () => {
    // The live case: one result page for «генерация фото нейросетью» and «создание изображений
    // нейросетью», two landings of one type — and two different things the product does.
    const decision = decidePageArchitecture({
      status: 'shared_intent',
      confidence: 0.81,
      a: {
        ...side({
          landingUrl: 'https://lumee.example/ru/ai-foto-po-opisaniyu',
          landingPageType: 'landing',
          landingLead:
            'Создать фото по описанию нейросетью онлайн — из текста в изображение | Lumee Фото по описанию: создать изображение нейросетью',
        }),
        clusterId: 'c_a',
      },
      b: {
        ...side({
          landingUrl: 'https://lumee.example/ru/obrabotka-foto-nejrosetyu',
          landingPageType: 'landing',
          landingLead:
            'Обработка фото нейросетью онлайн — AI-редактирование снимка | Lumee Обработка фото нейросетью',
        }),
        clusterId: 'c_b',
        demand: 500,
      },
      observedCannibalization: false,
    });

    expect(decision.action).toBe('clarify_targeting');
    expect(decision.reason_codes).toContain('two_landings_differ_by_product_function');
    expect(decision.primary_cluster_id).toBeNull();
  });

  it('does not merge when either page never says what it does', () => {
    const decision = decidePageArchitecture({
      status: 'shared_intent',
      confidence: 0.9,
      a: {
        ...side({ landingUrl: 'https://t.example/a', landingPageType: 'landing' }),
        clusterId: 'c_a',
      },
      b: {
        ...side({ landingUrl: 'https://t.example/b', landingPageType: 'landing' }),
        clusterId: 'c_b',
      },
      observedCannibalization: true,
    });
    expect(decision.action).toBe('clarify_targeting');
  });

  it('does not move a page when the shared verdict is below the action bar', () => {
    const decision = decidePageArchitecture({
      status: 'shared_intent',
      confidence: serpIntentPolicy.actionableConfidence - 0.01,
      a: {
        ...side({ landingUrl: 'https://t.example/rent', landingPageType: 'category' }),
        clusterId: 'c_a',
      },
      b: {
        ...side({ landingUrl: 'https://t.example/rent-cheap', landingPageType: 'category' }),
        clusterId: 'c_b',
        demand: 500,
      },
      observedCannibalization: false,
    });

    expect(decision.action).toBe('clarify_targeting');
    expect(decision.reason_codes).toContain('confidence_below_action_bar');
  });

  it('proposes a split only for one page stretched across two measured intents', () => {
    const stretched = decidePageArchitecture({
      status: 'separate_intent',
      confidence: 0.8,
      a: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_a' },
      b: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_b', demand: 500 },
      observedCannibalization: false,
    });
    expect(stretched.action).toBe('separate_landings');
    expect(stretched.reason_codes).toContain('one_page_two_intents');

    const weak = decidePageArchitecture({
      status: 'separate_intent',
      confidence: serpIntentPolicy.separationConfidence - 0.05,
      a: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_a' },
      b: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_b', demand: 500 },
      observedCannibalization: false,
    });
    expect(weak.action).toBe('clarify_targeting');

    // Nothing to do: the engine answers them differently and the site already has two pages.
    const already = decidePageArchitecture({
      status: 'separate_intent',
      confidence: 0.8,
      a: { ...side({ landingUrl: 'https://t.example/rent' }), clusterId: 'c_a' },
      b: { ...side({ landingUrl: 'https://t.example/buy' }), clusterId: 'c_b', demand: 500 },
      observedCannibalization: false,
    });
    expect(already.reason_codes).toContain('landings_already_separate');
  });
});
