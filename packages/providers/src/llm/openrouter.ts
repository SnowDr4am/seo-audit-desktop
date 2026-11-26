import {
  OPENROUTER_ROUTING_VERSION,
  openRouterClasses,
  openRouterConfig,
  openRouterRoutingId,
  resolveOpenRouterModel,
  type OpenRouterModelRoute,
} from '@scanner/config';
import {
  AppError,
  type LlmModelMeta,
  type LlmProviderPort,
  type LlmRequest,
  type LlmResponse,
  type LlmUsageReport,
  type Logger,
} from '@scanner/shared';
import { defaultRetryPolicy, ProviderHttp, RateLimiter } from '../http.js';

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asInt = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;

export type OpenRouterLlmOptions = {
  apiKey: string;
  logger: Logger;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  model?: string | null;
  maxAttempts?: number;
};

const effortOf = (route: OpenRouterModelRoute, modelClass: 'cheap' | 'strong') =>
  route.reasoningEfforts.includes(openRouterClasses[modelClass].reasoningEffort)
    ? openRouterClasses[modelClass].reasoningEffort
    : null;

const metaOf = (route: OpenRouterModelRoute): LlmModelMeta => ({
  provider: 'openrouter',
  modelId: route.modelId,
  reasoningEffort: effortOf(route, 'strong'),
  reasoningEffortByClass: {
    cheap: effortOf(route, 'cheap'),
    strong: effortOf(route, 'strong'),
  },
  temperature: null,
  routingVersion: OPENROUTER_ROUTING_VERSION,
});

export class OpenRouterLlmProvider implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId: string;
  readonly model: LlmModelMeta;
  private readonly http: ProviderHttp;
  private readonly route: OpenRouterModelRoute;

  constructor(private readonly options: OpenRouterLlmOptions) {
    if (options.apiKey.trim() === '') {
      throw new AppError('PROVIDER_NOT_CONFIGURED', 'OpenRouter API key is not configured', {
        provider: 'openrouter',
      });
    }
    const resolution = resolveOpenRouterModel(options.model);
    if (!resolution.ok) {
      throw new AppError('PROVIDER_MODEL_UNAVAILABLE', 'The configured model is not routed', {
        provider: 'openrouter',
        reason: resolution.reasonCode,
        model: resolution.requested,
      });
    }
    this.route = resolution.route;
    this.http = new ProviderHttp({
      provider: 'openrouter',
      logger: options.logger,
      rateLimiter: new RateLimiter(openRouterConfig.minIntervalMs),
      retry: {
        ...defaultRetryPolicy,
        maxAttempts: options.maxAttempts ?? defaultRetryPolicy.maxAttempts,
      },
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });
    this.routingId = openRouterRoutingId(this.route.modelId);
    this.model = metaOf(this.route);
  }

  private static estimateUsd(
    route: OpenRouterModelRoute,
    input: number | null,
    output: number | null,
  ) {
    return (
      ((input ?? 0) / 1_000_000) * route.estimatedUsdPerMillionInput +
      ((output ?? 0) / 1_000_000) * route.estimatedUsdPerMillionOutput
    );
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const settings = openRouterClasses[request.modelClass];
    const effort = effortOf(this.route, request.modelClass);
    const response = await this.http.json({
      url: `${openRouterConfig.base}/chat/completions`,
      method: 'POST',
      body: {
        model: this.route.modelId,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        max_tokens: Math.min(request.maxOutputTokens, settings.maxOutputTokens),
        stream: false,
        ...(effort === null ? {} : { reasoning: { effort } }),
        ...(request.responseSchema === undefined
          ? {}
          : {
              response_format: {
                type: 'json_schema',
                json_schema: {
                  name: request.skill.replace(/[^a-zA-Z0-9_-]/g, '_'),
                  strict: true,
                  schema: request.responseSchema,
                },
              },
            }),
      },
      headers: {
        authorization: `Bearer ${this.options.apiKey}`,
        'x-title': 'CEO Scanner',
      },
      timeoutMs: request.timeoutMs ?? this.options.timeoutMs ?? openRouterConfig.timeoutMs,
      operation: `llm.${request.skill}`,
    });

    const payload = asRecord(response.body);
    const message = asRecord(asRecord(asArray(payload['choices'])[0])['message']);
    const text = typeof message['content'] === 'string' ? message['content'] : '';
    if (text.trim() === '') {
      throw new AppError('PROVIDER_RESPONSE_INVALID', 'Model returned an empty answer', {
        provider: 'openrouter',
        skill: request.skill,
      });
    }

    const usageRecord = asRecord(payload['usage']);
    const inputTokens = asInt(usageRecord['prompt_tokens']);
    const outputTokens = asInt(usageRecord['completion_tokens']);
    const cachedInputTokens = asInt(
      asRecord(usageRecord['prompt_tokens_details'])['cached_tokens'],
    );
    const reportedCost =
      typeof usageRecord['cost'] === 'number' && Number.isFinite(usageRecord['cost'])
        ? usageRecord['cost']
        : null;
    const usage: LlmUsageReport = {
      modelId: this.route.modelId,
      inputTokens,
      outputTokens,
      cachedInputTokens,
      creditsReported: null,
      costUsd:
        reportedCost ?? OpenRouterLlmProvider.estimateUsd(this.route, inputTokens, outputTokens),
      costBasis: reportedCost === null ? 'estimated' : 'provider_reported',
      pricingSnapshotVersion: openRouterConfig.pricingSnapshotVersion,
    };

    this.options.logger.debug('llm call', {
      provider: 'openrouter',
      skill: request.skill,
      model_class: request.modelClass,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    });
    return { text, usage };
  }
}

export const createOpenRouterLlmProvider = (
  options: OpenRouterLlmOptions | null,
): OpenRouterLlmProvider | null =>
  options === null || options.apiKey.trim() === '' ? null : new OpenRouterLlmProvider(options);
