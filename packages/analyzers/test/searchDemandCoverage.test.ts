import { describe, expect, it } from 'vitest';
import type { LandingMapping, PageRecord, PageSnapshotSummary } from '@scanner/report-schema';
import { emptyImageSummary } from '@scanner/report-schema';
import {
  buildOpportunity,
  classifyCoverage,
  classifyTrend,
  computeClusterDemand,
  demandLevelFor,
  detectCannibalization,
  landingStateFor,
  mapClusterToLanding,
  opportunityTypeFor,
  scoreAllPages,
  scoreSearchCoverage,
  technicalReadinessFor,
  visibilityFor,
} from '../src/search/index.js';

const METRIC = 'yandex_wordstat_shows_30d';

describe('computeClusterDemand', () => {
  it('reports the head frequency the provider actually returned', () => {
    const demand = computeClusterDemand({
      frequencies: [46770, 8120, 5310, 2140],
      frequencyMetric: METRIC,
    });
    expect(demand.primary_query_frequency).toBe(46770);
    expect(demand.keyword_count).toBe(4);
    expect(demand.frequency_metric).toBe(METRIC);
  });

  it('never presents the sum of overlapping frequencies as demand', () => {
    const frequencies = [46770, 8120, 5310, 2140];
    const demand = computeClusterDemand({ frequencies, frequencyMetric: METRIC });
    const naiveSum = frequencies.reduce((sum, value) => sum + value, 0);

    // The index must be damped well below the naive sum, or it becomes a promise of traffic.
    expect(demand.cluster_demand_index).toBeLessThan(naiveSum);
    expect(demand.cluster_demand_index).toBeGreaterThanOrEqual(demand.primary_query_frequency);
  });

  it('grades demand from the head frequency, not from the index', () => {
    expect(demandLevelFor(60_000)).toBe('very_high');
    expect(demandLevelFor(12_000)).toBe('high');
    expect(demandLevelFor(2_000)).toBe('medium');
    expect(demandLevelFor(120)).toBe('low');
    // A hundred long-tail queries do not add up to a high-demand cluster.
    expect(
      computeClusterDemand({
        frequencies: Array.from({ length: 100 }, () => 400),
        frequencyMetric: METRIC,
      }).level,
    ).toBe('low');
  });

  it('carries the model version so a score can be traced to its formula', () => {
    expect(computeClusterDemand({ frequencies: [10], frequencyMetric: METRIC }).version).toBe(
      'demand@1',
    );
  });
});

describe('classifyTrend', () => {
  const series = (counts: number[]) =>
    counts.map((count, index) => ({
      date: `2025-${String(index + 1).padStart(2, '0')}-01`,
      count,
    }));

  it('calls a steady climb growing', () => {
    expect(classifyTrend(series([100, 105, 110, 130, 140, 150])).trend).toBe('growing');
  });

  it('calls a flat series stable', () => {
    expect(classifyTrend(series([100, 101, 99, 100, 102, 98])).trend).toBe('stable');
  });

  it('calls a steady fall declining', () => {
    expect(classifyTrend(series([150, 140, 130, 110, 105, 100])).trend).toBe('declining');
  });

  it('calls a swinging series seasonal rather than reading its endpoints as a trend', () => {
    expect(classifyTrend(series([100, 400, 90, 380, 95, 420, 110, 390])).trend).toBe('seasonal');
  });

  it('refuses to claim a trend from too few points', () => {
    expect(classifyTrend(series([100, 200, 300])).trend).toBe('insufficient_data');
  });
});

const snapshot = (overrides: Partial<PageSnapshotSummary>): PageSnapshotSummary => ({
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
  overrides: Partial<PageSnapshotSummary>,
  extra: Partial<PageRecord> = {},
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
  page_type: 'landing',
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
  ...extra,
});

const landingPage = page('https://demo.example/ru/ai-fotosessiya', {
  title: 'ИИ фотосессия онлайн',
  h1: 'ИИ фотосессия',
  h1s: ['ИИ фотосессия'],
});

const unrelatedPage = page('https://demo.example/ru/privacy', {
  title: 'Политика конфиденциальности',
  h1: 'Политика конфиденциальности',
  h1s: ['Политика конфиденциальности'],
});

