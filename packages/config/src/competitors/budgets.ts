import type { AuditProfileId } from '../profiles/quick.js';

/**
 * CP4 downloads pages from sites that never asked to be audited, so every ceiling is written
 * down before the first request rather than chosen inside a loop. The defaults are the ones
 * CP4 § 4 states; a profile may raise them, nothing else may (CP4 § 4).
 */
/**
 * @2 raises the comparison ceilings (R5). Comparing per page type needs enough pages of the
 * same type to be worth a denominator, and five domains at twelve pages could not supply
 * one; the SERP side is untouched, because the extra result pages R2 already bought are
 * reused rather than re-purchased.
 */
export const COMPETITOR_BUDGET_VERSION = 'competitor_budget@2';

export type CompetitorBudget = {
  /** Checked result pages CP4 is allowed to reason about. */
  maxRepresentativeSerps: number;
  /**
   * Extra SERP calls CP4 may buy when CP3's evidence does not cover enough distinct intents.
   * Zero would make CP4 free; a small number keeps it honest on sites whose CP3 run was thin.
   */
  maxExtraSerpQueries: number;
  /** Domains taken out of those result pages and classified at all. */
  maxCandidateDomains: number;
  /** Domains that may be crawled and compared. */
  maxQualifiedCompetitors: number;
  /** Pages fetched from one competitor domain, its ranking URL included. */
  maxPagesPerDomain: number;
  /** Pages fetched from all competitors together. */
  maxTotalPages: number;
  /**
   * Domains whose classification stayed `unknown` that may be probed with a single page.
   * A result page cannot tell a product landing from a brand page when the snippet leads
   * with an action rather than a price; one request settles it, and a domain the page does
   * not confirm is dropped before any comparison is drawn from it (CP4 § 3, § 4).
   */
  maxProbeDomains: number;
  /**
   * Browser renders CP4 may spend rescuing a page that came back empty without JavaScript.
   * Rendering is the difference between "this domain is not a product" and "we could not
   * read this domain", and only the ranking page and the front page are ever worth it
   * (CP4 calibration § 3).
   */
  maxRenderedCompetitorProbes: number;
  /** Concurrent competitor requests. One per host at a time is enforced separately. */
  concurrency: number;
  /** Politeness gap between two requests to the same competitor host. */
  perHostDelayMs: number;
  requestTimeoutMs: number;
  /** Whole-phase deadline; unfinished work degrades the section, never fails the audit. */
  wallClockMs: number;
  /** Ceiling on LLM spend for ambiguous qualification, in USD. Optional path only. */
  maxLlmCostUsd: number;
  /** Candidates the optional model may be asked about. */
  maxLlmCandidates: number;
};

const quick: CompetitorBudget = {
  // R2 checks the result page of every valuable cluster, so these are pages the audit has
  // already paid for. Reasoning about more of them buys candidate domains for free; the
  // only thing that costs money here is `maxExtraSerpQueries`, and it is unchanged.
  maxRepresentativeSerps: 24,
  maxExtraSerpQueries: 3,
  maxCandidateDomains: 36,
  maxQualifiedCompetitors: 8,
  maxPagesPerDomain: 12,
  maxTotalPages: 100,
  maxProbeDomains: 6,
  maxRenderedCompetitorProbes: 5,
  concurrency: 4,
  perHostDelayMs: 400,
  requestTimeoutMs: 15_000,
  /**
   * This stage's own clock, not a share of the audit's. It used to sit just under the whole
   * profile's wall clock, so the stage that hit its deadline was also the stage that made every
   * run incomplete; the two budgets are now unrelated, and this one is sized to finish the
   * page list it was given rather than to fit inside something else (review § 1.1).
   */
  wallClockMs: 480_000,
  maxLlmCostUsd: 0.05,
  maxLlmCandidates: 12,
};

