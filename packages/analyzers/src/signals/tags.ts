import { analyticsTagRules, type AnalyticsProvider } from '@scanner/config';

export type ExtractedAnalyticsTag = {
  provider: AnalyticsProvider;
  id: string | null;
  via: 'script_src' | 'inline_script' | 'noscript' | 'iframe' | 'bundle';
};

/** Script bodies past this are bundles, not tag snippets, and are not worth scanning in full. */
const MAX_SCANNED_CHARS = 20_000;

export function detectAnalyticsTags(
  value: string,
  target: 'url' | 'text',
  via: ExtractedAnalyticsTag['via'],
  maxChars: number = MAX_SCANNED_CHARS,
): ExtractedAnalyticsTag[] {
  const text = value.length > maxChars ? value.slice(0, maxChars) : value;
  const found: ExtractedAnalyticsTag[] = [];
  for (const rule of analyticsTagRules) {
    if (rule.target !== target && !(target === 'text' && rule.target === 'url')) continue;
    if (rule.requires !== undefined && !rule.requires.test(text)) continue;
    const match = rule.pattern.exec(text);
    if (match === null) continue;
    found.push({ provider: rule.provider, id: match[1] ?? null, via });
  }
  return found;
}

/** One entry per provider and id, the id-less duplicate dropped once an id is known. */
export function dedupeAnalyticsTags(tags: ExtractedAnalyticsTag[]): ExtractedAnalyticsTag[] {
  const out = new Map<string, ExtractedAnalyticsTag>();
  for (const tag of tags) {
    const key = `${tag.provider}|${tag.id ?? ''}`;
    if (!out.has(key)) out.set(key, tag);
  }
  const withId = new Set(
    [...out.values()].filter((tag) => tag.id !== null).map((tag) => tag.provider),
  );
  return [...out.values()].filter((tag) => tag.id !== null || !withId.has(tag.provider));
}
