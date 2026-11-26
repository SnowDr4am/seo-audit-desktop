import { describe, expect, it } from 'vitest';
import {
  clusterFitOf,
  pageRetargetingViolationsOf,
  pageRoleOf,
  runReportQualityGates,
  withholdUnsafeRecommendations,
  type AuditResult,
} from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';

const URL = 'https://demo.example/ru/nejroset-dlya-foto';
const TITLE = 'Нейросеть для фото онлайн — обработка и создание фото ИИ | Lumee';
const H1 = 'Нейросеть для фото: обработка и генерация онлайн';

const withPlan = (plan: Record<string, unknown>): AuditResult => {
  const result = cp3AuditResult();
  result.content = {
    status: 'ok',
    data: {
      version: 'content@1',
      signals_version: 'content_signals@2',
      plan_version: 'page_plan@4',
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
          url: URL,
          page_type: 'landing',
          measured: { title: TITLE, outline: { h1: H1 } },
          plan: {
            version: 'page_plan@4',
            url: URL,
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

const entry = (overrides: Record<string, unknown>) => ({
  action: 'refine',
  value: null,
  source_codes: [],
  current: TITLE,
  reason_code: 'evidence_insufficient_for_wording',
  clusters: ['Промты для нейросети для обработки фото'],
  intent: 'informational',
  risk_codes: ['several_clusters_on_page'],
  ...overrides,
});

const gate = (result: AuditResult) =>
  runReportQualityGates(result).checks.find(
    (check) => check.code === 'page_retargeting_supported',
  )!;

describe('P1.1 · page_retargeting_supported', () => {
  it('reads a tool landing as an action page and a reading query as incompatible with it', () => {
    expect(pageRoleOf({ page_type: 'landing', title: TITLE, h1: H1 })).toBe('action');
    expect(clusterFitOf('action', 'informational', 'промты для нейросети для обработки фото')).toBe(
      'incompatible',
    );
    expect(
      clusterFitOf('action', 'tool_action', 'лучшая нейросеть для обработки фото онлайн'),
    ).toBe('incompatible');
    expect(clusterFitOf('action', 'tool_action', 'обработка фото нейросетью онлайн')).toBe(
      'compatible',
    );
    expect(clusterFitOf('information', 'informational', 'как выбрать нейросеть')).toBe(
      'compatible',
    );
  });

  it('fails on a Title/H1 refinement that retargets a tool landing to an informational cluster', () => {
    // The 01M2JD52 plan for /ru/nejroset-dlya-foto.
    const result = withPlan({ title: entry({}), h1: entry({ current: H1 }) });

    expect(pageRetargetingViolationsOf(result)).toEqual([
      `${URL}:title:intent_incompatible`,
      `${URL}:h1:intent_incompatible`,
    ]);
    expect(gate(result).passed).toBe(false);
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const withheld = withholdUnsafeRecommendations(result).content.data!.pages[0]!.plan!;
    expect(withheld.title).toMatchObject({
      action: 'keep',
      value: null,
      clusters: [],
      reason_code: 'primary_intent_preserved',
    });
    expect(withheld.h1?.action).toBe('keep');
    expect(withheld.supporting_content).toEqual([
      expect.objectContaining({
        cluster_label: 'Промты для нейросети для обработки фото',
        use: 'section',
        reason_code: 'intent_incompatible_with_page_role',
      }),
    ]);
    expect(
      pageRetargetingViolationsOf({
        ...result,
        content: withholdUnsafeRecommendations(result).content,
      }),
    ).toEqual([]);
  });

  it('fails on a ready replacement below the retargeting confidence and withholds it as a refinement', () => {
    const result = withPlan({
      title: entry({
        action: 'replace',
        value: 'Обработка фото нейросетью онлайн — Lumee',
        source_codes: ['cluster_head_query'],
        reason_code: 'current_does_not_name_the_cluster',
        clusters: ['Обработка фото нейросетью онлайн'],
        intent: 'tool_action',
        risk_codes: [],
        confidence: 0.6,
      }),
    });

    expect(pageRetargetingViolationsOf(result)).toEqual([`${URL}:title:replace_below_confidence`]);
    const withheld = withholdUnsafeRecommendations(result).content.data!.pages[0]!.plan!;
    expect(withheld.title).toMatchObject({ action: 'refine', value: null });
    expect(withheld.title?.risk_codes).toContain('retargeting_confidence_below_threshold');
  });

  it('passes a high-confidence compatible replacement and every kept Title', () => {
    const result = withPlan({
      title: entry({
        action: 'replace',
        value: 'Обработка фото нейросетью онлайн — Lumee',
        source_codes: ['cluster_head_query'],
        reason_code: 'current_does_not_name_the_cluster',
        clusters: ['Обработка фото нейросетью онлайн'],
        intent: 'tool_action',
        risk_codes: [],
        confidence: 0.9,
      }),
      h1: entry({
        action: 'keep',
        reason_code: 'current_names_the_cluster',
        clusters: ['Промты для нейросети для обработки фото'],
        risk_codes: [],
      }),
    });

    expect(gate(result).passed).toBe(true);
    const withheld = withholdUnsafeRecommendations(result).content.data!.pages[0]!.plan!;
    expect(withheld.title).toMatchObject({ action: 'replace', confidence: 0.9 });
  });
});
