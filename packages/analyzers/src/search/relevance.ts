import { relevancePolicy } from '@scanner/config';
import { isWeakSemanticToken, type SiteTopic } from '@scanner/report-schema';
import { contentTokens, isFunctionModifier } from './normalize.js';
import { subjectTermsOf } from './seedValidation.js';

/**
 * Expansion returns whatever shares a word with the seed, and some of it is about something
 * else entirely. The filter is deliberately three-valued: a borderline query is marked
 * `ambiguous` and kept, not deleted, because throwing away demand is a worse mistake than
 * carrying a doubtful keyword into a cluster the user can see (CP3 § 11).
 *
 * query_relevance@2 adds the distinction @1 was missing. @1 measured *how much* of a query
 * the site's vocabulary covered and nothing else, so a one-word query whose single word is
 * the site's most common word scored 100% — "фотография это" came out `relevant` on a photo
 * product and went on to become a VERY HIGH recommendation. Coverage is now qualified by
 * *which* words matched: a term the site repeats on most of its pages discriminates nothing,
 * so one of them alone is never evidence. Frequency of the query is not an input here and
 * must never become one — demand orders confirmed clusters, it does not confirm them.
 *
 * query_relevance@3 stops the negative-token list from deciding what a site is allowed to be
 * about. @2 vetoed any query containing one of those words before looking at the site at all,
 * which is right for a photo product asked about payday loans and catastrophic for a job
 * board, a lender or a download portal — every query they exist to answer carries the vetoed
 * word. The veto now applies only to a subject the site does not claim as its own.
 */
export const RELEVANCE_VERSION = relevancePolicy.version;

export type RelevanceVerdict = 'relevant' | 'ambiguous' | 'irrelevant';

export type RelevanceResult = {
  verdict: RelevanceVerdict;
  reasons: string[];
  overlap: number;
  /** Site tokens the query matched that the site does NOT repeat on most of its pages. */
  distinctiveMatches: string[];
  /** Site tokens the query matched that the site says nearly everywhere. */
  headMatches: string[];
};

export type SiteVocabulary = {
  /** Every content token the site's own topics and pages use. */
  tokens: Set<string>;
  /** Tokens from topic labels, which weigh more than incidental page vocabulary. */
  coreTokens: Set<string>;
  /**
   * Tokens the site repeats across `headTermPageShare` of its own documents. They are what
   * the site is broadly about, which is exactly why sharing one proves nothing about a
   * particular query.
   */
  headTokens: Set<string>;
  /** How many site documents the vocabulary was read from. */
  documentCount: number;
  /** Token → number of site documents it appears in. */
  documentFrequency: Map<string, number>;
  /**
   * Words of the pages whose job is to sell or explain the product — home, landings, pricing,
   * sections. A word a single preset card or article title uses once is a label, not what the
   * site sells, so it cannot vouch for a query on its own.
   */
  productTokens: Set<string>;
};

/**
 * `documents` is one string per page (title plus headings), not one string per field: the
 * head-term share is only meaningful when the denominator is pages.
 */
