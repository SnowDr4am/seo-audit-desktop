/**
 * CP5 vocabulary. The analyst reasons over evidence the audit already measured, so every
 * value it may return is enumerated here: an answer outside these sets is a model inventing
 * a category, and the validator drops it (CP5 § 2, § 9).
 */
/**
 * `@2` carries the scope of the crawl the search picture was built from. A bundle that says
 * "Search Coverage = 7" without saying "out of 40 pages opened on a site of 2 178" invites
 * an answer about the whole site, and the model has no way to know better.
 *
 * `@3` adds the GEO/AEO counts and the performance block, and replaces the blanket
 * `core_web_vitals` in `never_measured` with what was and was not measured per source.
 *
 * `@4` adds the search-console block (R10) and, with it, the same treatment for traffic and
 * indexing: `traffic` and `index_status_from_webmaster_tools` are gone as blanket strings and
 * come back per engine (`traffic:gsc`, `traffic:yandex_webmaster`) and per kind
 * (`index_status`). An audit with one engine connected must be able to say what that engine
 * reported without the model reading it as what "the search engines" report.
 */
export const ANALYST_INPUT_VERSION = 'analyst_input@5';
export const STRATEGIC_ANALYSIS_VERSION = 'ai_analyst@1';
export const ANALYST_PROMPT_VERSION = 'ai-analyst@7';

/**
 * The semantics of the deterministic guard, separate from the prompt. An answer stored under
 * an older guard was accepted by rules that no longer hold, so this version is part of the
 * analyst cache key: a stricter guard must re-examine the model rather than inherit a verdict
 * that was made under looser rules (CP5 § 10). It starts at @2 because @1 is the unnamed
 * generation that shipped before the executive causal guard existed; @3 adds the
 * cannibalization and ranking-evidence checks; @4 rejects a whole-site claim about coverage
 * when the coverage was measured on a sample; @6 removes internal identifiers from the prose and
 * the sentence left dangling after its predecessor was dropped.
 */
export const ANALYST_VALIDATION_VERSION = 'analyst-guard@9';
export const ANALYST_SKILL = 'ai-analyst';

/** Why an analysis is not `completed`. Every one of them keeps the audit itself valid. */
export const ANALYSIS_STATUSES = ['completed', 'unavailable', 'failed', 'skipped_budget'] as const;
export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number];

/**
 * What kind of statement a line is. Keeping these apart is the whole point of CP5: a
 * prevalence among competitors is a comparison, not a cause, and a recommendation is neither
 * (CP5 § 3).
 */
export const CLAIM_TYPES = [
  'observed_fact',
  'comparative_observation',
  'seo_inference',
  'recommendation',
] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const ANALYST_CONFIDENCE = ['high', 'medium', 'low'] as const;
export type AnalystConfidence = (typeof ANALYST_CONFIDENCE)[number];

export const ANALYST_EFFORT = ['low', 'medium', 'high'] as const;
export type AnalystEffort = (typeof ANALYST_EFFORT)[number];

/** Where a root cause bites. Areas the audit actually measures, and nothing else. */
export const ANALYST_AREAS = [
  'technical',
  'indexing',
  'site_structure',
  'content',
  'search_demand',
  'landing_mapping',
  'visibility',
  'commercial',
  'trust',
  'competitive',
] as const;
export type AnalystArea = (typeof ANALYST_AREAS)[number];

/**
 * The direction an action is expected to move, never a magnitude. "Impact = 87.3" would be a
 * fabricated measurement; "expected to improve search coverage" is what the evidence permits
 * (CP5 § 5).
 */
export const EXPECTED_DIRECTIONS = [
  'improves_technical_health',
  'improves_indexing',
  'improves_search_coverage',
  'improves_visibility',
  'improves_landing_clarity',
  'improves_comparability',
  'reduces_risk',
  'unknown',
] as const;
export type ExpectedDirection = (typeof EXPECTED_DIRECTIONS)[number];

/** How ready the site looks overall. A qualitative reading of measured axes, not a score. */
export const READINESS_LEVELS = [
  'not_ready',
  'early',
  'partially_ready',
  'ready',
  'unknown',
] as const;
export type ReadinessLevel = (typeof READINESS_LEVELS)[number];

/** What an `evidence_ref` points at. The validator resolves each kind against the audit. */
export const EVIDENCE_REF_KINDS = [
  'evidence',
  'finding',
  'cluster',
  'opportunity',
  'gap',
  'url',
  'competitor',
] as const;
export type EvidenceRefKind = (typeof EVIDENCE_REF_KINDS)[number];

/** Why something was dropped from a model answer. Shown in the appendix, never hidden. */
export const ANALYST_REJECTION_CODES = [
  'unknown_evidence_ref',
  'no_resolvable_evidence',
  'invented_number',
  'invented_url',
  'causal_claim_as_fact',
  'unsupported_causal_claim',
  'unsupported_cannibalization_claim',
  'unsupported_ranking_claim',
  'contradicts_ranking_evidence',
  /** A sampled crawl described as a measurement of the whole site. */
  'scope_overclaim',
  /** A count of clusters, pages, queries or findings that is not one of the audit's facts. */
  'invented_count',
  /** A conclusion the recommendation policy of this audit does not allow. */
  'recommendation_not_allowed',
  /** "Not indexed": nothing in an autonomous audit can observe index status. */
  'unsupported_indexation_claim',
  /** Kept, but its confidence lowered to what the measurements behind it support. */
  'confidence_capped',
  'invalid_enum',
  'over_limit',
  'empty_text',
  /** A field name, id or rule code written into the prose; the reader has no use for it. */
  'internal_identifier',
  /** "Это…" whose antecedent sentence was dropped; alone it refers to nothing. */
  'dangling_reference',
] as const;
export type AnalystRejectionCode = (typeof ANALYST_REJECTION_CODES)[number];
