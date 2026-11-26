import type { ProviderCachePort } from '@scanner/shared';
import { nowIso } from '@scanner/shared';
import { withProviderCache } from '../cache.js';
import type { UsageRecorder } from '../usage.js';
import type {
  DynamicsRequest,
  DynamicsResult,
  ExpandSeedRequest,
  ExpandSeedResult,
  KeywordDemandProvider,
  ProviderMeta,
  RegionDistributionRequest,
  RegionDistributionResult,
  RegionNode,
} from '@scanner/shared';
import {
  asArray,
  asCount,
  asNullableNumber,
  asRecord,
  YANDEX_SEARCH_API_VERSION,
  type YandexClient,
} from './client.js';

/**
 * Wordstat, as exposed through Yandex Search API v2. Four REST methods, verified against the
 * published reference: `topRequests`, `dynamics`, `regions` and `getRegionsTree`
 * (docs/PROVIDERS.md records the endpoints and the fields we keep).
 *
 * What `count` measures: how often the phrase was asked on Yandex over the **last 30 days**
 * in the selected region, across the selected device types. It is not visits, not clicks and
 * not a forecast, and the provider name for it travels with the number so nothing downstream
 * can quietly rename it (CP3 § 9).
 */
export const WORDSTAT_FREQUENCY_METRIC = 'yandex_wordstat_shows_30d';

const PATHS = {
  topRequests: '/v2/wordstat/topRequests',
  dynamics: '/v2/wordstat/dynamics',
  regions: '/v2/wordstat/regions',
  regionsTree: '/v2/wordstat/getRegionsTree',
} as const;

const PERIODS = {
  monthly: 'PERIOD_MONTHLY',
  weekly: 'PERIOD_WEEKLY',
  daily: 'PERIOD_DAILY',
} as const;

const GRANULARITY = {
  all: 'REGION_ALL',
  regions: 'REGION_REGIONS',
  cities: 'REGION_CITIES',
} as const;

export type YandexWordstatOptions = {
  client: YandexClient;
  cache: ProviderCachePort;
  usage: UsageRecorder;
  now?: () => string;
};

export class YandexWordstatProvider implements KeywordDemandProvider {
  readonly meta: ProviderMeta = {
    id: 'yandex.wordstat',
    label: 'Яндекс Wordstat',
    apiVersion: YANDEX_SEARCH_API_VERSION,
  };

  readonly frequencyMetric = WORDSTAT_FREQUENCY_METRIC;

  private readonly now: () => string;

  constructor(private readonly options: YandexWordstatOptions) {
    this.now = options.now ?? nowIso;
  }

  private async call<T>(
    operation: keyof typeof PATHS,
    priceKey: string | null,
    params: Record<string, unknown>,
    map: (body: unknown) => T,
  ): Promise<{ value: T; cacheHit: boolean; collectedAt: string; latencyMs: number }> {
    let latencyMs = 0;
    let failed = false;
    let cacheHit = false;
    try {
      const cached = await withProviderCache(
        this.options.cache,
        {
          provider: 'yandex',
          operation: `wordstat.${operation}`,
          apiVersion: this.meta.apiVersion,
          params,
        },
        this.now,
        async () => {
          const response = await this.options.client.postTimed(
            PATHS[operation],
            this.options.client.withFolder(params),
            `wordstat.${operation}`,
          );
          latencyMs = response.latencyMs;
          return response.body;
        },
      );
      cacheHit = cached.cacheHit;
      return {
        value: map(cached.value),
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
        operation: `wordstat.${operation}`,
        priceKey,
        cacheHit,
        failed,
        latencyMs,
        occurredAt: this.now(),
      });
    }
  }

  async expandSeed(request: ExpandSeedRequest): Promise<ExpandSeedResult> {
    const called = await this.call(
      'topRequests',
      'wordstat.topRequests',
      {
        phrase: request.phrase,
        numPhrases: Math.max(1, Math.min(2000, request.limit)),
        regions: [request.regionId],
      },
      (body) => {
        const record = asRecord(body);
        const read = (key: string, association: boolean) =>
          asArray(record[key]).map((item) => {
            const entry = asRecord(item);
            return {
              phrase: typeof entry['phrase'] === 'string' ? entry['phrase'] : '',
              count: asCount(entry['count']),
              association,
            };
          });
        return {
          totalCount: record['totalCount'] === undefined ? null : asCount(record['totalCount']),
          // Associations are semantically related phrases rather than substring matches, and
          // that difference decides how far a keyword may be trusted later.
          phrases: [...read('results', false), ...read('associations', true)].filter(
            (item) => item.phrase !== '',
          ),
        };
      },
    );

    return {
      phrase: request.phrase,
      totalCount: called.value.totalCount,
      phrases: called.value.phrases,
      cacheHit: called.cacheHit,
      collectedAt: called.collectedAt,
      latencyMs: called.latencyMs,
    };
  }

  async getDynamics(request: DynamicsRequest): Promise<DynamicsResult> {
    const called = await this.call(
      'dynamics',
      'wordstat.dynamics',
      {
        phrase: request.phrase,
        period: PERIODS[request.period],
        fromDate: request.fromDate,
        toDate: request.toDate,
        regions: [request.regionId],
      },
      (body) =>
        asArray(asRecord(body)['results']).map((item) => {
          const entry = asRecord(item);
          return {
            date: typeof entry['date'] === 'string' ? entry['date'] : '',
            count: asCount(entry['count']),
            share: asNullableNumber(entry['share']),
          };
        }),
    );

    return {
      phrase: request.phrase,
      period: request.period,
      points: called.value.filter((point) => point.date !== ''),
      cacheHit: called.cacheHit,
      collectedAt: called.collectedAt,
      latencyMs: called.latencyMs,
    };
  }

  async getRegionDistribution(
    request: RegionDistributionRequest,
  ): Promise<RegionDistributionResult> {
    const called = await this.call(
      'regions',
      'wordstat.regions',
      { phrase: request.phrase, region: GRANULARITY[request.granularity] },
      (body) =>
        asArray(asRecord(body)['results']).map((item) => {
          const entry = asRecord(item);
          const id = entry['region'];
          return {
            regionId: typeof id === 'string' ? id : String(id ?? ''),
            regionLabel: '',
            count: asCount(entry['count']),
            share: asNullableNumber(entry['share']),
            affinityIndex: asNullableNumber(entry['affinityIndex']),
          };
        }),
    );

    return {
      phrase: request.phrase,
      regions: called.value,
      cacheHit: called.cacheHit,
      collectedAt: called.collectedAt,
      latencyMs: called.latencyMs,
    };
  }

  async getRegions(): Promise<RegionNode[]> {
    const called = await this.call('regionsTree', 'wordstat.regionsTree', {}, (body) => {
      const out: RegionNode[] = [];
      const walk = (nodes: unknown[], parentId: string | null, depth: number): void => {
        for (const node of nodes) {
          const entry = asRecord(node);
          const id = entry['id'];
          const label = entry['label'];
          if (id === undefined || typeof label !== 'string') continue;
          const identifier = typeof id === 'string' ? id : String(id);
          out.push({
            id: identifier,
            label,
            // The tree is country → district → region → city; anything deeper is a city too.
            kind:
              depth === 0 ? 'country' : depth === 1 ? 'district' : depth === 2 ? 'region' : 'city',
            parentId,
          });
          walk(asArray(entry['children']), identifier, depth + 1);
        }
      };
      walk(asArray(asRecord(body)['regions']), null, 0);
      return out;
    });
    return called.value;
  }
}