export function buildSiteVocabulary(
  topics: SiteTopic[],
  documents: string[] = [],
  productDocuments: string[] = [],
): SiteVocabulary {
  const tokens = new Set<string>();
  const coreTokens = new Set<string>();
  for (const topic of topics) {
    for (const term of topic.terms) {
      tokens.add(term);
      coreTokens.add(term);
    }
  }

  const documentFrequency = new Map<string, number>();
  let documentCount = 0;
  for (const document of documents) {
    const seen = new Set(contentTokens(document.toLowerCase()));
    if (seen.size === 0) continue;
    documentCount += 1;
    for (const token of seen) {
      tokens.add(token);
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }

  const headTokens = new Set<string>();
  if (documentCount > 0) {
    for (const [token, count] of documentFrequency) {
      if (count / documentCount >= relevancePolicy.headTermPageShare) headTokens.add(token);
    }
  }

  const productTokens = new Set<string>();
  for (const document of productDocuments) {
    for (const token of contentTokens(document.toLowerCase())) productTokens.add(token);
  }

  return { tokens, coreTokens, headTokens, documentCount, documentFrequency, productTokens };
}

const NEGATIVE = new Set(relevancePolicy.negativeTokens);

/**
 * Normalization deliberately does not stem, which is right for intent — but it means
 * "нейросеть" and "нейросетью" look like different words to a set lookup, and a query built
 * entirely from the site's own vocabulary can score as foreign. Matching on a shared prefix
 * folds inflections together without becoming a stemmer: it never merges two different words,
 * only two endings of one. Short tokens must still match exactly.
 */
const PREFIX_LENGTH = relevancePolicy.inflectionPrefixLength;

const prefixOf = (token: string): string | null =>
  token.length >= PREFIX_LENGTH ? token.slice(0, PREFIX_LENGTH) : null;

const prefixIndex = (vocabulary: Iterable<string>): Map<string, string> => {
  const out = new Map<string, string>();
  for (const token of vocabulary) {
    const prefix = prefixOf(token);
    if (prefix !== null && !out.has(prefix)) out.set(prefix, token);
  }
  return out;
};

const HEAD_MIN_LENGTH = relevancePolicy.headTermMinLength;

/**
 * Head terms are matched on their own length rather than on the fixed inflection prefix.
 * "фото" is four characters, so the fixed five-character index never sees it — and without
 * this, "фотография" folds onto the site's *rare* "фотографий" instead of onto the word the
 * site repeats on three quarters of its pages, and comes back as a distinctive match. That
 * single misattribution is what carried "фотография это" into the recommendations.
 */
const headPrefixIndex = (headTokens: Iterable<string>): Map<number, Set<string>> => {
  const out = new Map<number, Set<string>>();
  for (const token of headTokens) {
    const length = Math.min(PREFIX_LENGTH, token.length);
    if (length < HEAD_MIN_LENGTH) continue;
    const bucket = out.get(length) ?? new Set<string>();
    bucket.add(token.slice(0, length));
    out.set(length, bucket);
  }
  return out;
};

const isHeadAttributed = (token: string, index: Map<number, Set<string>>): boolean => {
  for (const [length, prefixes] of index) {
    if (token.length >= length && prefixes.has(token.slice(0, length))) return true;
  }
  return false;
};

/**
 * A negative token names a subject the audited site is assumed not to be about. The
 * assumption is wrong exactly when the site *is* about it: on a job board every query carries
 * "вакансии", on a lender every query carries "кредит", and a blanket veto deletes the whole
 * of that site's demand before anything else gets to look at it. So the veto only applies to
 * a word the site does not claim as its own subject.
 *
 * An incidental mention is not a claim — a footer link to a careers page must not unlock the
 * jobs vocabulary for a photo product. The test is therefore the site's stated topics and the
 * words it repeats across its own pages, never the long tail of page vocabulary.
 */
function siteClaimsSubject(token: string, vocabulary: SiteVocabulary): boolean {
  const prefix = prefixOf(token);
  for (const claimed of [...vocabulary.coreTokens, ...vocabulary.headTokens]) {
    if (claimed === token) return true;
    const claimedPrefix = prefixOf(claimed);
    if (prefix !== null && claimedPrefix !== null && prefix === claimedPrefix) return true;
  }
  return false;
}

/**
 * Site properties explicitly negated by a Russian `без X` construction. This is deliberately
 * grounded in the site's stated/core subject: `без нейросети` is a contradiction for a service
 * whose product is a neural network, while `без фотошопа` remains an ordinary positive benefit
 * unless Photoshop is itself what the audited site offers.
 */
export function negatedSiteProperties(
  normalizedQuery: string,
  vocabulary: SiteVocabulary,
): string[] {
  const tokens = contentTokens(normalizedQuery);
  const out = new Set<string>();
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] !== 'без') continue;
    for (const token of tokens.slice(index + 1, index + 4)) {
      if (siteClaimsSubject(token, vocabulary)) out.add(token);
    }
  }
  return [...out];
}

export type VocabularyMatch = {
  /** Distinct query tokens that matched site vocabulary. */
  matched: string[];
  /** Matched tokens whose site counterpart is not a head term. */
  distinctive: string[];
  /** Matched tokens whose site counterpart is a head term. */
  head: string[];
  /** Share of the query's distinct content tokens that matched. */
  coverage: number;
};

/**
 * The one place a query is compared against the site's words. Relevance, cluster
 * confirmation and topic matching all read the same answer, so they cannot disagree about
 * whether a query "shares the site's vocabulary".
 */
export function matchVocabulary(
  queryTokens: string[],
  vocabulary: SiteVocabulary,
): VocabularyMatch {
  const unique = [...new Set(queryTokens)];
  if (unique.length === 0) {
    return { matched: [], distinctive: [], head: [], coverage: 0 };
  }

  const prefixes = prefixIndex(vocabulary.tokens);
  const headPrefixes = headPrefixIndex(vocabulary.headTokens);

  const matched: string[] = [];
  const distinctive: string[] = [];
  const head: string[] = [];

  for (const token of unique) {
    const prefix = prefixOf(token);
    // Head attribution also *matches*: a head term shorter than the inflection prefix
    // ("фото") never enters the general prefix index, so without this its own derivations
    // would count as foreign words the site never uses.
    const isHead = vocabulary.headTokens.has(token) || isHeadAttributed(token, headPrefixes);
    const hit = isHead || vocabulary.tokens.has(token) || (prefix !== null && prefixes.has(prefix));
    if (!hit) continue;
    matched.push(token);

    // A function modifier is never a subject, so it can never be the distinctive match that
    // makes a query the site's own: "красивые позы для фото" shares "для" with half the site.
    // The same holds for "чтобы" and "создать" — the site says them, they name nothing.
    if (isHead || isFunctionModifier(token) || isWeakSemanticToken(token)) head.push(token);
    else distinctive.push(token);
  }

  return {
    matched,
    distinctive,
    head,
    coverage: matched.length / unique.length,
  };
}

