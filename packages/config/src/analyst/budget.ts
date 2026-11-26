import type { AuditProfileId } from '../profiles/quick.js';

/**
 * CP5 spends money once per audit. One STRONG call reasons over the whole compact evidence
 * bundle; a single bounded repair call exists only for a structurally invalid answer. There
 * is deliberately no per-page, per-cluster or per-competitor call — that is what would turn
 * a fixed cost into an unbounded one (CP5 § 11).
 */

export type AnalystBudget = {
  /** Main analyst calls per audit. One. */
  maxCalls: number;
  /** Extra calls allowed to repair a structurally invalid answer. */
  maxRepairCalls: number;
  maxCostUsd: number;
  maxOutputTokens: number;
  requestTimeoutMs: number;
  /** Whole-stage deadline; an overrun degrades the analysis, never the audit. */
  wallClockMs: number;
  /**
   * The repair asks only for the lost sections over a compact slice of the evidence, so it gets
   * a ceiling and a deadline of its own, both well under the first call's: a repair that takes
   * longer than the answer it repairs costs the report its assessment.
   */
  repairMaxOutputTokens: number;
  repairRequestTimeoutMs: number;
  /** Stage wall clock below which a repair is not started at all. */
  minRepairSliceMs: number;
};

const quick: AnalystBudget = {
  maxCalls: 1,
  maxRepairCalls: 1,
  maxCostUsd: 0.5,
  maxOutputTokens: 4000,
  // Gemini answers the whole-audit call at `reasoning_effort: high` in ~45 s, but the latency
  // swings with how much it reasons and with OpenRouter's load — a 120 s ceiling clipped a real run.
  // The generous request timeout, the stage wall clock above it and the retry loop together are
  // what make the analysis actually complete instead of degrading to "provider timeout".
  requestTimeoutMs: 240_000,
  wallClockMs: 360_000,
  repairMaxOutputTokens: 2_000,
  repairRequestTimeoutMs: 120_000,
  minRepairSliceMs: 30_000,
};

const deep: AnalystBudget = {
  ...quick,
  maxCostUsd: 1,
  wallClockMs: 420_000,
};

export const analystBudgets: Record<AuditProfileId, AnalystBudget> = { quick, deep };

export const getAnalystBudget = (profile: AuditProfileId): AnalystBudget => analystBudgets[profile];

/**
 * When a validated answer is worth the one repair call. Shares, not absolute counts: sixteen
 * dropped sentences mean something different on a seven-priority answer than on a two-line one.
 * The repair reuses `maxRepairCalls`, so an answer that is both unparsable and lossy still costs
 * at most one extra call.
 */
export const ANALYST_REPAIR_POLICY_VERSION = 'analyst_repair@2';

export const analystRepairPolicy = {
  version: ANALYST_REPAIR_POLICY_VERSION,
  /** Fewer valid priorities than this, when the model returned more, is a structural loss. */
  minPriorities: 2,
  /** Root causes and priorities together; losing more than this share of them asks for repair. */
  maxActionableLossShare: 0.3,
} as const;
