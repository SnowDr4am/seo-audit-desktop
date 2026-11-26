import {
  ANALYST_INPUT_VERSION,
  ANALYST_PROMPT_VERSION,
  ANALYST_SKILL,
  ANALYST_VALIDATION_VERSION,
  STRATEGIC_ANALYSIS_VERSION,
  analystInputLimits,
  getAnalystBudget,
  type AuditProfile,
} from '@scanner/config';
import {
  analystLossAssessment,
  type AnalystRepairRecord,
  type AnalystValidationLoss,
  type AuditResult,
  type LlmUsageRecord,
  type StrategicAnalysisData,
} from '@scanner/report-schema';
import {
  AppError,
  hashJson,
  nowIso,
  type LlmProviderPort,
  type Logger,
  type ProviderCachePort,
} from '@scanner/shared';
import { buildAnalystInput, buildRefIndex, type AnalystInputBundle } from './input.js';
import {
  analystRepairInput,
  analystRepairSchema,
  analystResponseSchema,
  analystSystemPrompt,
  repairSectionsOf,
  type AnalystSection,
} from './prompt.js';
import { parseAnalystJson, validateAnalystAnswer, type AnalystAnswer } from './validate.js';

export type AnalystDeps = {
  /** `null` when no model is configured. The audit then completes without an analysis. */
  llm: LlmProviderPort | null;
  logger: Logger;
  profile: AuditProfile;
  /** Where a validated answer is remembered, so a rerun of the same audit costs nothing. */
  cache?: ProviderCachePort | undefined;
  now?: () => string;
  /** Milliseconds clock for the stage deadline; injectable so a slow first call can be simulated. */
  clockMs?: () => number;
};

export type AnalystOutcome = {
  data: StrategicAnalysisData;
  llmUsage: LlmUsageRecord[];
};

type Counters = {
  requests: number;
  live: number;
  cacheHits: number;
  repairs: number;
  costUsd: number;
  inputTokens: number | null;
  outputTokens: number | null;
  basis: 'provider_reported' | 'estimated' | 'none';
};

const emptyUsage = (counters: Counters): StrategicAnalysisData['usage'] => ({
  request_count: counters.requests,
  live_executions: counters.live,
  cache_hits: counters.cacheHits,
  repair_requests: counters.repairs,
  input_tokens: counters.inputTokens,
  output_tokens: counters.outputTokens,
  cost_usd: Number(counters.costUsd.toFixed(6)),
  cost_basis: counters.basis,
});

type Shell = {
  bundle: AnalystInputBundle;
  bytes: number;
  hash: string;
};

const shellOf = (result: AuditResult, routingId: string): Shell => {
  const bundle = buildAnalystInput(result);
  const serialized = JSON.stringify(bundle);
  return {
    bundle,
    bytes: Buffer.byteLength(serialized, 'utf8'),
    // The key covers the evidence, the routing *and* the guard: a different prompt, a
    // different model or a stricter validation is a different answer, and serving yesterday's
    // under today's version would be a lie. An answer accepted by the older guard is not
    // re-checked, it is re-asked.
    hash: hashJson({
      bundle,
      prompt: ANALYST_PROMPT_VERSION,
      guard: ANALYST_VALIDATION_VERSION,
      routing: routingId,
      modelClass: 'strong',
    }),
  };
};

const baseData = (
  shell: Shell,
  status: StrategicAnalysisData['analysis_status'],
  reasonCode: string | null,
  counters: Counters,
): StrategicAnalysisData => ({
  version: STRATEGIC_ANALYSIS_VERSION,
  analysis_status: status,
  reason_code: reasonCode,
  input_version: ANALYST_INPUT_VERSION,
  input_hash: shell.hash,
  input_bytes: shell.bytes,
  prompt_version: ANALYST_PROMPT_VERSION,
  provider: null,
  model_id: null,
  model_class: null,
  collected_at: null,
  from_cache: false,
  usage: emptyUsage(counters),
  executive_assessment: null,
  root_causes: [],
  priorities: [],
  secondary_observations: [],
  uncertainties: [],
  do_not_conclude: [],
  validation: { status: 'not_run', repair_attempts: 0, dropped: [], loss: null, repair: null },
});

/**
 * A refused key and an unreachable service are different problems for whoever has to fix
 * them, so the stored analysis says which one happened rather than filing both under
 * "provider error".
 */
