import { normalizationPolicy, queryQualityPolicy } from '@scanner/config';

/**
 * Query normalization. It exists to make two spellings of the same question collapse, and it
 * deliberately stops there: no stemming, no lemmatization, no synonym folding. "купить X",
 * "X бесплатно" and "что такое X" are three different questions with three different
 * answers, and a normalizer that folds them together destroys the distinction the whole
 * audit is built on (CP3 § 10).
 *
 * `ё → е`: Yandex itself treats the two letters as one and Wordstat returns both spellings
 * for the same phrase, so keeping them apart would split one cluster into two. The original
 * string is always kept next to the normalized one.
 */
export const NORMALIZATION_VERSION = normalizationPolicy.version;

const LOOKALIKES: Record<string, string> = {
  a: 'а',
  c: 'с',
  e: 'е',
  o: 'о',
  p: 'р',
  x: 'х',
  y: 'у',
  k: 'к',
  m: 'м',
  t: 'т',
  b: 'в',
  h: 'н',
};

const CYRILLIC = /[а-яё]/i;
const LATIN = /[a-z]/i;

/** A Latin letter inside an otherwise Cyrillic word is a typo, not a second language. */
function foldLookalikes(word: string): string {
  if (!CYRILLIC.test(word) || !LATIN.test(word)) return word;
  return word.replace(/[a-z]/g, (letter) => LOOKALIKES[letter] ?? letter);
}

