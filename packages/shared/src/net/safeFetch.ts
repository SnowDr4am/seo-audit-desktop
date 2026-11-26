import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { type Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate, gunzipSync } from 'node:zlib';
import { AppError } from '../errors.js';
import { parseTargetUrl, resolveAllowedAddress, type UrlGuardOptions } from './urlGuard.js';

export type RedirectHop = { url: string; status: number };

export type SafeFetchLimits = {
  maxResponseBytes: number;
  maxDecompressedBytes: number;
  maxCompressionRatio: number;
  maxRedirects: number;
  requestTimeoutMs: number;
};

export type SafeFetchOptions = UrlGuardOptions & {
  limits: SafeFetchLimits;
  userAgent: string;
  acceptLanguage?: string;
  accept?: string;
  /**
   * `sitemap.xml.gz` is served as a gzip *payload*, not as a gzip transfer encoding, so the
   * transport layer never unwraps it. Off by default: it changes what `body` means.
   */
  gunzipPayload?: boolean;
};

export type SafeFetchResponse = {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  redirectChain: RedirectHop[];
  body: string;
  /** True when `body` came out of a gzip payload rather than straight off the wire. */
  payloadGunzipped: boolean;
  bytesRead: number;
  bytesDecoded: number;
  truncated: boolean;
  startedAt: string;
  completedAt: string;
  durationMs: number;
};

/**
 * Node 22 connects with `autoSelectFamily`, which calls `lookup` with `all: true` and
 * expects an array; the single-address form is still used elsewhere. Both shapes must be
 * answered or the pinned connection fails with "Invalid IP address: undefined".
 */
const pinnedLookup =
  (address: string, family: 4 | 6): LookupFunction =>
  (_hostname, options, callback) => {
    if (typeof options === 'object' && options !== null && options.all === true) {
      (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [
        { address, family },
      ]);
      return;
    }
    (callback as (e: null, a: string, f: number) => void)(null, address, family);
  };

function decoderFor(encoding: string | undefined): { stream: Transform | null } {
  switch ((encoding ?? '').trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return { stream: createGunzip() };
    case 'deflate':
      return { stream: createInflate() };
    case 'br':
      return { stream: createBrotliDecompress() };
    default:
      return { stream: null };
  }
}

type RawResponse = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  bytesRead: number;
  truncated: boolean;
};

async function readBody(
  source: Readable,
  encoding: string | undefined,
  limits: SafeFetchLimits,
): Promise<{ body: Buffer; bytesRead: number; truncated: boolean }> {
  const { stream: decoder } = decoderFor(encoding);
  const chunks: Buffer[] = [];
  let bytesRead = 0;
  let bytesDecoded = 0;
  let truncated = false;

  return await new Promise((resolve, reject) => {
    const finish = (): void => {
      source.destroy();
      decoder?.destroy();
      resolve({ body: Buffer.concat(chunks), bytesRead, truncated });
    };

    source.on('data', (chunk: Buffer) => {
      bytesRead += chunk.length;
      // Content-Length is attacker-controlled; the cap applies to bytes actually read.
      if (bytesRead > limits.maxResponseBytes) {
        truncated = true;
        finish();
      }
    });

    const sink = decoder === null ? source : source.pipe(decoder);

    sink.on('data', (chunk: Buffer) => {
      bytesDecoded += chunk.length;
      if (bytesDecoded > limits.maxDecompressedBytes) {
        truncated = true;
        finish();
        return;
      }
      if (
        decoder !== null &&
        bytesRead > 0 &&
        bytesDecoded / bytesRead > limits.maxCompressionRatio &&
        bytesDecoded > 1024 * 1024
      ) {
        reject(
          new AppError('DECOMPRESSION_LIMIT_EXCEEDED', 'Compression ratio exceeds the limit', {
            bytesRead,
            bytesDecoded,
          }),
        );
        source.destroy();
        decoder.destroy();
        return;
      }
      chunks.push(chunk);
    });

    sink.on('end', () => resolve({ body: Buffer.concat(chunks), bytesRead, truncated }));
    sink.on('error', (error: Error) => reject(new AppError('NETWORK_ERROR', error.message)));
    source.on('error', (error: Error) => reject(new AppError('NETWORK_ERROR', error.message)));
  });
}

