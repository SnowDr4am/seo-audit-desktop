import { z } from 'zod';
import {
  ANALYSIS_STATUSES,
  ANALYST_AREAS,
  ANALYST_CONFIDENCE,
  ANALYST_EFFORT,
  ANALYST_REJECTION_CODES,
  CLAIM_TYPES,
  EVIDENCE_REF_KINDS,
  EXPECTED_DIRECTIONS,
  READINESS_LEVELS,
} from '@scanner/config';
import { isoTimestamp } from './primitives.js';

export const analysisStatus = z.enum(ANALYSIS_STATUSES);
export type AnalysisStatusValue = z.infer<typeof analysisStatus>;

export const claimType = z.enum(CLAIM_TYPES);
export const analystConfidence = z.enum(ANALYST_CONFIDENCE);
export const analystEffort = z.enum(ANALYST_EFFORT);
export const analystArea = z.enum(ANALYST_AREAS);
export const expectedDirection = z.enum(EXPECTED_DIRECTIONS);
export const readinessLevel = z.enum(READINESS_LEVELS);
export const evidenceRefKind = z.enum(EVIDENCE_REF_KINDS);
export const analystRejectionCode = z.enum(ANALYST_REJECTION_CODES);

/**
 * A pointer into evidence the audit already holds. The analyst may not attach a number, a
 * URL or a domain of its own — only a reference to something measured — which is what makes
 * every line in the narrative traceable back to a measurement (CP5 § 2, § 10).
 */
export const analystEvidenceRef = z.object({
  kind: evidenceRefKind,
  ref: z.string().min(1),
  /** Resolved label the renderer shows, filled in deterministically after validation. */
  label: z.string().default(''),
});
export type AnalystEvidenceRef = z.infer<typeof analystEvidenceRef>;

export const analystRootCause = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  explanation: z.string().min(1),
  confidence: analystConfidence,
  /**
   * Whether the line states something observed, something compared across competitors, or
   * an interpretation. A cause dressed as a measurement is the failure CP5 guards against.
   */
  inference_type: claimType,
  evidence_refs: z.array(analystEvidenceRef),
  affected_areas: z.array(analystArea),
});
export type AnalystRootCause = z.infer<typeof analystRootCause>;

export const analystPriority = z
  .object({
    rank: z.number().int().positive(),
    title: z.string().min(1),
    /**
     * Empty only where the measurement guard removed every sentence of it; `action_fallback_code`
     * then carries what the report prints instead. A model may not return an empty action —
     * validation drops such an item — so an empty string here is always the guard's doing.
     */
    action: z.string(),
    /** Empty where the guard removed it, or where the model only repeated the action. */
    why_now: z.string(),
    expected_direction: expectedDirection,
    effort: analystEffort,
    confidence: analystConfidence,
    evidence_refs: z.array(analystEvidenceRef),
    /** Ranks or root-cause ids this action waits on. Sequencing is the analyst's job. */
    dependencies: z.array(z.string()).default([]),
    root_cause_ids: z.array(z.string()).default([]),
    affected_urls: z.array(z.string()).default([]),
    affected_clusters: z.array(z.string()).default([]),
    /**
     * R13. The action group this priority is folded into, filled in deterministically after the
     * model has answered. `null` on an audit written before the plan existed, and on a priority
     * whose evidence matched no group.
     */
    group_id: z.string().nullable().default(null),
    /**
     * Codes of implementation claims the measurement guard removed from this item's text, so a
     * reader of the stored analysis can see that a sentence was taken out and why.
     */
    contradicted_claim_codes: z.array(z.string()).default([]),
    /**
     * i18n code printed in place of `action` when every sentence of it contradicted a
     * measurement. `null` on an item the guard left alone.
     */
    action_fallback_code: z.string().nullable().default(null),
  })
  .refine(
    (priority) =>
      priority.action.trim() !== '' ||
      priority.action_fallback_code !== null ||
      priority.contradicted_claim_codes.length > 0,
    { message: 'An empty action must name why it is empty', path: ['action'] },
  );
export type AnalystPriority = z.infer<typeof analystPriority>;

export const analystObservation = z.object({
  text: z.string().min(1),
  inference_type: claimType,
  evidence_refs: z.array(analystEvidenceRef).default([]),
});
export type AnalystObservation = z.infer<typeof analystObservation>;

/** Something the audit did not establish. Written down so a reader knows it is not a gap. */
export const analystUncertainty = z.object({
  text: z.string().min(1),
  /** `not_checked`, `unknown`, `inaccessible`, `insufficient_evidence`, `excluded`. */
  code: z.string().default('unknown'),
});
export type AnalystUncertainty = z.infer<typeof analystUncertainty>;

