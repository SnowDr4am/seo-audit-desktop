import { describe, expect, it } from 'vitest';
import {
  analystLossAssessment,
  collectionStatesOf,
  reconcileIntentActions,
  runReportQualityGates,
  type AuditResult,
  type KeywordCluster,
  type SerpIntentRelation,
} from '../src/index.js';
import { diffClusters } from '../src/diff/match.js';
import { cp3AuditResult, searchIntelligenceFixture } from './cp3Fixture.js';
import { cp4AuditResult } from './cp4Fixture.js';
import { cp5AuditResult } from './cp5Fixture.js';

const check = (result: AuditResult, code: string) =>
  runReportQualityGates(result).checks.find((entry) => entry.code === code)!;

const CLUSTER = 'c_aaaaaaaaaaaa';

const relation = (
  status: SerpIntentRelation['status'],
  confidence: number,
  action: SerpIntentRelation['recommendation']['action'],
  reasons: string[] = [],
): SerpIntentRelation =>
  ({
    cluster_a_id: CLUSTER,
    cluster_b_id: 'c_bbbbbbbbbbbb',
    status,
    confidence,
    recommendation: {
      action,
      reason_codes: reasons,
      landing_urls: ['https://example.com/a'],
      primary_cluster_id: null,
    },
  }) as SerpIntentRelation;

const splitting = (relations: SerpIntentRelation[]): AuditResult => {
  const result = cp3AuditResult();
  const search = result.search_intelligence.data!;
  search.versions.serp_intent = 'serp_intent@1';
  search.intent_relations = relations;
  result.opportunities = result.opportunities.map((opportunity) => ({
    ...opportunity,
    type: 'separate_landing_intents',
  }));
  search.opportunities = result.opportunities;
  return result;
};

const cluster = (id: string, head: string, keywords: string[]): KeywordCluster => ({
  ...structuredClone(searchIntelligenceFixture().clusters[0]!),
  cluster_id: id,
  label: head,
  primary_keyword: head,
  keywords,
});

describe('P1 · intent actions need the policy confidence', () => {
  it('turns a split below the separation bar into a clarification', () => {
    const result = splitting([
      relation('separate_intent', 0.52, 'clarify_targeting', ['confidence_below_action_bar']),
    ]);
    expect(check(result, 'intent_action_confidence_supported').passed).toBe(false);

    const reconciled = reconcileIntentActions({
      search: result.search_intelligence.data,
      opportunities: result.opportunities,
    });
    expect(reconciled.opportunities[0]?.type).toBe('clarify_landing_targeting');
    expect(
      check(
        { ...result, opportunities: reconciled.opportunities },
        'intent_action_confidence_supported',
      ).passed,
    ).toBe(true);
  });

  it('keeps a split the SERP supports with high confidence', () => {
    const result = splitting([
      relation('separate_intent', 0.8, 'separate_landings', ['one_page_two_intents']),
    ]);
    expect(
      reconcileIntentActions({
        search: result.search_intelligence.data,
        opportunities: result.opportunities,
      }).changes,
    ).toEqual([]);
    expect(check(result, 'intent_action_confidence_supported').passed).toBe(true);
  });

  it('flags a page-moving relation issued below its own bar', () => {
    const result = splitting([
      relation('separate_intent', 0.4, 'separate_landings', ['one_page_two_intents']),
    ]);
    expect(check(result, 'intent_action_confidence_supported').detail).toContain('split_below_bar');
  });
});

