import type { SearchIntent } from '@scanner/config';
import { SEARCH_INTENTS } from '@scanner/config';
import type { LlmUsageRecord } from '@scanner/report-schema';
import {
  AppError,
  hashJson,
  type LlmProviderPort,
  type Logger,
  type ProviderCachePort,
} from '@scanner/shared';

/**
 * The only place CP3 asks a model anything. It is used exactly where deterministic rules
 * genuinely could not decide — an ambiguous intent, an ambiguous relevance call — and it is
 * never asked for a frequency, a position, a URL, a domain or a count: those are provider
 * evidence, and a model producing them would be inventing data (CP3 § 7).
 *
 * The model never sees HTML. It sees a list of short queries and the site's topic labels.
 */
const INTENT_PROMPT_VERSION = 'search-intent@1';
const RELEVANCE_PROMPT_VERSION = 'keyword-relevance@1';

const INTENT_SYSTEM = [
  'Ты классифицируешь поисковые запросы по намерению пользователя.',
  'Отвечай строго JSON без пояснений: {"items":[{"q":"<запрос>","intent":"<intent>"}]}.',
  'Допустимые intent: informational, commercial, transactional, navigational, tool_action, local, mixed, unknown.',
  'tool_action — пользователь хочет выполнить действие онлайн-инструментом (сделать, сгенерировать, оживить, обработать).',
  'Не придумывай запросы, которых нет во входных данных. Не оценивай частотность и позиции.',
  'Если намерение неочевидно — отвечай unknown, а не угадывай.',
].join(' ');

const RELEVANCE_SYSTEM = [
  'Ты решаешь, относится ли поисковый запрос к тематике сайта.',
  'Отвечай строго JSON без пояснений: {"items":[{"q":"<запрос>","relevant":true|false}]}.',
  'Опирайся только на переданные тематики сайта и сам запрос. Ничего не досочиняй.',
  'Если сомневаешься — отвечай false только когда запрос явно о другой предметной области.',
].join(' ');

/**
 * The response contracts, sent as `response_format`. OpenRouter relays them without enforcing them
 * so `parseItems` below remains the final trust boundary.
 */
const itemsSchema = (value: Record<string, unknown>): Record<string, unknown> => ({
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['q', ...Object.keys(value)],
        properties: { q: { type: 'string' }, ...value },
      },
    },
  },
});

export const INTENT_RESPONSE_SCHEMA = itemsSchema({
  intent: { type: 'string', enum: [...SEARCH_INTENTS] },
});

export const RELEVANCE_RESPONSE_SCHEMA = itemsSchema({ relevant: { type: 'boolean' } });

const parseItems = (text: string): { q: string; value: unknown }[] => {
  // Models sometimes wrap JSON in a fence even when asked not to; the payload is what counts.
  const cleaned = text
    .replace(/^```(?:json)?/m, '')
    .replace(/```$/m, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return [];
  }
  const record =
    typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const items = Array.isArray(record['items']) ? record['items'] : [];
  return items.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const entry = item as Record<string, unknown>;
    const q = entry['q'];
    if (typeof q !== 'string') return [];
    return [{ q, value: entry['intent'] ?? entry['relevant'] }];
  });
};

export type AdjudicationDeps = {
  llm: LlmProviderPort;
  logger: Logger;
  /** Records what the call cost so the audit's AI spend is accounted for (CP3 § 8). */
  onUsage: (usage: LlmUsageRecord) => void;
  stage: string;
  /** Queries per request. Batching is what keeps the AI budget to single-digit calls. */
  batchSize?: number;
  maxBatches?: number;
  /**
   * Epoch ms after which no further batch is issued. The adjudication shares the search time
   * budget with the stages after it, so a slow model must not consume their share.
   */
  deadlineAt?: number;
  now?: () => number;
  /**
   * Where each query's verdict is remembered. Keyed per query, never per batch: a batch is cut by
   * whatever else was ambiguous in this run, and a verdict that depends on its neighbours is how
   * one site on one cache got two different sets of clusters twenty minutes apart.
   */
  cache?: ProviderCachePort;
  /** How long a remembered verdict is reused. */
  cacheTtlMs?: number;
};

