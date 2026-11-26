import { describe, expect, it, vi } from 'vitest';
import type { LlmCheckResult } from '../src/lib/worker.js';
import { checkLlmModelsSequentially } from '../src/lib/useLlmModels.js';

const result = (modelId: string): LlmCheckResult => ({
  modelId,
  model: modelId,
  configured: true,
  available: true,
  checkedAt: '2026-10-01T00:00:00.000Z',
  reason: 'ok',
});

describe('model preflight sequencing', () => {
  it('never creates a parallel burst of OpenRouter inference requests', async () => {
    let active = 0;
    let maximumActive = 0;
    const order: string[] = [];
    const check = vi.fn(async (modelId: string) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      order.push(`start:${modelId}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`end:${modelId}`);
      active -= 1;
      return result(modelId);
    });

    const checked = await checkLlmModelsSequentially(['a', 'b', 'c'], check, vi.fn());

    expect(maximumActive).toBe(1);
    expect(order).toEqual(['start:a', 'end:a', 'start:b', 'end:b', 'start:c', 'end:c']);
    expect(checked.map((entry) => entry?.modelId)).toEqual(['a', 'b', 'c']);
  });
});
