import { intentPolicy, type SearchIntent } from '@scanner/config';
import { contentTokens } from './normalize.js';

/**
 * Search intent from the query's own wording. Deterministic first: "купить" and "что такое"
 * are not ambiguous and do not need a model. `tool_action` is a first-class intent here
 * because for a product that *does* something to a photo, "оживить фото" is the money query,
 * and folding it into "informational" would hide it (CP3 § 12).
 */
export const INTENT_VERSION = intentPolicy.version;

export type IntentSource = 'rule' | 'ai' | 'serp_refined';

export type IntentResult = {
  intent: SearchIntent;
  confidence: number;
  source: IntentSource;
  reasons: string[];
};

type MarkerEntry = { intent: SearchIntent; marker: string; tokens: string[] };

const MARKERS: MarkerEntry[] = Object.entries(intentPolicy.markers).flatMap(([intent, markers]) =>
  markers.map((marker) => ({
    intent: intent as SearchIntent,
    marker,
    tokens: contentTokens(marker),
  })),
);

const rank = (intent: SearchIntent): number => {
  const index = intentPolicy.precedence.indexOf(intent);
  return index === -1 ? intentPolicy.precedence.length : index;
};

/** A multi-word marker must appear as a contiguous run, not as scattered words. */
const matches = (tokens: string[], marker: MarkerEntry): boolean => {
  if (marker.tokens.length === 0) return false;
  if (marker.tokens.length === 1) return tokens.includes(marker.tokens[0]!);
  for (let start = 0; start + marker.tokens.length <= tokens.length; start += 1) {
    if (marker.tokens.every((token, offset) => tokens[start + offset] === token)) return true;
  }
  return false;
};

export function classifyIntent(normalizedQuery: string): IntentResult {
  const tokens = contentTokens(normalizedQuery);
  if (tokens.length === 0) {
    return { intent: 'unknown', confidence: 0, source: 'rule', reasons: ['empty_query'] };
  }

  const hits = MARKERS.filter((marker) => matches(tokens, marker));
  if (hits.length === 0) {
    return { intent: 'unknown', confidence: 0, source: 'rule', reasons: ['no_marker'] };
  }

  const byIntent = new Map<SearchIntent, string[]>();
  for (const hit of hits) {
    byIntent.set(hit.intent, [...(byIntent.get(hit.intent) ?? []), hit.marker]);
  }

  const ordered = [...byIntent.entries()].sort(
    (a, b) => rank(a[0]) - rank(b[0]) || b[1].length - a[1].length,
  );
  const [intent, markers] = ordered[0]!;

  // Several intents from different families is genuinely mixed wording, not a tie to break.
  if (ordered.length > 2) {
    return {
      intent: 'mixed',
      confidence: 0.4,
      source: 'rule',
      reasons: ordered.map(([id]) => `marker_${id}`),
    };
  }

  const confidence = ordered.length === 1 ? Math.min(1, 0.6 + 0.1 * markers.length) : 0.5;
  return {
    intent,
    confidence: Number(confidence.toFixed(2)),
    source: 'rule',
    reasons: markers.map((marker) => `marker:${marker}`),
  };
}

/** Queries a model may usefully be asked about: the rules genuinely could not decide. */
export const isAmbiguousIntent = (result: IntentResult): boolean =>
  result.intent === 'unknown' || result.intent === 'mixed' || result.confidence < 0.5;
