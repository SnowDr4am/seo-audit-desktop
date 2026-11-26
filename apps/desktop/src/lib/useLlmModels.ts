import { useCallback, useEffect, useState } from 'react';
import { workerApi, type LlmCatalogue, type LlmCheckResult } from './worker.js';

export type ModelHealth =
  { state: 'checking' } | { state: 'error' } | { state: 'done'; result: LlmCheckResult };

export async function checkLlmModelsSequentially(
  modelIds: string[],
  check: (modelId: string) => Promise<LlmCheckResult>,
  update: (modelId: string, health: ModelHealth) => void,
): Promise<Array<LlmCheckResult | null>> {
  const results: Array<LlmCheckResult | null> = [];
  for (const modelId of modelIds) {
    try {
      const result = await check(modelId);
      update(modelId, { state: 'done', result });
      results.push(result);
    } catch {
      update(modelId, { state: 'error' });
      results.push(null);
    }
  }
  return results;
}

export function useLlmModels() {
  const [catalogue, setCatalogue] = useState<LlmCatalogue | null>(null);
  const [selectedModel, setSelectedModel] = useState('');
  const [health, setHealth] = useState<Record<string, ModelHealth>>({});
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    workerApi
      .llmModels()
      .then((next) => {
        if (cancelled) return;
        setCatalogue(next);
        setSelectedModel(next.defaultModelId);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const checkAll = useCallback(async (): Promise<LlmCheckResult[]> => {
    if (catalogue === null) return [];
    setChecking(true);
    setHealth(
      Object.fromEntries(catalogue.models.map(({ modelId }) => [modelId, { state: 'checking' }])),
    );
    // A burst of three simultaneous inference requests is needlessly fragile: some OpenRouter
    // routes/proxies refuse the burst even though every model answers when checked on its own.
    // This happens only after an explicit Scan click, so check the tiny probes sequentially.
    const results = await checkLlmModelsSequentially(
      catalogue.models.map(({ modelId }) => modelId),
      workerApi.checkLlm,
      (modelId, next) => setHealth((current) => ({ ...current, [modelId]: next })),
    );
    setChecking(false);
    const completed = results.filter((result): result is LlmCheckResult => result !== null);
    const available = completed
      .filter((result) => result.available)
      .map((result) => result.modelId);
    setSelectedModel((current) =>
      available.includes(current) ? current : (available[0] ?? catalogue.defaultModelId),
    );
    return completed;
  }, [catalogue]);

  return { catalogue, selectedModel, setSelectedModel, health, checking, error, checkAll };
}
