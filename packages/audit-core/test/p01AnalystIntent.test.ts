import { describe, expect, it } from 'vitest';
import { buildSiteVocabulary, normalizeQuery } from '@scanner/analyzers';
import type { SerpIntentRelation, SiteTopic } from '@scanner/report-schema';
import { nullLogger, type LlmProviderPort, type LlmRequest } from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import {
  buildAnalystInput,
  buildClaimContext,
  buildRefIndex,
} from '../src/stages/analyst/input.js';
import { validateAnalystAnswer } from '../src/stages/analyst/validate.js';
import type { StageContext } from '../src/stage.js';
import type { SearchContext } from '../src/stages/search/context.js';
import { createKeywordProcessingStage } from '../src/stages/search/processing.js';

const CLUSTER = 'c_aaaaaaaaaaaa';
const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';

const audit = cp4AuditResult();
const base = buildRefIndex(audit, buildAnalystInput(audit));

const indexWith = (claims: Partial<typeof base.claims>) => ({
  ...base,
  claims: { ...base.claims, ...claims },
});

const priority = (rank: number, title: string, action: string) => ({
  rank,
  title,
  action,
  why_now: 'Это отличие измерено на прочитанных страницах конкурентов.',
  expected_direction: 'improves_comparability',
  effort: 'low',
  confidence: 'medium',
  evidence_refs: [{ kind: 'gap', ref: GAP }],
  affected_clusters: [CLUSTER],
});

const answer = (priorities: ReturnType<typeof priority>[]): Record<string, unknown> => ({
  executive_assessment: {
    short_summary: 'Сайт находят хуже, чем страницы из топа.',
    readiness: 'early',
    main_constraint: 'Страницы раскрывают меньше информации',
  },
  root_causes: [],
  priorities,
});

const titlesOf = (result: ReturnType<typeof validateAnalystAnswer>): string[] =>
  result.ok ? result.answer.priorities.map((entry) => entry.title) : [];

describe('P0.1 · analyst and the intent layer', () => {
  const split = priority(
    2,
    'Развести запросы по разным страницам',
    'Разделить спрос «ии фотосессия» между двумя посадочными.',
  );
  const pricing = priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.');

  it('reads shared intent off the relations, and only shared intent', () => {
    const shared = cp4AuditResult();
    shared.search_intelligence.data!.intent_relations = [
      {
        cluster_a_id: CLUSTER,
        cluster_b_id: 'c_bbbbbbbbbbbb',
        status: 'shared_intent',
      } as SerpIntentRelation,
    ];
    expect(buildClaimContext(shared).sharedIntent?.clusterIds.has(CLUSTER)).toBe(true);

    const separate = cp4AuditResult();
    separate.search_intelligence.data!.intent_relations = [
      {
        cluster_a_id: CLUSTER,
        cluster_b_id: 'c_bbbbbbbbbbbb',
        status: 'separate_intent',
      } as SerpIntentRelation,
    ];
    expect(buildClaimContext(separate).sharedIntent?.clusterIds.size).toBe(0);
  });

  it('drops a split of demand the SERP answers as one intent', () => {
    const result = validateAnalystAnswer(
      answer([pricing, split]),
      indexWith({ sharedIntent: { clusterIds: new Set([CLUSTER]), phrases: ['ии фотосессия'] } }),
    );
    expect(titlesOf(result)).toEqual(['Раскрыть цену']);
    expect(result.dropped).toContainEqual(
      expect.objectContaining({ detail: 'split_contradicts_shared_intent' }),
    );
  });

  it('does not block a split where the SERP shows separate intents', () => {
    const result = validateAnalystAnswer(
      answer([pricing, split]),
      indexWith({ sharedIntent: { clusterIds: new Set(), phrases: [] } }),
    );
    expect(titlesOf(result)).toEqual(['Раскрыть цену', 'Развести запросы по разным страницам']);
  });
});

