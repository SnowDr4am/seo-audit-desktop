/** OpenRouter catalogue verified against https://openrouter.ai/api/v1/models on 2026-10-01. */
export const OPENROUTER_ROUTING_VERSION = 'openrouter-routing@1';
export const OPENROUTER_PRICING_SNAPSHOT_VERSION = 'openrouter-pricing@2026-10-01';
export const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';

export type OpenRouterReasoningEffort = 'low' | 'high';

export type OpenRouterModelRoute = {
  modelId: string;
  displayName: string;
  reasoningEfforts: readonly OpenRouterReasoningEffort[];
  estimatedUsdPerMillionInput: number;
  estimatedUsdPerMillionOutput: number;
};

export const OPENROUTER_SELECTABLE_MODEL_IDS = [
  'anthropic/claude-sonnet-5.5',
  'anthropic/claude-opus-5.5',
  'google/gemini-3.1-pro-preview',
] as const;
export const OPENROUTER_PRODUCTION_MODEL = OPENROUTER_SELECTABLE_MODEL_IDS[0];

const route = (
  modelId: string,
  displayName: string,
  input: number,
  output: number,
): OpenRouterModelRoute => ({
  modelId,
  displayName,
  reasoningEfforts: ['low', 'high'],
  estimatedUsdPerMillionInput: input,
  estimatedUsdPerMillionOutput: output,
});

/** Explicit selection only. OpenRouter may fail over between hosts, but never between models. */
export const openRouterModels: Record<string, OpenRouterModelRoute> = Object.fromEntries(
  [
    route('anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5', 2, 10),
    route('anthropic/claude-opus-5.5', 'Claude Opus 5.5', 4, 20),
    route('google/gemini-3.1-pro-preview', 'Gemini 3.1 Pro', 2, 12),
  ].map((model) => [model.modelId, model]),
);

export const llmModelDisplayNames: Record<string, string> = Object.fromEntries(
  Object.values(openRouterModels).map((model) => [model.modelId, model.displayName]),
);

export const openRouterClasses: Record<
  'cheap' | 'strong',
  { maxOutputTokens: number; reasoningEffort: OpenRouterReasoningEffort }
> = {
  cheap: { maxOutputTokens: 2048, reasoningEffort: 'low' },
  strong: { maxOutputTokens: 4096, reasoningEffort: 'high' },
};

export type OpenRouterModelResolution =
  | { ok: true; route: OpenRouterModelRoute }
  | { ok: false; requested: string; reasonCode: 'model_not_supported' };

export const resolveOpenRouterModel = (
  override: string | null | undefined,
): OpenRouterModelResolution => {
  const requested = override?.trim() || OPENROUTER_PRODUCTION_MODEL;
  const selected = Object.hasOwn(openRouterModels, requested)
    ? openRouterModels[requested]
    : undefined;
  return selected === undefined
    ? { ok: false, requested, reasonCode: 'model_not_supported' }
    : { ok: true, route: selected };
};

export const openRouterRoutingId = (modelId: string): string =>
  `${OPENROUTER_ROUTING_VERSION}/model=${modelId}/effort=${openRouterClasses.cheap.reasoningEffort},${openRouterClasses.strong.reasoningEffort}`;

export const openRouterConfig = {
  routingVersion: OPENROUTER_ROUTING_VERSION,
  pricingSnapshotVersion: OPENROUTER_PRICING_SNAPSHOT_VERSION,
  base: OPENROUTER_API_BASE,
  timeoutMs: 45_000,
  minIntervalMs: 600,
};
