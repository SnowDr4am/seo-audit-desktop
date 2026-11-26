import { describe, expect, it } from 'vitest';
import { getProfile } from '@scanner/config';
import {
  llmAccountingOf,
  runReportQualityGates,
  type AuditResult,
  type LlmUsageRecord,
} from '@scanner/report-schema';
import {
  AppError,
  nullLogger,
  type LlmProviderPort,
  type LlmRequest,
  type LlmResponse,
} from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { runStrategicAnalysis } from '../src/stages/analyst/run.js';
import { adjudicateIntents, adjudicateRelevance } from '../src/stages/search/llm.js';

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';

const analystAnswer = JSON.stringify({
  executive_assessment: {
    short_summary: 'Страницы раскрывают меньше, чем страницы из топа.',
    readiness: 'early',
    main_constraint: 'Нет цены на целевой странице',
  },
  root_causes: [
    {
      id: 'rc_1',
      title: 'Коммерческая информация раскрыта слабее',
      explanation: 'На прочитанных страницах топа есть цена, на странице сайта её нет.',
      confidence: 'medium',
      inference_type: 'comparative_observation',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
      affected_areas: ['commercial'],
    },
  ],
  priorities: [
    {
      rank: 1,
      title: 'Раскрыть цену',
      action: 'Показать стоимость на целевой странице.',
      why_now: 'Отличие измерено на прочитанных страницах конкурентов.',
      expected_direction: 'improves_comparability',
      effort: 'low',
      confidence: 'medium',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
    },
  ],
});

const usage = {
  modelId: 'gemini-3-8-flash-openai',
  inputTokens: 100,
  outputTokens: 50,
  cachedInputTokens: null,
  creditsReported: 0.2,
  costUsd: 0.001,
  costBasis: 'provider_reported' as const,
  pricingSnapshotVersion: 'openrouter-pricing@none',
};

class ScriptedLlm implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId = 'openrouter-routing@test';
  readonly model = {
    provider: 'openrouter',
    modelId: 'gemini-3-8-flash-openai',
    reasoningEffort: null,
    temperature: null,
    routingVersion: 'test',
  };
  readonly requests: LlmRequest[] = [];
  constructor(private readonly reply: (request: LlmRequest, index: number) => string | Error) {}

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const answer = this.reply(request, this.requests.length - 1);
    if (answer instanceof Error) throw answer;
    return { text: answer, usage };
  }
}

const adjudicationDeps = (llm: LlmProviderPort, sink: LlmUsageRecord[]) => ({
  llm,
  logger: nullLogger,
  onUsage: (record: LlmUsageRecord) => sink.push(record),
  stage: 'KEYWORD_PROCESSING',
  batchSize: 1,
});

/** The audit a report is rendered from, carrying the usage exactly as the pipeline stores it. */
const auditWith = async (records: LlmUsageRecord[], llm: LlmProviderPort): Promise<AuditResult> => {
  const base = cp4AuditResult();
  const analyst = await runStrategicAnalysis(base, {
    llm,
    logger: nullLogger,
    profile: getProfile('quick'),
  });
  const llmUsage = [...records, ...analyst.llmUsage];
  return {
    ...base,
    strategic_analysis: {
      status: 'ok',
      data: analyst.data,
      stage: 'AI_ANALYST',
      completed_at: null,
    },
    llm_usage: llmUsage,
    cost: {
      ...base.cost,
      by_provider: {
        ...base.cost.by_provider,
        openrouter: Number(llmUsage.reduce((sum, entry) => sum + entry.cost_usd, 0).toFixed(6)),
      },
    },
  };
};

describe('P1 · every model request is counted', () => {
  it('adds relevance, intent and analyst calls into one count', async () => {
    const records: LlmUsageRecord[] = [];
    const search = new ScriptedLlm((request) =>
      request.skill === 'search-intent'
        ? '{"items":[{"q":"оживить фото","intent":"tool_action"}]}'
        : '{"items":[]}',
    );
    await adjudicateRelevance(adjudicationDeps(search, records), ['фото а', 'фото б'], ['фото']);
    await adjudicateIntents(adjudicationDeps(search, records), ['оживить фото'], ['фото']);
    expect(records.map((entry) => entry.skill)).toEqual([
      'keyword-relevance',
      'keyword-relevance',
      'search-intent',
    ]);

    const result = await auditWith(records, new ScriptedLlm(() => analystAnswer));
    const accounting = llmAccountingOf(result);

    expect(accounting.calls).toBe(4);
    expect(accounting.failed).toBe(0);
    expect(result.strategic_analysis.data!.usage.live_executions).toBe(1);
    const gate = runReportQualityGates(result).checks.find(
      (check) => check.code === 'llm_call_count_consistent',
    );
    expect(gate?.passed).toBe(true);
  });

  it('records a failed adjudication and a failed repair instead of losing them', async () => {
    const records: LlmUsageRecord[] = [];
    const flaky = new ScriptedLlm((_request, index) =>
      index === 1 ? new AppError('PROVIDER_TIMEOUT', 'slow') : '{"items":[]}',
    );
    await adjudicateIntents(adjudicationDeps(flaky, records), ['запрос 1', 'запрос 2'], []);

    expect(records.map((entry) => [entry.outcome, entry.error_code])).toEqual([
      ['completed', null],
      ['failed', 'PROVIDER_TIMEOUT'],
    ]);
    expect(records[1]!.cost_usd).toBe(0);

    // The analyst's first answer loses its assessment, so a repair is sent — and fails.
    const lossy = JSON.parse(analystAnswer) as Record<string, unknown>;
    lossy['executive_assessment'] = {
      short_summary: 'Цена скрыта на 123456 страницах.',
      readiness: 'early',
      main_constraint: 'Нет цены',
    };
    const analystLlm = new ScriptedLlm((_request, index) =>
      index === 0 ? JSON.stringify(lossy) : new AppError('PROVIDER_UNAVAILABLE', 'down'),
    );
    const result = await auditWith(records, analystLlm);
    const analystRows = result.llm_usage.filter((entry) => entry.stage === 'AI_ANALYST');

    expect(analystRows.map((entry) => [entry.attempt, entry.outcome])).toEqual([
      ['initial', 'completed'],
      ['repair', 'failed'],
    ]);
    expect(result.strategic_analysis.data!.analysis_status).toBe('completed');
    expect(result.strategic_analysis.data!.validation.repair?.outcome).toBe('failed');

    const accounting = llmAccountingOf(result);
    expect(accounting.calls).toBe(2);
    expect(accounting.failed).toBe(2);
    expect(accounting.repairs).toBe(1);
    expect(
      runReportQualityGates(result).checks.find(
        (check) => check.code === 'llm_call_count_consistent',
      )?.passed,
    ).toBe(true);
  });
});
