/**
 * What "the audit covered the site" is allowed to mean. A crawl that reads every URL it finds
 * still meets pages that time out, and calling the run incomplete because three of five hundred
 * did not answer tells the reader nothing they can act on. So coverage has five states, and the
 * report prints the one the counts earn — never a word chosen ahead of the numbers.
 */
export const CRAWL_COVERAGE_POLICY_VERSION = 'crawl_coverage@1';

export const CRAWL_COVERAGE_STATES = [
  /** Everything discovered was read. */
  'complete',
  /** Everything was attempted; a few pages did not answer, and the report names how many. */
  'complete_with_failures',
  /** A budget, the clock or the runaway guard stopped the crawl before its URLs ran out. */
  'partial',
  'not_measured',
] as const;
export type CrawlCoverageState = (typeof CRAWL_COVERAGE_STATES)[number];

export type CrawlCoveragePolicy = {
  version: string;
  /**
   * Share of the attempted pages that may fail while the crawl still counts as having read the
   * site. Above it the failures are the story, and the audit is partial.
   */
  maxFailureShare: number;
  /** Below this many failures the share is not consulted: 1 of 4 is not a broken crawl. */
  minFailuresForPartial: number;
};

export const crawlCoveragePolicy: CrawlCoveragePolicy = {
  version: CRAWL_COVERAGE_POLICY_VERSION,
  maxFailureShare: 0.05,
  minFailuresForPartial: 5,
};
