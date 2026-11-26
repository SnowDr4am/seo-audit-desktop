import { crawlPolicy } from '@scanner/config';
import { AppError, nowIso } from '@scanner/shared';
import { fetchRawPage, type FetchPageOptions } from './fetchPage.js';
import { emptyRobots, parseRobotsTxt, type RobotsDocument } from './robots.js';
import { parseSitemap, type SitemapDocument } from './sitemap.js';
import { normalizeUrl } from './url.js';

export type SitemapUrl = { loc: string; lastmod: string | null; sitemap: string };

export type SitemapCollection = {
  documents: SitemapDocument[];
  urls: SitemapUrl[];
  /** True when a limit stopped the walk before every declared document was read. */
  limited: boolean;
};

export async function fetchRobots(
  origin: string,
  options: FetchPageOptions = {},
): Promise<RobotsDocument> {
  const url = new URL('/robots.txt', origin).toString();
  const document = emptyRobots(url);

  try {
    const response = await fetchRawPage(url, { ...options, accept: 'text/plain,*/*;q=0.8' });
    document.status = response.status;
    document.fetchedAt = response.completedAt;
    document.bytes = response.bytesDecoded;

    if (response.status >= 200 && response.status < 300) {
      const parsed = parseRobotsTxt(response.body);
      document.available = true;
      document.groups = parsed.groups;
      document.sitemaps = parsed.sitemaps;
      document.parseNotes = parsed.parseNotes;
    }
  } catch (error) {
    // A missing or unreachable robots.txt is informational, never fatal (CP1 § 5).
    document.errorCode = AppError.from(error).code;
  }

  return document;
}

const isGzipUrl = (url: string): boolean => /\.gz(\?|$)/i.test(url);

/**
 * Walks sitemap declarations breadth-first through indexes, inside the document, URL and
 * byte budgets from `crawlPolicy.sitemap`. A huge sitemap truncates; it never runs away.
 */
export async function collectSitemaps(
  seeds: { url: string; discoveredVia: SitemapDocument['discoveredVia'] }[],
  options: FetchPageOptions = {},
): Promise<SitemapCollection> {
  const limits = crawlPolicy.sitemap;
  const documents: SitemapDocument[] = [];
  const urls: SitemapUrl[] = [];
  const seen = new Set<string>();
  const queue = [...seeds];
  let bytes = 0;
  let limited = false;

  while (queue.length > 0) {
    if (documents.length >= limits.maxDocuments || bytes >= limits.maxBytes) {
      limited = true;
      break;
    }

    const next = queue.shift()!;
    const normalized = normalizeUrl(next.url);
    if (normalized === null || seen.has(normalized)) continue;
    seen.add(normalized);

    const record: SitemapDocument = {
      url: normalized,
      status: null,
      kind: 'unknown',
      discoveredVia: next.discoveredVia,
      available: false,
      fetchedAt: null,
      urlCount: 0,
      childCount: 0,
      bytes: 0,
      gzip: false,
      parseNotes: [],
      errorCode: null,
    };
    documents.push(record);

    try {
      const response = await fetchRawPage(normalized, {
        ...options,
        accept: 'application/xml,text/xml,*/*;q=0.8',
        gunzipPayload: isGzipUrl(normalized) || /gzip/i.test(options.accept ?? ''),
      });

      record.status = response.status;
      record.fetchedAt = response.completedAt;
      record.bytes = response.bytesDecoded;
      record.gzip = response.payloadGunzipped;
      bytes += response.bytesDecoded;

      if (response.status < 200 || response.status >= 300) continue;

      const remaining = Math.max(0, limits.maxUrls - urls.length);
      const parsed = parseSitemap(response.body, remaining);
      record.kind = parsed.kind;
      record.parseNotes = parsed.parseNotes;
      record.available = parsed.kind !== 'unknown';

      if (parsed.kind === 'sitemapindex') {
        record.childCount = parsed.entries.length;
        for (const entry of parsed.entries) {
          queue.push({ url: entry.loc, discoveredVia: 'index' });
        }
        continue;
      }

      for (const entry of parsed.entries) {
        const loc = normalizeUrl(entry.loc);
        if (loc === null) {
          record.parseNotes.push('invalid_loc');
          continue;
        }
        if (urls.length >= limits.maxUrls) {
          limited = true;
          break;
        }
        urls.push({ loc, lastmod: entry.lastmod, sitemap: normalized });
        record.urlCount += 1;
      }
    } catch (error) {
      record.errorCode = AppError.from(error).code;
      record.fetchedAt = record.fetchedAt ?? nowIso();
    }
  }

  if (queue.length > 0) limited = true;
  return { documents, urls, limited };
}
