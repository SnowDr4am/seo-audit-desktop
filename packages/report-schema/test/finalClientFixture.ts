import type {
  AuditResult,
  ContentPageAnalysis,
  Finding,
  KeywordCluster,
  PagePlanTitle,
  SearchOpportunity,
  SerpIntentRelation,
} from '../src/index.js';
import { findingDefinition, parseAuditResult } from '../src/index.js';
import { cp3AuditResult, searchIntelligenceFixture } from './cp3Fixture.js';

const HOST = 'https://demo.example';
export const PAGE_A = `${HOST}/ru/nejroset-dlya-foto`;
export const PAGE_B = `${HOST}/ru/obrabotka-foto-nejrosetyu`;

const base = (): AuditResult => JSON.parse(JSON.stringify(cp3AuditResult())) as AuditResult;

/** A confirmed cluster with everything the metadata and landing gates look at. */
export const clusterWith = (
  overrides: Partial<KeywordCluster> & { cluster_id: string },
): KeywordCluster => {
  const template = searchIntelligenceFixture().clusters[0]!;
  return {
    ...template,
    label: overrides.cluster_id,
    primary_keyword: overrides.cluster_id,
    keywords: [overrides.cluster_id],
    representative_queries: [overrides.cluster_id],
    serp_queries: [overrides.cluster_id],
    opportunity_id: null,
    ...overrides,
    demand: { ...template.demand, ...(overrides.demand ?? {}) },
    relevance: { ...template.relevance, ...(overrides.relevance ?? {}) },
  };
};

export const landingOf = (url: string | null, confidence = 0.8): KeywordCluster['landing'] =>
  url === null
    ? {
        cluster_id: 'x',
        status: 'no_confident_landing',
        primary_url: null,
        secondary_urls: [],
        score: 0.2,
        runner_up_url: null,
        runner_up_score: null,
        confidence: 0.2,
        source: 'rule',
        signals: [],
        indexability_block: null,
        subject_conflict: false,
        conflict_terms: [],
      }
    : {
        cluster_id: 'x',
        status: 'primary',
        primary_url: url,
        secondary_urls: [],
        score: confidence,
        runner_up_url: null,
        runner_up_score: null,
        confidence,
        source: 'rule',
        signals: [],
        indexability_block: null,
        subject_conflict: false,
        conflict_terms: [],
      };

export const overlapOf = (urls: string[], observed = false): KeywordCluster['cannibalization'] => ({
  cluster_id: 'x',
  kind: observed ? 'observed_cannibalization' : 'landing_overlap_risk',
  urls,
  reason_codes: observed ? ['multiple_ranking_urls'] : ['close_mapping_scores'],
  score_gap: 0.02,
  ranking_urls: observed ? urls : [],
});

export const sharedIntentRelation = (
  a: string,
  b: string,
  options: { confidence?: number; primary?: string | null; landings?: string[] } = {},
): SerpIntentRelation => ({
  cluster_a_id: a,
  cluster_b_id: b,
  status: 'shared_intent',
  confidence: options.confidence ?? 0.85,
  evidence: {
    queries_a: [a],
    queries_b: [b],
    serp_checked_a: true,
    serp_checked_b: true,
    results_a: 50,
    results_b: 50,
    compared_results: 50,
    shared_urls: ['https://top.example/1', 'https://top.example/2', 'https://top.example/3'],
    shared_domains: ['top.example'],
    url_jaccard: 0.6,
    domain_jaccard: 0.6,
    page_type_agreement: 'agree',
    intent_a: 'tool_action',
    intent_b: 'tool_action',
    intent_agreement: 'agree',
    provider: 'yandex',
    collected_at: '2026-09-16T09:00:00.000Z',
    blockers: [],
  },
  recommendation: {
    action: options.primary === undefined ? 'clarify_targeting' : 'merge_landings',
    reason_codes: ['two_landings_same_page_type'],
    landing_urls: options.landings ?? [PAGE_A, PAGE_B],
    primary_cluster_id: options.primary ?? null,
  },
});

export const opportunityOf = (
  overrides: Partial<SearchOpportunity> & { id: string; cluster_id: string },
): SearchOpportunity => {
  const template = searchIntelligenceFixture().opportunities[0]!;
  return {
    ...template,
    cluster_label: overrides.cluster_id,
    primary_keyword: overrides.cluster_id,
    primary_query_frequency: 200_000,
    type: 'consolidate_landing',
    level: 'high',
    landing_url: PAGE_A,
    ...overrides,
  };
};

export const findingOf = (code: string, overrides: Partial<Finding> & { id: string }): Finding => {
  const definition = findingDefinition(code as never);
  return {
    code,
    section: definition.section,
    severity: definition.severity,
    confidence: 'high',
    systemic: false,
    scope: {
      type: 'url',
      affected: { count: 1, total: 10, sample_urls: [PAGE_A] },
    },
    template_breakdown: [],
    facts: [],
    inferences: [],
    recommendation: null,
    evidence_ids: ['ev-1'],
    impact: { axis: definition.axis, estimate: definition.impact, rationale_code: 'impact.x' },
    effort: definition.effort,
    priority: { rank: 0, score: 1, inputs: {} },
    provenance: {
      produced_by: definition.producedBy,
      ruleset_version: 'ruleset@1',
      generated_at: '2026-09-16T09:00:00.000Z',
    },
    ...overrides,
  } as Finding;
};

