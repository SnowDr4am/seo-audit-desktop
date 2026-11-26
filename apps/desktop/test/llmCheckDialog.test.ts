import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LlmCheckDialog } from '../src/components/LlmCheckDialog.js';
import { StartView } from '../src/views/StartView.js';
import type { useLlmModels } from '../src/lib/useLlmModels.js';

type Models = ReturnType<typeof useLlmModels>;

const catalogue = {
  defaultModelId: 'model-a',
  timeoutMs: 30_000,
  models: [
    { modelId: 'model-a', model: 'Model A' },
    { modelId: 'model-b', model: 'Model B' },
  ],
};

const models = (overrides: Partial<Models> = {}): Models => ({
  catalogue,
  selectedModel: 'model-a',
  setSelectedModel: vi.fn(),
  health: {
    'model-a': {
      state: 'done',
      result: {
        modelId: 'model-a',
        model: 'Model A',
        configured: true,
        available: true,
        checkedAt: '2026-10-01T00:00:00.000Z',
        reason: 'ok',
      },
    },
    'model-b': {
      state: 'done',
      result: {
        modelId: 'model-b',
        model: 'Model B',
        configured: true,
        available: false,
        checkedAt: '2026-10-01T00:00:00.000Z',
        reason: 'model_unavailable',
      },
    },
  },
  checking: false,
  error: false,
  checkAll: vi.fn(async () => []),
  ...overrides,
});

describe('pre-audit model selection', () => {
  it('does not expose AI models on the start screen', () => {
    const html = renderToStaticMarkup(
      createElement(StartView, {
        onScan: vi.fn(),
        busy: false,
        search: null,
        initialUrl: '',
      }),
    );

    expect(html).toContain('Сканировать');
    expect(html).not.toContain('Модель для ИИ-анализа');
    expect(html).not.toContain('OpenRouter');
  });

  it('shows model status and selection only in the modal', () => {
    const html = renderToStaticMarkup(
      createElement(LlmCheckDialog, {
        models: models(),
        onCancel: vi.fn(),
        onContinue: vi.fn(),
      }),
    );

    expect(html).toContain('Проверка моделей OpenRouter');
    expect(html).toContain('Модель для ИИ-анализа');
    expect(html).toContain('Model A');
    expect(html).toContain('Доступна');
    expect(html).toContain('Model B');
    expect(html).toContain('Модель недоступна');
    expect(html).toContain('Без ИИ');
    expect(html).toContain('Начать аудит');
  });
});