const deep: CompetitorBudget = {
  maxRepresentativeSerps: 40,
  maxExtraSerpQueries: 8,
  maxCandidateDomains: 60,
  maxQualifiedCompetitors: 12,
  maxPagesPerDomain: 14,
  maxTotalPages: 180,
  maxProbeDomains: 12,
  maxRenderedCompetitorProbes: 8,
  concurrency: 4,
  perHostDelayMs: 300,
  requestTimeoutMs: 20_000,
  wallClockMs: 600_000,
  maxLlmCostUsd: 0.2,
  maxLlmCandidates: 25,
};

export const competitorBudgets: Record<AuditProfileId, CompetitorBudget> = { quick, deep };

export const getCompetitorBudget = (profile: AuditProfileId): CompetitorBudget =>
  competitorBudgets[profile];

/**
 * Thresholds `competitor_qualification@1` decides on. They are the difference between "this
 * domain keeps beating you on your own questions" and "this domain appeared once", which is
 * the whole point of the qualification layer (CP4 § 3).
 */
export const qualificationThresholds = {
  /** A domain seen in exactly one checked result page is evidence of nothing. */
  minAppearances: 2,
  /** Signal score at which a product domain becomes a qualified competitor. */
  minScore: 4,
  /** Confidence below which the verdict stays `unknown` rather than becoming a competitor. */
  minConfidence: 0.45,
  /** Subject overlap with the audited site above which the competitor counts as direct. */
  directSubjectOverlap: 0.34,
  /** Rank at or above which a result counts as prominent. */
  prominentRank: 10,
  /**
   * Subject overlap the *domain's own front page* must reach before "direct competitor" is
   * sayable. It is a separate question from `directSubjectOverlap`, which is measured on the
   * text a result page showed: a directory listing a job-search app and a magazine writing
   * about working hours both echo the subject on the ranking page, and neither business is
   * in that market. Deliberately far below the SERP threshold — a front page names its
   * market in a handful of words, not in the site's whole vocabulary.
   */
  directDomainSubjectOverlap: 0.15,
  /**
   * Below this the front page is about something else, and the domain is not a business peer
   * whatever its form. Above it and below the direct threshold the subject is touched but
   * not established, which is what `adjacent` means.
   */
  weakDomainSubjectOverlap: 0.05,
  /** Pages of the domain that must carry the subject when its front page cannot be read. */
  minDomainSubjectPages: 2,
  /** Checked result pages a domain must appear in before "direct" is sayable. */
  directMinAppearances: 3,
  /** Distinct confirmed clusters it must appear across. */
  directMinClusters: 2,
  /**
   * Share of a domain's classified results its dominant form must account for before that
   * form settles what the domain *is*. Below it the domain showed several forms — a listing
   * at rank 2 and articles further down — and the form of its argmax is a summary of its
   * pages, not a verdict on its business. Calibrated on the three RC audits: a domain whose
   * results are entirely articles sits at 1.00, a job board that also publishes a magazine
   * sat at 0.55.
   */
  dominantFormShare: 0.6,
  /** Classified results a domain needs before a share is worth computing at all. */
  minResultsForDominantShare: 4,
};

/**
 * A gap is only stated when enough competitors were actually read. "1 of 1" is arithmetic,
 * not evidence, and a report that prints it teaches the reader to distrust the rest (CP4 § 7).
 */
export const gapThresholds = {
  minCompetitorsCompared: 2,
  /**
   * One competitor doing something is not a pattern, whatever share of a two-page sample it
   * represents. "1 of 2" is arithmetic; the report must not print it as a finding.
   */
  minCompetitorsPresent: 2,
  /** Share of compared competitors that must show the factor for a gap to be reported. */
  minPrevalence: 0.5,
  highPrevalence: 0.8,
  mediumPrevalence: 0.6,
};

/**
 * R5. When a distribution over the Top's pages is worth printing. A median over two pages
 * from one domain is that domain's habit, not the market's, so both a page count and a
 * domain count have to be met before the spread is stated at all.
 */
export const CONTENT_BENCHMARK_VERSION = 'content_benchmark@1';

export const contentBenchmarkThresholds = {
  /** Readable competitor pages of one type below which no distribution is emitted. */
  minPages: 3,
  /** Distinct domains behind them, so one site's five cards are not five opinions. */
  minDomains: 2,
};
