/**
 * R4. SERP intent — the evidential layer that answers "does this demand need its own page".
 *
 * It is deliberately NOT the clustering policy. Clustering decides which queries are one
 * analytical row; this decides whether the search engine answers two rows the same way. The
 * two can disagree and both be right: two clusters may stay separate rows of the report while
 * the SERP says one landing page serves both. Merging the clusters to express that would throw
 * away the demand breakdown the report is for.
 *
 * Every threshold lives here. An analyzer that hard-codes one of these numbers makes the
 * audit's own policy unreadable, and re-calibrating it later silently changes conclusions in
 * stored reports that still claim `serp_intent@1`.
 */
export const SERP_INTENT_VERSION = 'serp_intent@1';

/**
 * What the pair of result pages supports.
 *
 * `insufficient_serp_evidence` is not a weak `separate_intent`: absence of evidence is not
 * evidence of difference, and a pair nobody measured must never be read as two intents the
 * engine told us apart.
 */
export const SERP_INTENT_STATUSES = [
  'shared_intent',
  'separate_intent',
  'insufficient_serp_evidence',
] as const;
export type SerpIntentStatus = (typeof SERP_INTENT_STATUSES)[number];

/**
 * What to do about the site's pages, given the pair. Conservative by construction: the two
 * actions that move a page (`merge_landings`, `separate_landings`) are the two that need the
 * most evidence, and everything short of that asks a human to look (`clarify_targeting`) or
 * says nothing was shown (`insufficient_evidence`).
 */
export const PAGE_ARCHITECTURE_ACTIONS = [
  /** One page already serves the shared demand; nothing to build. */
  'keep_single_landing',
  /** Two pages of the site claim one intent and do the same product job. */
  'merge_landings',
  /** The engine answers the two differently and one page is stretched across both. */
  'separate_landings',
  /** The overlap is real, but what to do about it depends on what the pages are for. */
  'clarify_targeting',
  'insufficient_evidence',
] as const;
export type PageArchitectureAction = (typeof PAGE_ARCHITECTURE_ACTIONS)[number];

