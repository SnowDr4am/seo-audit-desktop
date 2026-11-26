import type { SectionId } from '../primitives.js';

/**
 * R12. What changed between two audits of one site — derived from two stored snapshots, never
 * stored itself. A cached diff goes stale the moment either side is re-parsed by a newer
 * schema; this is recomputed on open, offline, from the two `AuditResult`s alone.
 *
 * The shape exists to make one distinction impossible to lose: a finding that is gone because
 * it was fixed, and a finding that is gone because this run never looked. The second is
 * `not_rechecked`, and it is never counted as progress.
 */
export type DiffVerdict =
  | 'new'
  | 'resolved'
  | 'persistent'
  | 'changed'
  /** The current audit did not cover the scope this finding was stated on. */
  | 'not_rechecked';

export type FindingChange = {
  code: string;
  /** `severity`, `affected`, `confidence`, `template_prevalence`, `evidence`, `scope`. */
  field: string;
  previous: string;
  current: string;
};

export type FindingDiffEntry = {
  code: string;
  /** `site`, `template:<key>`, `url:<normalized url>` — the identity the diff matches on. */
  scope_key: string;
  section: SectionId;
  title_scope: string | null;
  /** Every URL the finding named on either side; what the disjointness invariant checks. */
  scope_urls: string[];
  verdict: DiffVerdict;
  severity: string | null;
  previous_severity: string | null;
  affected: number | null;
  previous_affected: number | null;
  changes: FindingChange[];
  /**
   * Why a gone finding is not called resolved: `section_not_analyzed:<section>`,
   * `url_outside_current_crawl`, `url_not_measured_in_current_crawl`,
   * `template_outside_current_crawl`, `insufficient_recheck_coverage`.
   */
  not_rechecked_reason: string | null;
};

export type PageDiffState =
  'appeared' | 'disappeared' | 'still_present' | 'not_rechecked' | 'changed';

export type PageDiffEntry = {
  url: string;
  state: PageDiffState;
  changes: FindingChange[];
  not_rechecked_reason: string | null;
};

export type TemplateDiffState =
  'persisted' | 'changed' | 'split' | 'merged' | 'new' | 'disappeared' | 'insufficient_evidence';

export type TemplateDiffEntry = {
  label: string;
  state: TemplateDiffState;
  previous_ids: string[];
  current_ids: string[];
  previous_pages: number;
  current_pages: number;
  overlap: number | null;
};

export type ClusterDiffState =
  | 'persisted'
  | 'changed'
  | 'merged'
  | 'split'
  | 'new'
  | 'disappeared'
  | 'insufficient_match'
  /**
   * The two runs cannot tell a site change from a measurement change: the clustering changed
   * version, or the queries behind the cluster were not collected on the other side at all.
   */
  | 'non_comparable';

export type ClusterDiffEntry = {
  label: string;
  state: ClusterDiffState;
  previous_ids: string[];
  current_ids: string[];
  head_query: string | null;
  previous_queries: number;
  current_queries: number;
  overlap: number | null;
  intent_changed: boolean;
};

export type Comparability = 'comparable' | 'overlapping' | 'non_comparable';

export type MetricDiffEntry = {
  code: string;
  /**
   * `site_state` — a number about the site, which a reader may read as better or worse.
   * `audit_scope` — a number about this audit's own reach: how many clusters it built, how
   * many result pages it bought. Those move when the audit changes, not when the site does,
   * and the report prints them as a description of the run rather than as progress.
   */
  kind: 'site_state' | 'audit_scope';
  previous: number | null;
  current: number | null;
  direction: 'up' | 'down' | 'same' | 'unknown';
  comparability: Comparability;
  /** What the number was measured over on each side, so a denominator shift is visible. */
  previous_denominator: string | null;
  current_denominator: string | null;
  /**
   * `denominator_changed`, `coverage_widened`, `coverage_narrowed`, `not_measured_before`,
   * `not_measured_now`, `cluster_denominator_changed`.
   */
  note_codes: string[];
};

export type PerformanceDiffEntry = {
  source: 'lab' | 'field';
  metric: string;
  scope: string;
  previous: number | null;
  current: number | null;
  comparability: Comparability;
  /** `lab_profile_differs`, `form_factor_differs`, `provider_differs`, `not_measured_before`. */
  note_codes: string[];
};

export type PerformanceComparability = {
  comparable: boolean;
  /**
   * `lab_profile_differs`, `performance_sample_invalid_before` / `_now`,
   * `performance_pages_differ`, `performance_templates_differ`, `transfer_profile_differs`.
   */
  note_codes: string[];
};

export type ActionProgressState =
  'resolved' | 'partially_resolved' | 'still_open' | 'not_rechecked' | 'superseded';

export type ActionProgressEntry = {
  group_id: string;
  title_code: string;
  remediation_code: string;
  state: ActionProgressState;
  findings_total: number;
  findings_resolved: number;
  findings_open: number;
  findings_not_rechecked: number;
};

export type AuditSideSummary = {
  audit_id: string;
  schema_version: string;
  app_version: string;
  profile: string;
  finished_at: string | null;
  pages_fetched: number;
  crawl_limited_by: string;
};

export type AuditDiff = {
  version: string;
  policy_version: string;
  /** `same_host` is the only state a diff is produced for. */
  relation: 'same_host' | 'different_host';
  previous: AuditSideSummary;
  current: AuditSideSummary;
  /** Sections analysed on one side and not the other; the reason a verdict may be missing. */
  section_coverage: {
    section: SectionId;
    previous: string;
    current: string;
    comparable: boolean;
  }[];
  findings: FindingDiffEntry[];
  finding_totals: Record<DiffVerdict, number>;
  pages: PageDiffEntry[];
  templates: TemplateDiffEntry[];
  clusters: ClusterDiffEntry[];
  metrics: MetricDiffEntry[];
  performance: PerformanceDiffEntry[];
  /**
   * Whether the two lab samples measured the same pages validly under the same conditions.
   * When not, no speed number, no Technical Health delta and no performance finding verdict is
   * stated as a change. Absent on diffs built before `audit_diff@3`.
   */
  performance_comparability?: PerformanceComparability;
  actions: ActionProgressEntry[];
  /** Statements the whole comparison is qualified by: `coverage_widened`, `schema_differs`, … */
  note_codes: string[];
};
