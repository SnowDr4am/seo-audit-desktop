import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { nullProviderCache, type ProviderCacheEntry } from '@scanner/shared';
import { BudgetGuard } from '../src/budget.js';
import { UsageRecorder } from '../src/usage.js';
import { YandexClient } from '../src/yandex/client.js';
import { YandexSearchProvider } from '../src/yandex/search.js';
import { parseYandexSearchXml } from '../src/yandex/xml.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const serpXml = readFileSync(path.join(fixtures, 'serp-response.xml'), 'utf8');
const groupedDocs = Array.from({ length: 10 }, (_, index) =>
  [
    '<group><doc>',
    '  <url>https://www.result-' + index + '.example/photos</url>',
    '  <domain>www.result-' + index + '.example</domain>',
    '  <title>Example <hlword>studio</hlword></title>',
    '</doc></group>',
  ].join(''),
).join('');
const groupedSerpXml =
  '<yandexsearch><response><found priority="all">1000</found><results><grouping>' +
  groupedDocs +
  '</grouping></results></response></yandexsearch>';

const logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => logger,
};

const rawDataResponse = (xml: string, status = 200): Response =>
  new Response(JSON.stringify({ rawData: Buffer.from(xml, 'utf8').toString('base64') }), {
    status,
  });

const providerFor = (fetchImpl: typeof fetch, cache = nullProviderCache) =>
  new YandexSearchProvider({
    client: new YandexClient({
      credentials: { apiKey: 'AQVNtest', folderId: 'b1gfixture' },
      logger,
      timeoutMs: 5_000,
      minIntervalMs: 0,
      fetchImpl,
      retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
    }),
    cache,
    usage: new UsageRecorder(),
    logger,
    concurrency: 2,
  });

const request = {
  query: 'ии фотосессия',
  regionId: '225',
  language: 'ru',
  depth: 50,
  mode: 'sync' as const,
};

describe('Yandex SERP XML parsing', () => {
  it('reads rank, url, domain, title and snippet, stripping highlight markup', () => {
    const parsed = parseYandexSearchXml(serpXml);
    expect(parsed.found).toBe(12400);
    expect(parsed.docs).toHaveLength(3);
    expect(parsed.docs[0]).toEqual({
      url: 'https://competitor-a.example/ai-photo',
      domain: 'competitor-a.example',
      title: 'ИИ фотосессия онлайн',
      snippet: 'Сделайте фотосессию за минуту & без студии',
    });
    // `www.` is stripped so one host does not look like two competitors.
    expect(parsed.docs[1]?.domain).toBe('competitor-b.example');
    expect(parsed.docs[1]?.snippet).toBe('Генерация фото по описанию');
  });

  it('reads a grouped Yandex result page end to end', () => {
    const parsed = parseYandexSearchXml(groupedSerpXml);
    expect(parsed.error).toBeNull();
    expect(parsed.found).toBe(1000);
    expect(parsed.docs).toHaveLength(10);
    expect(parsed.docs.every((doc) => doc.url.startsWith('http'))).toBe(true);
    expect(parsed.docs.every((doc) => doc.domain !== '' && !doc.domain.startsWith('www.'))).toBe(
      true,
    );
    expect(parsed.docs.every((doc) => doc.title !== null && doc.title.trim() !== '')).toBe(true);
    // Highlight markup must not survive into the title text.
    expect(parsed.docs.every((doc) => !doc.title!.includes('<'))).toBe(true);
  });

  it('reports an in-document error without inventing results', () => {
    const parsed = parseYandexSearchXml(
      '<yandexsearch><response><error code="15">Nothing found</error></response></yandexsearch>',
    );
    expect(parsed.error).toEqual({ code: '15', message: 'Nothing found' });
    expect(parsed.docs).toEqual([]);
  });
});

