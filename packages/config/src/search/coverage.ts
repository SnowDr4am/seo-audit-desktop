/**
 * Landing mapping and search coverage. "A page exists" and "the page covers the intent" are
 * different statements, and CP3 is only allowed to make the first one plus an internal
 * relevance judgement — it does not read competitors, so it cannot say a page is *better*
 * than anything (CP3 § 25).
 */
import type { SearchIntent } from './keywords.js';

export const LANDING_MAPPING_VERSION = 'landing_map@4';
export const COVERAGE_VERSION = 'search_coverage@3';

/** Which page types plausibly answer which intent. A soft signal, never a veto. */
export const intentDocumentTypes: Record<SearchIntent, readonly string[]> = {
  transactional: ['product', 'pricing', 'category', 'landing'],
  commercial: ['category', 'product', 'landing', 'pricing', 'article'],
  tool_action: ['landing', 'home', 'product'],
  informational: ['article', 'blog_listing', 'landing'],
  navigational: ['home', 'landing', 'auth'],
  local: ['home', 'landing', 'category'],
  mixed: ['landing', 'home', 'category', 'product'],
  unknown: [],
};

export type LandingMappingPolicy = {
  version: string;
  /** Field weights for the deterministic page ↔ cluster score. */
  weights: {
    title: number;
    h1: number;
    urlSlug: number;
    description: number;
    headings: number;
    pageTypeIntent: number;
    /** A URL the search engine itself ranks for the query outweighs every textual signal. */
    serpRankingUrl: number;
  };
  /** Normalized score at or above which a page can be a primary landing. */
  primaryThreshold: number;
  /** Score at or above which a page is recorded as a secondary landing. */
  secondaryThreshold: number;
  /**
   * When the runner-up is within this distance of the winner, the mapping is `ambiguous`
   * rather than decided by a coin flip — and the same closeness is a cannibalization signal.
   */
  ambiguityDelta: number;
  maxSecondaryLandings: number;
  /**
   * Page-document-frequency at or below which a site term DISCRIMINATES between the site's
   * own pages. A word on three quarters of the pages ("фото" on a photo product) cannot
   * choose a landing; a word on one page can. Derived from the crawl, never listed by hand —
   * the rule has to work on a site whose distinguishing words we have never seen.
   */
  discriminatingPageShare: number;
  /**
   * Multiplier lost when the page never mentions the query's discriminating terms, scaled by
   * the share of them it misses. "нейросеть для видео" against a page that says nothing about
   * video misses all of it and is a different subject; "обработка фотографий нейросетью"
   * against «Обработка фото нейросетью» misses one inflection of three (landing_map@3).
   */
  subjectGapPenalty: number;
  /**
   * Share of the query's discriminating terms a page must miss before a subject of its own
   * turns the gap into a contradiction. Below it a page that names most of the query is an
   * imperfect answer, not a page about something else.
   */
  conflictMissingShare: number;
  /**
   * Multiplier for a document type the query's intent is not answered by — a blog listing for
   * "do it online". Title words shared with a listing must not outrank a landing that does it.
   */
  offIntentDocumentFactor: number;
  offIntentDocumentTypes: readonly string[];
  /**
   * Multiplier for a page in another language than the query when a page in the query's
   * language is among the candidates. A Russian cluster is not answered by an English page on
   * the strength of "ai" and "photo".
   */
  languageMismatchFactor: number;
  /** Multiplier lost for each discriminating term the page leads with and the query lacks. */
  foreignSubjectPenalty: number;
  /**
   * Pages a term must appear on before it counts as *characteristic* of the page that leads
   * with it. A word used once, in one title ("старых" in "Реставрация старых фотографий"), is
   * incidental wording; a word the site organises several pages around ("видео") names a
   * subject. Only the second may argue that a page is about something else.
   */
  foreignSubjectMinPages: number;
  /**
   * A page that both misses the query's discriminating term and leads with one of its own
   * contradicts the query outright. Lexical overlap on a shared generic word must not
   * outvote that, so such a page can never be the primary landing (landing_map@2).
   */
  blockPrimaryOnSubjectConflict: boolean;
  /** Mapping confidence below which no landing is stated at all. */
  minConfidentScore: number;
  /**
   * Pages a template must hold before its pages are read as cards of a set rather than as
   * landings: a card only answers a query that names it.
   */
  itemTemplateMinPages: number;
  /** Page types that answer no search demand of their own: page 7 of a blog, a login form. */
  neverLandingPageTypes: readonly string[];
  /** Page types a large template of which is a set of cards; landings sharing a layout are not. */
  itemPageTypes: readonly string[];
};

