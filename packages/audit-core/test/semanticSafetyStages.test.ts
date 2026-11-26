import { describe, expect, it } from 'vitest';
import { buildSiteVocabulary, contentTokens, normalizeQuery } from '@scanner/analyzers';
import {
  nullLogger,
  type LlmProviderPort,
  type LlmRequest,
  type ProviderCacheEntry,
  type ProviderCachePort,
} from '@scanner/shared';
import type { PageRecord, SerpQueryRecord, SiteTopic } from '@scanner/report-schema';
import type { StageContext } from '../src/stage.js';
import type { SearchContext } from '../src/stages/search/context.js';
import type { RawKeyword } from '../src/stages/search/expansion.js';
import { createKeywordClusteringStage } from '../src/stages/search/clustering.js';
import { createLandingMappingStage } from '../src/stages/search/mapping.js';
import { createKeywordProcessingStage } from '../src/stages/search/processing.js';

/**
 * The semantic layer end to end over its own stages — processing, clustering, mapping — with the
 * live strings of the lumee.example audit of 2026-09-16. The assertions are about the data the client
 * layer is later built from, not about what a renderer prints.
 */

const usage = {
  modelId: 'test-model',
  inputTokens: 1,
  outputTokens: 1,
  cachedInputTokens: null,
  creditsReported: null,
  costUsd: 0,
  costBasis: 'estimated' as const,
  pricingSnapshotVersion: 'none',
};

const topic = (label: string): SiteTopic => ({
  id: label,
  label,
  normalized: normalizeQuery(label),
  sources: ['landing_title'],
  source_pages: [],
  source_templates: [],
  terms: contentTokens(normalizeQuery(label)),
  support: 3,
  confidence: 1,
});

const TOPICS = [topic('ии фотосессия'), topic('фото нейросетью')];

const page = (path: string, title: string, h1: string, type = 'landing'): PageRecord =>
  ({
    normalized_url: `https://lumee.example${path}`,
    final_url: `https://lumee.example${path}`,
    url: `https://lumee.example${path}`,
    http_status: 200,
    error_code: null,
    page_type: type,
    template_id: null,
    indexable: { value: true, blocked_by: [], reason_code: null },
    rendered: null,
    raw: { title, h1, h1s: [h1], meta_description: null, headings: [] },
  }) as unknown as PageRecord;

const PAGES = [
  page(
    '/',
    'ИИ фотосессия онлайн — создать фото и видео нейросетью | Lumee',
    'Фото и видео нейросетью',
    'home',
  ),
  page(
    '/ru/obrabotka-foto-nejrosetyu',
    'Обработка фото нейросетью онлайн — AI-редактирование снимка | Lumee',
    'Обработка фото нейросетью',
  ),
  page(
    '/ru/ai-foto-po-opisaniyu',
    'Создать фото по описанию нейросетью онлайн — из текста в изображение | Lumee',
    'Фото по описанию: создать изображение нейросетью',
  ),
  page(
    '/ru/video-iz-foto',
    'Видео из фото онлайн — создать видео нейросетью из снимка | Lumee',
    'Видео из фото нейросетью онлайн',
  ),
  page(
    '/ru/ai-avatar',
    'ИИ аватар онлайн — создать аватарку нейросетью по фото | Lumee',
    'ИИ аватар по фото',
  ),
  page(
    '/blog/etika-ozhivleniya-foto-blizkih',
    'Оживление фотографий близких, которых больше нет: как подойти бережно | Lumee',
    'Оживление фотографий близких, которых больше нет',
    'article',
  ),
];

const lead = (entry: PageRecord): string => `${entry.raw?.title ?? ''} ${entry.raw?.h1 ?? ''}`;
const vocabulary = buildSiteVocabulary(
  TOPICS,
  PAGES.map(lead),
  PAGES.filter((entry) => entry.page_type !== 'article').map(lead),
);

const raw = (query: string, frequency: number, seed = 'AI Photo Editor'): RawKeyword => ({
  query,
  normalized: normalizeQuery(query),
  frequency,
  seed,
  association: true,
  collectedAt: '2026-09-16T12:06:02.413Z',
  cacheHit: true,
});

const KEYWORDS = [
  raw('легенда об аватаре аанге', 188_636, 'AI Avatar Generator'),
  raw('ии фоторедактор', 49_977),
  raw('ии фоторедактор онлайн', 16_614),
  raw('фотография на которой меня нет', 38_354, 'from your photo'),
  raw('обработка фото нейросетью', 24_166),
  raw('ии видео 18', 13_494, 'Photo to Video AI'),
  raw('these are photos from your', 266, 'from your photo'),
];

const memoryCache = (): ProviderCachePort & { entries: Map<string, ProviderCacheEntry> } => {
  const entries = new Map<string, ProviderCacheEntry>();
  return {
    entries,
    get: (key) => entries.get(key) ?? null,
    set: (key, entry) => void entries.set(key, entry),
    prune: () => 0,
  };
};

