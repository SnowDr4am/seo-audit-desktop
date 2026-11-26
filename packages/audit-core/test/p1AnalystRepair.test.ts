import { describe, expect, it } from 'vitest';
import { getProfile } from '@scanner/config';
import { runReportQualityGates, type AuditResult } from '@scanner/report-schema';
import {
  AppError,
  nullLogger,
  type LlmProviderPort,
  type LlmRequest,
  type LlmResponse,
} from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { runStrategicAnalysis } from '../src/stages/analyst/run.js';

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';
const ref = [{ kind: 'gap', ref: GAP }];

const assessment = {
  short_summary: 'Страницы раскрывают меньше, чем страницы из топа.',
  readiness: 'early',
  main_constraint: 'Нет цены на целевой странице',
};

const cause = {
  id: 'rc_1',
  title: 'Коммерческая информация раскрыта слабее',
  explanation: 'На прочитанных страницах топа есть цена, на странице сайта её нет.',
  confidence: 'medium',
  inference_type: 'comparative_observation',
  evidence_refs: ref,
  affected_areas: ['commercial'],
};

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

const answer = (overrides: Record<string, unknown>): string =>
  JSON.stringify({
    executive_assessment: assessment,
    root_causes: [cause],
    priorities: [priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.')],
    ...overrides,
  });

/** Assessment and two of three priorities carry numbers the audit never produced. */
const lossyAnswer = answer({
  executive_assessment: { ...assessment, short_summary: 'Цена скрыта на 123456 страницах.' },
  priorities: [
    priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.'),
    priority(2, 'Показать тарифы', 'Вынести 654321 тарифов на страницу.'),
    priority(3, 'Добавить условия', 'Описать 777777 условий оплаты.'),
  ],
});

const repairedAnswer = answer({
  priorities: [
    priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.'),
    priority(2, 'Показать тарифы', 'Вынести тарифы на целевую страницу.'),
  ],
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

class FakeLlm implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId = 'openrouter-routing@test/strong=fake';
  readonly requests: LlmRequest[] = [];
  constructor(private readonly replies: (string | Error)[]) {}

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const reply = this.replies[this.requests.length - 1] ?? this.replies.at(-1) ?? '{}';
    if (reply instanceof Error) throw reply;
    return { text: reply, usage };
  }
}

const run = (llm: FakeLlm) =>
  runStrategicAnalysis(cp4AuditResult(), {
    llm,
    logger: nullLogger,
    profile: getProfile('quick'),
  });

const withAnalysis = (data: Awaited<ReturnType<typeof run>>['data']): AuditResult => ({
  ...cp4AuditResult(),
  strategic_analysis: { status: 'ok', data, stage: 'AI_ANALYST', completed_at: null },
});

const lossGate = (result: AuditResult) =>
  runReportQualityGates(result).checks.find(
    (check) => check.code === 'analyst_validation_loss_handled',
  );

describe('P1 · analyst repair after validation loss', () => {
  it('asks for a targeted repair when the guard removes a structural share of the answer', async () => {
    const llm = new FakeLlm([lossyAnswer, repairedAnswer]);
    const outcome = await run(llm);

    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]!.system).toContain('ПОВТОРНАЯ ПОПЫТКА');
    const repairInput = JSON.parse(llm.requests[1]!.user) as Record<string, unknown>;
    expect(Object.keys(repairInput).sort()).toEqual(['accepted', 'audit', 'rejected', 'restore']);
    expect(repairInput['restore']).toEqual(
      expect.arrayContaining(['executive_assessment', 'priorities']),
    );
    const rejected = repairInput['rejected'] as { path: string; reason: string }[];
    const paths = rejected.map((entry) => entry.path);
    expect(paths.some((path) => path.startsWith('executive_assessment'))).toBe(true);
    expect(paths).toEqual(expect.arrayContaining(['priorities[1]', 'priorities[2]']));
    expect(rejected.every((entry) => entry.reason !== '')).toBe(true);
    // The invented numbers themselves are not sent back to the model.
    expect(llm.requests[1]!.user).not.toContain('654321');

    const data = outcome.data;
    expect(data.analysis_status).toBe('completed');
    expect(data.validation.repair).toMatchObject({ needed: true, outcome: 'improved' });
    expect(data.validation.repair?.reasons).toEqual(
      expect.arrayContaining(['section_lost:executive_assessment', 'priorities_below_minimum']),
    );
    expect(data.executive_assessment).not.toBeNull();
    expect(data.priorities.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(data.usage.repair_requests).toBe(1);
    expect(outcome.llmUsage.map((entry) => entry.attempt)).toEqual(['initial', 'repair']);
    expect(lossGate(withAnalysis(data))?.passed).toBe(true);
  });

  it('spends no repair on a small loss', async () => {
    const llm = new FakeLlm([
      answer({
        priorities: [
          priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.'),
          priority(2, 'Показать тарифы', 'Вынести тарифы на целевую страницу.'),
          priority(3, 'Добавить условия', 'Описать 777777 условий оплаты.'),
        ],
      }),
    ]);
    const outcome = await run(llm);

    expect(llm.requests).toHaveLength(1);
    expect(outcome.data.validation.repair).toMatchObject({ needed: false, outcome: 'not_needed' });
    expect(outcome.data.priorities).toHaveLength(2);
    expect(outcome.data.validation.dropped.map((entry) => entry.code)).toContain('invented_number');
    expect(lossGate(withAnalysis(outcome.data))?.passed).toBe(true);
  });

  it('keeps what the first answer proved when the repair fails, and invents nothing', async () => {
    for (const second of ['не могу ответить', new AppError('PROVIDER_TIMEOUT', 'slow')]) {
      const llm = new FakeLlm([lossyAnswer, second]);
      const outcome = await run(llm);
      const data = outcome.data;

      expect(llm.requests).toHaveLength(2);
      expect(data.analysis_status).toBe('completed');
      expect(data.validation.repair?.outcome).toBe(
        second instanceof Error ? 'failed' : 'not_improved',
      );
      // Only what survived the guard: one cause, one priority, no assessment made up to fill in.
      expect(data.executive_assessment).toBeNull();
      expect(data.root_causes).toHaveLength(1);
      expect(data.priorities.map((entry) => entry.title)).toEqual(['Раскрыть цену']);
      expect(lossGate(withAnalysis(data))?.passed).toBe(true);
    }
  });
});