export const analystExecutiveAssessment = z.object({
  short_summary: z.string().min(1),
  readiness: readinessLevel,
  main_constraint: z.string().min(1),
});
export type AnalystExecutiveAssessment = z.infer<typeof analystExecutiveAssessment>;

/**
 * What the audit paid for the analysis and what the model was. `live_executions` and
 * `cache_hits` are separate because a reopened audit re-reads a stored answer and must be
 * able to say it made no call at all (CP5 § 11).
 */
export const analystUsage = z.object({
  request_count: z.number().int().nonnegative(),
  live_executions: z.number().int().nonnegative(),
  cache_hits: z.number().int().nonnegative(),
  repair_requests: z.number().int().nonnegative(),
  input_tokens: z.number().int().nullable(),
  output_tokens: z.number().int().nullable(),
  cost_usd: z.number(),
  cost_basis: z.enum(['provider_reported', 'estimated', 'none']),
});
export type AnalystUsage = z.infer<typeof analystUsage>;

/** What the deterministic guard threw away, and why. Never silently swallowed (CP5 § 10). */
export const analystRejection = z.object({
  code: analystRejectionCode,
  path: z.string(),
  detail: z.string().default(''),
});
export type AnalystRejection = z.infer<typeof analystRejection>;

/** Items the model returned against items that survived the guard, per required section. */
export const analystValidationLoss = z.object({
  raw_root_causes: z.number().int().nonnegative(),
  valid_root_causes: z.number().int().nonnegative(),
  raw_priorities: z.number().int().nonnegative(),
  valid_priorities: z.number().int().nonnegative(),
  assessment_returned: z.boolean(),
  assessment_valid: z.boolean(),
});
export type AnalystValidationLoss = z.infer<typeof analystValidationLoss>;

export const analystRepairRecord = z.object({
  /** analyst_repair@1 reasons: `section_lost:*`, `priorities_below_minimum`, `actionable_loss_share`, `invalid_answer`. */
  reasons: z.array(z.string()).default([]),
  needed: z.boolean(),
  outcome: z.enum(['not_needed', 'improved', 'not_improved', 'failed', 'skipped_budget']),
  /** Rejections of the first answer, kept when the repaired one replaced it. */
  initial_dropped: z.number().int().nonnegative().default(0),
  /** analyst_repair@2: the sections the repair was asked to restore, and only those. */
  sections: z.array(z.string()).optional(),
  /** Why the repair call itself failed (`PROVIDER_TIMEOUT`, …); `null` when it answered. */
  error_code: z.string().nullable().optional(),
  /** Size of what the repair sent, next to `input_bytes` of the first call. */
  input_bytes: z.number().int().nonnegative().nullable().optional(),
});
export type AnalystRepairRecord = z.infer<typeof analystRepairRecord>;

export const strategicAnalysisData = z.object({
  version: z.string(),
  analysis_status: analysisStatus,
  /** `provider_not_configured`, `provider_error`, `invalid_response`, `budget_exhausted`, … */
  reason_code: z.string().nullable().default(null),

  input_version: z.string(),
  /** Stable hash of the compact bundle plus model routing — the cache key, kept for audit. */
  input_hash: z.string(),
  input_bytes: z.number().int().nonnegative(),
  prompt_version: z.string(),
  provider: z.string().nullable().default(null),
  model_id: z.string().nullable().default(null),
  model_class: z.enum(['cheap', 'strong']).nullable().default(null),
  collected_at: isoTimestamp.nullable().default(null),
  from_cache: z.boolean().default(false),
  usage: analystUsage,

  executive_assessment: analystExecutiveAssessment.nullable().default(null),
  root_causes: z.array(analystRootCause).default([]),
  priorities: z.array(analystPriority).default([]),
  secondary_observations: z.array(analystObservation).default([]),
  uncertainties: z.array(analystUncertainty).default([]),
  /** Statements the reader must not draw from this audit, in the analyst's own words. */
  do_not_conclude: z.array(z.string()).default([]),

  /**
   * Set when a completed analysis has no validated executive assessment: the report states the
   * assessment was not formed and why, instead of leaving the block empty. Never a made-up one.
   */
  assessment_fallback: z
    .object({
      /** `repair_failed`, `repair_not_improved`, `repair_skipped`, `assessment_not_validated`. */
      reason_code: z.string(),
    })
    .nullable()
    .optional(),
  validation: z.object({
    status: z.enum(['ok', 'repaired', 'rejected', 'not_run']),
    repair_attempts: z.number().int().nonnegative(),
    dropped: z.array(analystRejection).default([]),
    /** What the guard kept of the answer that was finally used. `null` before analyst_repair@1. */
    loss: analystValidationLoss.nullable().default(null),
    /** Whether the loss called for the repair call and what it achieved. */
    repair: analystRepairRecord.nullable().default(null),
  }),
});
export type StrategicAnalysisData = z.infer<typeof strategicAnalysisData>;
