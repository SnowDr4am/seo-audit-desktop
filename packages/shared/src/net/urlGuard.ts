import { promises as dns } from 'node:dns';
import { AppError } from '../errors.js';
import { classifyBlockedIp } from './ipRules.js';

export const ALLOWED_PROTOCOLS = ['http:', 'https:'] as const;

/** SECURITY.md § 2.2 — host suffixes that never resolve to something we may scan. */
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'];
const BLOCKED_HOSTS = ['localhost'];

export type ResolvedAddress = { address: string; family: 4 | 6 };

export type UrlGuardOptions = {
  /** Injected in tests to exercise DNS-rebinding scenarios without a real resolver. */
  lookup?: (hostname: string) => Promise<ResolvedAddress[]>;
  /**
   * SECURITY.md § 2.5: scanning a private target is a deliberate, off-by-default choice.
   * Also what lets integration tests run against a loopback fixture server.
   */
  allowPrivateTargets?: boolean;
};

export function parseTargetUrl(input: string): URL {
  const trimmed = input.trim();
  if (trimmed === '') throw new AppError('URL_INVALID', 'URL is empty');

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new AppError('URL_INVALID', 'URL cannot be parsed', { input: trimmed });
  }

  if (!(ALLOWED_PROTOCOLS as readonly string[]).includes(url.protocol)) {
    throw new AppError('URL_SCHEME_NOT_ALLOWED', `Scheme ${url.protocol} is not allowed`, {
      protocol: url.protocol,
    });
  }
  if (url.hostname === '') {
    throw new AppError('URL_INVALID', 'URL has no host');
  }
  if (url.username !== '' || url.password !== '') {
    throw new AppError('URL_INVALID', 'URL must not carry credentials');
  }

  url.hash = '';
  return url;
}

export function assertHostAllowed(hostname: string, allowPrivateTargets = false): void {
  if (allowPrivateTargets) return;
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const bare = host.startsWith('[') ? host.slice(1, -1) : host;

  if (BLOCKED_HOSTS.includes(bare) || BLOCKED_HOST_SUFFIXES.some((s) => bare.endsWith(s))) {
    throw new AppError('URL_HOST_BLOCKED', `Host ${bare} is not scannable`, { host: bare });
  }

  const literal = classifyBlockedIp(bare);
  if (literal !== null && literal !== 'not_an_ip') {
    throw new AppError('URL_ADDRESS_BLOCKED', `Address ${bare} is in a blocked range`, {
      host: bare,
      reason: literal,
    });
  }
}

async function defaultLookup(hostname: string): Promise<ResolvedAddress[]> {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({ address: r.address, family: r.family as 4 | 6 }));
}

/**
 * Resolves the host ourselves and returns the address the connection must be pinned to.
 * Pinning (not re-resolving at connect time) is what closes the DNS-rebinding window
 * between validation and the actual request — SECURITY.md § 2.4.
 */
export async function resolveAllowedAddress(
  hostname: string,
  options: UrlGuardOptions = {},
): Promise<ResolvedAddress> {
  assertHostAllowed(hostname, options.allowPrivateTargets === true);
  if (options.allowPrivateTargets === true) {
    const records = await (options.lookup ?? defaultLookup)(hostname);
    const first = records[0];
    if (first === undefined) {
      throw new AppError('DNS_RESOLUTION_FAILED', `No addresses for ${hostname}`, {
        host: hostname,
      });
    }
    return first;
  }

  const bare = hostname.startsWith('[') ? hostname.slice(1, -1) : hostname;
  const literal = classifyBlockedIp(bare);
  if (literal === null) {
    return { address: bare, family: bare.includes(':') ? 6 : 4 };
  }

  let records: ResolvedAddress[];
  try {
    records = await (options.lookup ?? defaultLookup)(hostname);
  } catch (cause) {
    throw new AppError('DNS_RESOLUTION_FAILED', `Cannot resolve ${hostname}`, {
      host: hostname,
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }

  if (records.length === 0) {
    throw new AppError('DNS_RESOLUTION_FAILED', `No addresses for ${hostname}`, { host: hostname });
  }

  for (const record of records) {
    const reason = classifyBlockedIp(record.address);
    if (reason !== null) {
      throw new AppError('URL_ADDRESS_BLOCKED', `${hostname} resolves into a blocked range`, {
        host: hostname,
        address: record.address,
        reason,
      });
    }
  }

  return records[0]!;
}