const reasonFor = (code: string, details?: Record<string, unknown>): string => {
  if (code === 'PROVIDER_AUTH_FAILED' || code === 'PROVIDER_PERMISSION_DENIED') {
    return 'provider_not_authorized';
  }
  // A model the routing refuses and a model the account cannot reach are fixed in different
  // places — the configuration and the provider account — so they keep different reasons.
  if (code === 'PROVIDER_MODEL_UNAVAILABLE') {
    return details?.['reason'] === 'model_not_supported'
      ? 'model_not_supported'
      : 'model_unavailable';
  }
  if (code === 'PROVIDER_RATE_LIMITED') return 'provider_rate_limited';
  if (code === 'PROVIDER_TIMEOUT') return 'provider_timeout';
  return 'provider_error';
};

/**
 * `unavailable` means the analysis never could have run here: no key, no entitlement, no
 * reachable model — an operator fixes it in the account, not in the audit. `failed` is kept
 * for a provider that answered and whose answer we could not use, which is a different
 * conversation and a different fix (CP5 § 12).
 */
const NOT_REACHABLE = new Set([
  'PROVIDER_NOT_CONFIGURED',
  'PROVIDER_AUTH_FAILED',
  'PROVIDER_PERMISSION_DENIED',
  'PROVIDER_MODEL_UNAVAILABLE',
]);

const statusFor = (code: string): StrategicAnalysisData['analysis_status'] =>
  NOT_REACHABLE.has(code) ? 'unavailable' : 'failed';

const CACHE_PROVIDER = 'openrouter';
const CACHE_OPERATION = `llm.${ANALYST_SKILL}`;

type Accepted = {
  answer: AnalystAnswer;
  dropped: StrategicAnalysisData['validation']['dropped'];
  loss: AnalystValidationLoss;
  reasons: string[];
  modelId: string;
};

/** Fewer structural reasons wins; on a tie, more valid causes and priorities. */
const betterOf = (first: Accepted, second: Accepted): Accepted => {
  if (second.reasons.length !== first.reasons.length) {
    return second.reasons.length < first.reasons.length ? second : first;
  }
  const kept = (entry: Accepted): number =>
    entry.loss.valid_root_causes + entry.loss.valid_priorities;
  return kept(second) > kept(first) ? second : first;
};

const normalizedTitle = (value: unknown): string =>
  typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';

/**
 * The answer a section-scoped repair produces, as raw input for the guard: the accepted sections
 * as they were, the restored ones from the repair. A list section keeps every accepted item and
 * appends only the repair's new ones, after them — so a repair can add what was lost and cannot
 * reorder, rewrite or drop what already passed.
 */
function mergeRepair(
  accepted: AnalystAnswer | null,
  repaired: Record<string, unknown>,
  sections: AnalystSection[],
): Record<string, unknown> {
  if (accepted === null) return repaired;
  const restores = new Set(sections);
  const additions = (key: 'root_causes' | 'priorities', kept: { title: string }[]): unknown[] => {
    const seen = new Set(kept.map((item) => normalizedTitle(item.title)));
    return (Array.isArray(repaired[key]) ? (repaired[key] as unknown[]) : []).filter((item) => {
      const title = normalizedTitle((item as Record<string, unknown> | null)?.['title']);
      if (title === '' || seen.has(title)) return false;
      seen.add(title);
      return true;
    });
  };
  const causeIds = new Set(accepted.root_causes.map((cause) => cause.id));
  return {
    executive_assessment: restores.has('executive_assessment')
      ? repaired['executive_assessment']
      : accepted.executive_assessment,
    root_causes: restores.has('root_causes')
      ? [
          ...accepted.root_causes,
          ...additions('root_causes', accepted.root_causes).map((item, index) => {
            const record = item as Record<string, unknown>;
            const id = typeof record['id'] === 'string' ? record['id'] : '';
            return causeIds.has(id) || id === ''
              ? { ...record, id: `rc_repair_${index + 1}` }
              : record;
          }),
        ]
      : accepted.root_causes,
    priorities: restores.has('priorities')
      ? [
          ...accepted.priorities,
          ...additions('priorities', accepted.priorities).map((item, index) => ({
            ...(item as Record<string, unknown>),
            rank: accepted.priorities.length + index + 1,
          })),
        ]
      : accepted.priorities,
    secondary_observations: accepted.secondary_observations,
    uncertainties: accepted.uncertainties,
    do_not_conclude: accepted.do_not_conclude,
  };
}

