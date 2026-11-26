/**
 * Technical Health (ADR-0017). Explicit, versioned and explainable: every point removed from
 * 100 is traceable to one finding, one scope and one weight. The model is deliberately
 * *aggregating* — a hundred URLs with the same problem is one problem, not a hundred.
 */
/**
 * `@2` scores the lab Core Web Vitals findings alongside the crawl findings. `@1` was computed
 * before PERFORMANCE ran, so "CLS poor on 3 of 3 pages" sat next to a score it could not move.
 * Analytics diagnostics are never part of it: a missing counter is tracking readiness, not a
 * property of the site a search engine reads.
 */
/**
 * `@3` stops letting a three-page lab sample decide a site-wide number. Two changes: a lab
 * reading the report itself asks the reader to re-measure removes no points at all, and what
 * the remaining speed findings may remove is bounded and scaled by how much of the site the
 * sample actually covered. Speed keeps its own score, where a sample of three pages is exactly
 * what it is (review § 5.1).
 */
export const TECHNICAL_SCORE_VERSION = 'technical-health@3';

/** Own score for the lab speed measurement, so it stops standing in for site health. */
export const PERFORMANCE_SCORE_VERSION = 'performance-health@1';

export type TechnicalScorePolicy = {
  version: string;
  /** Marked experimental until a second real site has been checked against it (CP2 § 19). */
  experimental: boolean;
  /** Penalty a single issue costs at full coverage, by severity. */
  severityPenalty: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number>;
  /** Multiplier applied to the penalty by how the issue was scoped. */
  scopeWeight: Record<'site' | 'template' | 'page', number>;
  /** Multiplier by how sure the analyzer is. */
  confidenceWeight: Record<'high' | 'medium' | 'low', number>;
  /** Most a single finding may ever remove, whatever its coverage. */
  perFindingCap: number;
  /** Most one severity class may remove in total. */
  perSeverityCap: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number>;
  /** Coverage below this contributes its floor share, so one broken URL still counts. */
  coverageFloor: number;
  /** Below this crawl coverage the score is reported with an explicit "sampled" caveat. */
  lowCrawlCoverage: number;
  /** Finding sections that belong to Technical Health. */
  sections: string[];
  /** Finding code prefixes that never move it, whatever section they sit in. */
  excludedCodePrefixes: string[];
  /**
   * A lab finding poor on every valid sample of an incomplete sample is scored as the systemic
   * finding it would be if the pages that could not be measured behaved like the ones that
   * could — same severity, scope and confidence weight. Missing pages do not refute it: without
   * this, a failed or invalid load turned "poor on every page" into "one page" and the score
   * rose on less evidence. The lower trust is stated as the score's confidence, not as points.
   */
  incompletePerformance: Record<
    string,
    { severity: 'critical' | 'high' | 'medium' | 'low'; confidence: 'high' | 'medium' | 'low' }
  >;
  /**
   * Findings the report itself disqualifies as a reading of the site. `PERFORMANCE.TTFB.SLOW`
   * measured only in the lab carries the profile's own emulated round trip, and the report
   * prints exactly that next to it — so removing points for it moves a number the same page
   * asks the reader to re-measure (review § 5.1). The finding stays; it is the score it no
   * longer touches.
   */
  diagnosticOnlyCodes: string[];
  /**
   * Most the lab speed findings may remove from Technical Health together. Speed is measured on
   * a chosen handful of pages and everything else in this score is measured on the whole crawl;
   * without a ceiling the smaller measurement decided the larger number.
   */
  maxPerformancePenalty: number;
  /** Lab-coverage confidence scales what the speed findings remove. */
  performanceCoverageWeight: Record<'high' | 'medium' | 'low', number>;
};

export const technicalScorePolicy: TechnicalScorePolicy = {
  version: TECHNICAL_SCORE_VERSION,
  experimental: true,
  severityPenalty: { critical: 30, high: 18, medium: 9, low: 4, info: 0 },
  scopeWeight: { site: 1, template: 0.9, page: 0.5 },
  confidenceWeight: { high: 1, medium: 0.7, low: 0.4 },
  perFindingCap: 30,
  perSeverityCap: { critical: 45, high: 35, medium: 25, low: 12, info: 0 },
  coverageFloor: 0.25,
  lowCrawlCoverage: 0.2,
  sections: ['technical', 'performance'],
  excludedCodePrefixes: ['TECH.ANALYTICS.'],
  diagnosticOnlyCodes: ['PERFORMANCE.TTFB.SLOW'],
  maxPerformancePenalty: 12,
  performanceCoverageWeight: { high: 1, medium: 0.75, low: 0.5 },
  // The severity and confidence the analyzer gives each lab finding when it is systemic.
  incompletePerformance: {
    'PERFORMANCE.LCP.SLOW': { severity: 'high', confidence: 'high' },
    'PERFORMANCE.CLS.HIGH': { severity: 'high', confidence: 'high' },
    'PERFORMANCE.TTFB.SLOW': { severity: 'medium', confidence: 'medium' },
  },
};

export const VISIBILITY_SCORE_VERSION = 'visibility@1';

export type VisibilityScorePolicy = {
  version: string;
  /**
   * Share of the score each measured part carries. A part the audit could not measure drops
   * out and the rest are rescaled, so an unmeasured part neither rewards nor punishes the site.
   */
  weights: {
    index: number;
    serp: number;
    coverage: number;
    completeness: number;
    commercial: number;
  };
  /**
   * The ceiling for a site the index check found absent. Nothing else on the page can show in
   * search until it is indexed, so good markup and texts must not lift the number above it.
   */
  notIndexedCap: number;
  /** Best position that still counts as being found for a query. */
  serpFoundWithin: number;
};

export const visibilityScorePolicy: VisibilityScorePolicy = {
  version: VISIBILITY_SCORE_VERSION,
  weights: { index: 0.3, serp: 0.3, coverage: 0.15, completeness: 0.15, commercial: 0.1 },
  notIndexedCap: 10,
  serpFoundWithin: 10,
};
