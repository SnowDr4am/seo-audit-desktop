import { describe, expect, it } from 'vitest';
import {
  buildSiteVocabulary,
  classifyCoverage,
  classifyRelevance,
  confirmClusterRelevance,
  buildOpportunity,
  detectCannibalization,
  landingStateFor,
  mapClusterToLanding,
  normalizeQuery,
  scoreAllPages,
  scoreSearchCoverage,
  visibilityFor,
  contentTokens,
  type ClusterRelevanceInput,
  type SiteVocabulary,
} from '../src/search/index.js';
import type { PageRecord, SiteTopic } from '@scanner/report-schema';

/**
 * The calibration pass, as classes of problem rather than as the site that exposed them.
 * Every case below is written from a made-up two-product catalogue — a service that turns a
 * photo into a picture and a service that turns a photo into a clip — because a rule that
 * only works on the site it was written against is not a rule (polish § 16).
 *
 * The head term here is "фото": it appears on almost every page, exactly as the generic term
 * of any single-subject catalogue does. The distinguishing terms are "видео", "аватар" and
 * "реставрация", each on one or two pages.
 */

const topic = (label: string, terms: string[]): SiteTopic => ({
  id: label,
  label,
  normalized: normalizeQuery(label),
  sources: ['homepage_title'],
  source_pages: [],
  source_templates: [],
  terms,
  support: 1,
  confidence: 1,
});

const page = (
  path: string,
  title: string,
  h1: string,
  options: { type?: string; indexable?: boolean; description?: string } = {},
): PageRecord =>
  ({
    normalized_url: `https://studio.example${path}`,
    final_url: `https://studio.example${path}`,
    url: `https://studio.example${path}`,
    http_status: 200,
    error_code: null,
    selection_reason: null,
    depth: 1,
    page_type: options.type ?? 'landing',
    page_type_confidence: 1,
    page_type_reasons: [],
    template_id: null,
    screenshot_ref: null,
    inlink_count: 2,
    outlink_count: 2,
    discovered_from: null,
    indexable: {
      value: options.indexable ?? true,
      blocked_by: options.indexable === false ? ['meta'] : [],
      reason_code: options.indexable === false ? 'meta_noindex' : null,
    },
    canonical: { raw: null, resolved: null, state: 'self', target_status: null },
    render: {
      state: 'not_selected',
      reason_code: null,
      diff_codes: [],
      error_code: null,
      selection_reason: null,
      duration_ms: null,
    },
    rendered: null,
    raw: {
      title,
      h1,
      h1s: [h1],
      meta_description: options.description ?? null,
      headings: [],
      structured_data: { block_count: 0, types: [], malformed_count: 0, malformed_samples: [] },
    },
  }) as unknown as PageRecord;

const PAGES: PageRecord[] = [
  page('/', 'Фотостудия онлайн', 'Фотостудия онлайн'),
  page('/foto-po-foto', 'Фото по фото нейросетью', 'Фото по фото нейросетью', {
    description: 'Загрузите снимок и получите фото.',
  }),
  page('/video-iz-foto', 'Видео из фото нейросетью', 'Видео из фото нейросетью'),
  page('/ai-avatar', 'Аватар по фото', 'Аватар по фото'),
  page('/restavraciya-foto', 'Реставрация фото', 'Реставрация фото'),
  page('/blog', 'Блог о фото', 'Блог о фото', { type: 'blog_listing' }),
];

const DOCUMENTS = PAGES.map((entry) => {
  const raw = entry.raw;
  return raw === null ? '' : `${raw.title ?? ''} ${raw.h1 ?? ''}`;
});

const TOPICS = [
  topic('фото по фото', ['фото']),
  topic('видео из фото', ['видео', 'фото']),
  topic('реставрация фото', ['реставрация', 'фото']),
];

const vocabulary: SiteVocabulary = buildSiteVocabulary(TOPICS, DOCUMENTS);