describe('P0.1 · analyst and unmeasured performance causes', () => {
  const fonts = priority(
    1,
    'Стабильность вёрстки',
    'Исправить загрузку шрифтов и баннеров, чтобы убрать сдвиг вёрстки (CLS).',
  );
  const dimensions = priority(
    1,
    'Стабильность вёрстки',
    'Задать размеры изображениям, чтобы убрать сдвиг вёрстки.',
  );
  const profile = priority(
    1,
    'Стабильность вёрстки',
    'Профилировать источники сдвига вёрстки на страницах шаблона.',
  );

  it('drops fonts and banners named as the cause of a layout shift nobody measured', () => {
    const result = validateAnalystAnswer(
      answer([fonts]),
      indexWith({ imagesWithoutDimensions: 3 }),
    );
    expect(titlesOf(result)).toEqual([]);
    expect(result.dropped).toContainEqual(
      expect.objectContaining({ detail: 'performance_cause_not_measured:fonts' }),
    );
  });

  it('drops "set image dimensions" where every image already has them, and keeps it where not', () => {
    expect(
      titlesOf(
        validateAnalystAnswer(answer([dimensions]), indexWith({ imagesWithoutDimensions: 0 })),
      ),
    ).toEqual([]);
    expect(
      titlesOf(
        validateAnalystAnswer(answer([dimensions]), indexWith({ imagesWithoutDimensions: 5 })),
      ),
    ).toEqual(['Стабильность вёрстки']);
  });

  it('keeps "profile the layout shifts"', () => {
    expect(
      titlesOf(validateAnalystAnswer(answer([profile]), indexWith({ imagesWithoutDimensions: 0 }))),
    ).toEqual(['Стабильность вёрстки']);
  });
});

const topics: SiteTopic[] = [
  {
    id: 't1',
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
          ? queries.map((q) => ({ q, intent: 'tool_action' }))
          : queries.map((q) => ({ q, relevant: true }));
      return {
        text: JSON.stringify({ items }),
        usage: {
          modelId: 'gemini-3-8-flash-openai',
          inputTokens: 10,
          outputTokens: 10,
          cachedInputTokens: null,
          creditsReported: null,
          costUsd: 0,
          costBasis: 'estimated' as const,
          pricingSnapshotVersion: 'openrouter-pricing@none',
        },
      };
    },
  };
};

describe('P0.1 · keyword processing and excluded verticals', () => {
  it('marks adult queries irrelevant before the model is asked anything', async () => {
    const llm = fakeLlm();
    const search = {
      settings: { language: 'ru', region: { id: '225' } },
      budget: { llmAdjudicationDeadlineMs: 60_000 },
      session: { llm },
      logger: nullLogger,
      host: 'lumee.example',
    } as unknown as SearchContext;
    const ctx = {
      auditId: 'a',
      logger: nullLogger,
      reportProgress: () => undefined,
    } as unknown as StageContext;
    const raw = (query: string) => ({
      query,
      normalized: normalizeQuery(query),
      frequency: 300,
      seed: 'ai photo editor',
      association: true,
      collectedAt: '2026-09-15T00:00:00.000Z',
      cacheHit: false,
    });
    const adult = ['ai porno photo', 'ai nude photo', 'undress photo ai', 'nsfw photo ai free'];
    const outcome = await createKeywordProcessingStage(search).run(ctx, {
      keywords: [...adult, 'ai photo editor online', 'ai photo enhancer tool'].map(raw),
      topics,
      vocabulary: buildSiteVocabulary(topics, [
        'AI Photo Editor — Lumee',
        'AI photo editor online',
      ]),
      frequencyMetric: 'yandex_wordstat_shows_30d',
      providerId: 'yandex.wordstat',
    });
    if (outcome.status !== 'completed') throw new Error(outcome.status);
    const keywords = new Map(outcome.data.keywords.map((keyword) => [keyword.query, keyword]));

    for (const query of adult) {
      expect(keywords.get(query)).toMatchObject({
        relevance: 'irrelevant',
        relevance_source: 'rule',
      });
      expect(keywords.get(query)?.relevance_reasons).toContain('excluded_vertical_adult');
    }
    const asked = llm.requests.flatMap(
      (request) => (JSON.parse(request.user) as { queries: string[] }).queries,
    );
    for (const query of adult) expect(asked).not.toContain(query);
    expect(keywords.get('ai photo editor online')?.relevance).not.toBe('irrelevant');
  });
});