describe('mapClusterToLanding', () => {
  const base = {
    clusterId: 'c1',
    clusterTokens: ['ии', 'фотосессия'],
    intent: 'tool_action' as const,
    rankingUrls: [] as string[],
  };

  it('picks the page that is about the cluster', () => {
    const mapping = mapClusterToLanding({
      ...base,
      pages: [landingPage, unrelatedPage],
    });
    expect(mapping.status).toBe('primary');
    expect(mapping.primary_url).toBe('https://demo.example/ru/ai-fotosessiya');
    expect(mapping.signals.map((signal) => signal.code)).toContain('title');
  });

  it('reports no landing when nothing matches', () => {
    const mapping = mapClusterToLanding({ ...base, pages: [unrelatedPage] });
    expect(mapping.status).toBe('none');
    expect(mapping.primary_url).toBeNull();
  });

  it('treats two equally good candidates as ambiguous rather than flipping a coin', () => {
    const twin = page('https://demo.example/ru/ai-photoshoot', {
      title: 'ИИ фотосессия онлайн',
      h1: 'ИИ фотосессия',
      h1s: ['ИИ фотосессия'],
    });
    const mapping = mapClusterToLanding({ ...base, pages: [landingPage, twin] });
    expect(mapping.status).toBe('ambiguous');
    expect(mapping.runner_up_url).not.toBeNull();
  });

  it('lets the URL the engine actually ranks win over textual similarity', () => {
    const mapping = mapClusterToLanding({
      ...base,
      pages: [landingPage, unrelatedPage],
      rankingUrls: ['https://demo.example/ru/privacy'],
    });
    expect(mapping.primary_url).toBe('https://demo.example/ru/privacy');
    expect(mapping.source).toBe('serp');
    expect(mapping.confidence).toBe(1);
  });

  it('records why a mapped page cannot rank', () => {
    const blocked = page(
      'https://demo.example/ru/ai-fotosessiya',
      { title: 'ИИ фотосессия онлайн', h1: 'ИИ фотосессия', h1s: ['ИИ фотосессия'] },
      { indexable: { value: false, blocked_by: ['meta'], reason_code: 'META_NOINDEX' } },
    );
    const mapping = mapClusterToLanding({ ...base, pages: [blocked] });
    expect(mapping.indexability_block).toBe('meta_noindex');
  });
});

describe('detectCannibalization', () => {
  const base = {
    clusterId: 'c1',
    clusterTokens: ['ии', 'фотосессия'],
    rankingUrls: [] as string[],
  };

  it('flags two indexable pages that score the same for one cluster', () => {
    const twin = page('https://demo.example/ru/ai-photoshoot', {
      title: 'ИИ фотосессия онлайн',
      h1: 'ИИ фотосессия',
      h1s: ['ИИ фотосессия'],
    });
    const pages = [landingPage, twin];
    const risk = detectCannibalization({
      ...base,
      pages,
      scores: scoreAllPages({
        clusterId: 'c1',
        clusterTokens: base.clusterTokens,
        intent: 'tool_action',
        pages,
        rankingUrls: [],
      }),
    });

    expect(risk).not.toBeNull();
    expect(risk?.urls).toHaveLength(2);
    expect(risk?.reason_codes).toContain('close_mapping_scores');
    // R4. Two candidates read off the crawl is a risk and nothing more: the site was never
    // seen ranking either page for this cluster, so the stronger word is not earned.
    expect(risk?.kind).toBe('landing_overlap_risk');
    expect(risk?.ranking_urls).toEqual([]);
  });

  it('flags several of the site URLs ranking for one query', () => {
    const risk = detectCannibalization({
      ...base,
      pages: [landingPage, unrelatedPage],
      scores: [],
      rankingUrls: ['https://demo.example/ru/ai-fotosessiya', 'https://demo.example/ru/ai-photoshoot'],
    });
    expect(risk?.reason_codes).toContain('multiple_ranking_urls');
    expect(risk?.kind).toBe('observed_cannibalization');
    expect(risk?.ranking_urls).toHaveLength(2);
  });

  it('does not call two equally weak pages a conflict', () => {
    // Observed on the live lumee.example run: /blog and /ru/ai-avatar scored identically near the
    // floor for "очки фото" and were reported as cannibalization. Two pages that are equally
    // *irrelevant* are not competing — the site has no page for that query at all.
    const weakA = page('https://demo.example/blog', {
      title: 'Блог',
      h1: 'Блог',
      h1s: ['Блог'],
    });
    const weakB = page('https://demo.example/ru/ai-avatar', {
      title: 'AI аватар',
      h1: 'AI аватар',
      h1s: ['AI аватар'],
    });
    const pages = [weakA, weakB];

    const risk = detectCannibalization({
      ...base,
      pages,
      scores: scoreAllPages({
        clusterId: 'c1',
        clusterTokens: base.clusterTokens,
        intent: 'tool_action',
        pages,
        rankingUrls: [],
      }),
    });

    expect(risk).toBeNull();
  });

  it('stays silent when there is only one candidate', () => {
    const pages = [landingPage, unrelatedPage];
    expect(
      detectCannibalization({
        ...base,
        pages,
        scores: scoreAllPages({
          clusterId: 'c1',
          clusterTokens: base.clusterTokens,
          intent: 'tool_action',
          pages,
          rankingUrls: [],
        }),
      }),
    ).toBeNull();
  });
});

