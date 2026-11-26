/**
 * How the bounded crawl decides *which* URLs to spend its page budget on. Versioned and typed
 * here, never in `.env` (ENVIRONMENT.md § 1): these numbers change which pages an audit is
 * allowed to generalise from, so they belong to the build and are recorded in
 * `AuditResult.metadata.versions`.
 */
export const CRAWL_PLANNER_VERSION = 'crawl_planner@2';

/**
 * Why the planner spent a page of the budget on a URL. Ordered from the strongest claim about
 * the site's shape to the weakest, which is also the order the planner prefers within a round.
 */
export const CRAWL_SELECTION_REASONS = [
  'seed',
  /** A landing, pricing or legal page read off the sitemap, taken ahead of pattern rotation. */
  'key_page',
  'new_pattern',
  'anomaly',
  'landing',
  'sitemap',
  'sample',
] as const;
export type CrawlSelectionReason = (typeof CRAWL_SELECTION_REASONS)[number];

export type CrawlPlannerPolicy = {
  version: string;
  /**
   * Distinct values a path position must hold before it collapses into a `*` slot. Same rule
   * and same threshold as `urlPatternsOf` in CLASSIFY — two URLs are not evidence that a
   * position is a slot (`/terms` and `/offer` are two pages, not `/anything`).
   */
  variableMinDistinct: number;
  /**
   * Pages of one URL pattern that must be fetched before any pattern gets a further one.
   * Set to the systemic threshold: below it a template's findings can never be called
   * systemic, so a smaller sample buys breadth that the report cannot use.
   */
  minRepresentatives: number;
  /**
   * Largest share of the whole page budget one URL pattern may hold while any other pattern
   * still has a URL waiting. Not a hard cap: once nothing else is left the pattern keeps
   * spending what remains, because an unspent page teaches nothing.
   */
  maxBudgetSharePerPattern: number;
  /** Depth at or below which a linked page counts as site navigation rather than a sample. */
  landingMaxDepth: number;
  /** Extra representatives a pattern earns once one of its pages answered anomalously. */
  anomalyFollowUp: number;
  /**
   * Raw response length below which a 200 is anomalous enough to look at a sibling. The
   * crawler is HTML-agnostic, so this is document bytes, not visible text — a page this short
   * carried no document at all, whatever it rendered into.
   */
  thinBodyChars: number;
};

export const crawlPlannerPolicy: CrawlPlannerPolicy = {
  version: CRAWL_PLANNER_VERSION,
  variableMinDistinct: 3,
  minRepresentatives: 3,
  maxBudgetSharePerPattern: 0.2,
  landingMaxDepth: 1,
  anomalyFollowUp: 2,
  thinBodyChars: 512,
};