describe('YandexSearchProvider', () => {
  it('requests the documented sync endpoint and decodes base64 rawData', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return rawDataResponse(serpXml);
    }) as unknown as typeof fetch;

    const response = await providerFor(fetchImpl).search(request);

    expect(calls[0]?.url).toBe('https://searchapi.api.cloud.yandex.net/v2/web/search');
    expect(calls[0]?.body).toMatchObject({
      query: { searchType: 'SEARCH_TYPE_RU', queryText: 'ии фотосессия', page: '0' },
      groupSpec: { groupMode: 'GROUP_MODE_FLAT', docsInGroup: '1' },
      region: '225',
      l10n: 'LOCALIZATION_RU',
      responseFormat: 'FORMAT_XML',
    });
    expect(response.documents.map((doc) => doc.rank)).toEqual([1, 2, 3]);
    expect(response.depthChecked).toBe(3);
    expect(response.foundTotal).toBe(12400);
  });

  it('stops paging when the engine returns a short page', async () => {
    const fetchImpl = vi.fn(async () => rawDataResponse(serpXml)) as unknown as typeof fetch;
    await providerFor(fetchImpl).search(request);
    // Three results for a depth of 50 means there is nothing else to ask for.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('maps a provider failure to a typed error', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ code: 7, message: 'denied' }), { status: 403 }),
    ) as unknown as typeof fetch;

    await expect(providerFor(fetchImpl).search(request)).rejects.toMatchObject({
      code: 'PROVIDER_PERMISSION_DENIED',
    });
  });

  it('rejects a response that carries no rawData rather than returning an empty SERP', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({}), { status: 200 }),
    ) as unknown as typeof fetch;

    await expect(providerFor(fetchImpl).search(request)).rejects.toMatchObject({
      code: 'PROVIDER_RESPONSE_INVALID',
    });
  });

  it('serves an identical query from the cache', async () => {
    const store = new Map<string, ProviderCacheEntry>();
    const cache = {
      get: (key: string) => store.get(key) ?? null,
      set: (key: string, entry: ProviderCacheEntry) => void store.set(key, entry),
      prune: () => 0,
    };
    const fetchImpl = vi.fn(async () => rawDataResponse(serpXml)) as unknown as typeof fetch;
    const provider = providerFor(fetchImpl, cache);

    await provider.search(request);
    const second = await provider.search(request);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(second.cacheHit).toBe(true);
    expect(second.documents).toHaveLength(3);
  });

  it('runs a batch under its concurrency limit and reports per-query failures', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      const body = JSON.parse(String(init?.body)) as { query: { queryText: string } };
      return body.query.queryText === 'bad'
        ? new Response(JSON.stringify({ message: 'nope' }), { status: 400 })
        : rawDataResponse(serpXml);
    }) as unknown as typeof fetch;

    const results = await providerFor(fetchImpl).searchBatch([
      { ...request, query: 'a' },
      { ...request, query: 'bad' },
      { ...request, query: 'c' },
      { ...request, query: 'd' },
    ]);

    expect(peak).toBeLessThanOrEqual(2);
    expect(results.map((entry) => entry.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
  });
});

describe('BudgetGuard', () => {
  it('stops allowing a call once the per-operation ceiling is reached', () => {
    const budget = new BudgetGuard({
      calls: { 'search.web.sync': 2 },
      maxCostUsd: 10,
      wallClockMs: 60_000,
    });

    expect(budget.allows('search.web.sync')).toBe(true);
    budget.consume('search.web.sync');
    budget.consume('search.web.sync');

    expect(budget.allows('search.web.sync')).toBe(false);
    expect(budget.remaining('search.web.sync')).toBe(0);
    // Running out is a degradation the audit reports, never an exception it dies on.
    expect(budget.state()).toMatchObject({
      limitReached: true,
      stoppedBy: ['search.web.sync_budget'],
    });
  });

  it('stops on the cost ceiling before the call is made', () => {
    const budget = new BudgetGuard({ calls: {}, maxCostUsd: 0.01, wallClockMs: 60_000 });
    budget.consume('search.web.sync', 0.009);
    expect(budget.allows('search.web.sync', 0.009)).toBe(false);
    expect(budget.state().stoppedBy).toContain('cost_ceiling');
  });

  it('stops on the wall clock', () => {
    let now = 0;
    const budget = new BudgetGuard({ calls: {}, maxCostUsd: 10, wallClockMs: 100 }, 0, () => now);
    expect(budget.allows('x')).toBe(true);
    now = 200;
    expect(budget.allows('x')).toBe(false);
    expect(budget.state().stoppedBy).toContain('wall_clock');
  });
});

describe('UsageRecorder', () => {
  it('charges executed calls only, and marks the basis as an estimate', () => {
    const usage = new UsageRecorder();
    const base = { provider: 'yandex', latencyMs: 10, occurredAt: '2026-09-08T00:00:00.000Z' };

    usage.record({
      ...base,
      operation: 'search.web.sync',
      priceKey: 'search.web.sync',
      cacheHit: false,
      failed: false,
    });
    usage.record({
      ...base,
      operation: 'search.web.sync',
      priceKey: 'search.web.sync',
      cacheHit: true,
      failed: false,
    });
    usage.record({
      ...base,
      operation: 'search.web.sync',
      priceKey: 'search.web.sync',
      cacheHit: false,
      failed: true,
    });

    const totals = usage.totals()[0]!;
    expect(totals).toMatchObject({ requested: 3, executed: 1, cacheHits: 1, failures: 1 });
    // 488 ₽ / 1000 queries: one executed call, and neither the cache hit nor the failure.
    expect(usage.estimatedCostRub()).toBeCloseTo(0.488, 6);
  });

  it('charges nothing for a free operation', () => {
    const usage = new UsageRecorder();
    usage.record({
      provider: 'yandex',
      operation: 'wordstat.regionsTree',
      priceKey: 'wordstat.regionsTree',
      cacheHit: false,
      failed: false,
      latencyMs: 5,
      occurredAt: '2026-09-08T00:00:00.000Z',
    });
    expect(usage.estimatedCostRub()).toBe(0);
  });
});
