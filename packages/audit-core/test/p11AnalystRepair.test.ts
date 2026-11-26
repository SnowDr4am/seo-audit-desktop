import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAnalystBudget, getProfile } from '@scanner/config';
import {
  analystRepairGracefulViolationsOf,
  runReportQualityGates,
  type AuditResult,
  type LlmUsageRecord,
  type StrategicAnalysisData,
} from '@scanner/report-schema';
import {
  AppError,
  nullLogger,
  type LlmProviderPort,
  type LlmRequest,
  type LlmResponse,
  type ProviderCacheEntry,
  type ProviderCachePort,
} from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { runStrategicAnalysis } from '../src/stages/analyst/run.js';

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';
const ref = [{ kind: 'gap', ref: GAP }];
const budget = getAnalystBudget('quick');

const assessment = {
  short_summary: 'Страницы раскрывают меньше, чем страницы из топа.',
  readiness: 'early',
  main_constraint: 'Нет цены на целевой странице',
};

const cause = (id: string, title: string) => ({
  id,
  title,
  explanation: 'На прочитанных страницах топа есть цена, на странице сайта её нет.',
  confidence: 'medium',
  inference_type: 'comparative_observation',
  evidence_refs: ref,
  affected_areas: ['commercial'],
});

const priority = (rank: number, title: string, action: string) => ({
  rank,
  title,
  action,
  why_now: 'Отличие измерено на прочитанных страницах конкурентов.',
  expected_direction: 'improves_comparability',
  effort: 'low',
  confidence: 'medium',
  evidence_refs: ref,
});

const CAUSES = [
  cause('rc_1', 'Коммерческая информация раскрыта слабее'),
  cause('rc_2', 'Условия сервиса описаны неполно'),
];
const PRIORITIES = [
  priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.'),
  priority(2, 'Показать тарифы', 'Вынести тарифы на целевую страницу.'),
];

/** Causes and priorities pass; only the assessment carries a number the audit never produced. */
const assessmentLost = JSON.stringify({
  executive_assessment: { ...assessment, short_summary: 'Цена скрыта на 123456 страницах.' },
  root_causes: CAUSES,
  priorities: PRIORITIES,
});

const usage = {
  modelId: 'gemini-3-8-flash-openai',
  inputTokens: 1000,
  outputTokens: 400,
  cachedInputTokens: null,
  creditsReported: null,
  costUsd: 0.002,
  costBasis: 'estimated' as const,
  pricingSnapshotVersion: 'openrouter-pricing@none',
};

type Reply = string | Error | 'hang';

class FakeLlm implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId = 'openrouter-routing@test/strong=fake';
  readonly requests: LlmRequest[] = [];
  constructor(private readonly replies: Reply[]) {}

  complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const reply = this.replies[this.requests.length - 1] ?? this.replies.at(-1) ?? '{}';
    if (reply === 'hang') return new Promise<LlmResponse>(() => undefined);
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve({ text: reply, usage });
  }
}

const memoryCache = (): ProviderCachePort & { rows: Map<string, ProviderCacheEntry> } => {
  const rows = new Map<string, ProviderCacheEntry>();
  return {
    rows,
    get: (key) => rows.get(key) ?? null,
    set: (key, entry) => void rows.set(key, entry),
    prune: () => 0,
  };
};

const run = (llm: FakeLlm, extra: { cache?: ProviderCachePort; clockMs?: () => number } = {}) =>
  runStrategicAnalysis(cp4AuditResult(), {
    llm,
    logger: nullLogger,
    profile: getProfile('quick'),
    ...extra,
  });

const withAnalysis = (data: StrategicAnalysisData, llmUsage: LlmUsageRecord[]): AuditResult => ({
  ...cp4AuditResult(),
  strategic_analysis: { status: 'ok', data, stage: 'AI_ANALYST', completed_at: null },
  llm_usage: llmUsage,
});

