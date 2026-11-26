import { describe, expect, it } from 'vitest';
import {
  findingDefinition,
  newLandingBlockersOf,
  runReportQualityGates,
  withholdUnsafeRecommendations,
  type AuditResult,
  type Finding,
  type KeywordCluster,
  type PerformanceData,
} from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';
import { cp4AuditResult } from './cp4Fixture.js';

const failedChecks = (result: AuditResult) =>
  runReportQualityGates(result).checks.filter((check) => !check.passed);
const failed = (result: AuditResult): string[] => failedChecks(result).map((check) => check.code);

type Shape = Pick<KeywordCluster, 'cluster_id' | 'landing' | 'cannibalization' | 'coverage'>;

const landing = (status: string, primary: string | null): KeywordCluster['landing'] =>
  ({
    cluster_id: 'c',
    status,
    primary_url: primary,
    secondary_urls: [],
    score: 0.6,
    runner_up_url: null,
    runner_up_score: null,
    confidence: 0.7,
    source: 'rule',
    signals: [],
    indexability_block: null,
    subject_conflict: false,
    conflict_terms: [],
  }) as KeywordCluster['landing'];

const shape = (id: string, overrides: Partial<Shape> = {}): Shape => ({
  cluster_id: id,
  landing: landing('none', null),
  cannibalization: null,
  coverage: 'no_dedicated_landing',
  ...overrides,
});

describe('P0 · create_new_landing blockers', () => {
  const byId = (...shapes: Shape[]) => new Map(shapes.map((entry) => [entry.cluster_id, entry]));

  it('allows a new page only when nothing on the site answers the demand', () => {
    const lonely = shape('c1');
    expect(newLandingBlockersOf(lonely, [], byId(lonely))).toEqual([]);
  });

  it('is blocked by an existing candidate landing', () => {
    const mapped = shape('c1', {
      landing: landing('primary', 'https://demo.example/ru/nejroset-dlya-foto'),
      coverage: 'covered_weak',
    });
    expect(newLandingBlockersOf(mapped, [], byId(mapped))).toContain('candidate_landing');
  });

  it('is blocked by an overlap risk', () => {
    const overlap = shape('c1', { coverage: 'cannibalization_risk' });
    expect(newLandingBlockersOf(overlap, [], byId(overlap))).toContain('overlap_risk');
  });

  it('is blocked by the same intent as an existing landing', () => {
    const variant = shape('c1');
    const existing = shape('c2', {
      landing: landing('primary', 'https://demo.example/ru/nejroset-dlya-foto'),
      coverage: 'covered_strong',
    });
    const relations = [
      { cluster_a_id: 'c1', cluster_b_id: 'c2', status: 'shared_intent' as const },
    ];
    expect(newLandingBlockersOf(variant, relations, byId(variant, existing))).toEqual([
      'shared_intent',
      'same_intent_as_existing_landing',
    ]);
  });
});

const withPlan = (result: AuditResult, plan: Record<string, unknown>): AuditResult => {
  result.content = {
    status: 'ok',
    data: {
      version: 'content@1',
      signals_version: 'content_signals@2',
      plan_version: 'page_plan@3',
      benchmark_reason_code: null,
      summary: {
        pages_analyzed: 1,
        pages_by_type: {},
        pages_benchmarked: 0,
        page_plans: 1,
        findings_total: 0,
        llm_requests: 0,
        llm_reason_code: 'deterministic_analysis_sufficient',
      },
      pages: [
        {
          url: 'https://demo.example/en/ai-photo-editor',
          plan: {
            version: 'page_plan@3',
            url: 'https://demo.example/en/ai-photo-editor',
            title: null,
            h1: null,
            blocks_to_add: [],
            questions_to_answer: [],
            internal_links: [],
            separate_from: [],
            cover_on_this_page: [],
            finding_codes: [],
            ...plan,
          },
        },
      ],
    },
    stage: 'CONTENT',
    completed_at: null,
  } as unknown as AuditResult['content'];
  return result;
};

const wording = (value: string) => ({
  action: 'replace',
  value,
  source_codes: ['cluster_head_query'],
  current: 'AI Photo Editor — Lumee',
  reason_code: 'current_does_not_name_the_cluster',
  clusters: ['Https photo editor ai'],
  intent: 'navigational',
  risk_codes: [],
});