/** A model that changes its mind on every call — the nondeterminism the cache must absorb. */
const fickleLlm = (): LlmProviderPort & { requests: LlmRequest[] } => {
  const requests: LlmRequest[] = [];
  return {
    id: 'openrouter',
    routingId: 'test-routing',
    requests,
    complete: async (request) => {
      requests.push(request);
      const flip = requests.length % 2 === 0;
      const { queries } = JSON.parse(request.user) as { queries: string[] };
      const items =
        request.skill === 'search-intent'
          ? queries.map((q) => ({ q, intent: flip ? 'commercial' : 'tool_action' }))
          : queries.map((q) => ({ q, relevant: !flip }));
      return { text: JSON.stringify({ items }), usage };
    },
  };
};

const ctx = {
  auditId: 'audit',
  logger: nullLogger,
  reportProgress: () => undefined,
} as unknown as StageContext;

const searchContext = (llm: LlmProviderPort | null, cache?: ProviderCachePort): SearchContext =>
  ({
    settings: { language: 'ru', region: { id: '225' } },
    budget: { llmAdjudicationDeadlineMs: 60_000, maxDynamicsCalls: 0 },
    session: { llm, demand: null, budget: { startStage: () => undefined } },
    logger: nullLogger,
    host: 'lumee.example',
    ownDomains: new Set(['lumee.example']),
    ...(cache === undefined ? {} : { verdictCache: cache }),
  }) as unknown as SearchContext;

const processAndCluster = async (search: SearchContext) => {
  const processed = await createKeywordProcessingStage(search).run(ctx, {
    keywords: KEYWORDS,
    topics: TOPICS,
    vocabulary,
    frequencyMetric: 'yandex_wordstat_shows_30d',
    providerId: 'yandex.wordstat',
  });
  if (processed.status !== 'completed') throw new Error(processed.status);
  const clustered = await createKeywordClusteringStage(search).run(ctx, {
    keywords: processed.data.keywords,
    frequencyMetric: 'yandex_wordstat_shows_30d',
  });
  if (clustered.status !== 'completed') throw new Error(clustered.status);
  return clustered.data;
};

const serpRecord = (
  query: string,
  clusterId: string,
  rows: [string, string][],
): SerpQueryRecord => ({
  query,
  normalized: normalizeQuery(query),
  cluster_id: clusterId,
  selection_reason: 'confirmed_cluster',
  engine: 'yandex',
  region_id: '225',
  mode: 'sync',
  collected_at: '2026-09-16T12:07:13.756Z',
  cache_hit: true,
  depth_checked: 50,
  found_total: 1000,
  results: rows.map(([domain, title], index) => ({
    rank: index + 1,
    url: `https://${domain}/${index}`,
    domain,
    title,
    snippet: null,
    is_target: false,
  })),
  site_positions: [],
  best_rank: null,
  not_found_within_top: 50,
  evidence_ref: null,
});

describe('semantic input is classified before clustering', () => {
  it('keeps fragments, quoted lines and adult demand out of every cluster, whatever the model says', async () => {
    const llm = fickleLlm();
    const { keywords, clusters } = await processAndCluster(searchContext(llm, memoryCache()));
    const byQuery = new Map(keywords.map((keyword) => [keyword.query, keyword]));

    for (const query of [
      'фотография на которой меня нет',
      'ии видео 18',
      'these are photos from your',
    ]) {
      const keyword = byQuery.get(query)!;
      expect(keyword.relevance, query).toBe('irrelevant');
      expect(keyword.cluster_id, query).toBeNull();
      expect(keyword.relevance_source, query).toBe('rule');
      expect(keyword.quality?.class, query).toMatch(/fragment|adult/);
    }
    // None of them was ever put to the model.
    const asked = llm.requests.flatMap(
      (request) => (JSON.parse(request.user) as { queries: string[] }).queries,
    );
    expect(asked).not.toContain('ии видео 18');
    expect(asked).not.toContain('фотография на которой меня нет');

    const labels = clusters.map((cluster) => cluster.primaryNormalized);
    expect(labels).not.toContain('фотография на которой меня нет');
    expect(labels).not.toContain('these are photos from your');
    expect(labels).not.toContain('ии видео 18');

    // Provenance of what stayed: where it came from, and what kind of phrase it is.
    const editor = byQuery.get('ии фоторедактор')!;
    expect(editor.seed).toBe('AI Photo Editor');
    expect(editor.quality?.class).toBe('product_relevant');
  });

  it('gives the same verdicts on identical input even when the model does not', async () => {
    const cache = memoryCache();
    const first = await processAndCluster(searchContext(fickleLlm(), cache));
    const secondLlm = fickleLlm();
    const second = await processAndCluster(searchContext(secondLlm, cache));

    const verdicts = (data: typeof first) =>
      data.keywords.map((keyword) => [
        keyword.query,
        keyword.relevance,
        keyword.intent,
        keyword.cluster_id,
      ]);
    expect(verdicts(second)).toEqual(verdicts(first));
    expect(second.clusters.map((cluster) => cluster.clusterId)).toEqual(
      first.clusters.map((cluster) => cluster.clusterId),
    );
    expect(secondLlm.requests).toHaveLength(0);
  });
});