export type SerpIntentPolicy = {
  version: string;
  /**
   * Organic results a side must actually carry before it can argue anything. A result page
   * that returned three URLs says very little about intent, and a Jaccard over three items
   * moves by a third with every URL.
   */
  minResultsPerSide: number;
  /**
   * The comparison window: `min(results_a, results_b)`. Stated separately from the per-side
   * floor because two sides of very different depth compare over the shallower one, and the
   * report has to name the number the ratio was taken over.
   */
  minComparedResults: number;
  /**
   * Shared *ranking URLs* — the same page of the same site answering both queries. This is
   * the primary signal, and nothing else can stand in for it.
   */
  minSharedUrls: number;
  /** URL Jaccard at or above which the engine is answering both queries with one result set. */
  sharedUrlJaccard: number;
  /**
   * URL Jaccard at or below which — on a well-measured pair — the engine is demonstrably
   * answering them differently. Between this and `sharedUrlJaccard` the pair is ambiguous,
   * and ambiguity is reported as such rather than rounded to the nearer verdict.
   */
  separateUrlJaccard: number;
  /**
   * Domain Jaccard is corroboration only. Two queries in one market share the same big
   * domains — marketplaces, aggregators, a wiki — without sharing an intent at all, so a
   * domain overlap may raise confidence in a URL-supported conclusion and may never create
   * one. `shared_intent` on domains alone is the single most tempting wrong answer here.
   */
  supportingDomainJaccard: number;
  /**
   * Ceiling for any verdict that rests on domains rather than on URLs — in both directions.
   * A `shared_intent` cannot be reached on domains at all (the shared-URL floor is a gate);
   * a `separate_intent` over two result pages made of the same domains is capped here,
   * because "the same sites, different pages" is a weaker reading of "different answers"
   * than two disjoint result sets.
   */
  domainOnlyMaxConfidence: number;
  /**
   * Share of a side's results whose document type the audit actually classified, before
   * page-type agreement may be claimed for that side. Below it the agreement is `unknown` —
   * never `conflict`, which would turn our own blind spot into a difference we observed.
   */
  minPageTypeCoverage: number;
  /**
   * Share the commonest result type must hold before a result page counts as being *about*
   * one kind of answer. Below it the SERP is mixed: the engine itself has not decided what
   * the query wants, and a pair of mixed result pages cannot show that two queries want the
   * same thing.
   */
  minDominantResultShare: number;
  /** Confidence at or above which a `shared_intent` pair may propose moving a page. */
  actionableConfidence: number;
  /** Confidence at or above which `separate_intent` may propose splitting one page in two. */
  separationConfidence: number;
  /**
   * `min(results_a, results_b) / max(...)`. Below it the two result pages are too unlike in
   * depth to compare: Jaccard's denominator is the union, so a 10-result side against a
   * 30-result one scores low no matter how completely the shallower one is contained in the
   * deeper. That is a property of our sample, not of the demand.
   */
  minDepthRatio: number;
  /**
   * Head-query token similarity that makes a pair worth measuring at all. Every cluster pair
   * is O(n²) and most pairs are about unrelated subjects; this keeps the relations list about
   * pairs a reader could plausibly confuse.
   */
  pairCandidateSimilarity: number;
  /**
   * Domain Jaccard that makes an otherwise lexically distant pair worth measuring — the case
   * the lexical gate misses: two differently-worded queries the engine answers identically.
   */
  pairCandidateDomainJaccard: number;
  /** Relations one audit may hold. A cap on the report, not on the analysis. */
  maxRelations: number;
  /**
   * Of those, how many may be pairs where a result page was never bought. On a profile that
   * checks 12 windows out of 102 clusters, unmeasured pairs outnumber settled ones by an
   * order of magnitude, and without their own budget they fill the whole cap — leaving a
   * report of sixty rows saying "we did not check" and none of the conclusions. They are
   * still recorded, because "not measured" is an answer the reader is owed; they are just
   * not allowed to be the only answer.
   */
  maxUnmeasuredRelations: number;
  /** Relations any single cluster may appear in, so one hub cluster cannot fill the cap. */
  maxRelationsPerCluster: number;
  /**
   * Confidence contributions. They add up to at most 1 and are stated here so a reader of the
   * report can reproduce the number from the evidence printed next to it.
   */
  confidence: {
    urlJaccardWeight: number;
    sharedUrlWeight: number;
    domainJaccardWeight: number;
    intentAgreementWeight: number;
    pageTypeAgreementWeight: number;
  };
};

export const serpIntentPolicy: SerpIntentPolicy = {
  version: SERP_INTENT_VERSION,
  minResultsPerSide: 5,
  minComparedResults: 5,
  minSharedUrls: 3,
  sharedUrlJaccard: 0.34,
  separateUrlJaccard: 0.1,
  supportingDomainJaccard: 0.5,
  domainOnlyMaxConfidence: 0.45,
  minPageTypeCoverage: 0.6,
  minDominantResultShare: 0.5,
  actionableConfidence: 0.6,
  separationConfidence: 0.6,
  minDepthRatio: 0.5,
  pairCandidateSimilarity: 0.3,
  pairCandidateDomainJaccard: 0.3,
  maxRelations: 60,
  maxUnmeasuredRelations: 10,
  maxRelationsPerCluster: 6,
  confidence: {
    urlJaccardWeight: 0.4,
    sharedUrlWeight: 0.25,
    domainJaccardWeight: 0.1,
    intentAgreementWeight: 0.1,
    pageTypeAgreementWeight: 0.05,
  },
};

export const SEARCH_VISIBILITY_VERSION = 'search_visibility@1';

export const searchVisibilityPolicy = {
  version: SEARCH_VISIBILITY_VERSION,
  /**
   * Checked queries of confirmed demand below which "found in none" is too small a sample to put
   * at the top of a plan. Above it, zero is a pattern worth diagnosing before anything else.
   */
  minCheckedQueries: 10,
  /** Landing URLs quoted as the pages to inspect first. */
  maxQuotedUrls: 10,
} as const;