const block = (topic: string, presentOn: number) => ({
  topic,
  reason_code: 'topic_present_on_read_top',
  present_on: presentOn,
  of: 4,
  evidence_urls: ['https://a.example/'],
});

describe('P0 · quality gates', () => {
  it('leaves a clean report OK', () => {
    const result = cp3AuditResult();
    expect(failed(result)).toEqual([]);
    expect(runReportQualityGates(result).status).toBe('ok');
  });

  it('gate 1 · a one-word or function-word head in a client recommendation', () => {
    const garbage = cp3AuditResult();
    garbage.search_intelligence.data!.clusters[0]!.primary_keyword = 'чтобы';
    expect(failed(garbage)).toContain('no_generic_head_in_client_clusters');
    expect(runReportQualityGates(garbage).status).toBe('inconsistent');

    const single = cp3AuditResult();
    const data = single.search_intelligence.data!;
    data.clusters[0]!.primary_keyword = 'фоторедактор';
    data.keywords[0]!.query = 'фоторедактор';
    data.keywords[0]!.normalized = 'фоторедактор';
    expect(failed(single)).toContain('no_generic_head_in_client_clusters');

    data.keywords[0]!.relevance_source = 'ai';
    expect(failed(single)).not.toContain('no_generic_head_in_client_clusters');
  });

  it('gate 2 · https or a competitor brand in a proposed Title/H1', () => {
    const result = withPlan(cp3AuditResult(), {
      title: wording('Https photo editor ai — Lumee'),
      h1: wording('Fotor photo editor'),
    });
    const check = failedChecks(result).find(
      (entry) => entry.code === 'no_url_or_foreign_brand_in_wording',
    );
    expect(check?.detail).toContain('title:url_fragment');
    expect(check?.detail).toContain('h1:foreign_brand');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const clean = withPlan(cp3AuditResult(), { title: wording('AI Photo Editor — Lumee') });
    expect(failed(clean)).not.toContain('no_url_or_foreign_brand_in_wording');
  });

  it('gate 3 · widget labels, too few domains and non-questions', () => {
    const result = withPlan(cp3AuditResult(), {
      blocks_to_add: [
        block('Аналитика', 3),
        block('Результат:', 3),
        block('Не хватает 0', 3),
        block('Как улучшить качество старого фото', 2),
      ],
      questions_to_answer: [
        { text: 'Что вы получаете', source_code: 'top_headings', evidence_urls: [] },
      ],
    });
    const detail =
      failedChecks(result).find((entry) => entry.code === 'subtopics_confirmed_and_valid')
        ?.detail ?? '';
    expect(detail).toContain('Аналитика');
    expect(detail).toContain('Результат:');
    expect(detail).toContain('Не хватает 0');
    expect(detail).toContain('too_few_domains');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const valid = withPlan(cp3AuditResult(), {
      blocks_to_add: [block('Как улучшить качество старого фото', 3)],
      questions_to_answer: [
        {
          text: 'Как улучшить качество старого фото?',
          source_code: 'top_headings',
          evidence_urls: [],
        },
      ],
    });
    expect(failed(valid)).not.toContain('subtopics_confirmed_and_valid');
  });

  it('gate 4 · a new page the search data contradicts', () => {
    const result = cp4AuditResult();
    expect(failed(result)).not.toContain('no_contradictory_create_landing');
    const competitors = result.competitor_intelligence.data!;
    competitors.gaps.push({
      ...competitors.gaps[0]!,
      id: 'c_aaaaaaaaaaaa:intent:dedicated_landing',
      dimension: 'intent',
      factor: 'dedicated_landing',
      target_state: 'absent',
      cluster_ids: ['c_aaaaaaaaaaaa'],
    });
    expect(failed(result)).toContain('no_contradictory_create_landing');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const withheld = withholdUnsafeRecommendations(result);
    expect(
      withheld.competitor_intelligence.data!.gaps.some((gap) => gap.factor === 'dedicated_landing'),
    ).toBe(false);
    expect(failed(withheld)).not.toContain('no_contradictory_create_landing');
  });

  it('gate 5 · CLS poor on 3 of 3 pages reported as an isolated, medium finding', () => {
    const result = cp3AuditResult();
    result.performance = {
      status: 'partial',
      reason_code: 'provider_not_configured',
      data: performance([0.2771, 0.4277, 0.4628]),
      stage: 'PERFORMANCE',
      completed_at: null,
    };
    const understated = clsFinding({ severity: 'medium', confidence: 'medium', systemic: false });
    result.findings = [...result.findings, understated];
    const detail =
      failedChecks(result).find((entry) => entry.code === 'systemic_cwv_not_understated')?.detail ??
      '';
    expect(detail).toContain('cls:scope_isolated');
    expect(detail).toContain('cls:priority_below_high');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    result.findings = [
      ...result.findings.filter((entry) => entry.id !== understated.id),
      clsFinding({ severity: 'high', confidence: 'high', systemic: true }),
    ];
    expect(failed(result)).not.toContain('systemic_cwv_not_understated');
  });

  it('withholds the unsafe wording, labels and non-questions from the printed report', () => {
    const result = withPlan(cp3AuditResult(), {
      title: wording('Https photo editor ai — Lumee'),
      blocks_to_add: [block('Аналитика', 3), block('Как улучшить качество старого фото', 3)],
      questions_to_answer: [
        { text: 'Что вы получаете', source_code: 'top_headings', evidence_urls: [] },
      ],
    });
    const plan = withholdUnsafeRecommendations(result).content.data!.pages[0]!.plan!;
    expect(plan.title).toMatchObject({ action: 'refine', value: null });
    expect(plan.title?.risk_codes).toContain('proposed_wording_unsafe');
    expect(plan.blocks_to_add.map((entry) => entry.topic)).toEqual([
      'Как улучшить качество старого фото',
    ]);
    expect(plan.questions_to_answer).toEqual([]);
  });
});

