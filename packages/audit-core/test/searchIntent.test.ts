import { describe, expect, it } from 'vitest';
import type { PageRecord, SearchIntelligenceData } from '@scanner/report-schema';
import { page, withRaw } from '../../analyzers/test/contentFixtures.js';
import { searchIntelligenceFixture } from '../../report-schema/test/cp3Fixture.js';
import { attachSerpIntent, finalizeSearchIntent } from '../src/searchIntent.js';
import { clustersOf } from '../src/stages/content.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const A = 'https://demo.example/ru/ai-fotosessiya';
const B = 'https://demo.example/ru/ai-photoshoot';

const TEN = Array.from({ length: 10 }, (_, index) => `https://s${index}.example/page`);

const serpQuery = (clusterId: string, query: string, urls: string[]) => ({
  query,
  normalized: query,
  cluster_id: clusterId,
  selection_reason: 'confirmed_cluster' as const,
  engine: 'yandex' as const,
  region_id: '225',
  mode: 'sync' as const,
  collected_at: '2026-09-14T00:00:00.000Z',
  cache_hit: false,
  depth_checked: urls.length,
  found_total: urls.length,
  results: urls.map((url, index) => ({
    rank: index + 1,
    url,
    domain: new URL(url).host,
    title: null,
    snippet: null,
    is_target: url.startsWith('https://demo.example'),
  })),
  site_positions: [],
  best_rank: null,
  not_found_within_top: 50,
  evidence_ref: null,
});

/**
 * Two clusters of the same audit, each with a result page. `sharedTop` decides whether the
 * engine answers them the same way — the one input the whole layer turns on.
 */
function twoClusters(options: {
  sharedTop: boolean;
  landingB?: string | null;
}): SearchIntelligenceData {
  const data = clone(searchIntelligenceFixture());
  const first = data.clusters[0]!;
  const second = {
    ...clone(first),
    cluster_id: 'c_zzzzzzzzzzzz',
    label: 'ИИ фотосессия онлайн',
    primary_keyword: 'ии фотосессия онлайн',
    representative_queries: ['ии фотосессия онлайн'],
    serp_queries: ['ии фотосессия онлайн'],
    landing:
      options.landingB === undefined || options.landingB === null
        ? null
        : { ...clone(first.landing!), primary_url: options.landingB },
  };
  data.clusters = [first, second];
  data.summary.clusters = 2;
  data.summary.clusters_confirmed = 2;
  data.summary.clusters_recommendation_eligible = 2;
  data.coverage_score!.clusters_total = 2;
  data.coverage_score!.clusters_scored = 2;

  const otherTop = options.sharedTop
    ? TEN
    : Array.from({ length: 10 }, (_, index) => `https://o${index}.example/page`);
  data.serp = [
    serpQuery('c_aaaaaaaaaaaa', 'ии фотосессия', TEN),
    serpQuery('c_zzzzzzzzzzzz', 'ии фотосессия онлайн', otherTop),
  ];
  if (options.landingB !== undefined && options.landingB !== null) {
    data.landing_mappings = [
      ...data.landing_mappings,
      {
        ...clone(data.landing_mappings[0]!),
        cluster_id: 'c_zzzzzzzzzzzz',
        primary_url: options.landingB,
      },
    ];
  }
  return data;
}

const pages: PageRecord[] = [
  withRaw(page(A, { normalized_url: A, page_type: 'landing' }), 'ИИ фотосессия'),
  withRaw(page(B, { normalized_url: B, page_type: 'landing' }), 'ИИ фотосессия онлайн'),
];

