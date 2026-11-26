import type { StageId } from '../stages.js';

export type AuditProfileId = 'quick' | 'deep';

export type AuditProfile = {
  id: AuditProfileId;
  /**
   * Normal page budget. `null` is the working mode: the crawl reads every relevant URL it
   * discovers instead of a representative sample of them. A number makes the crawl selective
   * again and is kept only for fixtures and tests that need a small, fixed run.
   */
  maxPages: number | null;
  /**
   * Runaway guard, never a sampling budget. It exists so a crawl trap that survives URL
   * normalization, deduplication and the trap rules cannot spin forever; a site of a few
   * thousand pages must reach the end of its own URLs long before it. When it does fire the
   * audit says so, by name, in the data and in the report.
   */
  safetyMaxPages: number;
  maxDepth: number;
  maxRenderPages: number;
  /**
   * Wall-clock ceiling of the site crawl alone. Enrichment stages hold their own budgets, so
   * a competitor crawl that runs out of time cannot take the site crawl's clock with it.
   */
  crawlWallClockMs: number;
  /** Templates sampled per finding when the same problem repeats across a template. */
  templateSampleSize: number;
  /** Relative weights for the aggregated progress bar (AUDIT_PIPELINE.md § 9). */
  stageWeights: Partial<Record<StageId, number>>;
};

const stageWeights: Partial<Record<StageId, number>> = {
  DISCOVERY: 2,
  CRAWL_RAW: 10,
  RENDER_SAMPLE: 5,
  CLASSIFY: 2,
  SITE_PROBE: 3,
  TECHNICAL: 2,
  SEARCH_TOPIC_DISCOVERY: 1,
  WORDSTAT_EXPANSION: 8,
  KEYWORD_PROCESSING: 2,
  KEYWORD_CLUSTERING: 2,
  LANDING_MAPPING: 2,
  SEARCH_OPPORTUNITIES_PRELIMINARY: 1,
  SEARCH_SERP: 10,
  SEARCH_INDEX: 2,
  LANDING_MAPPING_REFINE: 2,
  SEARCH_OPPORTUNITIES: 1,
  COMPETITOR_QUALIFICATION: 1,
  COMPETITOR_CRAWL: 8,
  COMPETITIVE_GAPS: 2,
  CONTENT: 3,
  GEO_AEO: 1,
  PERFORMANCE: 6,
  AI_ANALYST: 3,
  REPORT: 3,
};

/**
 * The one working profile: the fullest audit the product can make of a site. It reads every
 * relevant page it discovers — a conclusion about templates, duplicates, internal linking or
 * which page answers which demand is only as good as the pages it saw — and keeps the
 * expensive, per-page work (a rendered browser load, a lab performance run, page-by-page model
 * analysis) on a chosen sample, which is what those measurements were ever able to cover.
 */
export const quickProfile: AuditProfile = {
  id: 'quick',
  maxPages: null,
  safetyMaxPages: 20_000,
  maxDepth: 12,
  maxRenderPages: 10,
  crawlWallClockMs: 1_800_000,
  templateSampleSize: 2,
  stageWeights,
};

export const deepProfile: AuditProfile = {
  ...quickProfile,
  id: 'deep',
  maxRenderPages: 12,
  templateSampleSize: 5,
};
