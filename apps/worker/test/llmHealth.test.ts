import { describe, expect, it, vi } from 'vitest';
import { nullLogger } from '@scanner/shared';
import {
  createLlmHealth,
  LLM_HEALTH_MAX_OUTPUT_TOKENS,
  LLM_HEALTH_TIMEOUT_MS,
  llmCatalogue,
} from '../src/llmHealth.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const reply: typeof fetch = async () => json({ choices: [{ message: { content: 'OK' } }] });

describe('OpenRouter model checks', () => {
  it('checks the three selectable models independently through the shared endpoint', async () => {
    const fetchImpl = vi.fn(reply);
    const service = createLlmHealth({ apiKey: 'test-secret', logger: nullLogger, fetchImpl });
    const results = await Promise.all(
      llmCatalogue.models.map((model) => service.check(model.modelId)),
    );
    expect(results.map((result) => [result.modelId, result.available])).toEqual([
      ['anthropic/claude-sonnet-5.5', true],
      ['anthropic/claude-opus-5.5', true],
      ['google/gemini-3.1-pro-preview', true],
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    for (const [index, [url, init]] of fetchImpl.mock.calls.entries()) {
      expect(String(url)).toBe('https://openrouter.ai/api/v1/chat/completions');
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: results[index]!.modelId,
        stream: false,
        max_tokens: LLM_HEALTH_MAX_OUTPUT_TOKENS,
      });
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-secret');
    }
  });

  it('does no network work without a key', async () => {
    const fetchImpl = vi.fn(reply);
    const service = createLlmHealth({ apiKey: null, logger: nullLogger, fetchImpl });
    const result = await service.check(llmCatalogue.defaultModelId);
    expect(result).toMatchObject({ configured: false, available: false, reason: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('deduplicates only simultaneous checks and probes again on the next scan', async () => {
    const fetchImpl = vi.fn(reply);
    const service = createLlmHealth({ apiKey: 'test', logger: nullLogger, fetchImpl });
    const first = service.check(llmCatalogue.defaultModelId);
    expect(service.check(llmCatalogue.defaultModelId)).toBe(first);
    await first;
    await service.check(llmCatalogue.defaultModelId);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, 'auth_failed'],
    [402, 'permission_denied'],
    [404, 'model_unavailable'],
    [429, 'rate_limited'],
    [503, 'unreachable'],
  ])('maps provider HTTP %s to the UI reason', async (status, reason) => {
    const service = createLlmHealth({
      apiKey: 'test',
      logger: nullLogger,
      fetchImpl: async () => json({}, status),
    });
    expect(await service.check(llmCatalogue.defaultModelId)).toMatchObject({
      available: false,
      reason,
    });
  });

  it('maps an empty successful response to invalid_response', async () => {
    const service = createLlmHealth({
      apiKey: 'test',
      logger: nullLogger,
      fetchImpl: async () => json({ choices: [] }),
    });
    expect(await service.check(llmCatalogue.defaultModelId)).toMatchObject({
      available: false,
      reason: 'invalid_response',
    });
  });

  it('retries one transient route failure before marking a model unavailable', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 503))
      .mockImplementation(reply);
    const service = createLlmHealth({ apiKey: 'test', logger: nullLogger, fetchImpl });

    await expect(service.check(llmCatalogue.defaultModelId)).resolves.toMatchObject({
      available: true,
      reason: 'ok',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(llmCatalogue.timeoutMs).toBe(LLM_HEALTH_TIMEOUT_MS);
  });
});
