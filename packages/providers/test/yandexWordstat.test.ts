import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError } from '@scanner/shared';
import { nullProviderCache, type ProviderCacheEntry } from '@scanner/shared';
import { UsageRecorder } from '../src/usage.js';
import { YandexClient } from '../src/yandex/client.js';
import { YandexWordstatProvider } from '../src/yandex/wordstat.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(fixtures, name), 'utf8'));

const lines: string[] = [];
const logger = {
  debug: (m: string, c?: unknown) => lines.push(`${m} ${JSON.stringify(c ?? {})}`),
  info: (m: string, c?: unknown) => lines.push(`${m} ${JSON.stringify(c ?? {})}`),
  warn: (m: string, c?: unknown) => lines.push(`${m} ${JSON.stringify(c ?? {})}`),
  error: (m: string, c?: unknown) => lines.push(`${m} ${JSON.stringify(c ?? {})}`),
  child: () => logger,
};

const API_KEY = 'mock-wordstat-key';

const respond = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status });

const memoryCache = () => {
  const store = new Map<string, ProviderCacheEntry>();
  return {
    store,
    port: {
      get: (key: string) => store.get(key) ?? null,
      set: (key: string, entry: ProviderCacheEntry) => void store.set(key, entry),
      prune: () => 0,
    },
  };
};

const providerFor = (
  fetchImpl: typeof fetch,
  cache = nullProviderCache,
  usage = new UsageRecorder(),
) =>
  new YandexWordstatProvider({
    client: new YandexClient({
      credentials: { apiKey: API_KEY, folderId: 'b1gfixture' },
      logger,
      timeoutMs: 5_000,
      minIntervalMs: 0,
      fetchImpl,
      retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
    }),
    cache,
    usage,
  });