const withDeadline = <T>(promise: Promise<T>, timeoutMs: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(new AppError('PROVIDER_TIMEOUT', 'Analyst request deadline passed', { timeoutMs })),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const FALLBACK_REASON: Partial<Record<AnalystRepairRecord['outcome'], string>> = {
  failed: 'repair_failed',
  not_improved: 'repair_not_improved',
  skipped_budget: 'repair_skipped',
};

/**
 * The whole of CP5's provider contact: one STRONG call over the compact bundle, at most one
 * bounded repair — for an answer that will not validate, or one the guard cut down past
 * `analystRepairPolicy` — and a cache that makes a rerun of the same audit free. There is
 * deliberately no call per page, per cluster, per finding or per competitor — that is the
 * difference between a fixed cost and an unbounded one (CP5 § 11).
 *
 * The repair asks only for the sections that were lost, over the slice of the evidence they
 * need, under its own smaller ceiling and deadline (`analyst_repair@2`). Every failure path ends
 * the same way: the audit keeps its deterministic results and the analysis says honestly why it
 * is absent. AI is enrichment here, never a prerequisite (CP5 § 12). A repair that fails never
 * discards what the first answer already proved.
 */
export async function runStrategicAnalysis(
  result: AuditResult,
  deps: AnalystDeps,
): Promise<AnalystOutcome> {
  const now = deps.now ?? nowIso;
  const clockMs = deps.clockMs ?? Date.now;
  const startedAt = clockMs();
  const budget = getAnalystBudget(deps.profile.id);
  const counters: Counters = {
    requests: 0,
    live: 0,
    cacheHits: 0,
    repairs: 0,
    costUsd: 0,
    inputTokens: null,
    outputTokens: null,
    basis: 'none',
  };

  const shell = shellOf(result, deps.llm?.routingId ?? 'none');

  if (shell.bytes > analystInputLimits.maxBundleBytes) {
    // A bundle this size means the builder stopped aggregating; paying for it would hide the
    // bug behind a large bill.
    deps.logger.warn('analyst input over size limit', { bytes: shell.bytes });
    return {
      data: baseData(shell, 'skipped_budget', 'input_too_large', counters),
      llmUsage: [],
    };
  }

  if (deps.llm === null) {
    return {
      data: baseData(shell, 'unavailable', 'provider_not_configured', counters),
      llmUsage: [],
    };
  }
  const llm = deps.llm;

  const index = buildRefIndex(result, shell.bundle);
  const cacheKey = `analyst:${shell.hash}`;

  const cached = deps.cache?.get(cacheKey) ?? null;
  if (cached !== null) {
    const parsed = parseCachedAnswer(cached.payload);
    if (parsed !== null) {
      counters.cacheHits = 1;
      counters.requests = 1;
      return {
        data: {
          ...baseData(shell, 'completed', null, counters),
          provider: parsed.provider,
          model_id: parsed.modelId,
          model_class: 'strong',
          collected_at: cached.fetchedAt,
          from_cache: true,
          ...parsed.answer,
          assessment_fallback:
            parsed.answer.executive_assessment === null
              ? { reason_code: 'assessment_not_validated' }
              : null,
          validation: parsed.validation,
        },
        llmUsage: [],
      };
    }
  }

  const usage: LlmUsageRecord[] = [];
  let repairAttempts = 0;
  let lastReason = 'invalid_response';
  let lastDropped: StrategicAnalysisData['validation']['dropped'] = [];
  let lastLoss: AnalystValidationLoss | null = null;
  let accepted: Accepted | null = null;
  let repairReasons: string[] = [];
  let repairOutcome: AnalystRepairRecord['outcome'] = 'not_needed';
  let repairSections: AnalystSection[] = [];
  let repairError: string | null = null;
  let repairBytes: number | null = null;
  let lastInitialDropped = 0;

  const record = (
    attempt: 'initial' | 'repair',
    outcome: 'completed' | 'failed',
    report: {
      modelId: string;
      inputTokens: number | null;
      outputTokens: number | null;
      cachedInputTokens: number | null;
      creditsReported: number | null;
      costUsd: number;
      costBasis: 'provider_reported' | 'estimated';
      pricingSnapshotVersion: string;
    },
    errorCode: string | null,
  ): void => {
    usage.push({
      stage: 'AI_ANALYST',
      skill: ANALYST_SKILL,
      prompt_version: ANALYST_PROMPT_VERSION,
      provider: 'openrouter',
      model_class: 'strong',
      model_id: report.modelId,
      request_count: 1,
      input_tokens: report.inputTokens,
      output_tokens: report.outputTokens,
      cached_input_tokens: report.cachedInputTokens,
      credits_reported: report.creditsReported,
      cost_usd: report.costUsd,
      cost_basis: report.costBasis,
      pricing_snapshot_version: report.pricingSnapshotVersion,
      occurred_at: now(),
      outcome,
      error_code: errorCode,
      attempt,
    });
  };

  const repairRecord = (needed: boolean, initialDropped: number): AnalystRepairRecord => ({
    reasons: repairReasons,
    needed,
    outcome: repairOutcome,
    initial_dropped: initialDropped,
    sections: repairSections,
    error_code: repairError,
    input_bytes: repairBytes,
  });

  const finish = (chosen: Accepted): AnalystOutcome => {
    const repairUsed = repairAttempts > 0 && repairOutcome === 'improved';
    const validation: StrategicAnalysisData['validation'] = {
      status: repairUsed || chosen.dropped.length > 0 ? 'repaired' : 'ok',
      repair_attempts: repairAttempts,
      dropped: chosen.dropped,
      loss: chosen.loss,
      repair: repairRecord(repairReasons.length > 0, repairUsed ? lastInitialDropped : 0),
    };
    const collectedAt = now();
    // An answer short of a section because the repair timed out or was skipped is not the
    // answer this evidence deserves: it is served, not remembered, so the next run asks again.
    const transient = repairOutcome === 'failed' || repairOutcome === 'skipped_budget';
    if (!transient) {
      deps.cache?.set(cacheKey, {
        provider: CACHE_PROVIDER,
        operation: CACHE_OPERATION,
        payload: {
          version: STRATEGIC_ANALYSIS_VERSION,
          provider: llm.id,
          modelId: chosen.modelId,
          answer: chosen.answer,
          validation,
        },
        fetchedAt: collectedAt,
        expiresAt: new Date(Date.parse(collectedAt) + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
    }
    return {
      data: {
        ...baseData(shell, 'completed', null, counters),
        provider: llm.id,
        model_id: chosen.modelId,
        model_class: 'strong',
        collected_at: collectedAt,
        from_cache: false,
        ...chosen.answer,
        assessment_fallback:
          chosen.answer.executive_assessment === null
            ? { reason_code: FALLBACK_REASON[repairOutcome] ?? 'assessment_not_validated' }
            : null,
        validation,
      },
      llmUsage: usage,
    };
  };

  const maxAttempts = budget.maxCalls + budget.maxRepairCalls;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const repair = attempt > 0;

    if (counters.costUsd > budget.maxCostUsd) {
      if (accepted !== null) {
        repairOutcome = 'skipped_budget';
        return finish(accepted);
      }
      return {
        data: {
          ...baseData(shell, 'skipped_budget', 'budget_exhausted', counters),
          validation: {
            status: 'rejected',
            repair_attempts: repairAttempts,
            dropped: lastDropped,
            loss: lastLoss,
            repair: null,
          },
        },
        llmUsage: usage,
      };
    }

    // The repair gets what is left of the stage, never more than its own deadline, and is not
    // started at all on a sliver: the report is better served by the first answer on time.
    const remainingMs = budget.wallClockMs - (clockMs() - startedAt);
    if (repair && remainingMs < budget.minRepairSliceMs) {
      deps.logger.warn('analyst repair skipped: stage deadline', { remainingMs });
      repairOutcome = 'skipped_budget';
      if (accepted !== null) return finish(accepted);
      break;
    }

    if (repair) {
      repairAttempts += 1;
      repairSections = repairSectionsOf(repairReasons);
    }
    const user = repair
      ? analystRepairInput({
          bundle: shell.bundle,
          accepted: accepted?.answer ?? null,
          dropped: lastDropped,
          sections: repairSections,
        })
      : JSON.stringify(shell.bundle);
    if (repair) repairBytes = Buffer.byteLength(user, 'utf8');
    const timeoutMs = repair
      ? Math.min(budget.repairRequestTimeoutMs, remainingMs)
      : budget.requestTimeoutMs;

    let text: string;
    let modelId: string;
    try {
      const response = await withDeadline(
        llm.complete({
          skill: ANALYST_SKILL,
          promptVersion: ANALYST_PROMPT_VERSION,
          modelClass: 'strong',
          system: analystSystemPrompt(repair),
          user,
          maxOutputTokens: repair ? budget.repairMaxOutputTokens : budget.maxOutputTokens,
          responseSchema: repair ? analystRepairSchema(repairSections) : analystResponseSchema,
          timeoutMs,
        }),
        timeoutMs,
      );
      text = response.text;
      modelId = response.usage.modelId;

      counters.requests += 1;
      counters.live += 1;
      if (repair) counters.repairs += 1;
      counters.costUsd += response.usage.costUsd;
      counters.inputTokens = (counters.inputTokens ?? 0) + (response.usage.inputTokens ?? 0);
      counters.outputTokens = (counters.outputTokens ?? 0) + (response.usage.outputTokens ?? 0);
      counters.basis = response.usage.costBasis;
      record(repair ? 'repair' : 'initial', 'completed', response.usage, null);
    } catch (error) {
      const appError = AppError.from(error);
      // The code, never the message: a provider message can echo back what was sent.
      deps.logger.warn('analyst call failed', { code: appError.code, attempt: attempt + 1 });
      record(
        repair ? 'repair' : 'initial',
        'failed',
        {
          modelId: llm.model?.modelId ?? '',
          inputTokens: null,
          outputTokens: null,
          cachedInputTokens: null,
          creditsReported: null,
          costUsd: 0,
          costBasis: 'estimated',
          pricingSnapshotVersion: 'none',
        },
        appError.code,
      );
      if (repair) repairError = appError.code;
      if (accepted !== null) {
        repairOutcome = 'failed';
        return finish(accepted);
      }
      return {
        data: {
          ...baseData(
            shell,
            statusFor(appError.code),
            reasonFor(appError.code, appError.details),
            counters,
          ),
          validation: {
            status: 'not_run',
            repair_attempts: repairAttempts,
            dropped: lastDropped,
            loss: lastLoss,
            repair: repair ? { ...repairRecord(true, 0), outcome: 'failed' } : null,
          },
        },
        llmUsage: usage,
      };
    }

    const parsed = parseAnalystJson(text);
    const raw =
      parsed === null
        ? null
        : repair
          ? mergeRepair(accepted?.answer ?? null, parsed, repairSections)
          : parsed;
    const validated = raw === null ? null : validateAnalystAnswer(raw, index);
    if (validated === null || !validated.ok) {
      lastReason = validated === null ? 'unparsable_response' : validated.reason;
      if (validated !== null && !(repair && accepted !== null)) {
        lastDropped = validated.dropped;
        lastLoss = validated.loss;
      }
      if (accepted !== null) {
        repairOutcome = 'not_improved';
        return finish(accepted);
      }
      if (!repair) {
        repairReasons = ['invalid_answer'];
        repairOutcome = 'failed';
      }
      continue;
    }

    const assessment = analystLossAssessment(validated.loss);
    const candidate: Accepted = {
      answer: validated.answer,
      dropped: validated.dropped,
      loss: validated.loss,
      reasons: assessment.reasons,
      modelId,
    };

    if (repair) {
      if (accepted === null) {
        // The first answer was unusable; the repaired one is the analysis.
        repairOutcome = 'improved';
        lastInitialDropped = lastDropped.length;
        return finish(candidate);
      }
      const chosen = betterOf(accepted, candidate);
      repairOutcome = chosen === candidate ? 'improved' : 'not_improved';
      if (chosen === candidate) lastInitialDropped = accepted.dropped.length;
      return finish(chosen);
    }

    accepted = candidate;
    lastDropped = validated.dropped;
    lastLoss = validated.loss;
    if (!assessment.needed || budget.maxRepairCalls === 0) {
      repairReasons = assessment.reasons;
      repairOutcome = assessment.needed ? 'skipped_budget' : 'not_needed';
      return finish(accepted);
    }
    repairReasons = assessment.reasons;
  }

  if (accepted !== null) return finish(accepted);
  return {
    data: {
      ...baseData(shell, 'failed', lastReason, counters),
      validation: {
        status: 'rejected',
        repair_attempts: repairAttempts,
        dropped: lastDropped,
        loss: lastLoss,
        repair:
          repairReasons.length === 0
            ? null
            : {
                ...repairRecord(true, 0),
                outcome: repairOutcome === 'skipped_budget' ? 'skipped_budget' : 'failed',
              },
      },
    },
    llmUsage: usage,
  };
}

type CachedAnalyst = {
  provider: string;
  modelId: string;
  answer: AnalystAnswer;
  validation: StrategicAnalysisData['validation'];
};

/**
 * A cached answer was validated when it was stored, but it is still read back defensively:
 * a cache row is data on disk, and a malformed one must degrade to a fresh call rather than
 * flow into a report unchecked.
 */
function parseCachedAnswer(payload: unknown): CachedAnalyst | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as Record<string, unknown>;
  if (record['version'] !== STRATEGIC_ANALYSIS_VERSION) return null;
  const answer = record['answer'];
  const validation = record['validation'];
  if (typeof answer !== 'object' || answer === null) return null;
  if (typeof validation !== 'object' || validation === null) return null;
  const stored = validation as StrategicAnalysisData['validation'];
  return {
    provider: typeof record['provider'] === 'string' ? record['provider'] : 'openrouter',
    modelId: typeof record['modelId'] === 'string' ? record['modelId'] : '',
    answer: answer as AnalystAnswer,
    validation: { ...stored, loss: stored.loss ?? null, repair: stored.repair ?? null },
  };
}
