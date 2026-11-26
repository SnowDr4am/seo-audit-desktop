import { describe, expect, it } from 'vitest';
import { buildSiteVocabulary, normalizeQuery } from '@scanner/analyzers';
import { nullLogger, type LlmProviderPort, type LlmRequest } from '@scanner/shared';
import type { SiteTopic } from '@scanner/report-schema';
import type { StageContext } from '../src/stage.js';
import type { SearchContext } from '../src/stages/search/context.js';
import type { RawKeyword } from '../src/stages/search/expansion.js';
import { createKeywordProcessingStage } from '../src/stages/search/processing.js';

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

const topics: SiteTopic[] = [
  {
    id: 't1',
    label: 'ии фоторедактор',
    normalized: 'ии фоторедактор',
    sources: ['landing_h1'],
    source_pages: [],
    source_templates: [],
    terms: ['ии', 'фоторедактор'],
    support: 2,
    confidence: 0.9,
  },
  {
    id: 't2',
    label: 'ai photo editor',
    normalized: 'ai photo editor',
    sources: ['landing_h1'],
    source_pages: [],
    source_templates: [],
    terms: ['ai', 'photo', 'editor'],
    support: 2,
    confidence: 0.9,
  },
];

const vocabulary = buildSiteVocabulary(topics, [
  'ИИ фоторедактор онлайн — Lumee',
  'Нейросеть для фото онлайн',
  'Реставрация фото нейросетью',
  'Промт для нейросети, чтобы улучшить качество фото',
  'AI Photo Editor — Lumee',
]);

const raw = (query: string, frequency: number): RawKeyword => ({
  query,
  normalized: normalizeQuery(query),
  frequency,
  seed: 'ии фоторедактор',
  association: true,
  collectedAt: '2026-09-15T00:00:00.000Z',
  cacheHit: false,
});

const KEYWORDS = [
  raw('фоторедактор', 48_000_000),
  raw('чтобы', 25_697_358),
  raw('ии фоторедактор', 1200),
  raw('нейросеть для фото', 900),
  raw('реставрация фото нейросетью', 3100),
  raw('фото нейросетью онлайн', 2200),
  raw('улучшить качество фото нейросетью', 800),
  raw('https photo editor ai', 211),
  raw('ezremove ai photo editor', 210),
  raw('lumora ai photo editor', 190),
  raw('ai photo editor online', 600),
];

const fakeLlm = (): LlmProviderPort & { requests: LlmRequest[] } => {
  const requests: LlmRequest[] = [];
  return {
    id: 'openrouter',
    routingId: 'test',
    requests,
    complete: async (request) => {
      requests.push(request);
      const { queries } = JSON.parse(request.user) as { queries: string[] };
      const items =
        request.skill === 'search-intent'
          ? queries.map((q) => ({
              q,
              intent: q.startsWith('lumora') ? 'navigational' : 'tool_action',
            }))
          : queries.map((q) => ({ q, relevant: true }));
      return { text: JSON.stringify({ items }), usage };
    },
  };
};

const run = async (llm: LlmProviderPort | null) => {
  const search = {
    settings: { language: 'ru', region: { id: '225' } },
    budget: { llmAdjudicationDeadlineMs: 60_000 },
    session: { llm },
    logger: nullLogger,
    host: 'lumee.example',
  } as unknown as SearchContext;
  const ctx = {
    auditId: 'audit',
    logger: nullLogger,
    reportProgress: () => undefined,
  } as unknown as StageContext;
  const outcome = await createKeywordProcessingStage(search).run(ctx, {
    keywords: KEYWORDS,
    topics,
    vocabulary,
    frequencyMetric: 'yandex_wordstat_shows_30d',
    providerId: 'yandex.wordstat',
  });
  if (outcome.status !== 'completed') throw new Error(outcome.status);
  return new Map(outcome.data.keywords.map((keyword) => [keyword.query, keyword] as const));
};

describe('P0 · keyword processing', () => {
  it('drops a function word, an address and a competitor brand before clustering', async () => {
    const keywords = await run(null);

    expect(keywords.get('чтобы')).toMatchObject({ relevance: 'irrelevant' });
    expect(keywords.get('https photo editor ai')?.relevance).toBe('irrelevant');
    expect(keywords.get('https photo editor ai')?.relevance_reasons).toContain('url_fragment');
    expect(keywords.get('ezremove ai photo editor')?.relevance).toBe('irrelevant');
    expect(keywords.get('ezremove ai photo editor')?.relevance_reasons).toContain(
      'competitor_brand',
    );
    expect(keywords.get('ии фоторедактор')).toMatchObject({
      relevance: 'relevant',
      relevance_source: 'rule',
    });
  });

  it('holds an outlier one-word query as ambiguous when no model can check it', async () => {
    const keywords = await run(null);
    const outlier = keywords.get('фоторедактор')!;
    expect(outlier.relevance).toBe('ambiguous');
    expect(outlier.relevance_reasons).toContain('frequency_outlier');
    expect(outlier.relevance_reasons).toContain('single_term_needs_review');
  });

  it('asks the model about the suspicious queries first and keeps why they were asked', async () => {
    const llm = fakeLlm();
    const keywords = await run(llm);

    const relevanceRequest = llm.requests.find((request) => request.skill === 'keyword-relevance');
    expect((JSON.parse(relevanceRequest!.user) as { queries: string[] }).queries[0]).toBe(
      'фоторедактор',
    );
    const outlier = keywords.get('фоторедактор')!;
    expect(outlier).toMatchObject({ relevance: 'relevant', relevance_source: 'ai' });
    expect(outlier.relevance_reasons).toContain('frequency_outlier');
  });

  it('drops "[their brand] + our category" once the model calls it navigational', async () => {
    const keywords = await run(fakeLlm());
    expect(keywords.get('lumora ai photo editor')).toMatchObject({
      relevance: 'irrelevant',
      intent: 'navigational',
    });
    expect(keywords.get('lumora ai photo editor')?.relevance_reasons).toContain(
      'competitor_navigational',
    );
    expect(keywords.get('ai photo editor online')?.relevance).not.toBe('irrelevant');
  });
});
