/**
 * The LLM port. `audit-core` asks for a logical model class and gets text back; it never
 * learns an endpoint, a model id or a payload shape, so swapping the provider is a change in
 * the composition root alone (ADR-0007, CP3 § 8).
 */
export type LlmModelClass = 'cheap' | 'strong';

export type LlmRequest = {
  /** Versioned skill name; carried into `llm_usage` so a cost can be traced to a purpose. */
  skill: string;
  promptVersion: string;
  modelClass: LlmModelClass;
  system: string;
  user: string;
  maxOutputTokens: number;
  /** JSON Schema the answer must satisfy, when the transport supports structured output. */
  responseSchema?: Record<string, unknown>;
  /** Deadline for this one request, when it must be shorter than the provider's default. */
  timeoutMs?: number;
};

export type LlmUsageReport = {
  modelId: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedInputTokens: number | null;
  /** What the provider says it charged. Absent providers leave this null. */
  creditsReported: number | null;
  costUsd: number;
  costBasis: 'provider_reported' | 'estimated';
  pricingSnapshotVersion: string;
};

export type LlmResponse = {
  text: string;
  usage: LlmUsageReport;
};

/** Which model answers, stated once for the audit metadata. Never a per-call choice. */
export type LlmModelMeta = {
  provider: string;
  modelId: string;
  /** Effort of the analyst-class call; `reasoningEffortByClass` when the classes differ. */
  reasoningEffort: string | null;
  reasoningEffortByClass?: Record<LlmModelClass, string | null>;
  /** `null` when the parameter is not sent at all. */
  temperature: number | null;
  routingVersion: string;
};

export interface LlmProviderPort {
  readonly id: string;
  readonly model?: LlmModelMeta;
  /**
   * Opaque identity of the provider's current routing. A caller may hash it into a cache key
   * but must not parse it: which model a class resolves to stays the provider's business.
   */
  readonly routingId: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}
