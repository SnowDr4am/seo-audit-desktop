import { AppError, type Logger } from '@scanner/shared';
import { ProviderHttp, RateLimiter, type ProviderHttpOptions } from '../http.js';

export const YANDEX_SEARCH_API_BASE = 'https://searchapi.api.cloud.yandex.net';
export const YANDEX_OPERATION_API_BASE = 'https://operation.api.cloud.yandex.net';

/**
 * The API surface actually observed during the CP3 connectivity check, recorded so a report
 * can state what produced its numbers and so a breaking change upstream shows up as a
 * version mismatch rather than as silently different data (docs/PROVIDERS.md).
 */
export const YANDEX_SEARCH_API_VERSION = 'search-api/v2';

export type YandexCredentials = {
  apiKey: string;
  /**
   * Optional. The service confirmed during the CP3 connectivity check that it resolves the
   * folder from the service-account API key when the field is absent, so a deployment that
   * only has a key still works (CP3 § 0).
   */
  folderId?: string;
};

export type YandexClientOptions = {
  credentials: YandexCredentials;
  logger: Logger;
  timeoutMs: number;
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
  retry?: ProviderHttpOptions['retry'];
};

/**
 * Auth lives here and only here. The key is put on a request header and never enters a log
 * line, an error, an `AuditResult`, an evidence file or the PDF (CP3 § 48).
 */
export class YandexClient {
  private readonly http: ProviderHttp;

  constructor(private readonly options: YandexClientOptions) {
    if (options.credentials.apiKey.trim() === '') {
      throw new AppError('PROVIDER_NOT_CONFIGURED', 'Yandex API key is not configured', {
        provider: 'yandex',
      });
    }
    this.http = new ProviderHttp({
      provider: 'yandex',
      logger: options.logger,
      rateLimiter: new RateLimiter(options.minIntervalMs ?? 150),
      ...(options.retry === undefined ? {} : { retry: options.retry }),
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });
  }

  private authHeaders(): Record<string, string> {
    return { authorization: `Api-Key ${this.options.credentials.apiKey}` };
  }

  /** Adds `folderId` only when one is configured; the service infers it otherwise. */
  withFolder<T extends Record<string, unknown>>(body: T): T & { folderId?: string } {
    const folderId = this.options.credentials.folderId;
    return folderId === undefined || folderId === '' ? body : { ...body, folderId };
  }

  async post(path: string, body: Record<string, unknown>, operation: string): Promise<unknown> {
    const response = await this.http.json({
      url: `${YANDEX_SEARCH_API_BASE}${path}`,
      method: 'POST',
      body,
      headers: this.authHeaders(),
      timeoutMs: this.options.timeoutMs,
      operation,
    });
    return response.body;
  }

  async postTimed(
    path: string,
    body: Record<string, unknown>,
    operation: string,
  ): Promise<{ body: unknown; latencyMs: number }> {
    const response = await this.http.json({
      url: `${YANDEX_SEARCH_API_BASE}${path}`,
      method: 'POST',
      body,
      headers: this.authHeaders(),
      timeoutMs: this.options.timeoutMs,
      operation,
    });
    return { body: response.body, latencyMs: response.latencyMs };
  }

  async getOperation(operationId: string): Promise<unknown> {
    const response = await this.http.json({
      url: `${YANDEX_OPERATION_API_BASE}/operations/${encodeURIComponent(operationId)}`,
      method: 'GET',
      headers: this.authHeaders(),
      timeoutMs: this.options.timeoutMs,
      operation: 'operations.get',
    });
    return response.body;
  }
}

/**
 * Wordstat and the search index return int64 as JSON strings (a protobuf artefact). Reading
 * them as numbers up front stops a "1100" from being concatenated somewhere downstream.
 */
export const asCount = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
};

export const asNullableNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