const landingFor = (query: string, options: { rankingUrls?: string[] } = {}) =>
  mapClusterToLanding({
    clusterId: 'c1',
    clusterTokens: contentTokens(normalizeQuery(query)),
    intent: 'tool_action',
    pages: PAGES,
    rankingUrls: options.rankingUrls ?? [],
  });

const confirm = (
  query: string,
  overrides: Partial<ClusterRelevanceInput> = {},
): ReturnType<typeof confirmClusterRelevance> => {
  const normalized = normalizeQuery(query);
  const landing = landingFor(query);
  return confirmClusterRelevance({
    headNormalized: normalized,
    headRelevance: classifyRelevance(normalized, vocabulary, 'ru').verdict,
    headAssociation: true,
    seedSource: null,
    intent: 'unknown',
    vocabulary,
    topics: TOPICS,
    memberRelevanceShare: 1,
    landing: {
      status: landing.status,
      score: landing.score,
      confidence: landing.confidence,
      hasSubjectConflict: landing.subject_conflict,
    },
    serpSitePresent: false,
    serpNeighbourOverlap: null,
    ...overrides,
  });
};

describe('site vocabulary', () => {
  it('calls the term the site repeats everywhere a head term, whatever that term is', () => {
    expect(vocabulary.headTokens.has('фото')).toBe(true);
    expect(vocabulary.headTokens.has('видео')).toBe(false);
  });
});

describe('query relevance: high volume must not buy relevance', () => {
  it('leaves a one-word query that shares only the head term unconfirmed', () => {
    // The class: "<head term> это", "красивые <head term>" — grammatically the site's word,
    // topically anything at all. Volume is not an input here and never becomes one.
    const verdict = classifyRelevance(normalizeQuery('фотография это'), vocabulary, 'ru');
    expect(verdict.verdict).toBe('ambiguous');
    expect(verdict.reasons).toContain('generic_term_only');
    expect(verdict.distinctiveMatches).toEqual([]);
  });

  it('folds a derivation of the head term onto the head term, not onto a rare page word', () => {
    const verdict = classifyRelevance(normalizeQuery('красивые фотографии'), vocabulary, 'ru');
    expect(verdict.headMatches).toContain('фотографии');
    expect(verdict.distinctiveMatches).toEqual([]);
  });

  it('accepts a low-volume query that names a distinctive term of the site', () => {
    const verdict = classifyRelevance(normalizeQuery('реставрация фото'), vocabulary, 'ru');
    expect(verdict.verdict).toBe('relevant');
    expect(verdict.distinctiveMatches).toContain('реставрация');
  });

  it('accepts a query built from two of the site’s own words even when both are generic', () => {
    const verdict = classifyRelevance(normalizeQuery('видео из фото'), vocabulary, 'ru');
    expect(verdict.verdict).toBe('relevant');
  });

  it('does not let a function modifier stand in for a subject', () => {
    // "для" is on half the site and identifies nothing; a query sharing only it is ambiguous.
    const verdict = classifyRelevance(normalizeQuery('красивые позы для фото'), vocabulary, 'ru');
    expect(verdict.verdict).not.toBe('relevant');
  });
});

/**
 * The negative list encodes an assumption — that the audited site is not a job board, a lender
 * or a download portal. On the sites where the assumption is false it used to delete every
 * query they exist to answer, before any other rule got to look (query_relevance@3).
 */
