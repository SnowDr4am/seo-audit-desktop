import {
  FREE_ACCESS_RULES,
  scriptBundlePolicy,
  SUPPORT_FORM_TEXT_PATTERN,
  type FreeAccessKind,
} from '@scanner/config';
import type { HtmlExtraction } from '../html/extract.js';
import { dedupeAnalyticsTags, detectAnalyticsTags, type ExtractedAnalyticsTag } from './tags.js';

export type ScriptTextScan = {
  analyticsTags: ExtractedAnalyticsTag[];
  freeAccess: { kind: FreeAccessKind; snippet: string }[];
  supportForm: string[];
  /** Other script files this one imports, as written: relative, root-relative or absolute. */
  chunkRefs: string[];
};

export type ScriptBundleRecord = {
  url: string;
  /** The page whose markup referenced the script. */
  pageUrl: string;
  status: 'scanned' | 'truncated' | 'failed';
  bytes: number;
  errorCode: string | null;
  scan: ScriptTextScan | null;
};

/**
 * What the site's own script files said. Built by the audit-core probe, read here: the fetch is
 * I/O and the reading is not.
 */
export type ScriptBundleEvidence = {
  /** `complete` — every same-origin script the entry page references was read to its end. */
  state: 'complete' | 'partial' | 'not_checked';
  scriptsReferenced: number;
  records: ScriptBundleRecord[];
};

export type BundleScriptTarget = { url: string; pageUrl: string };

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
};

/**
 * The same-origin scripts worth reading: those of the entry page first, then of a few key pages,
 * each file once. Third-party scripts are not the site's code and are never fetched.
 */
export function selectBundleScripts(input: {
  seedUrl: string;
  pages: { url: string; extraction: HtmlExtraction }[];
  maxScripts?: number;
}): { targets: BundleScriptTarget[]; entryReferenced: number; entrySelected: number } {
  const host = hostOf(input.seedUrl);
  const max = input.maxScripts ?? scriptBundlePolicy.maxScripts;
  const seen = new Set<string>();
  const targets: BundleScriptTarget[] = [];
  let entryReferenced = 0;
  let entrySelected = 0;
  for (const page of input.pages) {
    const isEntry = page.url === input.seedUrl;
    for (const src of page.extraction.scriptSrcs) {
      let resolved: URL;
      try {
        resolved = new URL(src, page.url);
      } catch {
        continue;
      }
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      if (host === null || hostOf(resolved.toString()) !== host) continue;
      resolved.hash = '';
      const url = resolved.toString();
      if (seen.has(url)) continue;
      seen.add(url);
      if (isEntry) entryReferenced += 1;
      if (targets.length >= max) continue;
      targets.push({ url, pageUrl: page.url });
      if (isEntry) entrySelected += 1;
    }
  }
  return { targets, entryReferenced, entrySelected };
}

/** Minifiers may escape non-ASCII text; the phrases are matched on what a visitor would read. */
const decodeEscapes = (text: string): string =>
  text.includes('\\u')
    ? text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      )
    : text;

/** The string literal a phrase sits in, or a bounded window when no quote is near. */
function snippetAround(text: string, index: number, length: number): string {
  const limit = scriptBundlePolicy.snippetChars;
  const quotes = new Set(['"', "'", '`']);
  let start = index;
  while (start > 0 && index - start < limit / 2 && !quotes.has(text[start - 1]!)) start -= 1;
  let end = index + length;
  while (end < text.length && end - index < limit && !quotes.has(text[end]!)) end += 1;
  return text.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, limit);
}

const firstMatch = (pattern: RegExp, text: string): RegExpExecArray | null =>
  new RegExp(pattern.source, pattern.flags.replace('g', '')).exec(text);

/** Phrases of the free-access rules, one per kind, with the text around them. */
export function freeAccessMatchesOf(text: string): { kind: FreeAccessKind; snippet: string }[] {
  const out: { kind: FreeAccessKind; snippet: string }[] = [];
  for (const rule of FREE_ACCESS_RULES) {
    const match = firstMatch(rule.pattern, text);
    if (match !== null) {
      out.push({ kind: rule.kind, snippet: snippetAround(text, match.index, match[0].length) });
    }
  }
  return out;
}

// Bounded on purpose: an unbounded path class backtracks quadratically over a long base64 literal.
const CHUNK_REF = /["'`]([\w:./-]{1,200}?\.m?js)["'`]/g;

/** A whole script file, read for counters, free-access wording and a contact form's texts. */
export function scanScriptText(raw: string): ScriptTextScan {
  const text = decodeEscapes(raw);
  const support = firstMatch(SUPPORT_FORM_TEXT_PATTERN, text);
  const chunkRefs = new Set<string>();
  for (const match of text.matchAll(CHUNK_REF)) {
    if (chunkRefs.size >= scriptBundlePolicy.maxChunkRefsPerScript) break;
    chunkRefs.add(match[1]!);
  }
  return {
    chunkRefs: [...chunkRefs],
    analyticsTags: dedupeAnalyticsTags(
      detectAnalyticsTags(text, 'text', 'bundle', Number.POSITIVE_INFINITY),
    ),
    freeAccess: freeAccessMatchesOf(text),
    supportForm: support === null ? [] : [snippetAround(text, support.index, support[0].length)],
  };
}