async function requestOnce(url: URL, options: SafeFetchOptions): Promise<RawResponse> {
  const pinned = await resolveAllowedAddress(url.hostname, options);
  const transport = url.protocol === 'https:' ? https : http;

  return await new Promise<RawResponse>((resolve, reject) => {
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port === '' ? undefined : Number(url.port),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        lookup: pinnedLookup(pinned.address, pinned.family),
        servername: url.protocol === 'https:' ? url.hostname : undefined,
        headers: {
          'user-agent': options.userAgent,
          accept:
            options.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-encoding': 'gzip, deflate, br',
          'accept-language': options.acceptLanguage ?? 'ru,en;q=0.8',
        },
        timeout: options.limits.requestTimeoutMs,
      },
      (response) => {
        readBody(response, response.headers['content-encoding'], options.limits).then(
          (read) =>
            resolve({
              status: response.statusCode ?? 0,
              headers: response.headers,
              body: read.body,
              bytesRead: read.bytesRead,
              truncated: read.truncated,
            }),
          reject,
        );
      },
    );

    request.on('timeout', () => {
      request.destroy(new AppError('REQUEST_TIMEOUT', 'Request timed out'));
    });
    request.on('error', (error: Error) => {
      reject(error instanceof AppError ? error : new AppError('NETWORK_ERROR', error.message));
    });
    request.end();
  });
}

function flattenHeaders(headers: http.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    // Cookies are never kept as evidence — SECURITY.md § 6.
    if (key === 'set-cookie') continue;
    out[key] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const GZIP_MAGIC = 0x1f8b;

const isGzipPayload = (body: Buffer): boolean =>
  body.length > 2 && body.readUInt16BE(0) === GZIP_MAGIC;

/**
 * Header charset first, then `<meta charset>` / `<meta http-equiv>` from the first 2 KB.
 * A charset the platform does not know is a site defect, not a crawl failure: the bytes are
 * still read as UTF-8 rather than the response being dropped.
 */
function decodeBody(body: Buffer, contentType: string | undefined): string {
  const fromHeader = /charset=\s*"?([\w-]+)"?/i.exec(contentType ?? '')?.[1]?.toLowerCase();
  const head = body.subarray(0, 2048).toString('latin1');
  const fromMeta =
    /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head)?.[1]?.toLowerCase() ?? undefined;

  const charset = fromHeader ?? fromMeta;
  if (charset === undefined || charset === 'utf-8' || charset === 'utf8' || charset === 'ascii') {
    return body.toString('utf8');
  }
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return body.toString('utf8');
  }
}

/**
 * The single outbound HTTP entry point (SECURITY.md § 2). Redirects are followed
 * manually so every hop is revalidated against the address blocklist.
 */
export async function safeFetch(
  input: string,
  options: SafeFetchOptions,
): Promise<SafeFetchResponse> {
  const startedAt = new Date();
  const requested = parseTargetUrl(input);
  const redirectChain: RedirectHop[] = [];

  let current = requested;
  for (let hop = 0; ; hop += 1) {
    const response = await requestOnce(current, options);

    const location = response.headers.location;
    if (REDIRECT_STATUSES.has(response.status) && typeof location === 'string') {
      if (hop >= options.limits.maxRedirects) {
        throw new AppError('REDIRECT_LIMIT_EXCEEDED', 'Too many redirects', {
          chain: redirectChain.map((h) => h.url),
        });
      }
      redirectChain.push({ url: current.toString(), status: response.status });
      const next = parseTargetUrl(new URL(location, current).toString());
      // A URL the chain already visited can never resolve, however high the hop limit is.
      // Reporting that as a loop rather than as "too many redirects" is the difference
      // between naming a bug and naming our own budget (CP2 § 15).
      if (redirectChain.some((hop) => hop.url === next.toString())) {
        throw new AppError('REDIRECT_LOOP', 'Redirect chain returns to a URL it already visited', {
          chain: [...redirectChain.map((hop) => hop.url), next.toString()],
          repeated: next.toString(),
        });
      }
      current = next;
      continue;
    }

    const completedAt = new Date();

    let payload = response.body;
    let payloadGunzipped = false;
    if (options.gunzipPayload === true && isGzipPayload(payload)) {
      try {
        payload = gunzipSync(payload, { maxOutputLength: options.limits.maxDecompressedBytes });
        payloadGunzipped = true;
      } catch (cause) {
        throw new AppError('DECOMPRESSION_LIMIT_EXCEEDED', 'Gzip payload could not be expanded', {
          url: current.toString(),
          cause: cause instanceof Error ? cause.message : String(cause),
        });
      }
    }

    return {
      requestedUrl: requested.toString(),
      finalUrl: current.toString(),
      status: response.status,
      headers: flattenHeaders(response.headers),
      redirectChain,
      body: decodeBody(payload, response.headers['content-type']),
      payloadGunzipped,
      bytesRead: response.bytesRead,
      bytesDecoded: payload.length,
      truncated: response.truncated,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - startedAt.getTime(),
    };
  }
}