describe('negative vocabulary belongs to the site, not to the list', () => {
  const jobBoard = buildSiteVocabulary(
    [topic('вакансии в москве', ['вакансии', 'москве']), topic('поиск работы', ['работы'])],
    [
      'Вакансии в Москве Вакансии в Москве',
      'Поиск работы Поиск работы',
      'Резюме соискателя Резюме соискателя',
      'Вакансии для студентов Вакансии для студентов',
    ],
  );

  it('keeps a query whose vetoed word is the site’s own subject', () => {
    const verdict = classifyRelevance(normalizeQuery('вакансии в москве'), jobBoard, 'ru');
    expect(verdict.verdict).toBe('relevant');
    expect(verdict.reasons).not.toContain('negative_pattern');
  });

  it('still vetoes the same word on a site that never claims it', () => {
    const verdict = classifyRelevance(normalizeQuery('вакансии фотографа'), vocabulary, 'ru');
    expect(verdict.verdict).toBe('irrelevant');
    expect(verdict.reasons).toContain('negative_pattern');
  });

  it('does not unlock the whole list for one word the site happens to be about', () => {
    // A job board is about vacancies. It is not thereby about casinos.
    const verdict = classifyRelevance(normalizeQuery('казино вакансии'), jobBoard, 'ru');
    expect(verdict.verdict).toBe('irrelevant');
    expect(verdict.reasons).toContain('negative_pattern');
  });
});

describe('cluster confirmation', () => {
  it('rejects an ambiguous generic query with no product signal and no stated intent', () => {
    const verdict = confirm('фотография это');
    expect(verdict.status).not.toBe('confirmed');
    expect(verdict.recommendation_eligible).toBe(false);
    expect(verdict.blockers).toContain('unknown_intent_without_product_signal');
  });

  it('confirms a query that names a distinctive term and reproduces a stated topic', () => {
    const verdict = confirm('реставрация фото', { intent: 'tool_action' });
    expect(verdict.status).toBe('confirmed');
    expect(verdict.recommendation_eligible).toBe(true);
    expect(verdict.signals.map((signal) => signal.code)).toContain('distinctive_term_match');
  });

  it('does not confirm a head query that explicitly negates the product property', () => {
    const neuralTopic = topic('оживить фото нейросетью', ['оживить', 'фото', 'нейросетью']);
    const neuralVocabulary = buildSiteVocabulary([neuralTopic]);
    const query = normalizeQuery('оживить фото бесплатно без нейросети');
    const verdict = confirmClusterRelevance({
      headNormalized: query,
      headRelevance: classifyRelevance(query, neuralVocabulary, 'ru').verdict,
      headRelevanceSource: 'ai',
      headAssociation: false,
      seedSource: 'homepage',
      intent: 'tool_action',
      vocabulary: neuralVocabulary,
      topics: [neuralTopic],
      memberRelevanceShare: 1,
      landing: { status: 'primary', score: 1, confidence: 1, hasSubjectConflict: false },
      serpSitePresent: true,
      serpNeighbourOverlap: 1,
    });

    expect(verdict.status).toBe('ambiguous');
    expect(verdict.recommendation_eligible).toBe(false);
    expect(verdict.blockers).toContain('negates_site_property');
  });

  it('is unmoved by demand: frequency is not an input at all', () => {
    // Two calls with identical inputs must agree; there is no argument to pass a frequency to,
    // which is the guarantee. A regression that added one would break this file's signature.
    const first = confirm('фотография это');
    const second = confirm('фотография это');
    expect(second).toEqual(first);
  });

  it('holds an unknown intent to a higher bar than a stated one', () => {
    // Same product evidence on both sides — one distinctive term and nothing else. A stated
    // intent clears the bar; an unstated one does not, which is the asymmetry polish § 2 asks
    // for and the reason "фотография это" never became a recommendation.
    const evidence = { landing: null, memberRelevanceShare: 1 } as const;
    const unknown = confirm('аватар цена', evidence);
    const stated = confirm('аватар цена', { ...evidence, intent: 'transactional' });
    expect(stated.confidence).toBeGreaterThan(unknown.confidence);
    expect(unknown.status).toBe('ambiguous');
    expect(stated.status).toBe('confirmed');
  });

  it('keeps a rejected cluster in the data with the reason it was rejected', () => {
    const verdict = confirm('фотография это');
    expect(verdict.blockers.length).toBeGreaterThan(0);
    expect(verdict.version).toBe('cluster_relevance@5');
  });
});

