import { queryQualityPolicy as P, type QueryQualityClass } from '@scanner/config';
import { excludedVerticalOf, urlFragmentIn } from '@scanner/report-schema';
import { normalizeQuery, tokenize } from './normalize.js';

const PRONOUNS = new Set(P.personalPronouns);
const DANGLING_END = new Set(P.danglingEndWords);
const DANGLING_START = new Set(P.danglingStartWords);
const AGE_MARKERS = new Set(P.ageMarkers);
const LATIN_ONLY = /^[a-z0-9-]+$/;
const POSSESSIVE_ADDRESS = /^(your|ваш|вашего|вашему|вашей|вашим|ваших|вашу)$/;

export type PhraseShape = { class: QueryQualityClass; reasons: string[] };

/**
 * What a phrase is from its wording alone, before any site or result page is consulted: an
 * address, an adult query, interface copy, a clause cut off mid-sentence, a quoted line. `null`
 * when the wording is an ordinary search phrase. Seeds, topics and keywords all ask this one
 * question, so a fragment refused as a keyword is never spent as a seed either.
 */
export function phraseShapeOf(
  query: string,
  normalized = normalizeQuery(query),
): PhraseShape | null {
  const raw = tokenize(normalizeQuery(query));
  const tokens = raw.length > 0 ? raw : tokenize(normalized);

  if (tokens.length === 0 || tokens.every((token) => /^[\d-]+$/.test(token))) {
    return { class: 'malformed', reasons: ['no_words'] };
  }
  if (urlFragmentIn(query) || urlFragmentIn(normalized)) {
    return { class: 'malformed', reasons: ['url_fragment'] };
  }

  const vertical = excludedVerticalOf(normalized) ?? excludedVerticalOf(query);
  if (vertical !== null)
    return { class: 'adult_explicit', reasons: [`excluded_vertical_${vertical}`] };
  const plus = query.toLowerCase().match(/(?:^|\s)(\d{2})\s*\+/);
  const age = tokens.find((token) => AGE_MARKERS.has(token));
  if (age !== undefined || (plus !== null && AGE_MARKERS.has(`${plus[1]}+`))) {
    return { class: 'adult_explicit', reasons: [`age_marker:${age ?? `${plus![1]}+`}`] };
  }

  const joined = ` ${tokens.join(' ')} `;
  const opener = P.sentenceOpeners.find((phrase) => joined.startsWith(` ${phrase} `));
  if (opener !== undefined) return { class: 'ui_fragment', reasons: [`sentence_opener:${opener}`] };

  if (tokens.length >= 2) {
    const last = tokens[tokens.length - 1]!;
    const first = tokens[0]!;
    if (DANGLING_END.has(last)) {
      const addressed =
        POSSESSIVE_ADDRESS.test(last) || tokens.every((token) => LATIN_ONLY.test(token));
      return {
        class: addressed ? 'ui_fragment' : 'sentence_fragment',
        reasons: [`dangling_end:${last}`],
      };
    }
    if (DANGLING_START.has(first)) {
      return { class: 'sentence_fragment', reasons: [`dangling_start:${first}`] };
    }
  }

  const pronoun = tokens.find((token) => PRONOUNS.has(token));
  if (pronoun !== undefined) {
    return { class: 'sentence_fragment', reasons: [`personal_pronoun:${pronoun}`] };
  }
  return null;
}