export const pagePlanOf = (
  url: string,
  title: Partial<PagePlanTitle>,
  h1: Partial<PagePlanTitle> = title,
): ContentPageAnalysis => {
  const entry = (given: Partial<PagePlanTitle>): PagePlanTitle => ({
    action: 'refine',
    value: null,
    source_codes: [],
    current: 'Нейросеть для фото онлайн',
    reason_code: 'evidence_insufficient_for_wording',
    clusters: ['cluster_a'],
    intent: 'tool_action',
    risk_codes: [],
    confidence: 0.9,
    page_role: 'action',
    ...given,
  });
  return {
    url,
    template_id: null,
    page_type: 'landing',
    cluster_id: 'cluster_a',
    cluster_label: 'cluster_a',
    selection_reason: 'mapped_landing',
    measured: {
      title: 'Нейросеть для фото онлайн',
      content_word_count: 240,
      document_word_count: 400,
      body_from_main: true,
      outline: { h1: 'Нейросеть для фото', h1_count: 1, h2_count: 2, h3_count: 0, subheadings: [] },
      paragraphs: 4,
      lists: 0,
      list_items: 0,
      tables: 0,
      figures: 0,
      images: 1,
      forms: 0,
      question_headings: [],
      signals: [],
      cta_anchors: [],
      cta_actions: [],
      entities: [],
    },
    benchmark: null,
    scope: 'page_only',
    plan: {
      version: 'page_plan@4',
      url,
      title: entry(title),
      h1: entry(h1),
      blocks_to_add: [],
      questions_to_answer: [],
      internal_links: [],
      separate_from: [],
      cover_on_this_page: [],
      supporting_content: [],
      finding_codes: [],
    },
  } as unknown as ContentPageAnalysis;
};

export type FinalFixture = {
  clusters?: KeywordCluster[];
  relations?: SerpIntentRelation[];
  opportunities?: SearchOpportunity[];
  pages?: ContentPageAnalysis[];
  findings?: Finding[];
};

/**
 * One audit whose semantic layer, page plans and findings can each be set independently. The
 * final-pass gates all read the same client-action layer, so a fixture that can move one input
 * at a time is what makes them testable one claim at a time.
 */
export const finalAuditResult = (fixture: FinalFixture = {}): AuditResult => {
  const result = base();
  const search = result.search_intelligence.data!;
  const clusters = fixture.clusters ?? [];
  const opportunities = fixture.opportunities ?? [];
  return parseAuditResult({
    ...result,
    search_intelligence: {
      ...result.search_intelligence,
      data: {
        ...search,
        versions: { ...search.versions, serp_intent: 'serp_intent@1' },
        clusters,
        coverage_score: {
          version: 'search_coverage@2',
          value: null,
          contributions: [],
          clusters_scored: 0,
          clusters_total: clusters.length,
          clusters_excluded: 0,
          exclusions: [],
          sufficiency: {
            version: 'coverage_sufficiency@1',
            state: 'insufficient_evidence',
            reasons: ['serp_not_measured'],
            clusters_scored: 0,
            serp_checked_clusters: 0,
            serp_eligible_clusters: clusters.length,
            landing_candidates_known: null,
            landing_candidates_crawled: null,
            mapping_uncertain_share: null,
          },
        },
        keywords: [],
        serp: [],
        landing_mappings: [],
        intent_relations: fixture.relations ?? [],
        opportunities,
        summary: {
          ...search.summary,
          keywords_collected: 0,
          keywords_relevant: 0,
          clusters_high_demand: 0,
          max_primary_frequency: Math.max(
            0,
            ...clusters.map((c) => c.demand.primary_query_frequency),
          ),
          serp_queries_checked: 0,
          shared_intent_pairs: (fixture.relations ?? []).filter(
            (relation) => relation.status === 'shared_intent',
          ).length,
          separate_intent_pairs: (fixture.relations ?? []).filter(
            (relation) => relation.status === 'separate_intent',
          ).length,
          insufficient_intent_pairs: (fixture.relations ?? []).filter(
            (relation) => relation.status === 'insufficient_serp_evidence',
          ).length,
          queries_in_top_10: null,
          queries_not_found: null,
          opportunities_high: opportunities.filter((o) => o.level === 'high').length,
          clusters: clusters.length,
          clusters_confirmed: clusters.filter((c) => c.relevance.status === 'confirmed').length,
          clusters_recommendation_eligible: clusters.filter(
            (c) => c.relevance.recommendation_eligible,
          ).length,
          landing_overlap_risks: clusters.filter(
            (c) => c.cannibalization?.kind === 'landing_overlap_risk',
          ).length,
          observed_cannibalization: clusters.filter(
            (c) => c.cannibalization?.kind === 'observed_cannibalization',
          ).length,
        },
      },
    },
    opportunities,
    content:
      fixture.pages === undefined
        ? {
            status: 'not_analyzed',
            reason_code: 'not_in_profile',
            data: null,
            stage: 'CONTENT',
            completed_at: null,
          }
        : {
            status: 'ok',
            data: {
              version: 'content@1',
              signals_version: 'content_signals@1',
              plan_version: 'page_plan@4',
              pages: fixture.pages,
              benchmark_reason_code: null,
              summary: {
                pages_analyzed: fixture.pages.length,
                pages_benchmarked: 0,
                page_plans: fixture.pages.length,
                findings_total: 0,
              },
            },
            stage: 'CONTENT',
            completed_at: '2026-09-16T09:00:05.000Z',
          },
    evidence: [
      ...result.evidence,
      {
        id: 'ev-1',
        type: 'http_observation',
        source: 'raw',
        url: PAGE_A,
        observed_at: '2026-09-16T09:00:02.000Z',
        value: { status: 200 },
      },
    ],
    scores: { ...result.scores, axes: {} },
    findings: fixture.findings ?? [],
    action_plan: { version: 'action_plan@3', groups: [], ungrouped_findings: 0 },
  } as unknown as Record<string, unknown>);
};
