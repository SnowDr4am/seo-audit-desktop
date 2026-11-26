import { describe, expect, it } from 'vitest';
import { OPENROUTER_PRODUCTION_MODEL } from '@scanner/config';
import { AppError, nullLogger } from '@scanner/shared';
import { OpenRouterLlmProvider, createOpenRouterLlmProvider } from '../src/llm/openrouter.js';

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const request = {
  skill: 'test-skill',
  promptVersion: 'test@1',
  modelClass: 'strong' as const,
  system: 'system',
  user: '{}',
  maxOutputTokens: 512,
};

describe('OpenRouterLlmProvider', () => {
  it('uses Chat Completions, bearer auth, selected model and structured output', async () => {
    let seenUrl = '';
    let seenInit: RequestInit | undefined;
    const provider = new OpenRouterLlmProvider({
      apiKey: 'secret',
      logger: nullLogger,
      model: 'google/gemini-3.1-pro-preview',
      fetchImpl: async (url, init) => {
        seenUrl = String(url);
        seenInit = init;
        return response({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 2 },
        });
      },
    });
    const result = await provider.complete({ ...request, responseSchema: { type: 'object' } });
    const body = JSON.parse(String(seenInit?.body));
    expect(seenUrl).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(new Headers(seenInit?.headers).get('authorization')).toBe('Bearer secret');
    expect(body).toMatchObject({
      model: 'google/gemini-3.1-pro-preview',
      stream: false,
      reasoning: { effort: 'high' },
    });
    expect(body.response_format.json_schema).toMatchObject({ name: 'test-skill', strict: true });
    expect(result.text).toBe('{"ok":true}');
    expect(result.usage.costBasis).toBe('estimated');
  });

  it('uses a cost reported by OpenRouter', async () => {
    const provider = new OpenRouterLlmProvider({
      apiKey: 'secret',
      logger: nullLogger,
      fetchImpl: async () =>
        response({ choices: [{ message: { content: 'OK' } }], usage: { cost: 0.012 } }),
    });
    expect((await provider.complete(request)).usage).toMatchObject({
      costUsd: 0.012,
      costBasis: 'provider_reported',
    });
  });

  it('maps HTTP authentication and quota failures', async () => {
    for (const [status, code] of [
      [401, 'PROVIDER_AUTH_FAILED'],
      [402, 'PROVIDER_PERMISSION_DENIED'],
      [429, 'PROVIDER_RATE_LIMITED'],
    ] as const) {
      const provider = new OpenRouterLlmProvider({
        apiKey: 'secret',
        logger: nullLogger,
        maxAttempts: 1,
        fetchImpl: async () => response({}, status),
      });
      await expect(provider.complete(request)).rejects.toMatchObject({ code });
    }
  });

  it('uses the pinned model and rejects unsupported model IDs', () => {
    const pinned = new OpenRouterLlmProvider({ apiKey: 'secret', logger: nullLogger });
    expect(pinned.model.modelId).toBe(OPENROUTER_PRODUCTION_MODEL);
    expect(
      () =>
        new OpenRouterLlmProvider({ apiKey: 'secret', logger: nullLogger, model: 'missing/model' }),
    ).toThrowError(AppError);
  });

  it('treats a missing key as an optional provider', () => {
    expect(createOpenRouterLlmProvider({ apiKey: ' ', logger: nullLogger })).toBeNull();
  });
});
