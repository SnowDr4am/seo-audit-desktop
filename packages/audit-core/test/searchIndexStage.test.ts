import { describe, expect, it } from 'vitest';
import { defaultSearchSettings, getProfile, getSearchBudget } from '@scanner/config';
import type { PageRecord } from '@scanner/report-schema';
import {
  AppError,
  nullLogger,
  type ProviderBudgetPort,
  type SearchDocument,
  type SearchProviderSession,
  type SearchResponse,
} from '@scanner/shared';
import { createSearchIndexStage, indexSampleOf } from '../src/stages/search/indexCheck.js';
import type { SearchContext } from '../src/stages/search/context.js';

const page = (url: string, pageType = 'other', overrides: Partial<PageRecord> = {}): PageRecord =>
  ({
    url,
    final_url: url,
    normalized_url: url,
    http_status: 200,
    page_type: pageType,
    indexable: { value: true, blocked_by: [], reason_code: null },
    error_code: null,
    ...overrides,
  }) as PageRecord;

const pages = (): PageRecord[] => [
  page('https://example.com/', 'home'),
  page('https://example.com/pricing', 'pricing'),
  page('https://example.com/ozhivit-staroe-foto', 'landing'),
  page('https://example.com/blog/post-1', 'article'),
  page('https://example.com/closed-landing', 'landing', {
    indexable: { value: false, blocked_by: ['meta'], reason_code: 'noindex' },
  }),
];

/** Counts calls per operation against a ceiling, like the real guard. */
const guardWith = (calls: Record<string, number>) => {
  const used = new Map<string, number>();
  const budget: ProviderBudgetPort = {
    allows: (operation) => (used.get(operation) ?? 0) < (calls[operation] ?? Infinity),
    consume: (operation) => void used.set(operation, (used.get(operation) ?? 0) + 1),
    remaining: () => 10,
    note: () => undefined,
    state: () => ({ callsUsed: {}, costUsd: 0, elapsedMs: 0, limitReached: false, stoppedBy: [] }),
  };
  return { budget, used };
};

const response = (query: string, documents: SearchDocument[]): SearchResponse => ({
  query,
  mode: 'sync',
  documents,
  foundTotal: documents.length === 0 ? null : documents.length,
  depthChecked: documents.length,
  raw: '<yandexsearch/>',
  cacheHit: false,
  collectedAt: '2026-09-28T10:00:00.000Z',
  latencyMs: 5,
});

const doc = (url: string): SearchDocument => ({
  rank: 1,
  url,
  domain: new URL(url).hostname,
  title: null,
  snippet: null,
});

const contextWith = (
  search: ((query: string) => Promise<SearchResponse>) | null,
  budget: ProviderBudgetPort = guardWith({}).budget,
  host = 'www.example.com',
): SearchContext => {
  const session: SearchProviderSession = {
    demand: null,
    serp:
      search === null
        ? null
        : {
            meta: { id: 'fake.serp', label: 'Fake', apiVersion: 'test' },
            maxDepth: 50,
            supportsDeferred: false,
            search: (request) => search(request.query),
            searchBatch: async () => [],
          },
    llm: null,
    usage: {
      record: () => undefined,
      totals: () => [],
      estimatedCostUsd: () => 0,
      estimatedCostRub: () => 0,
      pricingSnapshotVersion: 'test',
    },
    budget,
    unavailableReason: null,
  };
  return {
    settings: defaultSearchSettings,
    budget: getSearchBudget('quick'),
    profile: getProfile('quick'),
    session,
    logger: nullLogger,
    host,
    ownDomains: new Set(['example.com']),
    seedUrl: 'https://example.com/',
    now: () => '2026-09-28T10:00:00.000Z',
  };
};

const ctx = {
  auditId: '01TEST',
  profile: getProfile('quick'),
  logger: nullLogger,
  reportProgress: () => undefined,
};

const run = async (context: SearchContext, input = pages()) => {
  const outcome = await createSearchIndexStage(context, (path) => `artifacts/${path}`).run(ctx, {
    pages: input,
  });
  if (outcome.status !== 'completed') throw new Error(`stage ${outcome.status}`);
  return outcome.data;
};

describe('SEARCH_INDEX sample', () => {
  it('checks the homepage first, then landings and pricing, never a page the site closed', () => {
    expect(indexSampleOf(pages(), 'https://example.com/', 10)).toEqual([
      'https://example.com/',
      'https://example.com/ozhivit-staroe-foto',
      'https://example.com/pricing',
    ]);
    expect(indexSampleOf(pages(), 'https://example.com/', 1)).toEqual(['https://example.com/']);
  });
});

