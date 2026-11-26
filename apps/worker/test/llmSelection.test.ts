import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuditCore } from '@scanner/audit-core';
import { defaultSearchSettings } from '@scanner/config';
import { nullLogger } from '@scanner/shared';
import { createRuntime, type WorkerRuntime } from '../src/composition.js';
import { createHandlers } from '../src/handlers.js';

vi.mock('@scanner/audit-core', () => ({
  createAuditCore: vi.fn(() => ({
    runAudit: vi.fn(async () => ({ auditId: 'test-audit', result: {}, pdfPath: null })),
  })),
}));

let runtime: WorkerRuntime;
let dataDir: string;

beforeEach(() => {
  vi.stubEnv('OPENROUTER_API_KEY', 'test-openrouter');
  vi.stubEnv('YANDEX_SEARCH_API_KEY', 'test-yandex');
  vi.stubEnv('CRUX_API_KEY', '');
  vi.stubEnv('OPENROUTER_LLM_MODEL', 'gpt-5-2');
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-selection-'));
  runtime = createRuntime({ dataDir, logger: nullLogger });
  vi.spyOn(runtime.stages, 'listFor').mockReturnValue([]);
});
afterEach(() => {
  runtime.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const latestDeps = () => vi.mocked(createAuditCore).mock.calls.at(-1)![0];
const boundModels = (deps: ReturnType<typeof latestDeps>) => [
  deps.createLlmProvider?.()?.model?.modelId ?? null,
  deps.createSearchSession?.({ profileId: 'quick', settings: defaultSearchSettings })?.llm?.model
    ?.modelId ?? null,
];

describe('audit model selection across IPC and composition', () => {
  it.each([
    'anthropic/claude-sonnet-5.5',
    'anthropic/claude-opus-5.5',
    'google/gemini-3.1-pro-preview',
  ])('pins %s in search and analyst regardless of the CLI environment', async (modelId) => {
    const handlers = createHandlers(runtime, () => undefined);
    await handlers['audit.run']!({ url: 'https://example.com', modelId });
    expect(boundModels(latestDeps())).toEqual([modelId, modelId]);
  });

  it('keeps concurrent audit factories independent, including after credential reload', async () => {
    const handlers = createHandlers(runtime, () => undefined);
    await handlers['audit.run']!({
      url: 'https://example.com',
      modelId: 'anthropic/claude-sonnet-5.5',
    });
    const first = latestDeps();
    await handlers['audit.run']!({
      url: 'https://example.com',
      modelId: 'google/gemini-3.1-pro-preview',
    });
    const second = latestDeps();
    vi.stubEnv('OPENROUTER_LLM_MODEL', 'anthropic/claude-opus-5.5');
    runtime.reloadCredentials();
    expect(boundModels(first)).toEqual([
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-sonnet-5.5',
    ]);
    expect(boundModels(second)).toEqual([
      'google/gemini-3.1-pro-preview',
      'google/gemini-3.1-pro-preview',
    ]);
    expect(first.createLlmProvider?.()?.routingId).not.toBe(
      second.createLlmProvider?.()?.routingId,
    );
  });

  it('actually disables both LLM stages when continuing without AI', async () => {
    await createHandlers(runtime, () => undefined)['audit.run']!({
      url: 'https://example.com',
      modelId: null,
    });
    expect(boundModels(latestDeps())).toEqual([null, null]);
  });

  it('offers only the three chosen models and uses Sonnet by default over IPC', async () => {
    const handlers = createHandlers(runtime, () => undefined);
    expect(await handlers['llm.models']!({})).toMatchObject({
      defaultModelId: 'anthropic/claude-sonnet-5.5',
      models: [
        { modelId: 'anthropic/claude-sonnet-5.5' },
        { modelId: 'anthropic/claude-opus-5.5' },
        { modelId: 'google/gemini-3.1-pro-preview' },
      ],
    });
    await handlers['audit.run']!({ url: 'https://example.com' });
    expect(boundModels(latestDeps())).toEqual([
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-sonnet-5.5',
    ]);
  });

  it.each(['gpt-5-2', 'constructor', '', 42, {}])(
    'rejects unsupported selections before an audit or probe: %s',
    async (modelId) => {
      const handlers = createHandlers(runtime, () => undefined);
      const builds = vi.mocked(createAuditCore).mock.calls.length;
      await expect(
        handlers['audit.run']!({ url: 'https://example.com', modelId }),
      ).rejects.toMatchObject({ code: 'PROVIDER_MODEL_UNAVAILABLE' });
      await expect(handlers['llm.check']!({ modelId })).rejects.toMatchObject({
        code: 'PROVIDER_MODEL_UNAVAILABLE',
      });
      expect(vi.mocked(createAuditCore).mock.calls).toHaveLength(builds);
    },
  );

  it('drops all health cache entries when settings change', () => {
    const before = runtime.llmHealth;
    runtime.reloadCredentials();
    expect(runtime.llmHealth).not.toBe(before);
  });
});
