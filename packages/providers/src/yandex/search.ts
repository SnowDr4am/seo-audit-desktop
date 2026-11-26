import { AppError, nowIso, type Logger, type ProviderCachePort } from '@scanner/shared';
import { withProviderCache } from '../cache.js';
import type { UsageRecorder } from '../usage.js';
import type {
  ProviderMeta,
  SearchRequest,
  SearchResponse,
  SearchResultsProvider,
} from '@scanner/shared';
import { asRecord, YANDEX_SEARCH_API_VERSION, type YandexClient } from './client.js';
import { parseYandexSearchXml } from './xml.js';

/**
 * Yandex Search API v2, web search.
 *
 * Sync (`/v2/web/search`) answers in a second or two and costs 488 ₽ per 1000 queries.
 * Deferred (`/v2/web/searchAsync`) costs 30,5 ₽ per 1000 — sixteen times less — but the
 * service documents a **minimum** processing time of five minutes. A quick audit finishes in
 * under a minute, so deferred would turn a 45-second scan into a five-minute one to save a
 * fraction of a rouble on a dozen queries. Sync is therefore the default and deferred is
 * offered for the deep profile, where the volume is high enough and the latency acceptable
 * (ADR-0021, CP3 § 18).
 */
const PATHS = { sync: '/v2/web/search', deferred: '/v2/web/searchAsync' } as const;

/** XML grouping allows 1..100 groups per page; anything deeper needs more pages. */
const MAX_GROUPS_PER_PAGE = 100;
const MAX_RESULTS = 250;

export type YandexSearchOptions = {
  client: YandexClient;
  cache: ProviderCachePort;
  usage: UsageRecorder;
  logger: Logger;
  concurrency?: number;
  /** How long a deferred operation may be polled before the query is given up on. */
  deferredTimeoutMs?: number;
  deferredPollIntervalMs?: number;
  now?: () => string;
  sleep?: (ms: number) => Promise<void>;
};

const decodeRawData = (body: unknown): string => {
  const record = asRecord(body);
  const rawData = record['rawData'];
  if (typeof rawData !== 'string' || rawData === '') {
    throw new AppError('PROVIDER_RESPONSE_INVALID', 'Search response carries no rawData', {
      provider: 'yandex',
      operation: 'search.web',
    });
  }
  return Buffer.from(rawData, 'base64').toString('utf8');
};

export class YandexSearchProvider implements SearchResultsProvider {
  readonly meta: ProviderMeta = {
    id: 'yandex.search',
    label: 'Яндекс Поиск',
    apiVersion: YANDEX_SEARCH_API_VERSION,
  };

  readonly maxDepth = MAX_RESULTS;
  readonly supportsDeferred = true;

