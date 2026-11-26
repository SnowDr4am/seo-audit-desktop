export type AppErrorCode =
  | 'URL_INVALID'
  | 'URL_SCHEME_NOT_ALLOWED'
  | 'URL_HOST_BLOCKED'
  | 'URL_ADDRESS_BLOCKED'
  | 'DNS_RESOLUTION_FAILED'
  | 'REDIRECT_LIMIT_EXCEEDED'
  | 'REDIRECT_LOOP'
  | 'RESPONSE_TOO_LARGE'
  | 'DECOMPRESSION_LIMIT_EXCEEDED'
  | 'REQUEST_TIMEOUT'
  | 'NETWORK_ERROR'
  | 'TARGET_HTTP_ERROR'
  | 'TARGET_NOT_HTML'
  | 'STAGE_FAILED'
  | 'AUDIT_NOT_FOUND'
  | 'PERSISTENCE_ERROR'
  | 'RENDER_FAILED'
  | 'BROWSER_UNAVAILABLE'
  | 'RENDER_TIMEOUT'
  | 'ROBOTS_UNAVAILABLE'
  | 'SITEMAP_UNAVAILABLE'
  | 'CRAWL_BUDGET_EXHAUSTED'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROVIDER_AUTH_FAILED'
  | 'PROVIDER_PERMISSION_DENIED'
  | 'PROVIDER_RATE_LIMITED'
  | 'PROVIDER_QUOTA_EXCEEDED'
  | 'PROVIDER_INVALID_REQUEST'
  | 'PROVIDER_MODEL_UNAVAILABLE'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_RESPONSE_INVALID'
  | 'PROVIDER_BUDGET_EXHAUSTED'
  | 'INTERNAL_ERROR';

export type AppErrorJson = {
  code: AppErrorCode;
  /** Machine-readable message for developer logs. UI strings are resolved from `code`. */
  message: string;
  details?: Record<string, unknown>;
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: AppErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }

  toJSON(): AppErrorJson {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }

  static from(error: unknown): AppError {
    if (error instanceof AppError) return error;
    if (error instanceof Error) return new AppError('INTERNAL_ERROR', error.message);
    return new AppError('INTERNAL_ERROR', String(error));
  }
}