export const landingMappingPolicy: LandingMappingPolicy = {
  version: LANDING_MAPPING_VERSION,
  weights: {
    title: 3,
    h1: 3,
    urlSlug: 2.5,
    description: 1,
    headings: 1,
    pageTypeIntent: 1,
    serpRankingUrl: 10,
  },
  primaryThreshold: 0.35,
  secondaryThreshold: 0.22,
  ambiguityDelta: 0.06,
  maxSecondaryLandings: 3,
  discriminatingPageShare: 0.5,
  subjectGapPenalty: 0.5,
  conflictMissingShare: 0.5,
  offIntentDocumentFactor: 0.75,
  offIntentDocumentTypes: ['category', 'blog_listing', 'article', 'legal', 'utility', 'pagination'],
  languageMismatchFactor: 0.6,
  foreignSubjectPenalty: 0.35,
  foreignSubjectMinPages: 2,
  blockPrimaryOnSubjectConflict: true,
  minConfidentScore: 0.25,
  itemTemplateMinPages: 10,
  neverLandingPageTypes: ['pagination', 'auth', 'legal', 'utility'],
  itemPageTypes: ['product'],
};

export const COVERAGE_STATUSES = [
  'covered_strong',
  'covered_weak',
  'no_dedicated_landing',
  'wrong_landing',
  /**
   * Several of the site's own pages are equally plausible answers to one cluster. That is
   * something the crawl can see on its own — and it is all it can see. It is NOT a statement
   * that the pages are already displacing each other in the index.
   */
  'cannibalization_risk',
  /**
   * Two or more URLs of the audited site were actually observed ranking for the cluster's
   * checked queries. Only this status may be described as cannibalization happening
   * (search_coverage@2).
   */
  'observed_cannibalization',
  'unknown',
] as const;
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];

export type CoveragePolicy = {
  version: string;
  /** Mapping score at or above which internal relevance is called strong. */
  strongScore: number;
  /**
   * Both candidates must reach this before a near-tie counts as cannibalization. Two pages
   * that score alike near the floor are not competing for the query — the site simply has no
   * page for it, which is `no_dedicated_landing`, a different and more useful statement.
   */
  cannibalizationMinScore: number;
  /** Best rank at or above which visibility alone confirms strong coverage. */
  strongRank: number;
  /**
   * Distinct URLs of the audited site observed ranking for one query. This — and nothing
   * else available to CP3 — is evidence that cannibalization is actually happening.
   */
  cannibalizationRankingUrls: number;
  /** Coverage credit each status contributes to the Search Coverage score, 0..1. */
  credit: Record<CoverageStatus, number>;
  /** Extra credit from the site's own position, added on top of the status credit. */
  rankCredit: { maxRank: number; credit: number }[];
  /** Share of the score that comes from position rather than from landing quality. */
  rankShare: number;
};

export const coveragePolicy: CoveragePolicy = {
  version: COVERAGE_VERSION,
  strongScore: 0.6,
  cannibalizationMinScore: 0.35,
  strongRank: 10,
  cannibalizationRankingUrls: 2,
  credit: {
    covered_strong: 1,
    covered_weak: 0.5,
    no_dedicated_landing: 0,
    wrong_landing: 0.15,
    cannibalization_risk: 0.5,
    observed_cannibalization: 0.5,
    unknown: 0,
  },
  rankCredit: [
    { maxRank: 3, credit: 1 },
    { maxRank: 10, credit: 0.75 },
    { maxRank: 20, credit: 0.4 },
    { maxRank: 50, credit: 0.15 },
  ],
  rankShare: 0.5,
};

