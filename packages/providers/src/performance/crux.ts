import {
  AppError,
  type FieldMetricCode,
  type FieldPerformanceAnswer,
  type FieldPerformancePort,
  type Logger,
} from '@scanner/shared';
import { ProviderHttp, RateLimiter } from '../http.js';

export const CRUX_PROVIDER_VERSION = 'crux_api@1';

const ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';

/** CrUX metric names → ours. TTFB was published as experimental first; both spellings map. */
const METRICS: Record<string, FieldMetricCode> = {
  largest_contentful_paint: 'lcp',
  interaction_to_next_paint: 'inp',
  cumulative_layout_shift: 'cls',
  experimental_time_to_first_byte: 'ttfb',
  time_to_first_byte: 'ttfb',
  first_contentful_paint: 'fcp',
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const dateOf = (value: unknown): string | null => {
  const date = asRecord(value);
  const [year, month, day] = [date['year'], date['month'], date['day']];
  if (typeof year !== 'number' || typeof month !== 'number' || typeof day !== 'number') return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

/**
 * Turns one `queryRecord` answer into a field record. CLS arrives as a string ("0.05"), the
 * timings as integers; a metric the record does not carry is left out rather than set to 0.
 */
export function parseCruxRecord(body: unknown): FieldPerformanceAnswer {
  const record = asRecord(asRecord(body)['record']);
  const key = asRecord(record['key']);
  const scopeKey =
    typeof key['url'] === 'string'
      ? key['url']
      : typeof key['origin'] === 'string'
        ? key['origin']
        : null;
  if (scopeKey === null) return { state: 'no_data' };

  const p75: Partial<Record<FieldMetricCode, number>> = {};
  for (const [name, metric] of Object.entries(asRecord(record['metrics']))) {
    const code = METRICS[name];
    if (code === undefined) continue;
    const raw = asRecord(asRecord(metric)['percentiles'])['p75'];
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
    if (Number.isFinite(value)) p75[code] = value;
  }

  const period = asRecord(record['collectionPeriod']);
  const first = dateOf(period['firstDate']);
  const last = dateOf(period['lastDate']);
  const formFactor = key['formFactor'];

  return {
    state: 'ok',
    record: {
      scope: typeof key['url'] === 'string' ? 'url' : 'origin',
      key: scopeKey,
      formFactor: formFactor === 'PHONE' || formFactor === 'DESKTOP' ? formFactor : 'ALL',
      collectionPeriod:
        first === null || last === null ? null : { firstDate: first, lastDate: last },
      p75,
    },
  };
}

/**
 * The field source (R9): Chrome UX Report, 28 days of real Chrome users at the 75th
 * percentile, phone form factor. It needs its own API key and is bound only when one is set;
 * without it the audit states that field data was not collected and runs on. The key travels
 * in a request header, never in the URL that a log line could carry.
 */
export function createCruxFieldProvider(options: {
  apiKey: string;
  logger: Logger;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): FieldPerformancePort {
  const http = new ProviderHttp({
    provider: 'crux',
    logger: options.logger,
    rateLimiter: new RateLimiter(200),
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  });
  let requests = 0;
  let failures = 0;
  let latencyMsTotal = 0;

  async function query(input: { url?: string; origin?: string }): Promise<FieldPerformanceAnswer> {
    requests += 1;
    try {
      const response = await http.json({
        url: ENDPOINT,
        method: 'POST',
        operation: input.url === undefined ? 'crux.origin' : 'crux.url',
        timeoutMs: options.timeoutMs ?? 10_000,
        headers: { 'X-Goog-Api-Key': options.apiKey },
        body: {
          ...(input.url === undefined ? { origin: input.origin } : { url: input.url }),
          formFactor: 'PHONE',
        },
      });
      latencyMsTotal += response.latencyMs;
      return parseCruxRecord(response.body);
    } catch (cause) {
      // CrUX answers 404 for a key with too little traffic: that is "no data", not a failure.
      if (cause instanceof AppError && cause.details?.['status'] === 404)
        return { state: 'no_data' };
      failures += 1;
      throw cause;
    }
  }

  return {
    meta: { id: 'crux', version: CRUX_PROVIDER_VERSION },
    query,
    usage: () => ({ requests, failures, latencyMsTotal }),
  };
}