  private readonly now: () => string;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: YandexSearchOptions) {
    this.now = options.now ?? nowIso;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private requestBody(request: SearchRequest, page: number, groupsOnPage: number) {
    return {
      query: {
        searchType: 'SEARCH_TYPE_RU',
        queryText: request.query,
        familyMode: 'FAMILY_MODE_NONE',
        page: String(page),
        fixTypoMode: 'FIX_TYPO_MODE_OFF',
      },
      groupSpec: {
        groupMode: 'GROUP_MODE_FLAT',
        groupsOnPage: String(groupsOnPage),
        docsInGroup: '1',
      },
      maxPassages: '2',
      region: request.regionId,
      l10n: request.language === 'ru' ? 'LOCALIZATION_RU' : 'LOCALIZATION_EN',
      responseFormat: 'FORMAT_XML',
    };
  }

  private async fetchPage(request: SearchRequest, page: number, size: number): Promise<string> {
    const body = this.options.client.withFolder(this.requestBody(request, page, size));

    if (request.mode === 'sync') {
      const response = await this.options.client.postTimed(PATHS.sync, body, 'search.web.sync');
      return decodeRawData(response.body);
    }

    const started = await this.options.client.post(PATHS.deferred, body, 'search.web.deferred');
    const operation = asRecord(started);
    const operationId = operation['id'];
    if (typeof operationId !== 'string') {
      throw new AppError('PROVIDER_RESPONSE_INVALID', 'Deferred search returned no operation id', {
        provider: 'yandex',
        operation: 'search.web.deferred',
      });
    }

    const deadline = Date.now() + (this.options.deferredTimeoutMs ?? 420_000);
    const interval = this.options.deferredPollIntervalMs ?? 10_000;
    for (;;) {
      if (operation['done'] === true) break;
      if (Date.now() > deadline) {
        throw new AppError('PROVIDER_TIMEOUT', 'Deferred search did not finish in time', {
          provider: 'yandex',
          operation: 'search.web.deferred',
        });
      }
      await this.sleep(interval);
      const polled = asRecord(await this.options.client.getOperation(operationId));
      if (polled['error'] !== undefined && polled['error'] !== null) {
        const error = asRecord(polled['error']);
        throw new AppError('PROVIDER_UNAVAILABLE', 'Deferred search failed', {
          provider: 'yandex',
          operation: 'search.web.deferred',
          providerMessage: typeof error['message'] === 'string' ? error['message'] : 'unknown',
        });
      }
      if (polled['done'] === true) return decodeRawData(polled['response']);
    }
    return decodeRawData(operation['response']);
  }

  async search(request: SearchRequest): Promise<SearchResponse> {
    const depth = Math.max(1, Math.min(this.maxDepth, request.depth));
    const priceKey = request.mode === 'sync' ? 'search.web.sync' : 'search.web.deferred';
    const operation = `search.web.${request.mode}`;

    let latencyMs = 0;
    let cacheHit = false;
    let failed = false;
    const startedAt = Date.now();

    try {
      const cached = await withProviderCache(
        this.options.cache,
        {
          provider: 'yandex',
          operation: 'search.web',
          apiVersion: this.meta.apiVersion,
          params: {
            query: request.query,
            region: request.regionId,
            language: request.language,
            depth,
          },
        },
        this.now,
        async () => {
          const pages: string[] = [];
          let collected = 0;
          for (let page = 0; collected < depth; page += 1) {
            const size = Math.min(MAX_GROUPS_PER_PAGE, depth - collected);
            const xml = await this.fetchPage(request, page, size);
            pages.push(xml);
            const parsed = parseYandexSearchXml(xml);
            collected += parsed.docs.length;
            // A short page means the engine has nothing more; asking again only costs money.
            if (parsed.docs.length < size) break;
          }
          return pages;
        },
      );

      latencyMs = Date.now() - startedAt;
      cacheHit = cached.cacheHit;

      const documents: SearchResponse['documents'] = [];
      let foundTotal: number | null = null;
      for (const xml of cached.value) {
        const parsed = parseYandexSearchXml(xml);
        if (parsed.error !== null && parsed.docs.length === 0 && documents.length === 0) {
          // Yandex reports "nothing found" as an in-document error. That is a valid answer
          // about the query, not a provider failure, so it becomes an empty result set.
          this.options.logger.info('search returned no results', {
            provider: 'yandex',
            code: parsed.error.code,
          });
        }
        if (foundTotal === null) foundTotal = parsed.found;
        for (const doc of parsed.docs) {
          documents.push({
            rank: documents.length + 1,
            url: doc.url,
            domain: doc.domain,
            title: doc.title,
            snippet: doc.snippet,
          });
          if (documents.length >= depth) break;
        }
        if (documents.length >= depth) break;
      }

      return {
        query: request.query,
        mode: request.mode,
        documents,
        foundTotal,
        depthChecked: documents.length,
        raw: cached.value[0] ?? null,
        cacheHit,
        collectedAt: cached.fetchedAt,
        latencyMs,
      };
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      this.options.usage.record({
        provider: 'yandex',
        operation,
        priceKey,
        cacheHit,
        failed,
        latencyMs,
        occurredAt: this.now(),
      });
    }
  }

  /** Bounded concurrency: a batch must not turn into a burst against the provider. */
  async searchBatch(requests: SearchRequest[]): Promise<PromiseSettledResult<SearchResponse>[]> {
    const limit = Math.max(1, this.options.concurrency ?? 3);
    const results: PromiseSettledResult<SearchResponse>[] = new Array(requests.length);
    let cursor = 0;

    const worker = async (): Promise<void> => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        const request = requests[index];
        if (request === undefined) return;
        try {
          results[index] = { status: 'fulfilled', value: await this.search(request) };
        } catch (reason) {
          results[index] = { status: 'rejected', reason };
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(limit, requests.length) }, worker));
    return results;
  }
}
