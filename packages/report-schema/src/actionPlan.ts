import { z } from 'zod';
import { ANALYST_EFFORT } from '@scanner/config';

/**
 * `action_plan@2` (R13). The plan of work, derived from findings the audit already holds —
 * deterministically, not by a model. Its job is to stop a list of 40 findings from being read
 * as 40 tasks when seven of them are one edit to one template, and to say why the order is
 * the order.
 *
 * What it deliberately does not carry: any number about traffic or position. The group states
 * what it fixes and how many pages it touches; what that is worth is not something this audit
 * measured.
 */
export const actionGroupKind = z.enum([
  /** One edit to one template fixes every finding in the group. */
  'template',
  /** One page. */
  'page',
  /** A site-wide setting — robots, canonical policy, host variants. */
  'site',
  /** A priority the analyst raised that no finding group answers on its own. */
  'analyst',
]);
export type ActionGroupKind = z.infer<typeof actionGroupKind>;

export const actionGroup = z.object({
  id: z.string().min(1),
  kind: actionGroupKind,
  /** Set on a `template` group: the edit's target. */
  template_id: z.string().nullable().default(null),
  template_label: z.string().nullable().default(null),
  /** i18n code for the group's name. Never prose, never a model's wording. */
  title_code: z.string(),
  /**
   * R13 hardening. The edit this group is: `hreflang_set`, `robots_txt_rules`,
   * `image_dimensions`. It is the grouping key, so two findings share a group only when one
   * change closes both. `unspecified` on a plan written before the key existed — those runs
   * grouped by template and role alone, and re-deriving a family for them would relabel a
   * grouping that was never made on this basis.
   */
  remediation_code: z.string().default('unspecified'),
  /** Who does the work — the same taxonomy findings carry. */
  who: z.enum(['dev', 'content', 'marketing', 'owner']),
  finding_ids: z.array(z.string()).default([]),
  finding_codes: z.array(z.string()).default([]),
  /** Analyst priorities folded into this group, by their `rank`. */
  priority_ranks: z.array(z.number().int().positive()).default([]),
  root_cause_ids: z.array(z.string()).default([]),
  affected_urls: z.array(z.string()).default([]),
  affected_pages: z.number().int().nonnegative(),
  /** Highest severity among the findings in the group. */
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  combined_effort: z.enum(ANALYST_EFFORT),
  horizon: z.enum(['now', 'next', 'later']),
  confidence: z.enum(['high', 'medium', 'low']),
  /** 1-based position in the plan. Deterministic: two runs over one audit agree. */
  order: z.number().int().positive(),
  /**
   * Why it sits there: `blocks_indexing`, `unblocks_group`, `depends_on_group`,
   * `root_cause_first`, `highest_severity`, `widest_template`, `analyst_rank`.
   */
  order_reason_codes: z.array(z.string()).default([]),
  /** Groups that must be done first, by id. */
  depends_on: z.array(z.string()).default([]),
  /**
   * `action_plan@3`. Where the edit lands: listed pages, one template, or the site as a whole
   * (robots.txt, host variants) — a group with none of these is not a task anybody can do.
   */
  scope_kind: z.enum(['pages', 'template', 'site_wide']).default('pages'),
  /** Evidence rows behind the group's findings. A group with none is not admitted. */
  evidence_count: z.number().int().nonnegative().default(0),
  /**
   * `confirmed` — at least one finding is certain enough and uncontested; `provisional` —
   * every finding is low-confidence or its reading is contested. Only confirmed groups may be
   * offered as a first step.
   */
  admission: z.enum(['confirmed', 'provisional']).default('confirmed'),
  executive_eligible: z.boolean().default(false),
});
export type ActionGroup = z.infer<typeof actionGroup>;

export const actionPlan = z.object({
  version: z.string(),
  groups: z.array(actionGroup).default([]),
  /** Findings that landed in no group, so the count on the page adds up. */
  ungrouped_findings: z.number().int().nonnegative().default(0),
});
export type ActionPlan = z.infer<typeof actionPlan>;

export const emptyActionPlan: ActionPlan = {
  version: 'action_plan@3',
  groups: [],
  ungrouped_findings: 0,
};
