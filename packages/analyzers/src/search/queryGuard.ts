import type { SearchIntent } from '@scanner/config';
import {
  excludedVerticalOf,
  foreignBrandsIn,
  isWeakSemanticToken,
  urlFragmentIn,
} from '@scanner/report-schema';
import { contentTokens, isFunctionModifier } from './normalize.js';
import { matchVocabulary, type SiteVocabulary } from './relevance.js';

/**
 * Queries that ask for somebody else's site. They are kept as data about the market, never as
 * this site's demand: "ezremove ai photo editor" and "https photo editor ai" became a cluster, a
 * Title and an H1 of the audited page once, and nothing downstream can undo that once the
 * cluster exists.
 */
export type QueryExclusionInput = {
  query: string;
  normalized: string;
  vocabulary: SiteVocabulary;
  /** The audited site's own name; a navigational query for it is the site's own demand. */
  ownBrands: ReadonlySet<string>;
  /** Brands of competitor domains, when the result pages are already known. */
  foreignBrands?: Iterable<string>;
};

/** Reasons that need no intent: an address, or a brand known not to be the site's. */
export function addressedQueryReasons(input: QueryExclusionInput): string[] {
  const reasons: string[] = [];
  if (urlFragmentIn(input.query) || urlFragmentIn(input.normalized)) reasons.push('url_fragment');
  const brands = foreignBrandsIn(input.normalized, {
    ownBrands: input.ownBrands,
    ...(input.foreignBrands === undefined ? {} : { foreignBrands: input.foreignBrands }),
  });
  if (brands.length > 0) reasons.push('competitor_brand');
  return reasons;
}

/**
 * Demand of an excluded vertical. Decided before any overlap is weighed and before a model is
 * asked: "ai porno photo" shares two words with a photo editor, and a model reading it against
 * the site's topics confirmed exactly that overlap.
 */
export function excludedVerticalReasons(
  input: Pick<QueryExclusionInput, 'query' | 'normalized'>,
): string[] {
  const vertical = excludedVerticalOf(input.normalized) ?? excludedVerticalOf(input.query);
  return vertical === null ? [] : [`excluded_vertical_${vertical}`];
}

/**
 * A navigational query naming a word the site never uses: "[their brand] + our category". The
 * foreign word is what the user is navigating to; the category words are shared by everyone.
 */
export function isForeignNavigationalQuery(
  input: QueryExclusionInput & { intent: SearchIntent },
): boolean {
  if (input.intent !== 'navigational') return false;
  return contentTokens(input.normalized).some(
    (token) =>
      !/^\d+$/.test(token) &&
      !input.ownBrands.has(token) &&
      !isFunctionModifier(token) &&
      !isWeakSemanticToken(token) &&
      matchVocabulary([token], input.vocabulary).matched.length === 0,
  );
}