const finalize = (search: SearchIntelligenceData) => {
  let ids = 0;
  return finalizeSearchIntent({
    search,
    pages,
    templates: [],
    nextId: () => `id-${++ids}`,
    generatedAt: '2026-09-14T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
};

describe('R4 in the pipeline — the SERP intent layer attached to a finished search section', () => {
  it('stamps the version only when the comparison actually ran', () => {
    const before = twoClusters({ sharedTop: true });
    expect(before.versions.serp_intent).toBe('');

    const after = attachSerpIntent({ search: before, competitors: null, pages });
    expect(after.versions.serp_intent).toBe('serp_intent@1');
    expect(after.intent_relations).toHaveLength(1);
    expect(after.summary.shared_intent_pairs).toBe(1);
  });

  it('keeps the clusters as they were: this layer decides pages, not clusters', () => {
    const before = twoClusters({ sharedTop: true });
    const after = attachSerpIntent({ search: before, competitors: null, pages });

    expect(after.clusters.map((cluster) => cluster.cluster_id)).toEqual([
      'c_aaaaaaaaaaaa',
      'c_zzzzzzzzzzzz',
    ]);
    expect(after.intent_relations[0]?.status).toBe('shared_intent');
  });

  it('emits a merge finding only where two pages of the same kind claim one intent', () => {
    const shared = attachSerpIntent({
      search: twoClusters({ sharedTop: true, landingB: B }),
      competitors: null,
      pages,
    });
    const outcome = finalize(shared);

    expect(outcome.search.intent_relations[0]?.recommendation.action).toBe('merge_landings');
    expect(outcome.findings.map((finding) => finding.code)).toEqual([
      'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS',
    ]);
    expect(outcome.findings[0]?.section).toBe('search_demand');
    expect(outcome.findings[0]?.impact.axis).toBe('search_coverage');
    // The claim stands on evidence a reader can open.
    expect(outcome.findings[0]?.facts[0]?.evidence_ids).toHaveLength(1);
    expect(outcome.evidence).toHaveLength(1);
  });

  it('emits nothing where the shared demand already sits on one page', () => {
    const shared = attachSerpIntent({
      search: twoClusters({ sharedTop: true }),
      competitors: null,
      pages,
    });
    const outcome = finalize(shared);

    expect(outcome.search.intent_relations[0]?.recommendation.action).toBe('keep_single_landing');
    // A relation that confirms the current structure is a reassurance, not a task.
    expect(outcome.findings).toEqual([]);
  });
});

describe('R4 → R7 — what the page plan is told', () => {
  it('hands a shared-intent neighbour to the page as demand to cover, not to split off', () => {
    const shared = attachSerpIntent({
      search: twoClusters({ sharedTop: true }),
      competitors: null,
      pages,
    });
    const clusters = clustersOf(shared);
    const primary = clusters.find((cluster) => cluster.clusterId === 'c_aaaaaaaaaaaa')!;

    expect(primary.sharedIntentWith.map((entry) => entry.clusterId)).toEqual(['c_zzzzzzzzzzzz']);
    expect(primary.separateIntentWith).toEqual([]);
  });

  it('hands a separate-intent neighbour as a separate demand', () => {
    const separate = attachSerpIntent({
      search: twoClusters({ sharedTop: false }),
      competitors: null,
      pages,
    });
    const clusters = clustersOf(separate);
    const primary = clusters.find((cluster) => cluster.clusterId === 'c_aaaaaaaaaaaa')!;

    expect(primary.sharedIntentWith).toEqual([]);
    expect(primary.separateIntentWith.map((entry) => entry.clusterId)).toEqual(['c_zzzzzzzzzzzz']);
  });

  it('carries nothing from a pair the SERP could not settle', () => {
    const search = twoClusters({ sharedTop: true });
    // The second cluster's result page was never bought.
    search.serp = search.serp.filter((query) => query.cluster_id === 'c_aaaaaaaaaaaa');
    const attached = attachSerpIntent({ search, competitors: null, pages });

    expect(attached.intent_relations[0]?.status).toBe('insufficient_serp_evidence');
    const primary = clustersOf(attached).find((cluster) => cluster.clusterId === 'c_aaaaaaaaaaaa')!;
    expect(primary.sharedIntentWith).toEqual([]);
    expect(primary.separateIntentWith).toEqual([]);
  });
});
