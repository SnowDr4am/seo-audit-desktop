import { describe, expect, it } from 'vitest';
import { nullLogger, type LlmProviderPort, type LlmRequest } from '@scanner/shared';
import {
  adjudicateIntents,
  adjudicateRelevance,
  INTENT_RESPONSE_SCHEMA,
  RELEVANCE_RESPONSE_SCHEMA,
} from '../src/stages/search/llm.js';

const usage = {
  modelId: 'gemini-3-8-flash-openai',
  inputTokens: 10,
  outputTokens: 10,
  cachedInputTokens: null,
  creditsReported: null,
  costUsd: 0,
  costBasis: 'estimated' as const,
  pricingSnapshotVersion: 'openrouter-pricing@none',
};

const fakeLlm = (
  reply: (request: LlmRequest) => string,
): LlmProviderPort & {
  requests: LlmRequest[];
} => {
  const requests: LlmRequest[] = [];
  return {
    id: 'openrouter',
    routingId: 'test',
    requests,
    complete: async (request) => {
      requests.push(request);
      return { text: reply(request), usage };
    },
  };
};

describe('search adjudication', () => {
  it('asks for structured output on both questions', async () => {
    const llm = fakeLlm((request) =>
      request.skill === 'search-intent'
        ? '{"items":[{"q":"оживить фото","intent":"tool_action"}]}'
        : '{"items":[{"q":"оживить фото","relevant":true}]}',
    );
    const deps = { llm, logger: nullLogger, onUsage: () => undefined, stage: 'KEYWORD_PROCESSING' };

    const intents = await adjudicateIntents(deps, ['оживить фото'], ['оживить фото']);
    const relevance = await adjudicateRelevance(deps, ['оживить фото'], ['оживить фото']);

    expect(intents.get('оживить фото')).toBe('tool_action');
    expect(relevance.get('оживить фото')).toBe(true);
    expect(llm.requests.map((request) => request.responseSchema)).toEqual([
      INTENT_RESPONSE_SCHEMA,
      RELEVANCE_RESPONSE_SCHEMA,
    ]);
  });

  it('issues no batch once the stage deadline has passed', async () => {
    let clock = 1_000;
    const llm = fakeLlm(() => {
      clock += 500;
      return '{"items":[]}';
    });
    const queries = Array.from({ length: 5 }, (_, index) => `запрос ${index}`);
    await adjudicateIntents(
      {
        llm,
        logger: nullLogger,
        onUsage: () => undefined,
        stage: 'KEYWORD_PROCESSING',
        batchSize: 1,
        maxBatches: 5,
        deadlineAt: 2_000,
        now: () => clock,
      },
      queries,
      [],
    );
    expect(llm.requests).toHaveLength(2);
  });
});