const performance = (cls: number[]): PerformanceData =>
  ({
    version: 'performance@1',
    policy_version: 'performance@1',
    thresholds_version: 'web_dev_cwv@2024',
    thresholds_source: 'web.dev',
    lab: {
      provider: 'lab:chromium',
      status: 'measured',
      reason_code: null,
      conditions: null,
      runs: cls.map((value, index) => ({
        url: `https://demo.example/p${index}`,
        final_url: `https://demo.example/p${index}`,
        http_status: 200,
        selection_reason: 'landing',
        template_id: index === 0 ? 'tpl-home' : 'tpl-landing',
        page_type: 'landing',
        status: 'measured',
        error_code: null,
        measured_at: '2026-09-15T00:00:00.000Z',
        metrics: [
          {
            code: 'cls',
            source: 'lab',
            status: 'measured',
            value,
            rating: value > 0.25 ? 'poor' : 'good',
            reason_code: null,
            diagnostic: false,
          },
        ],
        resources: [],
        total_bytes: 0,
        requests: 0,
        largest_images: [],
        largest_scripts: [],
        render_blocking: [],
        lcp_element: null,
        blocked_requests: 0,
        evidence_id: null,
      })),
    },
    field: {
      provider: null,
      status: 'provider_not_configured',
      reason_code: 'provider_not_configured',
      no_data_keys: [],
      records: [],
    },
    sampling: {
      budget: 3,
      candidates: 3,
      selected: 3,
      measured: 3,
      failed: 0,
      not_started: 0,
      unmeasured_pages: 0,
      by_reason: { landing: 3 },
    },
    summary: { lab_pages_measured: 3, field_records: 0, findings_total: 1, provider_requests: 0 },
    disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
  }) as PerformanceData;

const clsFinding = (overrides: Pick<Finding, 'severity' | 'confidence' | 'systemic'>): Finding => {
  const definition = findingDefinition('PERFORMANCE.CLS.HIGH');
  return {
    id: `perf-cls-${overrides.severity}`,
    code: 'PERFORMANCE.CLS.HIGH',
    section: definition.section,
    scope: {
      type: 'site',
      affected: {
        count: 3,
        total: 3,
        sample_urls: ['https://demo.example/p0', 'https://demo.example/p1', 'https://demo.example/p2'],
      },
    },
    template_breakdown: [],
    facts: [],
    inferences: [],
    recommendation: null,
    evidence_ids: [],
    impact: { axis: definition.axis, estimate: definition.impact, rationale_code: 'impact.cls' },
    effort: definition.effort,
    priority: {
      rank: 0,
      score: 1,
      inputs: { severity: 1, confidence: 1, affected_ratio: 1, effort: 1 },
    },
    provenance: {
      produced_by: definition.producedBy,
      ruleset_version: 'ruleset@1',
      generated_at: '2026-09-15T00:00:00.000Z',
    },
    ...overrides,
  } as Finding;
};