const CYRILLIC = /[Ѐ-ӿ]/;

export function classifyRelevance(
  normalizedQuery: string,
  vocabulary: SiteVocabulary,
  language: string,
): RelevanceResult {
  const result = classifyByVocabulary(normalizedQuery, vocabulary, language);
  // A one-word query matched on its only word proves the word is the site's, not that the
  // demand behind it is: "создание" and "реставрация" look the same to a lexical rule.
  if (result.verdict === 'irrelevant' || contentTokens(normalizedQuery).length !== 1) {
    return result;
  }
  return {
    ...result,
    verdict: 'ambiguous',
    reasons: [...result.reasons, 'single_term_needs_review'],
  };
}

function classifyByVocabulary(
  normalizedQuery: string,
  vocabulary: SiteVocabulary,
  language: string,
): RelevanceResult {
  const tokens = contentTokens(normalizedQuery);
  const empty = { distinctiveMatches: [], headMatches: [] };
  if (tokens.length === 0) {
    return { verdict: 'irrelevant', reasons: ['empty_query'], overlap: 0, ...empty };
  }

  // "что такое", "статьи", "article your": a query with nothing left once section words and
  // question forms are set aside is not about this site's subject however large its demand.
  if (subjectTermsOf(normalizedQuery).length === 0) {
    return { verdict: 'irrelevant', reasons: ['generic_query'], overlap: 0, ...empty };
  }

  const negatives = tokens.filter(
    (token) => NEGATIVE.has(token) && !siteClaimsSubject(token, vocabulary),
  );
  if (negatives.length > 0) {
    return { verdict: 'irrelevant', reasons: ['negative_pattern'], overlap: 0, ...empty };
  }

  const negated = negatedSiteProperties(normalizedQuery, vocabulary);
  if (negated.length > 0) {
    return {
      verdict: 'ambiguous',
      reasons: [`negates_site_property:${negated.join('+')}`],
      overlap: 0,
      ...empty,
    };
  }

  if (relevancePolicy.enforceScript && language === 'ru') {
    // A query with no Cyrillic at all in a Russian market is usually a foreign brand or a
    // transliterated third party, not this site's audience.
    const hasCyrillic = tokens.some((token) => CYRILLIC.test(token));
    if (!hasCyrillic && !tokens.some((token) => vocabulary.tokens.has(token))) {
      return { verdict: 'irrelevant', reasons: ['language_mismatch'], overlap: 0, ...empty };
    }
  }

  const match = matchVocabulary(tokens, vocabulary);
  const core = new Set(vocabulary.coreTokens);
  const overlap = match.coverage;
  const result = {
    overlap,
    distinctiveMatches: match.distinctive,
    headMatches: match.head,
  };

  const reasons: string[] = [];
  if (match.matched.some((token) => core.has(token))) reasons.push('shares_topic_term');
  if (match.distinctive.length > 0) reasons.push('distinctive_term_match');
  if (overlap >= relevancePolicy.relevantOverlap) reasons.push('vocabulary_overlap');

  if (overlap <= relevancePolicy.irrelevantOverlap) {
    return {
      verdict: 'irrelevant',
      reasons: [...reasons, 'low_vocabulary_overlap'],
      ...result,
    };
  }

  if (overlap >= relevancePolicy.relevantOverlap) {
    // Enough of the query is the site's vocabulary. Which words those are decides whether
    // that is a subject in common or a coincidence: one word the site repeats everywhere
    // ("фото" on a photo product) is the coincidence, and it is the whole reason
    // "фотография это" used to be reported as relevant.
    if (match.distinctive.length > 0) {
      return { verdict: 'relevant', reasons, ...result };
    }
    if (match.matched.length >= relevancePolicy.minGenericMatches) {
      return { verdict: 'relevant', reasons: [...reasons, 'generic_terms_combined'], ...result };
    }
    return {
      verdict: 'ambiguous',
      reasons: [...reasons, 'generic_term_only'],
      ...result,
    };
  }

  return { verdict: 'ambiguous', reasons: [...reasons, 'partial_overlap'], ...result };
}
