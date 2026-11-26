export type SitemapKind = 'urlset' | 'sitemapindex' | 'unknown';

export type SitemapEntry = { loc: string; lastmod: string | null };

export type ParsedSitemap = {
  kind: SitemapKind;
  entries: SitemapEntry[];
  parseNotes: string[];
};

export type SitemapDocument = {
  url: string;
  status: number | null;
  kind: SitemapKind;
  /** Discovered from robots.txt, guessed at `/sitemap.xml`, or referenced by an index. */
  discoveredVia: 'robots' | 'convention' | 'index';
  available: boolean;
  fetchedAt: string | null;
  urlCount: number;
  childCount: number;
  bytes: number;
  gzip: boolean;
  parseNotes: string[];
  errorCode: string | null;
};

const decodeEntities = (value: string): string =>
  value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

const BLOCK = /<(url|sitemap)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
const LOC = /<loc\b[^>]*>([\s\S]*?)<\/loc\s*>/i;
const LASTMOD = /<lastmod\b[^>]*>([\s\S]*?)<\/lastmod\s*>/i;

/**
 * Deliberately tolerant: a sitemap that a strict XML parser rejects is still worth reading,
 * and the malformation is reported as a parse note rather than losing every URL in the file.
 */
export function parseSitemap(xml: string, limit: number): ParsedSitemap {
  const parseNotes: string[] = [];
  const looksXml = /<\s*(\?xml|urlset|sitemapindex)/i.test(xml);
  if (!looksXml) return { kind: 'unknown', entries: [], parseNotes: ['not_xml'] };

  const isIndex = /<\s*sitemapindex\b/i.test(xml);
  const kind: SitemapKind = isIndex
    ? 'sitemapindex'
    : /<\s*urlset\b/i.test(xml)
      ? 'urlset'
      : 'unknown';
  if (kind === 'unknown') parseNotes.push('unknown_root_element');

  const entries: SitemapEntry[] = [];
  let truncated = false;
  BLOCK.lastIndex = 0;

  for (let match = BLOCK.exec(xml); match !== null; match = BLOCK.exec(xml)) {
    if (entries.length >= limit) {
      truncated = true;
      break;
    }
    const inner = match[2]!;
    const loc = LOC.exec(inner)?.[1];
    if (loc === undefined) {
      parseNotes.push('entry_without_loc');
      continue;
    }
    const lastmod = LASTMOD.exec(inner)?.[1];
    entries.push({
      loc: decodeEntities(loc),
      lastmod: lastmod === undefined ? null : decodeEntities(lastmod),
    });
  }

  if (truncated) parseNotes.push(`truncated_at:${limit}`);
  if (entries.length === 0 && !truncated) parseNotes.push('no_entries');

  return { kind, entries, parseNotes };
}