describe('mapping rejects entertainment demand and states one canonical landing per cluster', () => {
  const AANG_ROWS: [string, string][] = [
    ['ru.wikipedia.org', 'Аватар: Легенда об Аанге — Википедия'],
    ['kinopoisk.ru', 'Аватар: Легенда об Аанге (сериал, 1-3 сезоны) — Кинопоиск'],
    ['rutube.ru', 'Аватар: Легенда об Аанге (мультсериал, 2004) – смотреть'],
    ['vkvideo.ru', 'Аватар: Легенда об Аанге (1-61 серия)'],
    ['kino.mail.ru', '1-й сезон сериала Аватар: Легенда об Аанге'],
    ['avatar.fandom.com', 'Аватар: Легенда об Аанге | Fandom'],
  ];
  const EDITOR_ROWS: [string, string][] = [
    ['picsart-com.example', 'AI Редактор фотографий - Бесплатное редактирование | Picsart'],
    ['sinonim-org.example', 'ИИ редактор фото онлайн - обработка фото нейросетью'],
    ['ezenhancer-ai.example', 'Бесплатный ИИ-фоторедактор онлайн | EzEnhancer'],
    ['pollo-ai.example', 'Бесплатный фоторедактор с использованием ИИ | Pollo AI'],
    ['fotor-com.example', 'ИИ Фоторедактор - Автоматическое редактирование фото'],
  ];

  const mapped = async (withSerp: boolean) => {
    const search = searchContext(null);
    const { clusters } = await processAndCluster(search);
    const idOf = (head: string) =>
      clusters.find((cluster) => cluster.primaryNormalized === head)!.clusterId;
    const serp = withSerp
      ? [
          serpRecord('легенда об аватаре аанге', idOf('легенда об аватаре аанге'), AANG_ROWS),
          serpRecord('ии фоторедактор', idOf('ии фоторедактор'), EDITOR_ROWS),
        ]
      : [];
    for (const cluster of clusters) {
      cluster.serpQueries = serp
        .filter((record) => record.cluster_id === cluster.clusterId)
        .map((record) => record.query);
    }
    const outcome = await createLandingMappingStage(search, withSerp ? 'refine' : 'core').run(ctx, {
      clusters,
      pages: PAGES,
      topics: TOPICS,
      seeds: [],
      vocabulary,
      serp,
    });
    if (outcome.status !== 'completed') throw new Error(outcome.status);
    return outcome.data;
  };

  it('rejects «легенда об аватаре аанге» once its result page shows a cartoon', async () => {
    const { clusters, mappings } = await mapped(true);
    const aang = clusters.find(
      (cluster) => cluster.primaryNormalized === 'легенда об аватаре аанге',
    )!;
    expect(aang.relevance.status).toBe('rejected');
    expect(aang.relevance.recommendation_eligible).toBe(false);
    expect(aang.relevance.serp_content?.class).toBe('entertainment_media');
    expect(aang.landing?.state).toBe('rejected');
    expect(mappings.find((mapping) => mapping.cluster_id === aang.clusterId)?.state).toBe(
      'rejected',
    );
  });

  it('never confirms it on wording alone before any result page', async () => {
    const { clusters } = await mapped(false);
    const aang = clusters.find(
      (cluster) => cluster.primaryNormalized === 'легенда об аватаре аанге',
    )!;
    expect(aang.relevance.status).not.toBe('confirmed');
    expect(aang.relevance.recommendation_eligible).toBe(false);
  });

  it('maps «ии фоторедактор» to the photo-editing page and stores that one mapping everywhere', async () => {
    const { clusters, mappings } = await mapped(true);
    const editor = clusters.find((cluster) => cluster.primaryNormalized === 'ии фоторедактор')!;
    expect(editor.landing?.candidate_urls?.[0]).toBe(
      'https://lumee.example/ru/obrabotka-foto-nejrosetyu',
    );
    expect(editor.relevance.query_class).toBe('product_relevant');
    const stored = mappings.find((mapping) => mapping.cluster_id === editor.clusterId)!;
    expect(stored).toEqual(editor.landing);
  });
});

describe('model adjudication budget is taken over the same queries on every run', () => {
  it('does not reach further down the list on a rerun just because the first answers are cached', async () => {
    const { adjudicateIntents } = await import('../src/stages/search/llm.js');
    const cache = memoryCache();
    const queries = ['a фото', 'b фото', 'c фото', 'd фото'];
    const run = async () => {
      const llm = fickleLlm();
      const verdicts = await adjudicateIntents(
        {
          llm,
          logger: nullLogger,
          onUsage: () => undefined,
          stage: 'T',
          batchSize: 2,
          maxBatches: 1,
          cache,
        },
        queries,
        ['фото'],
      );
      return { verdicts: [...verdicts.entries()].sort(), requests: llm.requests.length };
    };
    const first = await run();
    const second = await run();
    expect(first.requests).toBe(1);
    expect(second.requests).toBe(0);
    expect(second.verdicts).toEqual(first.verdicts);
    expect(second.verdicts.map(([query]) => query)).toEqual(['a фото', 'b фото']);
  });
});