describe('P1 · comparison with the previous audit', () => {
  it('reports a merge of several old clusters as one event', () => {
    const previous = [
      cluster('c_old_a', 'нейросеть фото', ['нейросеть фото', 'нейросеть фото онлайн']),
      cluster('c_old_b', 'фото нейросетью', ['фото нейросетью', 'фото нейросетью бесплатно']),
    ];
    const current = [
      cluster('c_new', 'нейросеть фото', [
        'нейросеть фото',
        'нейросеть фото онлайн',
        'фото нейросетью',
        'фото нейросетью бесплатно',
      ]),
    ];
    const entries = diffClusters(previous, current);
    const merged = entries.filter((entry) => entry.state === 'merged');
    expect(merged).toHaveLength(1);
    expect(merged[0]!.previous_ids.sort()).toEqual(['c_old_a', 'c_old_b']);
    // The merge target is not reported a second time as "composition changed".
    expect(entries.filter((entry) => entry.current_ids.includes('c_new'))).toHaveLength(1);
  });

  it('matches a reclustered demand by its head query across a new generated id', () => {
    const previous = [cluster('c_old', 'ии фоторедактор', ['ии фоторедактор', 'а', 'б', 'в'])];
    const current = [
      cluster('c_new', 'ии фоторедактор', ['ии фоторедактор', 'г', 'д', 'е']),
      cluster('c_same', 'реставрация фото', ['реставрация фото']),
    ];
    const previousSame = cluster('c_other_id', 'реставрация фото', ['реставрация фото']);
    const entries = diffClusters([...previous, previousSame], current);

    expect(entries.find((entry) => entry.previous_ids.includes('c_old'))).toMatchObject({
      state: 'changed',
      current_ids: ['c_new'],
    });
    expect(entries.find((entry) => entry.previous_ids.includes('c_other_id'))).toMatchObject({
      state: 'persisted',
      current_ids: ['c_same'],
    });
    expect(entries.some((entry) => entry.state === 'new' || entry.state === 'disappeared')).toBe(
      false,
    );
  });
});

describe('P1 · accounting and collection gates', () => {
  it('fails when the analyst usage and the stored calls disagree', () => {
    const result = cp5AuditResult();
    expect(check(result, 'llm_call_count_consistent').passed).toBe(true);
    result.strategic_analysis.data!.usage.live_executions = 3;
    expect(check(result, 'llm_call_count_consistent').passed).toBe(false);
  });

  it('fails a substantial validation loss that was never repaired', () => {
    const result = cp5AuditResult();
    const data = result.strategic_analysis.data!;
    data.executive_assessment = null;
    data.validation = {
      status: 'repaired',
      repair_attempts: 0,
      dropped: [
        { code: 'invented_number', path: 'executive_assessment', detail: '' },
        { code: 'invented_number', path: 'priorities[1]', detail: '' },
        { code: 'invented_number', path: 'priorities[2]', detail: '' },
      ],
      loss: null,
      repair: null,
    };
    expect(check(result, 'analyst_validation_loss_handled').detail).toContain('repair_not_run');

    data.validation.repair_attempts = 1;
    expect(check(result, 'analyst_validation_loss_handled').passed).toBe(true);
  });

  it('assesses loss by share and structure, not by a fixed number of rejections', () => {
    const base = {
      raw_root_causes: 3,
      valid_root_causes: 3,
      raw_priorities: 5,
      valid_priorities: 4,
      assessment_returned: true,
      assessment_valid: true,
    };
    expect(analystLossAssessment(base).needed).toBe(false);
    expect(analystLossAssessment({ ...base, valid_priorities: 2 }).reasons).toContain(
      'actionable_loss_share',
    );
    expect(analystLossAssessment({ ...base, valid_root_causes: 0 }).reasons).toContain(
      'section_lost:root_causes',
    );
  });

  it('never reads a budget stop as a completed collection', () => {
    const result = cp4AuditResult();
    result.competitor_intelligence = {
      ...result.competitor_intelligence,
      status: 'partial',
      reason_code: 'budget_exhausted',
    };
    result.competitors = { ...result.competitors, status: 'ok', reason_code: 'budget_exhausted' };
    expect(collectionStatesOf(result).competitors).toEqual({
      state: 'partial',
      reason_code: 'budget_exhausted',
    });
    expect(check(result, 'collection_status_consistent').detail).toContain(
      'competitors:ok_with_reason_budget_exhausted',
    );

    const skipped = cp4AuditResult();
    skipped.competitor_intelligence = {
      status: 'not_analyzed',
      reason_code: 'budget_exhausted',
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: null,
    };
    expect(collectionStatesOf(skipped).competitors.state).toBe('skipped_budget');
  });
});