describe('YandexWordstatProvider', () => {
  beforeEach(() => {
    lines.length = 0;
  });

  it('sends the documented request to the documented endpoint with Api-Key auth', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return respond(200, fixture('wordstat-top-requests.json'));
    }) as unknown as typeof fetch;

    await providerFor(fetchImpl).expandSeed({
      phrase: 'ии фотосессия',
      regionId: '225',
      limit: 60,
    });

    expect(calls[0]?.url).toBe('https://searchapi.api.cloud.yandex.net/v2/wordstat/topRequests');
    expect(calls[0]?.init.method).toBe('POST');
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers['authorization']).toBe(`Api-Key ${API_KEY}`);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      phrase: 'ии фотосессия',
      numPhrases: 60,
      regions: ['225'],
      folderId: 'b1gfixture',
    });
  });

  it('omits folderId when none is configured, letting the key resolve the folder', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return respond(200, fixture('wordstat-regions-tree.json'));
    }) as unknown as typeof fetch;

    const provider = new YandexWordstatProvider({
      client: new YandexClient({
        credentials: { apiKey: API_KEY },
        logger,
        timeoutMs: 5_000,
        minIntervalMs: 0,
        fetchImpl,
      }),
      cache: nullProviderCache,
      usage: new UsageRecorder(),
    });

    await provider.getRegions();
    expect(bodies[0]).toEqual({});
  });

  it('maps the response, keeping counts numeric and associations flagged', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, fixture('wordstat-top-requests.json')),
    ) as unknown as typeof fetch;

    const result = await providerFor(fetchImpl).expandSeed({
      phrase: 'ии фотосессия',
      regionId: '225',
      limit: 60,
    });

    // Live capture: 10 results plus 2 semantic associations.
    expect(result.totalCount).toBe(48000);
    expect(result.phrases).toHaveLength(12);
    expect(result.phrases[0]).toEqual({
      phrase: 'фотосессия ии',
      count: 48000,
      association: false,
    });
    // int64 arrives as a JSON string; it must be a number before anything sums or sorts it.
    expect(typeof result.phrases[1]?.count).toBe('number');
    // Associations are semantically related, not substring matches, and are flagged as such —
    // "wfolio для фотографов" shares no word with the seed.
    const associations = result.phrases.filter((phrase) => phrase.association);
    expect(associations).toHaveLength(2);
    expect(associations.every((phrase) => !phrase.phrase.includes('фотосессия'))).toBe(true);
  });

  it('flattens the region tree with a parent link and a depth-derived kind', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, fixture('wordstat-regions-tree.json')),
    ) as unknown as typeof fetch;

    const regions = await providerFor(fetchImpl).getRegions();
    expect(regions).toEqual([
      { id: '225', label: 'Россия', kind: 'country', parentId: null },
      { id: '3', label: 'Центр', kind: 'district', parentId: '225' },
      { id: '1', label: 'Москва и область', kind: 'region', parentId: '3' },
    ]);
  });

  it('maps a 403 to PROVIDER_PERMISSION_DENIED and does not retry it', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(403, fixture('wordstat-permission-denied.json')),
    ) as unknown as typeof fetch;

    await expect(
      providerFor(fetchImpl).expandSeed({ phrase: 'x', regionId: '225', limit: 10 }),
    ).rejects.toMatchObject({ code: 'PROVIDER_PERMISSION_DENIED' });
    // A permission failure is permanent; retrying it only burns the audit's wall clock.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('maps a 401 to PROVIDER_AUTH_FAILED', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(401, { code: 16, message: "Unknown api key 'AQVN****'" }),
    ) as unknown as typeof fetch;

    await expect(
      providerFor(fetchImpl).expandSeed({ phrase: 'x', regionId: '225', limit: 10 }),
    ).rejects.toMatchObject({ code: 'PROVIDER_AUTH_FAILED' });
  });

  it('retries a 5xx and succeeds on the retry', async () => {
    let attempt = 0;
    const fetchImpl = vi.fn(async () => {
      attempt += 1;
      return attempt === 1
        ? respond(503, { message: 'unavailable' })
        : respond(200, fixture('wordstat-top-requests.json'));
    }) as unknown as typeof fetch;

    const result = await providerFor(fetchImpl).expandSeed({
      phrase: 'ии фотосессия',
      regionId: '225',
      limit: 60,
    });
    expect(attempt).toBe(2);
    expect(result.totalCount).toBe(48000);
  });

  it('never writes the API key into a log line', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, fixture('wordstat-top-requests.json')),
    ) as unknown as typeof fetch;

    await providerFor(fetchImpl).expandSeed({ phrase: 'x', regionId: '225', limit: 10 });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toContain(API_KEY);
  });

  it('keeps the key out of the error it raises', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(403, fixture('wordstat-permission-denied.json')),
    ) as unknown as typeof fetch;

    const error = (await providerFor(fetchImpl)
      .expandSeed({ phrase: 'x', regionId: '225', limit: 10 })
      .catch((cause: unknown) => cause)) as AppError;

    expect(JSON.stringify(error)).not.toContain(API_KEY);
    expect(error.details?.['providerMessage']).toContain('denied');
  });

  it('serves a second identical call from the cache without touching the network', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, fixture('wordstat-top-requests.json')),
    ) as unknown as typeof fetch;

    const cache = memoryCache();
    const usage = new UsageRecorder();
    const provider = providerFor(fetchImpl, cache.port, usage);

    const first = await provider.expandSeed({
      phrase: 'ии фотосессия',
      regionId: '225',
      limit: 60,
    });
    const second = await provider.expandSeed({
      phrase: 'ии фотосессия',
      regionId: '225',
      limit: 60,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(second.totalCount).toBe(48000);
    // A cache hit is free: the audit must not be billed twice for one answer.
    expect(usage.totals()[0]?.cacheHits).toBe(1);
    expect(usage.totals()[0]?.executed).toBe(1);
  });

  it('treats a different region as a different question', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, fixture('wordstat-top-requests.json')),
    ) as unknown as typeof fetch;

    const cache = memoryCache();
    const provider = providerFor(fetchImpl, cache.port);
    await provider.expandSeed({ phrase: 'ии фотосессия', regionId: '225', limit: 60 });
    await provider.expandSeed({ phrase: 'ии фотосессия', regionId: '213', limit: 60 });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cache.store.size).toBe(2);
  });

  it('maps dynamics points with their share', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, fixture('wordstat-dynamics.json')),
    ) as unknown as typeof fetch;

    const result = await providerFor(fetchImpl).getDynamics({
      phrase: 'ии фотосессия',
      regionId: '225',
      period: 'monthly',
      fromDate: '2024-10-01T00:00:00Z',
      toDate: '2025-04-30T00:00:00Z',
    });

    expect(result.points).toHaveLength(7);
    expect(result.points[0]).toEqual({ date: '2024-10-01T00:00:00Z', count: 10000, share: 0.011 });
  });

  it('refuses a provider endpoint that is not allowlisted', () => {
    expect(
      () =>
        new YandexClient({
          credentials: { apiKey: '' },
          logger,
          timeoutMs: 1000,
        }),
    ).toThrowError(/not configured/i);
  });
});
