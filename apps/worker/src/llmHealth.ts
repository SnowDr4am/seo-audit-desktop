import {
  OPENROUTER_PRODUCTION_MODEL,
  OPENROUTER_SELECTABLE_MODEL_IDS,
  openRouterClasses,
  openRouterModels,
} from '@scanner/config';
import { createOpenRouterLlmProvider } from '@scanner/providers';
import { AppError, type Logger } from '@scanner/shared';

// This is an availability probe, not an analysis. Current routes normally answer in a few
// seconds; a bounded timeout plus one retry tolerates a transient route failure without making
// the modal wait for several minutes when OpenRouter is actually unreachable.
export const LLM_HEALTH_TIMEOUT_MS = 30_000;
export const LLM_HEALTH_MAX_OUTPUT_TOKENS = 512;

export const llmCatalogue = {
  defaultModelId: OPENROUTER_PRODUCTION_MODEL,
  timeoutMs: LLM_HEALTH_TIMEOUT_MS,
  models: OPENROUTER_SELECTABLE_MODEL_IDS.map((modelId) => ({
    modelId,
    model: openRouterModels[modelId]!.displayName,
  })),
};

/** Only the explicit UI catalogue is accepted over IPC. null means an audit without AI. */
export function resolveAuditModel(value: unknown): string | null {
  if (value === null) return null;
  if (value === undefined) return OPENROUTER_PRODUCTION_MODEL;
  if (typeof value === 'string' && llmCatalogue.models.some((m) => m.modelId === value)) {
    return value;
  }
  throw new AppError('PROVIDER_MODEL_UNAVAILABLE', 'Choose a supported model', {
    provider: 'openrouter',
    reason: 'model_not_supported',
  });
}

export type LlmCheckResult = {
  modelId: string;
  model: string;
  configured: boolean;
  available: boolean;
  checkedAt: string;
  reason:
    | 'ok'
    | 'not_configured'
    | 'model_unavailable'
    | 'auth_failed'
    | 'permission_denied'
    | 'rate_limited'
    | 'timeout'
    | 'invalid_response'
    | 'unreachable';
};

/** A new service on credential reload also discards every cached result for the old key. */
export function createLlmHealth(options: {
  apiKey: string | null;
  logger: Logger;
  fetchImpl?: typeof fetch;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const pending = new Map<string, Promise<LlmCheckResult>>();

  const probe = async (modelId: string): Promise<LlmCheckResult> => {
    let reason: LlmCheckResult['reason'] = 'not_configured';
    if (options.apiKey !== null) {
      try {
        const provider = createOpenRouterLlmProvider({
          apiKey: options.apiKey,
          logger: options.logger,
          model: modelId,
          // One retry is enough to distinguish a transient route/transport failure from an
          // unavailable model. This check runs only after the user presses Scan.
          maxAttempts: 2,
          ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        });
        if (provider !== null) {
          await provider.complete({
            skill: 'llm-preflight',
            promptVersion: 'llm-preflight@2',
            modelClass: 'cheap',
            system: 'Reply with the single word OK.',
            user: 'Check availability.',
            // Reasoning tokens share this budget with the visible answer. 512 is enough for the
            // low-effort routes while avoiding a full 2K-token analyst allowance per probe.
            maxOutputTokens: Math.min(
              LLM_HEALTH_MAX_OUTPUT_TOKENS,
              openRouterClasses.cheap.maxOutputTokens,
            ),
            timeoutMs: LLM_HEALTH_TIMEOUT_MS,
          });
          reason = 'ok';
        }
      } catch (error) {
        const code = AppError.from(error).code;
        reason =
          code === 'PROVIDER_MODEL_UNAVAILABLE'
            ? 'model_unavailable'
            : code === 'PROVIDER_AUTH_FAILED'
              ? 'auth_failed'
              : code === 'PROVIDER_PERMISSION_DENIED'
                ? 'permission_denied'
                : code === 'PROVIDER_RATE_LIMITED'
                  ? 'rate_limited'
                  : code === 'PROVIDER_TIMEOUT'
                    ? 'timeout'
                    : code === 'PROVIDER_RESPONSE_INVALID'
                      ? 'invalid_response'
                      : 'unreachable';
        options.logger.warn('llm preflight failed', { modelId, code, reason });
      }
    }
    return {
      modelId,
      model: openRouterModels[modelId]!.displayName,
      configured: options.apiKey !== null && options.apiKey.trim() !== '',
      available: reason === 'ok',
      checkedAt: new Date(now()).toISOString(),
      reason,
    };
  };

  return {
    check(modelId: string): Promise<LlmCheckResult> {
      resolveAuditModel(modelId);
      const running = pending.get(modelId);
      if (running !== undefined) return running;
      const checking = probe(modelId).finally(() => pending.delete(modelId));
      pending.set(modelId, checking);
      return checking;
    },
  };
}