describe('SEARCH_INDEX stage', () => {
  it('asks site:, host:, a control query and url: per key page, host without www', async () => {
    const queries: string[] = [];
    const data = await run(
      contextWith(async (query) => {
        queries.push(query);
        return response(query, query === 'погода' ? [doc('https://other.example/')] : []);
      }),
    );
    expect(queries).toEqual([
      'погода',
      'site:example.com',
      'host:example.com',
      'url:https://example.com/',
      'url:https://example.com/ozhivit-staroe-foto',
      'url:https://example.com/pricing',
      'example',
    ]);
    expect(data.index).toMatchObject({
      status: 'checked',
      reason_code: null,
      checked_urls: 3,
      in_index_urls: 0,
      site_found_total: 0,
      host_found_total: 0,
      control_ok: true,
    });
    expect(data.evidence).toHaveLength(7);
    expect(data.evidence[0]!.artifact_ref).toBe('artifacts/search/index-1.xml');
  });

  it('matches a URL the engine stored with another scheme, www or trailing slash', async () => {
    const data = await run(
      contextWith(async (query) => {
        if (query === 'url:https://example.com/pricing') {
          return response(query, [doc('http://www.example.com/pricing/')]);
        }
        if (query.startsWith('site:') || query.startsWith('host:')) {
          return response(query, [doc('https://example.com/pricing')]);
        }
        return response(query, query.startsWith('url:') ? [] : [doc('https://a.example/')]);
      }),
    );
    expect(data.index.sample).toEqual([
      { url: 'https://example.com/', in_index: false },
      { url: 'https://example.com/ozhivit-staroe-foto', in_index: false },
      { url: 'https://example.com/pricing', in_index: true },
    ]);
    expect(data.index.in_index_urls).toBe(1);
    expect(data.index.site_found_total).toBe(1);
  });

  it('records an empty control query instead of reading silence as an empty index', async () => {
    const data = await run(contextWith(async (query) => response(query, [])));
    expect(data.index).toMatchObject({
      status: 'checked',
      control_ok: false,
      reason_code: 'control_empty',
      in_index_urls: 0,
    });
  });

  it('never spends more than its own ceiling, whatever the number of key pages', async () => {
    const many = [
      page('https://example.com/', 'home'),
      ...Array.from({ length: 20 }, (_, position) =>
        page(`https://example.com/landing-number-${position}`, 'landing'),
      ),
    ];
    const guard = guardWith({ 'search.index': getSearchBudget('quick').maxIndexQueries });
    let calls = 0;
    const data = await run(
      contextWith(async (query) => {
        calls += 1;
        return response(query, [doc('https://example.com/')]);
      }, guard.budget),
      many,
    );
    expect(calls).toBe(14);
    expect(guard.used.get('search.index')).toBe(14);
    expect(guard.used.get('search.web.sync')).toBeUndefined();
    expect(data.index.checked_urls).toBe(10);
    expect(data.brand?.queries.map((query) => query.query)).toEqual(['example']);
    expect(data.index.reason_code).toBeNull();
  });

  it('says it did not check when the budget refuses the first call', async () => {
    const data = await run(
      contextWith(async (query) => response(query, []), guardWith({ 'search.index': 0 }).budget),
    );
    expect(data.index).toMatchObject({
      status: 'not_checked',
      reason_code: 'query_budget_exhausted',
      site_found_total: null,
    });
  });

  it('stops at a revoked key and leaves the check not made', async () => {
    let calls = 0;
    const data = await run(
      contextWith(async () => {
        calls += 1;
        throw new AppError('PROVIDER_AUTH_FAILED', 'revoked');
      }),
    );
    expect(calls).toBe(1);
    expect(data.index).toMatchObject({ status: 'not_checked', reason_code: 'provider_error' });
  });

  it('asks for the brand in Latin and as the homepage Title spells it, and marks the own rank', async () => {
    const queries: string[] = [];
    const home = page('https://lumee.example/', 'home', {
      raw: { title: 'Люми — ИИ фотосессия онлайн' } as PageRecord['raw'],
    });
    const context = contextWith(
      async (query) => {
        queries.push(query);
        if (query === 'lumee') {
          return response(query, [
            { ...doc('https://lumee.namesake.example/'), rank: 1 },
            { ...doc('https://shop.lumee-shop.example/'), rank: 2 },
            { ...doc('https://www.lumee.example/'), rank: 5 },
          ]);
        }
        return response(query, [doc('https://other.example/')]);
      },
      guardWith({}).budget,
      'lumee.example',
    );
    context.ownDomains = new Set(['lumee.example']);
    context.seedUrl = 'https://lumee.example/';
    const data = await run(context, [home]);

    expect(queries.slice(-2)).toEqual(['lumee', 'люми']);
    expect(data.brand).toMatchObject({ label: 'lumee' });
    expect(data.brand!.queries[0]).toMatchObject({
      query: 'lumee',
      spelling: 'latin',
      own_rank: 5,
      depth_checked: 3,
    });
    expect(data.brand!.queries[0]!.results.map((result) => [result.domain, result.own])).toEqual([
      ['lumee.namesake.example', false],
      ['shop.lumee-shop.example', false],
      ['lumee.example', true],
    ]);
    expect(data.brand!.queries[1]).toMatchObject({ query: 'люми', spelling: 'cyrillic' });
  });

  it('does not ask for a brand a domain is too short to carry', async () => {
    const queries: string[] = [];
    const context = contextWith(
      async (query) => {
        queries.push(query);
        return response(query, [doc('https://other.example/')]);
      },
      guardWith({}).budget,
      'ai.ru',
    );
    const data = await run(context, [page('https://ai.ru/', 'home')]);
    expect(queries.every((query) => query === 'погода' || query.includes(':'))).toBe(true);
    expect(data.brand).toBeNull();
  });

  it('is skipped without a result-page provider', async () => {
    const outcome = await createSearchIndexStage(contextWith(null), () => 'x').run(ctx, {
      pages: pages(),
    });
    expect(outcome.status).toBe('skipped');
  });
});