export function normalizeQuery(query: string): string {
  let value = query.toLowerCase().trim();
  value = value.normalize('NFKC');
  // Wordstat operators are not supported by the API and never carry meaning for us.
  value = value.replace(/[!+"[\]]/g, ' ');
  value = value.replace(/[«»“”„'`]/g, ' ');
  value = value.replace(/[.,;:?()<>{}]/g, ' ');
  // A hyphen inside a word is part of it ("онлайн-сервис"); between words it is a separator.
  value = value.replace(/\s[-–—]\s/g, ' ');
  value = value.replace(/\s+/g, ' ').trim();

  if (normalizationPolicy.foldYo) value = value.replace(/ё/g, 'е');
  if (normalizationPolicy.foldLookalikes) {
    value = value.split(' ').map(foldLookalikes).join(' ');
  }
  return value;
}

const STOP_WORDS = new Set(normalizationPolicy.stopWords);
const MODIFIERS = new Set(normalizationPolicy.meaningfulModifiers);
const FUNCTION_MODIFIERS = new Set(normalizationPolicy.functionModifiers);

/**
 * A modifier that qualifies an offer without naming it: price, availability, geography.
 * "для" is the clearest case — it survives normalization because "нейросеть для видео" needs
 * it, and it must be ignored the moment two phrases are compared for subject, or every query
 * containing it looks like every page containing it.
 */
export const isFunctionModifier = (token: string): boolean => FUNCTION_MODIFIERS.has(token);

/** Content tokens that can name a subject or an action; function modifiers removed. */
export const subjectTokens = (normalized: string): string[] =>
  contentTokens(normalized).filter((token) => !FUNCTION_MODIFIERS.has(token));

/** A function word with no topic of its own, and not one of the intent-bearing modifiers. */
export const isStopWord = (token: string): boolean =>
  STOP_WORDS.has(token) && !MODIFIERS.has(token);

/** Every token of the normalized query, stop words included. */
export function tokenize(normalized: string): string[] {
  return normalized.split(/[^\p{L}\p{N}-]+/u).filter((token) => token !== '');
}

/**
 * Tokens that carry topic. A stop word is dropped unless it is also a meaningful modifier —
 * "без регистрации" loses its meaning if "без" is thrown away.
 */
export function contentTokens(normalized: string): string[] {
  return tokenize(normalized).filter(
    (token) =>
      MODIFIERS.has(token) ||
      (token.length >= normalizationPolicy.minTokenLength && !STOP_WORDS.has(token)),
  );
}

export type NormalizedQuery = {
  original: string;
  normalized: string;
  tokens: string[];
  contentTokens: string[];
};

export function normalize(query: string): NormalizedQuery {
  const normalized = normalizeQuery(query);
  return {
    original: query,
    normalized,
    tokens: tokenize(normalized),
    contentTokens: contentTokens(normalized),
  };
}

/**
 * Collapses duplicates by normalized form, keeping the first spelling seen. The caller keeps
 * whichever original it prefers; nothing downstream may assume the two are interchangeable.
 */
export function dedupeByNormalized<T>(
  items: T[],
  keyOf: (item: T) => string,
): { kept: T[]; duplicates: number } {
  const seen = new Set<string>();
  const kept: T[] = [];
  let duplicates = 0;
  for (const item of items) {
    const key = normalizeQuery(keyOf(item));
    if (key === '' || seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    kept.push(item);
  }
  return { kept, duplicates };
}

export function jaccard(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

/** Share of `a` covered by `b`. Asymmetric on purpose: a short query inside a long one. */
export function containment(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0) return 0;
  const right = new Set(b);
  let shared = 0;
  for (const token of new Set(a)) if (right.has(token)) shared += 1;
  return shared / new Set(a).size;
}

/**
 * Two words count as one when they share a five-character stem. Exact-set containment reads
 * "нейросеть" and "нейросетью" as different words, so a page whose H1 happens to use the
 * instrumental case scored lower than one that merely repeats the query's grammar — the
 * mapping was partly deciding on declension. Short words must still match exactly, so this
 * never merges two genuinely different ones.
 */
const STEM_LENGTH = 5;

export const sharesStem = (a: string, b: string): boolean => {
  if (a === b) return true;
  const length = Math.min(STEM_LENGTH, a.length, b.length);
  return length >= STEM_LENGTH && a.slice(0, length) === b.slice(0, length);
};

/**
 * `sharesStem` against a whole text at once: the token itself, or — for a word long enough to
 * have a stem — any word of the text that shares it. Built once per text, asked many times.
 */
export function stemIndex(tokens: Iterable<string>): (token: string) => boolean {
  const exact = new Set<string>();
  const stems = new Set<string>();
  for (const token of tokens) {
    exact.add(token);
    if (token.length >= STEM_LENGTH) stems.add(token.slice(0, STEM_LENGTH));
  }
  return (token) =>
    exact.has(token) || (token.length >= STEM_LENGTH && stems.has(token.slice(0, STEM_LENGTH)));
}

export function containmentFolded(a: readonly string[], b: readonly string[]): number {
  const left = [...new Set(a)];
  if (left.length === 0) return 0;
  const right = [...new Set(b)];
  let shared = 0;
  for (const token of left) {
    if (right.some((candidate) => sharesStem(token, candidate))) shared += 1;
  }
  return shared / left.length;
}

const GROUP = new Map<string, readonly string[]>(
  queryQualityPolicy.equivalentTokens.flatMap((group) =>
    group.map((token) => [token, group] as const),
  ),
);

const EQUIVALENT = new Map<string, string>(
  queryQualityPolicy.equivalentTokens.flatMap((group) =>
    group.map((token) => [token, group[0]!] as const),
  ),
);

/** One spelling per equivalence group: «ai» and «ии» are one word to a reader. */
export const canonicalToken = (token: string): string => EQUIVALENT.get(token) ?? token;

/**
 * The parts a token reads as: «ai-редактирование» → «ии», «редактирование»; «фоторедактор» →
 * «фото», «редактор». Empty when the token has no parts. For matching only — stored queries,
 * cluster identity and tokenization never see the split.
 */
export function matchPartsOf(token: string): string[] {
  if (token.includes('-')) {
    const parts = token.split('-').filter((part) => part.length >= 2);
    return parts.length >= 2 ? parts.map(canonicalToken) : [];
  }
  for (const prefix of queryQualityPolicy.compoundPrefixes) {
    const rest = token.slice(prefix.length);
    if (
      token.startsWith(prefix) &&
      rest.length >= queryQualityPolicy.compoundRemainderMinLength &&
      !EQUIVALENT.has(token)
    ) {
      return [canonicalToken(prefix), canonicalToken(rest)];
    }
  }
  return [];
}

/**
 * `stemIndex` that also reads compounds and equivalent spellings on both sides: a query word
 * matches when it, or every one of its parts, is present in the text in any inflection.
 */
export function expandedIndex(tokens: Iterable<string>): (token: string) => boolean {
  const expanded: string[] = [];
  for (const token of tokens) {
    // A hyphenated word of the text is two words; a compound is not split on this side, or
    // every «фотостудия» would answer a bare «фото».
    const parts = token.includes('-') ? matchPartsOf(token) : [];
    expanded.push(token, ...(GROUP.get(token) ?? []), ...parts);
  }
  const exact = new Set(expanded);
  const stems = new Set(expanded.map(stemOf).filter((stem) => stem !== null));
  const present = (token: string): boolean => {
    if (exact.has(token)) return true;
    const stem = stemOf(token);
    return stem !== null && stems.has(stem);
  };
  return (token) => {
    if (present(token) || present(canonicalToken(token))) return true;
    const parts = matchPartsOf(token);
    return parts.length > 0 && parts.every((part) => present(part));
  };
}

/**
 * The five-character stem, pushed past a compound prefix: «фоторум» and «фотореализм» share
 * «фотор» and nothing a reader would call a root.
 */
function stemOf(token: string): string | null {
  const prefix = queryQualityPolicy.compoundPrefixes.find(
    (entry) =>
      token.startsWith(entry) &&
      token.length >= entry.length + queryQualityPolicy.compoundRemainderMinLength,
  );
  const length = prefix === undefined ? STEM_LENGTH : Math.max(STEM_LENGTH, prefix.length + 3);
  return token.length >= length ? token.slice(0, length) : null;
}

/** `containmentFolded` over `expandedIndex`. */
export function containmentExpanded(a: readonly string[], b: readonly string[]): number {
  const left = [...new Set(a)];
  if (left.length === 0) return 0;
  const present = expandedIndex(b);
  return left.filter((token) => present(token)).length / left.length;
}