const mapping = (overrides: Partial<LandingMapping> = {}): LandingMapping => ({
  cluster_id: 'c1',
  status: 'primary',
  primary_url: 'https://demo.example/ru/ai-fotosessiya',
  secondary_urls: [],
  score: 0.7,
  runner_up_url: null,
  runner_up_score: null,
  confidence: 0.8,
  source: 'rule',
  signals: [],
  indexability_block: null,
  subject_conflict: false,
  conflict_terms: [],
  ...overrides,
});

describe('classifyCoverage', () => {
  const base = {
    bestRank: null,
    notFoundWithinTop: 50,
    cannibalization: null,
    serpChecked: true,
  };

  it('calls a strong topical match covered', () => {
    expect(classifyCoverage({ ...base, landing: mapping() }).status).toBe('covered_strong');
  });

  it('separates "a page exists" from "the page covers the intent"', () => {
    const result = classifyCoverage({ ...base, landing: mapping({ score: 0.3 }) });
    expect(result.status).toBe('covered_weak');
    expect(result.reasons).toContain('partial_topical_match');
  });

  it('calls a noindex landing wrong rather than covered', () => {
    expect(
      classifyCoverage({
        ...base,
        landing: mapping({ indexability_block: 'meta_noindex' }),
      }).status,
    ).toBe('wrong_landing');
  });

  it('reports a missing landing as such', () => {
    expect(classifyCoverage({ ...base, landing: null }).status).toBe('no_dedicated_landing');
  });

  it('does not call an ambiguous mapping between two weak pages a conflict', () => {
    // Observed live: 38 clusters were reported as cannibalization risk while the detector
    // found 13. A near-tie near the floor means "no page for this", not "two pages fighting".
    const result = classifyCoverage({
      ...base,
      landing: mapping({ status: 'ambiguous', score: 0.24 }),
    });
    expect(result.status).toBe('no_dedicated_landing');
  });

  it('still calls an ambiguous mapping between two strong pages a conflict', () => {
    const result = classifyCoverage({
      ...base,
      landing: mapping({ status: 'ambiguous', score: 0.55 }),
    });
    expect(result.status).toBe('cannibalization_risk');
  });

  it('reports a cannibalization risk ahead of everything else', () => {
    expect(
      classifyCoverage({
        ...base,
        landing: mapping(),
        cannibalization: {
          cluster_id: 'c1',
          kind: 'landing_overlap_risk',
          urls: ['a', 'b'],
          reason_codes: ['close_mapping_scores'],
          score_gap: 0.01,
          ranking_urls: [],
        },
      }).status,
    ).toBe('cannibalization_risk');
  });

  it('says visibility was not checked instead of implying the site does not rank', () => {
    const result = classifyCoverage({ ...base, landing: mapping(), serpChecked: false });
    expect(result.reasons).toContain('visibility_not_checked');
  });
});

