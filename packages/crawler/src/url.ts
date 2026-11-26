import { NON_CRAWLABLE_EXTENSIONS, TRACKING_QUERY_PARAMS } from '@scanner/config';
import { parseTargetUrl } from '@scanner/shared';

export type UrlSkipReason =
  'unsupported_scheme' | 'off_site' | 'non_crawlable_extension' | 'unparseable';

export type UrlClassification =
  | { kind: 'crawlable'; url: string }
  | { kind: 'external'; url: string }
  | { kind: 'skipped'; reason: UrlSkipReason; raw: string };

const stripWww = (host: string): string => host.replace(/^www\./i, '');

/**
 * Same-site is decided on the host alone, with `www.` folded away. Without a public-suffix
 * list a subdomain cannot be told from a separate site, so subdomains count as external:
 * over-crawling someone else's host is the worse of the two mistakes.
 */
export const isSameSite = (a: string, b: string): boolean =>
  stripWww(a.toLowerCase()) === stripWww(b.toLowerCase());

export const extensionOf = (pathname: string): string | null => {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  const dot = last.lastIndexOf('.');
  return dot <= 0 ? null : last.slice(dot + 1).toLowerCase();
};

/**
 * Canonical form used as the crawl identity of a URL: scheme and host lower-cased, default
 * port and fragment dropped, tracking parameters removed, remaining query sorted.
 * The trailing slash is deliberately preserved — `/a` and `/a/` may be different documents,
 * and telling the user they are the same is itself one of the findings.
 */
export function normalizeUrl(input: string, base?: string): string | null {
  let url: URL;
  try {
    url = base === undefined ? new URL(input) : new URL(input, base);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  url.hash = '';
  url.username = '';
  url.password = '';
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    (url.protocol === 'http:' && url.port === '80') ||
    (url.protocol === 'https:' && url.port === '443')
  ) {
    url.port = '';
  }
  if (url.pathname === '') url.pathname = '/';

  const kept = [...url.searchParams.entries()].filter(
    ([key]) => !TRACKING_QUERY_PARAMS.some((pattern) => pattern.test(key)),
  );
  kept.sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1));
  url.search = '';
  for (const [key, value] of kept) url.searchParams.append(key, value);

  return url.toString();
}

/**
 * Key under which URL variants that almost certainly serve the same document are grouped:
 * host without `www.`, path without its trailing slash and without case, no query.
 * Used only to *report* variants — never to skip crawling one of them.
 */
export function variantKey(normalized: string): string {
  const url = new URL(normalized);
  const path = url.pathname.replace(/\/+$/, '').toLowerCase();
  return `${stripWww(url.hostname)}${path === '' ? '/' : path}${url.search}`;
}

export function classifyLink(href: string, base: string, siteHost: string): UrlClassification {
  const trimmed = href.trim();
  if (trimmed === '' || trimmed.startsWith('#')) {
    return { kind: 'skipped', reason: 'unparseable', raw: href };
  }
  if (
    /^(mailto|tel|sms|javascript|data|blob|ftp|file|about|whatsapp|viber|skype|callto):/i.test(
      trimmed,
    )
  ) {
    return { kind: 'skipped', reason: 'unsupported_scheme', raw: trimmed };
  }

  const normalized = normalizeUrl(trimmed, base);
  if (normalized === null) return { kind: 'skipped', reason: 'unparseable', raw: trimmed };

  const url = new URL(normalized);
  if (!isSameSite(url.hostname, siteHost)) return { kind: 'external', url: normalized };

  const extension = extensionOf(url.pathname);
  if (extension !== null && NON_CRAWLABLE_EXTENSIONS.has(extension)) {
    return { kind: 'skipped', reason: 'non_crawlable_extension', raw: normalized };
  }

  return { kind: 'crawlable', url: normalized };
}

/** Normalizes the entry URL through the same guard the network layer uses. */
export function normalizeSeedUrl(input: string): string {
  const parsed = parseTargetUrl(input);
  return normalizeUrl(parsed.toString()) ?? parsed.toString();
}
