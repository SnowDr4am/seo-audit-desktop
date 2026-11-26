import { seedValidationPolicy } from '@scanner/config';
import { isWeakSemanticToken } from '@scanner/report-schema';
import { contentTokens, isFunctionModifier, normalizeQuery } from './normalize.js';
import { phraseShapeOf } from './phraseShape.js';


const STEM = 5;

const GENERIC_EXACT = new Set(
  seedValidationPolicy.genericTokens.map((token) => normalizeQuery(token)),
);
const GENERIC_STEMS = new Set(
  [...GENERIC_EXACT].filter((token) => token.length >= STEM).map((token) => token.slice(0, STEM)),
);
const SCHEMA_TYPES = new Set(seedValidationPolicy.schemaTypes);

/** A section word or a question form: says where on a site or how to ask, never about what. */
export const isGenericToken = (token: string): boolean =>
  GENERIC_EXACT.has(token) || (token.length >= STEM && GENERIC_STEMS.has(token.slice(0, STEM)));

const CAMEL_CASE_TYPE = /^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+$/;
const URL_OR_PATH = /^(?:https?:|www\.)|[/\\]|\.(?:html?|php|aspx?)$/i;
const SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i;

/**
 * The words of a phrase that can name a subject: content tokens minus section words, question
 * forms, offer qualifiers ("онлайн", "цена"), function words ("чтобы"), verbs that fit any
 * object ("создать") and the brand. What remains is what the phrase is about; an empty
 * remainder is a phrase about nothing the site sells.
 */
export function subjectTermsOf(
  phrase: string,
  brandTokens: ReadonlySet<string> = new Set(),
): string[] {
  return contentTokens(normalizeQuery(phrase)).filter(
    (token) =>
      !isGenericToken(token) &&
      !isFunctionModifier(token) &&
      !isWeakSemanticToken(token) &&
      !brandTokens.has(token) &&
      !/^\d+$/.test(token),
  );
}

/** Why a phrase has no subject of its own; empty when it has one. */
export function genericPhraseReasons(
  phrase: string,
  brandTokens: ReadonlySet<string> = new Set(),
): string[] {
  const trimmed = phrase.trim();
  if (trimmed === '') return ['empty'];
  if (URL_OR_PATH.test(trimmed) || SLUG.test(trimmed)) return ['url_or_path'];
  if (CAMEL_CASE_TYPE.test(trimmed) || SCHEMA_TYPES.has(trimmed.toLowerCase())) {
    return ['schema_type'];
  }
  return subjectTermsOf(trimmed, brandTokens).length === 0 ? ['no_subject_terms'] : [];
}

export type SeedGrounding = {
  /** Words the site repeats across its own pages. */
  recurringTerms: ReadonlySet<string>;
  /** Words the home page or a landing page states in its Title or H1. */
  landingTerms: ReadonlySet<string>;
  brandTokens: ReadonlySet<string>;
};

export type SeedVerdict = { accepted: boolean; reasonCodes: string[] };

/**
 * Whether a phrase may be spent on a demand call. Two gates: the phrase has a subject at all,
 * and that subject is grounded in the site — a word repeated across its pages or stated by a
 * page whose job is to rank. A phrase that passes the first gate only ("фото красивых
 * девушек" from one gallery caption) is still a label, not the site's demand.
 */
export function validateSeedPhrase(phrase: string, grounding: SeedGrounding): SeedVerdict {
  const generic = genericPhraseReasons(phrase, grounding.brandTokens);
  if (generic.length > 0) return { accepted: false, reasonCodes: generic };
  // "from your photo" is a slice of "AI photoshoot from your photo": every expansion of a cut
  // phrase is another cut phrase, and Wordstat answers it with lines of interface copy.
  const shape = phraseShapeOf(phrase);
  if (shape !== null) return { accepted: false, reasonCodes: [`phrase_${shape.class}`] };

  const tokens = contentTokens(normalizeQuery(phrase));
  const brandMixed =
    tokens.some((token) => grounding.brandTokens.has(token)) &&
    tokens.some((token) => !grounding.brandTokens.has(token));
  if (brandMixed) return { accepted: false, reasonCodes: ['brand_mixed_label'] };

  const subject = subjectTermsOf(phrase, grounding.brandTokens);
  // One word is the widest seed there is: Wordstat answers it with everything that contains
  // it. It is spent only on a word the site both repeats and states on a ranking page.
  // Wordstat answers a single word with everything that contains it — «photo» came back as «москва
  // фото» and «кто на фото». A word the site states everywhere is its market, not a seed.
  if (tokens.length === 1) {
    return { accepted: false, reasonCodes: ['single_word_not_established'] };
  }
  const reasons: string[] = [];
  if (subject.some((token) => grounding.recurringTerms.has(token))) reasons.push('recurring_term');
  if (subject.some((token) => grounding.landingTerms.has(token))) reasons.push('landing_term');
  // A landing's own words ground a phrase only on a site too small to repeat any word: a
  // preset card at `/ru/<slug>` is URL-shaped like a landing and names a scene, not demand.
  const grounded =
    reasons.includes('recurring_term') ||
    (grounding.recurringTerms.size === 0 && reasons.includes('landing_term'));
  if (!grounded) return { accepted: false, reasonCodes: ['not_grounded_in_site'] };
  return { accepted: true, reasonCodes: reasons };
}
