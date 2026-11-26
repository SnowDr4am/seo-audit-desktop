import { z } from 'zod';
import { STAGE_IDS } from '@scanner/config';

export const isoTimestamp = z.string().datetime({ offset: true });

export const stageId = z.enum(STAGE_IDS);

export const auditStatus = z.enum([
  'CREATED',
  'RUNNING',
  'PARTIAL',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);
export type AuditStatus = z.infer<typeof auditStatus>;

export const sectionId = z.enum([
  'technical',
  'content',
  'search_demand',
  'serp',
  'competitors',
  'commercial_factors',
  'performance',
  'geo_aeo',
]);
export type SectionId = z.infer<typeof sectionId>;

export const sectionStatus = z.enum(['ok', 'partial', 'not_analyzed', 'not_implemented', 'failed']);
export type SectionStatus = z.infer<typeof sectionStatus>;

/**
 * Why a section is not what a complete one would be. The codes name the *cause*, because the
 * reader's next action differs: `not_in_profile` is a setting, `provider_not_configured` is a
 * credential, `no_confirmed_clusters` is a property of the site itself and nothing to fix.
 * Collapsing the last group into `not_in_profile` — which this enum used to force — told the
 * reader the audit had chosen to skip work it had actually done and found nothing to do.
 */
export const reasonCode = z.enum([
  'provider_not_configured',
  'provider_error',
  'budget_exhausted',
  'not_in_profile',
  'target_blocked',
  'internal_error',
  'not_implemented_in_checkpoint',
  /** Chromium is not installed on this machine, so nothing could be rendered. */
  'renderer_unavailable',
  /** Chromium ran; some of the site's own pages would not render in it. */
  'render_failed',
  /** The site's own vocabulary produced no seed phrase to expand. */
  'no_seeds',
  /** Expansion returned keywords, but none of them grouped into a cluster. */
  'no_clusters',
  /** Clusters exist; none of them was shown to be about this site's subject. */
  'no_confirmed_clusters',
  /** The result pages the section needs were never collected. */
  'no_serp_results',
  /** Result pages were read; no domain in them qualified as a competitor. */
  'no_qualified_competitors',
  /** Competitors qualified; not one of their pages could be read. */
  'no_crawled_competitors',
  /** R6. The crawl produced no page with enough of its own text to analyse. */
  'no_readable_content',
]);
export type ReasonCode = z.infer<typeof reasonCode>;

export const severity = z.enum(['critical', 'high', 'medium', 'low', 'info']);
export const confidence = z.enum(['high', 'medium', 'low']);

export const appError = z.object({
  code: z.string(),
  message: z.string(),
  details: z.record(z.unknown()).optional(),
});
export type AppErrorRecord = z.infer<typeof appError>;

export const warning = z.object({
  code: z.string(),
  stage: stageId.nullable(),
  message: z.string(),
  details: z.record(z.unknown()).optional(),
});
export type Warning = z.infer<typeof warning>;

export const incompleteSection = z.object({
  section: sectionId,
  status: sectionStatus,
  reason_code: reasonCode,
  stage: stageId,
});
export type IncompleteSection = z.infer<typeof incompleteSection>;

/** `Section<T>` from DATA_MODEL.md § 2: an unfinished section is a valid state, not a hole. */
export const section = <T extends z.ZodTypeAny>(data: T) =>
  z.object({
    status: sectionStatus,
    reason_code: reasonCode.optional(),
    data: data.nullable(),
    stage: stageId,
    completed_at: isoTimestamp.nullable(),
  });

/**
 * Placeholder payload for sections whose analyzers land in later checkpoints.
 * Replacing `z.null()` with the real data schema is a minor schema bump.
 */
export const notImplementedSection = section(z.null());
export type NotImplementedSection = z.infer<typeof notImplementedSection>;