describe('landing mapping: subject compatibility', () => {
  it('answers a video query with the video page, not with the photo page', () => {
    const landing = landingFor('нейросеть для видео');
    expect(landing.primary_url ?? landing.secondary_urls[0]).toContain('/video-iz-foto');
  });

  it('does not answer a photo query with the video page', () => {
    const landing = landingFor('фото по фото нейросетью');
    expect(landing.primary_url ?? landing.secondary_urls[0]).not.toContain('/video-iz-foto');
  });

  it('drops a page that contradicts the query instead of ranking it as a near-miss', () => {
    // The query asks for restoration; the video page never says "реставрация" and leads with
    // a subject the query never mentions. That is a different question, not a worse answer,
    // so it must not appear among the cluster's candidates at all.
    const candidates = scoreAllPages({
      clusterId: 'c1',
      clusterTokens: contentTokens(normalizeQuery('реставрация фото')),
      intent: 'tool_action',
      pages: PAGES,
      rankingUrls: [],
    }).map((entry) => entry.url);

    expect(candidates).toContain('https://studio.example/restavraciya-foto');
    expect(candidates).not.toContain('https://studio.example/video-iz-foto');
  });

  it('says ambiguous rather than picking one of several equally weak candidates', () => {
    const landing = landingFor('фото онлайн');
    expect(landing.status).not.toBe('primary');
  });

  it('lets a URL the engine actually ranks override the wording check', () => {
    const landing = landingFor('нейросеть для видео', {
      rankingUrls: ['https://studio.example/ai-avatar'],
    });
    expect(landing.source).toBe('serp');
    expect(landing.primary_url).toBe('https://studio.example/ai-avatar');
  });
});

describe('landing overlap versus observed cannibalization', () => {
  // Two internal pages that answer the cluster equally well. Passed in directly so the test
  // is about how the finding is *named*, not about how close two particular titles happen to
  // score on this fixture.
  const scores = [
    { url: 'https://studio.example/foto-po-foto', score: 0.62 },
    { url: 'https://studio.example/ai-avatar', score: 0.6 },
  ];

  it('calls two internal candidates an overlap risk, not cannibalization', () => {
    const risk = detectCannibalization({
      clusterId: 'c1',
      clusterTokens: contentTokens(normalizeQuery('фото онлайн')),
      scores,
      pages: PAGES,
      rankingUrls: [],
    });
    expect(risk?.kind).toBe('landing_overlap_risk');
    expect(risk?.ranking_urls).toEqual([]);
    expect(
      classifyCoverage({
        landing: null,
        bestRank: null,
        notFoundWithinTop: 50,
        cannibalization: risk,
        serpChecked: true,
      }).status,
    ).toBe('cannibalization_risk');
  });

  it('calls it cannibalization only when two URLs of the site were actually seen ranking', () => {
    const risk = detectCannibalization({
      clusterId: 'c1',
      clusterTokens: contentTokens(normalizeQuery('фото онлайн')),
      scores,
      pages: PAGES,
      rankingUrls: ['https://studio.example/foto-po-foto', 'https://studio.example/ai-avatar'],
    });
    expect(risk?.kind).toBe('observed_cannibalization');
    expect(risk?.reason_codes).toContain('multiple_ranking_urls');
    expect(
      classifyCoverage({
        landing: null,
        bestRank: 12,
        notFoundWithinTop: null,
        cannibalization: risk,
        serpChecked: true,
      }).status,
    ).toBe('observed_cannibalization');
  });

  it('recommends separating intents for a risk and resolving pages only for the observed case', () => {
    expect(landingStateFor(null, 'cannibalization_risk')).toBe('overlapping');
    expect(landingStateFor(null, 'observed_cannibalization')).toBe('conflicting');
  });
});

