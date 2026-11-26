import {
  ACTIONABLE_QUERY_CLASSES,
  BLOCKING_QUERY_CLASSES,
  queryQualityPolicy as P,
  type QueryQualityClass,
  type SearchIntent,
  type SerpContentClass,
} from '@scanner/config';
import { canonicalToken, expandedIndex } from './normalize.js';
import { phraseShapeOf } from './phraseShape.js';
import type { SiteVocabulary } from './relevance.js';
import { subjectTermsOf } from './seedValidation.js';

export const QUERY_QUALITY_VERSION = P.version;

export type QueryQualityResult = {
  class: QueryQualityClass;
  reasons: string[];
  /** Subject words of the query the site never uses, in any inflection or compound. */
  foreignSubjects: string[];
};

export type QueryQualityInput = {
  query: string;
  normalized: string;
  vocabulary: SiteVocabulary;
  intent: SearchIntent;
  /** The audited site's own name: a word the site is, even where no page title repeats it. */
  ownBrands?: ReadonlySet<string>;
  /** What the result page for this phrase showed, once one was checked. */
  serpContent?: Pick<SerpContentResult, 'class'> | null;
};

const CYRILLIC_WORD = /^[а-я]+$/;

const endsWithAny = (token: string, endings: readonly string[]): boolean =>
  CYRILLIC_WORD.test(token) &&
  token.length >= 5 &&
  endings.some((ending) => token.endsWith(ending));

const isModifierForm = (token: string): boolean => endsWithAny(token, P.modifierEndings);
const isActionForm = (token: string): boolean => endsWithAny(token, P.actionEndings);

export const isActionableQueryClass = (value: QueryQualityClass | null | undefined): boolean =>
  value !== null && value !== undefined && ACTIONABLE_QUERY_CLASSES.includes(value);

export const isBlockingQueryClass = (value: QueryQualityClass | null | undefined): boolean =>
  value !== null && value !== undefined && BLOCKING_QUERY_CLASSES.includes(value);

/**
 * The kind of phrase a query is, from its wording and the site's vocabulary. A checked result page
 * may vouch for a word the site does not use; it can never make a fragment or an adult query
 * actionable, and `queryClassFromSerp` only ever moves a verdict away from actionable.
 */
export function classifyQueryQuality(input: QueryQualityInput): QueryQualityResult {
  const verdict = (value: QueryQualityClass, reasons: string[], foreign: string[] = []) => ({
    class: value,
    reasons,
    foreignSubjects: foreign,
  });

  const shape = phraseShapeOf(input.query, input.normalized);
  if (shape !== null) return verdict(shape.class, shape.reasons);

  if (input.intent === 'navigational') return verdict('navigational', ['navigational_intent']);

  const subjects = subjectTermsOf(input.normalized);
  if (subjects.length === 0) return verdict('ambiguous', ['no_subject_terms']);

  const own = input.ownBrands ?? new Set<string>();
  const vocabulary = input.vocabulary;
  const known = expandedIndex([
    ...vocabulary.coreTokens,
    ...(vocabulary.productTokens ?? []),
    ...[...vocabulary.documentFrequency.entries()]
      .filter(([, count]) => count >= P.recurringTermMinPages)
      .map(([token]) => token),
    ...own,
  ]);
  const unknown = subjects.filter((token) => !known(token));
  // «москва фото», «35 фото», «кто на фото», «крутые фото»: once qualifiers, numbers and unknown
  // adjectives are set aside, what is left is only the word the whole site is about. That names
  // the market, not anything a page of this site does.
  const head = expandedIndex([...genericTermsOf(vocabulary), ...own]);
  const specific = subjects.filter(
    (token) => known(token) && !head(token) && !(isModifierForm(token) && !known(token)),
  );
  if (
    specific.length === 0 &&
    unknown.every((token) => isModifierForm(token) || isActionForm(token))
  ) {
    return verdict('ambiguous', ['site_head_terms_only']);
  }
  const foreign = unknown.filter((token) => !isModifierForm(token) && !isActionForm(token));
  if (foreign.length / subjects.length > P.maxForeignSubjectShare) {
    const rescue = input.serpContent ?? null;
    const knownShare = (subjects.length - unknown.length) / subjects.length;
    if (
      rescue !== null &&
      (rescue.class === 'product_tool' || rescue.class === 'category_content') &&
      knownShare >= P.serpRescueKnownShare &&
      // A result page of tools vouches for an unknown word only next to a word that names a
      // product function of this site; next to «фото» alone it vouches for the whole market.
      specific.length > 0
    ) {
      return verdict(
        input.intent === 'informational' ? 'informational_relevant' : 'product_relevant',
        [`foreign_subject:${foreign.join('+')}`, `serp_${rescue.class}`],
        foreign,
      );
    }
    return verdict('unrelated_entity', [`foreign_subject:${foreign.join('+')}`], foreign);
  }

  return input.intent === 'informational'
    ? verdict('informational_relevant', ['site_vocabulary_complete'])
    : verdict('product_relevant', ['site_vocabulary_complete']);
}