const gracefulGate = (result: AuditResult) =>
  runReportQualityGates(result).checks.find(
    (check) => check.code === 'analyst_repair_failure_graceful',
  )!;

afterEach(() => {
  vi.useRealTimers();
});

describe('P1.1 · analyst repair is section-scoped, bounded and never costs the first answer', () => {
  it('sends only the lost section, its facts and the accepted titles — far less than the first call', async () => {
    const llm = new FakeLlm([assessmentLost, JSON.stringify({ executive_assessment: assessment })]);
    const outcome = await run(llm);

    expect(llm.requests).toHaveLength(2);
    const [first, second] = llm.requests as [LlmRequest, LlmRequest];
    const input = JSON.parse(second.user) as Record<string, Record<string, unknown>>;

    expect(input['restore']).toEqual(['executive_assessment']);
    expect(Object.keys(input['audit']!).sort()).toEqual([
      'facts',
      'recommendation_policy',
      'site',
      'uncertainty',
    ]);
    expect(input['accepted']).toEqual({
      root_causes: CAUSES.map(({ id, title }) => ({ id, title })),
      priorities: PRIORITIES.map(({ rank, title }) => ({ rank, title })),
    });
    // Accepted items travel as titles; their bodies and the rest of the bundle stay out.
    expect(second.user).not.toContain(CAUSES[0]!.explanation);
    for (const heavy of [
      '"target_pages"',
      '"competitor_pages"',
      '"checked_queries":[',
      '"findings":[',
    ]) {
      expect(second.user).not.toContain(heavy);
    }
    expect(second.user).not.toContain('123456');
    expect(second.responseSchema?.['required']).toEqual(['executive_assessment']);
    expect(Object.keys(second.responseSchema?.['properties'] as object)).toEqual([
      'executive_assessment',
    ]);
    expect(Buffer.byteLength(second.user) * 2).toBeLessThan(Buffer.byteLength(first.user));
    expect(second.maxOutputTokens).toBe(budget.repairMaxOutputTokens);
    expect(second.maxOutputTokens).toBeLessThan(first.maxOutputTokens);
    expect(second.timeoutMs).toBeLessThanOrEqual(budget.repairRequestTimeoutMs);
    expect(second.timeoutMs).toBeLessThan(first.timeoutMs!);

    expect(outcome.data.executive_assessment).toMatchObject({ readiness: 'early' });
    expect(outcome.data.validation.repair).toMatchObject({
      outcome: 'improved',
      sections: ['executive_assessment'],
      error_code: null,
    });
    expect(outcome.data.validation.repair?.input_bytes).toBe(Buffer.byteLength(second.user));
    expect(outcome.data.assessment_fallback).toBeNull();
  });

  it('keeps the accepted sections as they were when the repair writes more than it was asked', async () => {
    const greedy = JSON.stringify({
      executive_assessment: assessment,
      root_causes: [cause('rc_x', 'Совсем другая причина')],
      priorities: [priority(1, 'Переписать всё', 'Сделать всё иначе.')],
    });
    const outcome = await run(new FakeLlm([assessmentLost, greedy]));

    expect(outcome.data.executive_assessment).not.toBeNull();
    expect(outcome.data.root_causes.map((entry) => entry.title)).toEqual(
      CAUSES.map((entry) => entry.title),
    );
    expect(outcome.data.priorities.map((entry) => entry.title)).toEqual(
      PRIORITIES.map((entry) => entry.title),
    );
  });

  it('keeps the valid first answer, states the missing assessment and records the timeout', async () => {
    const cache = memoryCache();
    const llm = new FakeLlm([assessmentLost, new AppError('PROVIDER_TIMEOUT', 'slow')]);
    const outcome = await run(llm, { cache });
    const data = outcome.data;

    expect(data.analysis_status).toBe('completed');
    expect(data.root_causes.map((entry) => entry.title)).toEqual(
      CAUSES.map((entry) => entry.title),
    );
    expect(data.priorities).toHaveLength(2);
    expect(data.executive_assessment).toBeNull();
    expect(data.assessment_fallback).toEqual({ reason_code: 'repair_failed' });
    expect(data.validation.repair).toMatchObject({
      needed: true,
      outcome: 'failed',
      error_code: 'PROVIDER_TIMEOUT',
      sections: ['executive_assessment'],
    });
    expect(
      outcome.llmUsage.map((entry) => [entry.attempt, entry.outcome, entry.error_code]),
    ).toEqual([
      ['initial', 'completed', null],
      ['repair', 'failed', 'PROVIDER_TIMEOUT'],
    ]);
    // A timed-out repair is not remembered: the next run asks again.
    expect(cache.rows.size).toBe(0);
    expect(gracefulGate(withAnalysis(data, outcome.llmUsage)).passed).toBe(true);
  });

  it('abandons a repair that never answers at its own deadline', async () => {
    vi.useFakeTimers();
    const llm = new FakeLlm([assessmentLost, 'hang']);
    const pending = run(llm);
    await vi.advanceTimersByTimeAsync(budget.repairRequestTimeoutMs + 1);
    const outcome = await pending;

    expect(outcome.data.analysis_status).toBe('completed');
    expect(outcome.data.root_causes).toHaveLength(2);
    expect(outcome.data.validation.repair).toMatchObject({
      outcome: 'failed',
      error_code: 'PROVIDER_TIMEOUT',
    });
  });

  it('spends at most one repair, and none on a stage deadline that has no room for it', async () => {
    const lossy = new FakeLlm([assessmentLost, assessmentLost, assessmentLost]);
    const lossyOutcome = await run(lossy);
    expect(lossy.requests).toHaveLength(2);
    expect(lossyOutcome.data.validation.repair_attempts).toBe(1);
    expect(lossyOutcome.llmUsage.filter((entry) => entry.attempt === 'repair')).toHaveLength(1);
    expect(lossyOutcome.data.assessment_fallback).toEqual({ reason_code: 'repair_not_improved' });

    let calls = 0;
    const slowStage = () => (calls++ === 0 ? 0 : budget.wallClockMs - budget.minRepairSliceMs + 1);
    const late = new FakeLlm([
      assessmentLost,
      JSON.stringify({ executive_assessment: assessment }),
    ]);
    const lateOutcome = await run(late, { clockMs: slowStage });
    expect(late.requests).toHaveLength(1);
    expect(lateOutcome.data.validation.repair).toMatchObject({ outcome: 'skipped_budget' });
    expect(lateOutcome.data.assessment_fallback).toEqual({ reason_code: 'repair_skipped' });
    expect(lateOutcome.data.root_causes).toHaveLength(2);
  });

  it('fails analyst_repair_failure_graceful only on a report that lost or hid the analysis', async () => {
    const outcome = await run(
      new FakeLlm([assessmentLost, new AppError('PROVIDER_TIMEOUT', 'slow')]),
    );
    const graceful = withAnalysis(outcome.data, outcome.llmUsage);
    expect(analystRepairGracefulViolationsOf(graceful)).toEqual([]);

    const blank = withAnalysis({ ...outcome.data, assessment_fallback: null }, outcome.llmUsage);
    expect(analystRepairGracefulViolationsOf(blank)).toEqual([
      'assessment_missing_without_fallback',
    ]);
    expect(gracefulGate(blank).passed).toBe(false);

    const twice = withAnalysis(outcome.data, [...outcome.llmUsage, outcome.llmUsage[1]!]);
    expect(analystRepairGracefulViolationsOf(twice)).toContain('more_than_one_repair');

    const discarded = withAnalysis(
      { ...outcome.data, analysis_status: 'failed', root_causes: [], priorities: [] },
      outcome.llmUsage,
    );
    expect(analystRepairGracefulViolationsOf(discarded)).toEqual(['valid_first_answer_discarded']);
  });
});