/**
 * When Search Coverage may be printed as a number at all. The score arithmetic is unchanged;
 * this decides whether its inputs were measured well enough for the number to mean anything.
 *
 * The bars are taken from policies the audit already runs on, not chosen freshly here:
 * - `minClustersScored` is the floor below which the schema already calls a score "not a
 *   verdict";
 * - the SERP bars mirror the SERP plan, which gives confirmed clusters the whole budget and
 *   caps the unproven tiers at `serpTierShares.medium` (0.4) — a measured score needs at least
 *   the complement of that share checked, a low-confidence one at least a quarter;
 * - the landing bars mirror the key-page lane: reading 80% of the known landings is what the
 *   lane is sized for, and below half the "no page for this cluster" verdicts are mostly pages
 *   the crawl did not open;
 * - `maxMappingUncertainShare` reuses `coverageScopePolicy.unmappedClusterShare`, the share at
 *   which a coverage reading is already declared to be made of unmapped clusters.
 */
export const COVERAGE_SUFFICIENCY_VERSION = 'coverage_sufficiency@1';

export type CoverageSufficiencyPolicy = {
  version: string;
  minClustersScored: number;
  measuredSerpShare: number;
  lowConfidenceSerpShare: number;
  measuredLandingShare: number;
  lowConfidenceLandingShare: number;
  maxMappingUncertainShare: number;
};

export const coverageSufficiencyPolicy: CoverageSufficiencyPolicy = {
  version: COVERAGE_SUFFICIENCY_VERSION,
  minClustersScored: 3,
  measuredSerpShare: 0.6,
  lowConfidenceSerpShare: 0.25,
  measuredLandingShare: 0.8,
  lowConfidenceLandingShare: 0.5,
  maxMappingUncertainShare: 0.4,
};

/**
 * How much of the site the Search Coverage number is entitled to describe. The score itself
 * is unchanged — its denominator is still the confirmed clusters — but on a site the crawl
 * only sampled, "7 / 100" read as a measurement of the whole site, and a reader has no way
 * to tell from the number that 40 of 2 178 pages were opened.
 *
 * The scope is derived, never stored: every input below is already in the audit, so an old
 * report reopened today gets the same honest scope its own crawl earns.
 */
export const COVERAGE_SCOPE_VERSION = 'coverage_scope@1';

export const COVERAGE_SCOPES = [
  /** The crawl saw enough of the site for the score to describe the site. */
  'broad_site_observation',
  /** The crawl stopped at its page limit and saw a small share of a large site. */
  'sampled_site_observation',
  /** Discovery counts are missing, so how much was seen cannot be stated. */
  'unknown_scope',
] as const;
export type CoverageScope = (typeof COVERAGE_SCOPES)[number];

export type CoverageScopePolicy = {
  version: string;
  /** Below this many discovered URLs, "40 pages" is not a sample of anything — it is the site. */
  minDiscovered: number;
  /** Observed / discovered at or above which the crawl is a broad look, not a sample. */
  broadCrawlRatio: number;
  /**
   * Share of the scored clusters whose demand the crawl found no page for. It is the second
   * half of the rule on purpose: a small sample only distorts the coverage reading when the
   * reading is largely made of "no page for this" — which on a sampled site can mean "no page
   * we opened". Calibrated on the three RC audits (0.09 on the fully-observed site, 0.46 and
   * 0.77 on the two that stopped at the page limit).
   */
  unmappedClusterShare: number;
};

export const coverageScopePolicy: CoverageScopePolicy = {
  version: COVERAGE_SCOPE_VERSION,
  minDiscovered: 200,
  broadCrawlRatio: 0.05,
  unmappedClusterShare: 0.4,
};