const VERDICT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function run(
  deps: AdjudicationDeps,
  skill: string,
  promptVersion: string,
  system: string,
  responseSchema: Record<string, unknown>,
  requested: string[],
  topics: string[],
): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  const size = deps.batchSize ?? 40;
  const maxBatches = deps.maxBatches ?? 3;
  const now = deps.now ?? Date.now;
  const topicKey = [...new Set(topics)].sort();
  const keyOf = (query: string): string =>
    `llm-verdict:${hashJson({
      skill,
      prompt: promptVersion,
      routing: deps.llm.routingId,
      topics: topicKey,
      query,
    })}`;

  // The cap is taken over the requested list, cached answers included. Taken over the uncached
  // remainder instead, every rerun would reach further down the list and answer a few more
  // queries — the same input giving a different set of verdicts each time.
  const pending: string[] = [];
  for (const query of requested.slice(0, size * maxBatches)) {
    const hit = deps.cache?.get(keyOf(query)) ?? null;
    const payload = hit?.payload as { value?: unknown } | undefined;
    if (payload !== undefined && payload.value !== undefined) out.set(query, payload.value);
    else pending.push(query);
  }
  const queries = pending;

  for (let index = 0, batch = 0; index < queries.length && batch < maxBatches; index += size) {
    if (deps.deadlineAt !== undefined && now() >= deps.deadlineAt) {
      deps.logger.warn('llm adjudication stopped at the stage deadline', {
        skill,
        batches_done: batch,
      });
      return out;
    }
    batch += 1;
    const slice = queries.slice(index, index + size);
    const user = JSON.stringify({ topics, queries: slice });

    try {
      const response = await deps.llm.complete({
        skill,
        promptVersion,
        modelClass: 'cheap',
        system,
        user,
        maxOutputTokens: 1200,
        responseSchema,
      });

      deps.onUsage({
        stage: deps.stage,
        skill,
        prompt_version: promptVersion,
        provider: 'openrouter',
        model_class: 'cheap',
        model_id: response.usage.modelId,
        request_count: 1,
        input_tokens: response.usage.inputTokens,
        output_tokens: response.usage.outputTokens,
        cached_input_tokens: response.usage.cachedInputTokens,
        credits_reported: response.usage.creditsReported,
        cost_usd: response.usage.costUsd,
        cost_basis: response.usage.costBasis,
        pricing_snapshot_version: response.usage.pricingSnapshotVersion,
        occurred_at: new Date().toISOString(),
        outcome: 'completed',
        error_code: null,
        attempt: 'initial',
      });

      const known = new Set(slice);
      const fetchedAt = new Date().toISOString();
      for (const item of parseItems(response.text)) {
        // A model answering about a query nobody asked about is discarded, not trusted.
        if (!known.has(item.q)) continue;
        out.set(item.q, item.value);
        deps.cache?.set(keyOf(item.q), {
          provider: 'openrouter',
          operation: `llm.${skill}.verdict`,
          payload: { value: item.value },
          fetchedAt,
          expiresAt: new Date(
            Date.parse(fetchedAt) + (deps.cacheTtlMs ?? VERDICT_TTL_MS),
          ).toISOString(),
        });
      }
    } catch (error) {
      const code = AppError.from(error).code;
      // The request was sent, so it is counted; what it cost is unknown and recorded as zero.
      deps.onUsage({
        stage: deps.stage,
        skill,
        prompt_version: promptVersion,
        provider: 'openrouter',
        model_class: 'cheap',
        model_id: deps.llm.model?.modelId ?? '',
        request_count: 1,
        input_tokens: null,
        output_tokens: null,
        cached_input_tokens: null,
        credits_reported: null,
        cost_usd: 0,
        cost_basis: 'estimated',
        pricing_snapshot_version: 'none',
        occurred_at: new Date().toISOString(),
        outcome: 'failed',
        error_code: code,
        attempt: 'initial',
      });
      // An unavailable model leaves the ambiguity in place; it never fails the audit.
      deps.logger.warn('llm adjudication unavailable', { skill, code });
      return out;
    }
  }

  return out;
}

const INTENTS = new Set<string>(SEARCH_INTENTS);

export async function adjudicateIntents(
  deps: AdjudicationDeps,
  queries: string[],
  topics: string[],
): Promise<Map<string, SearchIntent>> {
  const raw = await run(
    deps,
    'search-intent',
    INTENT_PROMPT_VERSION,
    INTENT_SYSTEM,
    INTENT_RESPONSE_SCHEMA,
    queries,
    topics,
  );
  const out = new Map<string, SearchIntent>();
  for (const [query, value] of raw) {
    if (typeof value === 'string' && INTENTS.has(value) && value !== 'unknown') {
      out.set(query, value as SearchIntent);
    }
  }
  return out;
}

export async function adjudicateRelevance(
  deps: AdjudicationDeps,
  queries: string[],
  topics: string[],
): Promise<Map<string, boolean>> {
  const raw = await run(
    deps,
    'keyword-relevance',
    RELEVANCE_PROMPT_VERSION,
    RELEVANCE_SYSTEM,
    RELEVANCE_RESPONSE_SCHEMA,
    queries,
    topics,
  );
  const out = new Map<string, boolean>();
  for (const [query, value] of raw) {
    if (typeof value === 'boolean') out.set(query, value);
  }
  return out;
}
