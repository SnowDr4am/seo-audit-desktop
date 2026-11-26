import { describe, expect, it } from 'vitest';
import { ANALYST_PROMPT_VERSION, getProfile } from '@scanner/config';
import { AppError, hashJson, nullLogger } from '@scanner/shared';
import type {
  LlmProviderPort,
  LlmRequest,
  LlmResponse,
  ProviderCacheEntry,
  ProviderCachePort,
} from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildAnalystInput } from '../src/stages/analyst/input.js';
import { runStrategicAnalysis } from '../src/stages/analyst/run.js';

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';

const validAnswer = JSON.stringify({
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
  modelId: 'claude-sonnet-5',
  inputTokens: 5000,
  outputTokens: 800,
  cachedInputTokens: null,
  creditsReported: null,
  costUsd: 0.036,
  costBasis: 'estimated' as const,
  pricingSnapshotVersion: 'openrouter-pricing@none',
};

class FakeLlm implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId = 'openrouter-routing@test/strong=fake-model';
  readonly requests: LlmRequest[] = [];
  constructor(private readonly replies: (string | Error)[]) {}

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const reply = this.replies[this.requests.length - 1] ?? this.replies.at(-1) ?? '{}';
    if (reply instanceof Error) throw reply;
    return { text: reply, usage };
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

const deps = (llm: LlmProviderPort | null, cache?: ProviderCachePort) => ({
  llm,
  logger: nullLogger,
  profile: getProfile('quick'),
  cache,
});

describe('strategic analysis run', () => {
  it('spends exactly one call on a valid answer', async () => {
    const llm = new FakeLlm([validAnswer]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(llm));

    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.modelClass).toBe('strong');
    expect(outcome.data.analysis_status).toBe('completed');
    expect(outcome.data.usage.live_executions).toBe(1);
    expect(outcome.data.usage.repair_requests).toBe(0);
    expect(outcome.llmUsage).toHaveLength(1);
    expect(outcome.llmUsage[0]!.stage).toBe('AI_ANALYST');
  });

  it('sends the compact bundle and never HTML', async () => {
    const llm = new FakeLlm([validAnswer]);
    await runStrategicAnalysis(cp4AuditResult(), deps(llm));

    const sent = llm.requests[0]!.user;
    expect(sent).toContain('analyst_input@5');
    expect(sent).not.toMatch(/<\/?[a-z][^>]*>/i);
  });

  it('repairs at most once and then gives up', async () => {
    const llm = new FakeLlm(['не могу', 'тоже не могу', 'и ещё раз']);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(llm));

    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]!.system).toContain('ПОВТОРНАЯ ПОПЫТКА');
    expect(outcome.data.analysis_status).toBe('failed');
    expect(outcome.data.validation.repair_attempts).toBe(1);
  });

  it('accepts a repaired answer on the second call', async () => {
    const llm = new FakeLlm(['мусор', validAnswer]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(llm));

    expect(llm.requests).toHaveLength(2);
    expect(outcome.data.analysis_status).toBe('completed');
    expect(outcome.data.validation.status).toBe('repaired');
    expect(outcome.data.usage.repair_requests).toBe(1);
  });

  it('serves a second identical audit from the cache without a call', async () => {
    const cache = memoryCache();
    const first = new FakeLlm([validAnswer]);
    await runStrategicAnalysis(cp4AuditResult(), deps(first, cache));
    expect(cache.rows.size).toBe(1);

    const second = new FakeLlm([validAnswer]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(second, cache));

    expect(second.requests).toHaveLength(0);
    expect(outcome.data.analysis_status).toBe('completed');
    expect(outcome.data.from_cache).toBe(true);
    expect(outcome.data.usage.cache_hits).toBe(1);
    expect(outcome.data.usage.live_executions).toBe(0);
    expect(outcome.llmUsage).toHaveLength(0);
    expect(outcome.data.root_causes).toHaveLength(1);
  });

  it('degrades to "unavailable" when no model is configured', async () => {
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(null));

    expect(outcome.data.analysis_status).toBe('unavailable');
    expect(outcome.data.reason_code).toBe('provider_not_configured');
    expect(outcome.data.root_causes).toHaveLength(0);
    expect(outcome.llmUsage).toHaveLength(0);
    // The input was still built, so the audit can say what it would have asked about.
    expect(outcome.data.input_bytes).toBeGreaterThan(0);
  });

  it('degrades to "failed" when the provider errors, and stops asking', async () => {
    const llm = new FakeLlm([new AppError('PROVIDER_UNAVAILABLE', 'boom')]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(llm));

    expect(llm.requests).toHaveLength(1);
    expect(outcome.data.analysis_status).toBe('failed');
    expect(outcome.data.reason_code).toBe('provider_error');
  });

  /**
   * A key the provider refuses and a model the account cannot reach are both "this could
   * never have run here", which is an account problem, not an execution that went wrong.
   */
  it('calls a refused key and an unreachable model "unavailable", not "failed"', async () => {
    const refused = new FakeLlm([new AppError('PROVIDER_AUTH_FAILED', 'not authorized')]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(refused));

    expect(outcome.data.analysis_status).toBe('unavailable');
    expect(outcome.data.reason_code).toBe('provider_not_authorized');
    // The key itself never reaches the stored analysis, whatever the provider said.
    expect(JSON.stringify(outcome.data)).not.toContain('not authorized');

    const missing = new FakeLlm([new AppError('PROVIDER_MODEL_UNAVAILABLE', 'not supported')]);
    const second = await runStrategicAnalysis(cp4AuditResult(), deps(missing));
    expect(second.data.analysis_status).toBe('unavailable');
    expect(second.data.reason_code).toBe('model_unavailable');

    // A model the routing refuses is a configuration problem, not an account problem.
    const unrouted = new FakeLlm([
      new AppError('PROVIDER_MODEL_UNAVAILABLE', 'not routed', { reason: 'model_not_supported' }),
    ]);
    const third = await runStrategicAnalysis(cp4AuditResult(), deps(unrouted));
    expect(third.data.analysis_status).toBe('unavailable');
    expect(third.data.reason_code).toBe('model_not_supported');
  });

  it('keeps "failed" for a provider that answered and could not be used', async () => {
    const timedOut = new FakeLlm([new AppError('PROVIDER_TIMEOUT', 'slow')]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(timedOut));

    expect(outcome.data.analysis_status).toBe('failed');
    expect(outcome.data.reason_code).toBe('provider_timeout');
  });

  it('drops the causal sentence and still completes', async () => {
    const causal = JSON.parse(validAnswer) as Record<string, unknown>;
    causal['executive_assessment'] = {
      short_summary:
        'На сайте отсутствуют выделенные посадочные для части подтверждённого спроса. ' +
        'Видимость ограничена из-за отсутствия выделенных посадочных.',
      readiness: 'early',
      main_constraint: 'Покрытие подтверждённого спроса',
    };
    const cache = memoryCache();
    const llm = new FakeLlm([JSON.stringify(causal)]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), deps(llm, cache));

    expect(llm.requests).toHaveLength(1);
    expect(outcome.data.analysis_status).toBe('completed');
    expect(outcome.data.root_causes).toHaveLength(1);
    expect(outcome.data.priorities).toHaveLength(1);
    expect(outcome.data.executive_assessment!.short_summary).not.toContain('из-за');
    expect(outcome.data.validation.dropped.map((entry) => entry.code)).toContain(
      'unsupported_causal_claim',
    );
    // What is remembered is what was cleaned, so a later reopen cannot resurrect the claim.
    const stored = [...cache.rows.values()][0]!.payload as Record<string, unknown>;
    expect(JSON.stringify(stored['answer'])).not.toContain('из-за');
  });

  /**
   * A row stored before the executive causal guard existed was accepted under rules that no
   * longer hold; it must be re-asked, not re-served.
   */
  it('will not serve an answer validated under the previous guard semantics', async () => {
    const cache = memoryCache();
    const audit = cp4AuditResult();
    const llm = new FakeLlm([validAnswer]);
    const legacyKey = `analyst:${hashJson({
      bundle: buildAnalystInput(audit),
      prompt: ANALYST_PROMPT_VERSION,
      routing: llm.routingId,
      modelClass: 'strong',
    })}`;

    cache.rows.set(legacyKey, {
      provider: 'openrouter',
      operation: 'llm.ai-analyst',
      payload: {
        version: 'ai_analyst@1',
        provider: 'openrouter',
        modelId: 'legacy-model',
        answer: {
          ...(JSON.parse(validAnswer) as Record<string, unknown>),
          executive_assessment: {
            short_summary: 'Видимость ограничена из-за отсутствия выделенных посадочных.',
            readiness: 'early',
            main_constraint: 'Нет посадочных',
          },
          secondary_observations: [],
          uncertainties: [],
          do_not_conclude: [],
        },
        validation: { status: 'ok', repair_attempts: 0, dropped: [] },
      },
      fetchedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2030-01-01T00:00:00.000Z',
    });

    const outcome = await runStrategicAnalysis(audit, deps(llm, cache));

    expect(llm.requests).toHaveLength(1);
    expect(outcome.data.from_cache).toBe(false);
    expect(outcome.data.model_id).not.toBe('legacy-model');
    expect(JSON.stringify(outcome.data.executive_assessment)).not.toContain('из-за');
  });

  /**
   * The same rule one guard generation later: a row keyed at `analyst-guard@2` passed checks
   * that did not yet know overlap from cannibalization, so it is re-asked rather than served.
   */
  it('will not serve an answer keyed at the previous guard version', async () => {
    const cache = memoryCache();
    const audit = cp4AuditResult();
    const llm = new FakeLlm([validAnswer]);
    const previousKey = `analyst:${hashJson({
      bundle: buildAnalystInput(audit),
      prompt: ANALYST_PROMPT_VERSION,
      guard: 'analyst-guard@2',
      routing: llm.routingId,
      modelClass: 'strong',
    })}`;

    cache.rows.set(previousKey, {
      provider: 'openrouter',
      operation: 'llm.ai-analyst',
      payload: {
        version: 'ai_analyst@1',
        provider: 'openrouter',
        modelId: 'guard-2-model',
        answer: {
          ...(JSON.parse(validAnswer) as Record<string, unknown>),
          secondary_observations: [],
          uncertainties: [],
          do_not_conclude: [],
        },
        validation: { status: 'ok', repair_attempts: 0, dropped: [] },
      },
      fetchedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2030-01-01T00:00:00.000Z',
    });

    const outcome = await runStrategicAnalysis(audit, deps(llm, cache));

    expect(llm.requests).toHaveLength(1);
    expect(outcome.data.from_cache).toBe(false);
    expect(outcome.data.model_id).not.toBe('guard-2-model');
  });

  it('ignores a cache row written by another version of the analysis', async () => {
    const cache = memoryCache();
    const llm = new FakeLlm([validAnswer]);
    await runStrategicAnalysis(cp4AuditResult(), deps(llm, cache));

    const [key, entry] = [...cache.rows.entries()][0]!;
    cache.rows.set(key, {
      ...entry,
      payload: { ...(entry.payload as Record<string, unknown>), version: 'ai_analyst@0' },
    });

    const next = new FakeLlm([validAnswer]);
    await runStrategicAnalysis(cp4AuditResult(), deps(next, cache));
    expect(next.requests).toHaveLength(1);
  });
});