describe('scoreSearchCoverage', () => {
  it('is higher when demand is covered', () => {
    const good = scoreSearchCoverage({
      clusters: [
        {
          coverage: 'covered_strong',
          demandLevel: 'high',
          bestRank: 3,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
        {
          coverage: 'covered_strong',
          demandLevel: 'medium',
          bestRank: 5,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
      ],
    });
    const bad = scoreSearchCoverage({
      clusters: [
        {
          coverage: 'no_dedicated_landing',
          demandLevel: 'high',
          bestRank: null,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
        {
          coverage: 'no_dedicated_landing',
          demandLevel: 'medium',
          bestRank: null,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
      ],
    });

    expect(good.value).toBeGreaterThan(bad.value ?? 0);
    expect(good.value).toBeLessThanOrEqual(100);
    expect(bad.value).toBe(0);
  });

  it('weights a high-demand cluster more heavily than a low-demand one', () => {
    const highUncovered = scoreSearchCoverage({
      clusters: [
        {
          coverage: 'no_dedicated_landing',
          demandLevel: 'very_high',
          bestRank: null,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
        {
          coverage: 'covered_strong',
          demandLevel: 'low',
          bestRank: 1,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
      ],
    });
    const lowUncovered = scoreSearchCoverage({
      clusters: [
        {
          coverage: 'covered_strong',
          demandLevel: 'very_high',
          bestRank: 1,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
        {
          coverage: 'no_dedicated_landing',
          demandLevel: 'low',
          bestRank: null,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
      ],
    });
    expect(lowUncovered.value).toBeGreaterThan(highUncovered.value ?? 0);
  });

  it('carries its version and how many clusters it saw', () => {
    const score = scoreSearchCoverage({
      clusters: [
        {
          coverage: 'covered_weak',
          demandLevel: 'medium',
          bestRank: 15,
          serpChecked: true,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
      ],
    });
    expect(score.version).toBe('search_coverage@3');
    expect(score.clusters_scored).toBe(1);
  });

  it('has no value over no clusters rather than a zero that reads as a verdict', () => {
    expect(scoreSearchCoverage({ clusters: [] }).value).toBeNull();
  });

  it('has no value when the evidence behind it was insufficient', () => {
    const score = scoreSearchCoverage({
      clusters: [
        {
          coverage: 'covered_strong',
          demandLevel: 'high',
          bestRank: null,
          serpChecked: false,
          relevanceStatus: 'confirmed',
          exclusionReason: null,
        },
      ],
      sufficiency: {
        version: 'coverage_sufficiency@1',
        state: 'insufficient_evidence',
        reasons: ['serp_not_measured'],
        clusters_scored: 1,
        serp_checked_clusters: 0,
        serp_eligible_clusters: 1,
        landing_candidates_known: null,
        landing_candidates_crawled: null,
        mapping_uncertain_share: 0,
      },
    });
    expect(score.value).toBeNull();
    expect(score.sufficiency?.state).toBe('insufficient_evidence');
  });
});

describe('opportunity model', () => {
  const opportunity = (overrides: Partial<Parameters<typeof buildOpportunity>[0]> = {}) =>
    buildOpportunity({
      id: 'op_001',
      clusterId: 'c1',
      clusterLabel: 'ИИ фотосессия',
      primaryKeyword: 'ии фотосессия',
      primaryFrequency: 46770,
      demand: 'very_high',
      visibility: 'not_found',
      landing: 'missing',
      technical: 'ready',
      landingUrl: null,
      bestRank: null,
      notFoundWithinTop: 50,
      relevanceConfidence: 0.9,
      conclusionProven: true,
      ...overrides,
    });

  it('recommends a new page for high demand with no landing', () => {
    const result = opportunity();
    expect(result.type).toBe('create_landing');
    expect(result.level).toBe('very_high');
  });

  it('recommends pushing a page that is already close to the first screen', () => {
    const result = opportunity({
      visibility: 'top_20',
      landing: 'strong',
      bestRank: 14,
      notFoundWithinTop: null,
      landingUrl: 'https://demo.example/ru/ai-fotosessiya',
    });
    expect(result.type).toBe('push_near_top');
  });

  it('recommends fixing indexability before anything else', () => {
    expect(opportunity({ landing: 'strong', technical: 'blocked' }).type).toBe('fix_indexability');
  });

  it('recommends resolving cannibalization when pages conflict', () => {
    expect(opportunity({ landing: 'conflicting' }).type).toBe('resolve_cannibalization');
  });

  it('ranks a page already in the Top-3 as little opportunity, and only asks to monitor it', () => {
    const result = opportunity({
      visibility: 'top_3',
      landing: 'strong',
      bestRank: 2,
      notFoundWithinTop: null,
    });
    // High demand must not make a page that already ranks third look like a growth point:
    // there is almost nothing left to win there.
    expect(result.type).toBe('monitor');
    expect(result.level).toBe('low');
    expect(result.score).toBeLessThan(opportunity().score);
  });

  it('scales the gap by demand instead of adding demand to it', () => {
    const gapOnly = { visibility: 'not_found' as const, landing: 'missing' as const };
    const high = opportunity({ ...gapOnly, demand: 'very_high' });
    const low = opportunity({ ...gapOnly, demand: 'low' });

    expect(high.score).toBeGreaterThan(low.score);
    expect(low.level).toBe('low');
    expect(high.level).toBe('very_high');
  });

  it('explains the score as named points rather than a bare number', () => {
    const result = opportunity();
    expect(result.breakdown.map((entry) => entry.code)).toEqual([
      'visibility_gap',
      'landing',
      'technical',
      'demand_scaling',
    ]);
    expect(result.breakdown.reduce((sum, entry) => sum + entry.points, 0)).toBe(result.score);
    expect(result.version).toBe('opportunity@4');
  });

  it('is deterministic', () => {
    expect(opportunity()).toEqual(opportunity());
  });

  it('does not inflate a cluster just because several URLs are involved', () => {
    // Conflicting landings score below a missing one: the work is disambiguation, not
    // creation, and the demand is already partly served.
    expect(opportunity({ landing: 'conflicting' }).score).toBeLessThan(
      opportunity({ landing: 'missing' }).score,
    );
  });

  it('derives visibility bands from the observed rank', () => {
    expect(visibilityFor(2, null)).toBe('top_3');
    expect(visibilityFor(9, null)).toBe('top_10');
    expect(visibilityFor(14, null)).toBe('top_20');
    expect(visibilityFor(44, null)).toBe('top_50');
    expect(visibilityFor(null, 50)).toBe('not_found');
  });

  it('derives the landing state from the mapping and the coverage together', () => {
    expect(landingStateFor(null, 'no_dedicated_landing')).toBe('missing');
    // Coverage is the reconciled verdict: an ambiguous mapping that coverage already called
    // "no page" must not come back as a conflict to resolve.
    expect(landingStateFor(mapping({ status: 'ambiguous' }), 'no_dedicated_landing')).toBe(
      'missing',
    );
    expect(landingStateFor(mapping(), 'covered_strong')).toBe('strong');
    expect(landingStateFor(mapping(), 'covered_weak')).toBe('weak');
    // A pair of internal candidates is an overlap risk; only a cluster where two of the
    // site's URLs were observed ranking is called cannibalization (polish § 4).
    expect(landingStateFor(mapping({ status: 'ambiguous' }), 'cannibalization_risk')).toBe(
      'overlapping',
    );
    expect(landingStateFor(mapping({ status: 'ambiguous' }), 'observed_cannibalization')).toBe(
      'conflicting',
    );
  });

  it('calls a blocked page blocked and a page with serious findings not ready', () => {
    expect(technicalReadinessFor(mapping({ indexability_block: 'meta_noindex' }), [])).toBe(
      'blocked',
    );
    expect(technicalReadinessFor(mapping(), [{ severity: 'high' }])).toBe('issues');
    expect(technicalReadinessFor(mapping(), [{ severity: 'low' }])).toBe('ready');
  });

  it('maps low demand with no landing to topic expansion rather than a new page', () => {
    expect(
      opportunityTypeFor({
        visibility: 'not_found',
        landing: 'missing',
        technical: 'ready',
        demand: 'low',
      }),
    ).toBe('expand_topic');
  });
});
