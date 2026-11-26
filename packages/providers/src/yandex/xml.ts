/**
 * Yandex returns the result page as an XML document, base64-encoded inside `rawData`. The
 * shape is small and fixed, so it is read with a targeted extractor rather than by pulling
 * in a general XML parser: fewer moving parts, and a malformed response fails loudly instead
 * of half-parsing into plausible-looking rubbish.
 */
export type YandexSearchDoc = {
  url: string;
  domain: string;
  title: string | null;
  snippet: string | null;
};

export type YandexSearchXml = {
  found: number | null;
  docs: YandexSearchDoc[];
  error: { code: string; message: string } | null;
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: ' ',
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, name: string) => {
    const known = ENTITIES[name];
    if (known !== undefined) return known;
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const code = Number.parseInt(name.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (name.startsWith('#')) {
      const code = Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

/** Titles and passages carry `<hlword>` highlight markers; the text is what we want. */
const plainText = (value: string): string =>
  decodeEntities(value.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

const firstTag = (source: string, tag: string): string | null => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(source);
  return match?.[1] ?? null;
};

const allTags = (source: string, tag: string): string[] => {
  const out: string[] = [];
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  let match = pattern.exec(source);
  while (match !== null) {
    out.push(match[1] ?? '');
    match = pattern.exec(source);
  }
  return out;
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

export function parseYandexSearchXml(xml: string): YandexSearchXml {
  const errorMatch = /<error\b([^>]*)>([\s\S]*?)<\/error>/.exec(xml);
  const error =
    errorMatch === null
      ? null
      : {
          code: /code="(\d+)"/.exec(errorMatch[1] ?? '')?.[1] ?? 'unknown',
          message: plainText(errorMatch[2] ?? ''),
        };

  const foundRaw = firstTag(xml, 'found');
  const found = foundRaw === null ? null : Number.parseInt(plainText(foundRaw), 10);

  const docs: YandexSearchDoc[] = [];
  for (const block of allTags(xml, 'doc')) {
    const urlRaw = firstTag(block, 'url');
    if (urlRaw === null) continue;
    const url = plainText(urlRaw);
    if (url === '') continue;

    const domainRaw = firstTag(block, 'domain');
    const titleRaw = firstTag(block, 'title');
    const passages = allTags(block, 'passage')
      .map(plainText)
      .filter((text) => text !== '');
    const headline = firstTag(block, 'headline');

    const snippet =
      passages.length > 0
        ? passages.join(' ')
        : headline === null
          ? null
          : plainText(headline) || null;

    docs.push({
      url,
      domain: domainRaw === null ? hostOf(url) : plainText(domainRaw).replace(/^www\./, ''),
      title: titleRaw === null ? null : plainText(titleRaw) || null,
      snippet,
    });
  }

  return {
    found: found === null || Number.isNaN(found) ? null : found,
    docs,
    error,
  };
}