describe('opportunity eligibility gate', () => {
  const base = {
    id: 'op_001',
    clusterId: 'c1',
    clusterLabel: 'Реставрация фото',
    primaryKeyword: 'реставрация фото',
    primaryFrequency: 900_000,
    demand: 'very_high' as const,
    visibility: 'not_found' as const,
    landing: 'missing' as const,
    technical: 'ready' as const,
    landingUrl: null,
    bestRank: null,
    notFoundWithinTop: 50,
  };

  it('caps the level of a barely-confirmed cluster however large the demand', () => {
    const confident = buildOpportunity({
      ...base,
      relevanceConfidence: 0.95,
      conclusionProven: true,
    });
    const shaky = buildOpportunity({ ...base, relevanceConfidence: 0.5, conclusionProven: true });
    expect(confident.level).toBe('very_high');
    expect(shaky.level).toBe('medium');
    // The raw score is the same; only the level the report is allowed to state changed.
    expect(shaky.score).toBe(confident.score);
    expect(shaky.level_caps).toContain('relevance_confidence');
  });

  it('holds back a conclusion that rests on something the audit never measured', () => {
    const unproven = buildOpportunity({
      ...base,
      relevanceConfidence: 0.95,
      conclusionProven: false,
    });
    expect(unproven.level).toBe('high');
    expect(unproven.level_caps).toContain('conclusion_not_measured');
  });

  it('says the visibility gap is unknown rather than "not found" when no SERP was checked', () => {
    expect(visibilityFor(null, null, false)).toBe('not_checked');
    expect(visibilityFor(null, 50, true)).toBe('not_found');
    const unchecked = buildOpportunity({
      ...base,
      visibility: 'not_checked',
      notFoundWithinTop: null,
      relevanceConfidence: 0.95,
      conclusionProven: true,
    });
    const found = unchecked.components.find((entry) => entry.code === 'visibility_gap');
    expect(found?.known).toBe(false);
    expect(unchecked.score).toBeLessThan(
      buildOpportunity({ ...base, relevanceConfidence: 0.95, conclusionProven: true }).score,
    );
  });

  it('exposes every component behind the priority, measured or not', () => {
    const opportunity = buildOpportunity({
      ...base,
      relevanceConfidence: 0.8,
      conclusionProven: true,
    });
    expect(opportunity.components.map((entry) => entry.code)).toEqual([
      'relevance_confidence',
      'demand',
      'visibility_gap',
      'landing_coverage',
      'technical_readiness',
      'effort',
      'final_priority',
    ]);
    expect(opportunity.version).toBe('opportunity@4');
  });
});

describe('search coverage denominator', () => {
  const cluster = (
    relevanceStatus: 'confirmed' | 'ambiguous' | 'rejected',
    coverage: 'covered_strong' | 'no_dedicated_landing',
  ) => ({
    coverage,
    demandLevel: 'very_high' as const,
    bestRank: coverage === 'covered_strong' ? 2 : null,
    serpChecked: true,
    relevanceStatus,
    exclusionReason: relevanceStatus === 'confirmed' ? null : 'no_product_signal',
  });

  it('scores confirmed clusters only, and records what it left out', () => {
    const score = scoreSearchCoverage({
      clusters: [
        cluster('confirmed', 'covered_strong'),
        cluster('ambiguous', 'no_dedicated_landing'),
        cluster('rejected', 'no_dedicated_landing'),
      ],
    });
    expect(score.value).toBe(100);
    expect(score.clusters_scored).toBe(1);
    expect(score.clusters_total).toBe(3);
    expect(score.clusters_excluded).toBe(2);
    expect(score.exclusions[0]?.code).toBe('no_product_signal');
  });

  it('does not let unconfirmed semantics lower the score', () => {
    const withoutNoise = scoreSearchCoverage({
      clusters: [cluster('confirmed', 'covered_strong')],
    });
    const withNoise = scoreSearchCoverage({
      clusters: [
        cluster('confirmed', 'covered_strong'),
        cluster('ambiguous', 'no_dedicated_landing'),
        cluster('rejected', 'no_dedicated_landing'),
      ],
    });
    expect(withNoise.value).toBe(withoutNoise.value);
  });

  it('is versioned, because its meaning changed rather than its numbers', () => {
    expect(scoreSearchCoverage({ clusters: [] }).version).toBe('search_coverage@3');
  });
});