/**
 * Words the site says on a large share of its pages, counted across spellings and languages: on a
 * bilingual site «фото» and «photo» are each on a third of the pages and together on most of them,
 * and neither alone reaches the head-term share that would expose it as the site's generic word.
 */
function genericTermsOf(vocabulary: SiteVocabulary): string[] {
  // On a handful of pages every product word is on most of them; no word is generic there.
  if (vocabulary.documentCount < P.genericTermMinPages) return [];
  const keyOf = (token: string): string => {
    const canonical = canonicalToken(token);
    return canonical.length > 5 ? canonical.slice(0, 5) : canonical;
  };
  const counts = new Map<string, number>();
  for (const [token, count] of vocabulary.documentFrequency) {
    counts.set(keyOf(token), (counts.get(keyOf(token)) ?? 0) + count);
  }
  return [
    ...vocabulary.headTokens,
    ...[...vocabulary.documentFrequency.keys()].filter(
      (token) =>
        (counts.get(keyOf(token)) ?? 0) / vocabulary.documentCount >= P.genericTermPageShare,
    ),
  ];
}

export type SerpContentResult = {
  class: SerpContentClass;
  results: number;
  media_share: number;
  adult_share: number;
  tool_share: number;
  category_share: number;
  sample_domains: string[];
};

export type SerpContentInput = {
  domain: string;
  title: string | null;
  snippet?: string | null;
};

const round2 = (value: number): number => Number(value.toFixed(2));

const containsAny = (text: string, fragments: readonly string[]): boolean =>
  fragments.some((fragment) => text.includes(fragment));

/**
 * What kind of page the engine answers a query with. The overlap of our words with the query
 * cannot tell a film from a filter; the result page can — twelve cinema and wiki pages for
 * «легенда об аватаре аанге» say what the query is about better than any lexical rule.
 */
export function classifySerpContent(results: SerpContentInput[]): SerpContentResult {
  const top = results.slice(0, P.serp.topResults);
  if (top.length < P.serp.minResults) {
    return {
      class: 'not_measured',
      results: 0,
      media_share: 0,
      adult_share: 0,
      tool_share: 0,
      category_share: 0,
      sample_domains: [],
    };
  }

  let media = 0;
  let adult = 0;
  let tool = 0;
  let category = 0;
  const mediaDomains: string[] = [];
  for (const result of top) {
    const domain = result.domain.toLowerCase();
    const title = ` ${(result.title ?? '').toLowerCase().replace(/ё/g, 'е')} `;
    if (
      containsAny(domain, P.serp.adultDomainFragments) ||
      containsAny(title, P.serp.adultTitleFragments)
    ) {
      adult += 1;
      continue;
    }
    const toolTitle = containsAny(title, P.serp.toolTitleFragments);
    const mediaDomain = containsAny(domain, P.serp.mediaDomainFragments);
    if (mediaDomain || (containsAny(title, P.serp.mediaTitleFragments) && !toolTitle)) {
      media += 1;
      mediaDomains.push(domain);
      continue;
    }
    if (toolTitle) tool += 1;
    else if (containsAny(title, P.serp.categoryContentFragments)) category += 1;
  }

  const n = top.length;
  const shares = {
    media_share: round2(media / n),
    adult_share: round2(adult / n),
    tool_share: round2(tool / n),
    category_share: round2(category / n),
  };
  const kind: SerpContentClass =
    adult / n >= P.serp.adultShare
      ? 'adult_explicit'
      : media / n >= P.serp.mediaShare && tool / n < P.serp.maxToolShareForMedia
        ? 'entertainment_media'
        : (tool + category) / n >= P.serp.productShare
          ? tool >= category
            ? 'product_tool'
            : 'category_content'
          : 'mixed';

  return {
    class: kind,
    results: n,
    ...shares,
    sample_domains: [...new Set(mediaDomains)].slice(0, 5),
  };
}

/** The query class a result page forces, when it contradicts the phrase's own verdict. */
export function queryClassFromSerp(
  current: QueryQualityClass,
  serp: SerpContentResult,
): QueryQualityClass {
  if (serp.class === 'adult_explicit') return 'adult_explicit';
  if (serp.class === 'entertainment_media') return 'entertainment_media';
  return current;
}
