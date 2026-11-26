import type { AuditResult } from './auditResult.js';
import {
  diffInvariantViolations,
  performanceChangeViolationsOf,
  type AuditDiff,
} from './diff/index.js';
import { pageRetargetingViolationsOf } from './pageRetargeting.js';
import { labRunValidityOf } from './performanceValidity.js';
import { opportunityInvariantViolations } from './opportunityInvariants.js';
import { contentPolicy } from '@scanner/config';
import { reportFactsOf } from './reportFacts.js';
import {
  analystRepairGracefulViolationsOf,
  analystValidationLossViolationsOf,
  collectionStatusViolationsOf,
  intentActionConfidenceViolationsOf,
  llmAccountingViolationsOf,
  trustDetectorViolationsOf,
} from './reportConsistency.js';
import {
  analystActionLossViolationsOf,
  clientActionsOf,
  consolidationViolationsOf,
  developerCoverageViolationsOf,
  developerTaskEvidenceViolationsOf,
  metadataStateViolationsOf,
  overlapActionViolationsOf,
} from './clientActions.js';
import {
  brandContextOf,
  contentGapInvaliditiesOf,
  cwvScopeOverclaimsOf,
  cwvSpreadOf,
  eligibilityInconsistenciesOf,
  intentActionContradictionsOf,
  isAnswerableQuestion,
  landingMappingInconsistenciesOf,
  newLandingContradictions,
  subjectWordsOf,
  subtopicLabelRejections,
  unsafeClientSemanticsOf,
  unsafeWordingReasons,
  wordsOf,
} from './semanticGuards.js';
import { measurementContradictionsOf } from './measurementClaims.js';
import {
  landingMappingSourceViolationsOf,
  semanticActionSafetyViolationsOf,
} from './semanticSafety.js';
import { falseAbsenceViolationsOf } from './ownSiteSignals.js';
import {
  REPORT_QUALITY_VERSION,
  type QualityCheck,
  type ReportQuality,
} from './reportQualitySchema.js';

type Check = Omit<QualityCheck, 'passed' | 'detail'> & { violations: string[] };

/**
 * `audit_delta_comparable`. A re-audit may only state an improvement or a regression on numbers
 * two runs can honestly carry. Everything else — a moved denominator, a regrouped set of
 * clusters, a single cold lab load against another single cold load — is a difference in the
 * measurement, and the comparison says so instead of drawing an arrow.
 */
function deltaComparabilityViolationsOf(diff: AuditDiff): string[] {
  return [
    ...diff.metrics
      .filter((metric) => metric.comparability === 'comparable')
      .filter((metric) => metric.note_codes.length > 0)
      .map((metric) => `metric_comparable_with_notes:${metric.code}`),
    ...diff.performance
      .filter((entry) => entry.comparability === 'comparable' && entry.note_codes.length > 0)
      .map((entry) => `performance_comparable_with_notes:${entry.metric}:${entry.scope}`),
  ];
}

const HIGH_LEVELS = new Set(['high', 'very_high']);

/**
 * The last look before a report is published. Each check is a relation that must hold for the
 * page to describe one audit; a failed critical check marks the report `inconsistent`, which the
 * renderer states on the cover instead of printing a report that contradicts itself.
 */
export function runReportQualityGates(
  result: AuditResult,
  options: {
    diff?: AuditDiff | null;
    /**
     * Checks only the rendered client model can answer — leaked keys, empty headings, labels
     * that disagree between sections. The renderer computes them; the gate records them.
     */
    clientChecks?: { code: string; violations: string[] }[];
  } = {},
): ReportQuality {
  const facts = reportFactsOf(result);
  const search = result.search_intelligence.data;
  const checks: Check[] = [];
  // One code, one row. A gate both halves of the product can answer — the stored audit and the
  // rendered document — is still one gate, and the report prints it once with both findings.
  const add = (code: string, severity: Check['severity'], violations: string[]): void => {
    const existing = checks.find((check) => check.code === code);
    if (existing === undefined) checks.push({ code, severity, violations });
    else existing.violations = [...existing.violations, ...violations];
  };

  const serpNotMeasured = facts.search.serp.state === 'not_measured';

  add(
    'serp_not_measured_has_no_positions',
    'critical',
    search !== null &&
      serpNotMeasured &&
      (search.summary.queries_in_top_10 !== null || search.summary.queries_not_found !== null)
      ? ['top_n_counts_present_without_serp']
      : [],
  );

  const coverage = search?.coverage_score ?? null;
  add('coverage_number_requires_sufficiency', 'critical', [
    ...(coverage !== null &&
    coverage.value !== null &&
    coverage.sufficiency?.state === 'insufficient_evidence'
      ? ['coverage_value_with_insufficient_evidence']
      : []),
    ...(result.scores.axes.search_coverage !== undefined &&
    (coverage === null || coverage.value === null)
      ? ['coverage_axis_without_value']
      : []),
  ]);

  add(
    'confirmed_without_landing_within_confirmed',
    'critical',
    (facts.search.confirmed_without_landing ?? 0) > (facts.search.confirmed ?? 0)
      ? [`${facts.search.confirmed_without_landing} > ${facts.search.confirmed}`]
      : [],
  );

  const render = result.technical.data?.render ?? null;
  add('render_counts_within_selection', 'critical', [
    ...(render !== null && render.rendered + render.failed > render.selected
      ? ['rendered_more_than_selected']
      : []),
    ...(render !== null && render.selected > render.budget && render.budget > 0
      ? ['selected_more_than_budget']
      : []),
    ...(result.crawl_summary.pages_rendered > result.crawl_summary.pages_requested
      ? ['rendered_more_than_crawled']
      : []),
  ]);

  add('serp_checked_within_eligible', 'critical', [
    ...(search !== null && facts.search.serp.checked_clusters > search.clusters.length
      ? ['checked_clusters_exceed_clusters']
      : []),
    ...(search !== null &&
    search.serp_run.reason !== 'not_recorded' &&
    search.serp_run.with_results > search.serp_run.planned
      ? ['serp_results_exceed_planned']
      : []),
  ]);

  if (options.diff !== undefined && options.diff !== null) {
    add('diff_sets_disjoint', 'critical', diffInvariantViolations(options.diff));
  }

  add(
    'action_groups_have_findings',
    'critical',
    result.action_plan.groups
      .filter((group) => group.finding_ids.length === 0 && group.kind !== 'analyst')
      .map((group) => group.id),
  );
  add(
    'no_analyst_only_action_groups',
    'major',
    result.action_plan.groups.filter((group) => group.kind === 'analyst').map((group) => group.id),
  );

  add(
    'opportunity_target_consistent',
    'critical',
    result.opportunities.flatMap((opportunity) =>
      opportunityInvariantViolations(opportunity).map((code) => `${opportunity.id}:${code}`),
    ),
  );

  add(
    'no_high_confidence_serp_conclusion_without_serp',
    'critical',
    serpNotMeasured
      ? result.opportunities
          .filter((opportunity) => HIGH_LEVELS.has(opportunity.level))
          .map((opportunity) => opportunity.id)
      : [],
  );

  add(
    'page_plan_states_possible',
    'critical',
    (result.content.data?.pages ?? []).flatMap((page) =>
      [page.plan?.title ?? null, page.plan?.h1 ?? null].flatMap((entry, index) => {
        if (entry === null) return [];
        const replaceWithoutValue = entry.action === 'replace' && entry.value === null;
        const valueWithoutReplace = entry.action !== 'replace' && entry.value !== null;
        return replaceWithoutValue || valueWithoutReplace
          ? [`${page.url}:${index === 0 ? 'title' : 'h1'}:${entry.action}`]
          : [];
      }),
    ),
  );

  add('overlap_totals_consistent', 'critical', [
    ...(search !== null && search.summary.landing_overlap_risks !== facts.search.overlap_risks
      ? [`summary ${search.summary.landing_overlap_risks} ≠ clusters ${facts.search.overlap_risks}`]
      : []),
    ...(search !== null &&
    search.summary.observed_cannibalization !== facts.search.observed_cannibalization
      ? ['observed_cannibalization_mismatch']
      : []),
  ]);

  // ── P0: semantic garbage that reached the client layer ─────────────────────
  // Critical, so a report carrying any of it is PARTIAL rather than OK.

  const keywordByNormalized = new Map(
    (search?.keywords ?? []).flatMap((keyword) => [
      [keyword.normalized, keyword] as const,
      [keyword.query, keyword] as const,
    ]),
  );
  const usedClusterIds = new Set([
    ...result.opportunities.map((opportunity) => opportunity.cluster_id),
    ...(result.competitor_intelligence.data?.gaps ?? []).flatMap((gap) => gap.cluster_ids),
  ]);
  const plannedLabels = new Set(
    (result.content.data?.pages ?? []).flatMap((page) => [
      ...(page.plan?.title?.clusters ?? []),
      ...(page.plan?.h1?.clusters ?? []),
    ]),
  );
  add(
    'no_generic_head_in_client_clusters',
    'critical',
    (search?.clusters ?? [])
      .filter(
        (cluster) =>
          cluster.relevance.recommendation_eligible ||
          usedClusterIds.has(cluster.cluster_id) ||
          plannedLabels.has(cluster.label),
      )
      .filter((cluster) => {
        const head = cluster.primary_keyword;
        if (subjectWordsOf(head).length === 0) return true;
        const single = wordsOf(head).filter((token) => !/^\d+$/.test(token)).length <= 1;
        return single && keywordByNormalized.get(head)?.relevance_source !== 'ai';
      })
      .map((cluster) => `${cluster.cluster_id}:${cluster.primary_keyword}`),
  );

  const brands = brandContextOf(result);
  add(
    'no_url_or_foreign_brand_in_wording',
    'critical',
    (result.content.data?.pages ?? []).flatMap((page) =>
      (['title', 'h1'] as const).flatMap((field) => {
        const entry = page.plan?.[field] ?? null;
        if (entry === null || entry.value === null) return [];
        const reasons = unsafeWordingReasons(entry.value, brands);
        return reasons.length === 0 ? [] : [`${page.url}:${field}:${reasons.join('+')}`];
      }),
    ),
  );

  add(
    'subtopics_confirmed_and_valid',
    'critical',
    (result.content.data?.pages ?? []).flatMap((page) => [
      ...(page.plan?.blocks_to_add ?? []).flatMap((block) => {
        const reasons = subtopicLabelRejections(block.topic);
        if (block.present_on < contentPolicy.minSubtopicDomains) reasons.push('too_few_domains');
        return reasons.length === 0 ? [] : [`${block.topic}:${reasons.join('+')}`];
      }),
      ...(page.plan?.questions_to_answer ?? [])
        .filter((question) => !isAnswerableQuestion(question.text))
        .map((question) => `${question.text}:not_a_question`),
    ]),
  );

  add(
    'no_contradictory_create_landing',
    'critical',
    newLandingContradictions({
      clusters: search?.clusters ?? [],
      relations: search?.intent_relations ?? [],
      gaps: result.competitor_intelligence.data?.gaps ?? [],
      opportunities: result.opportunities,
    }).map((entry) => `${entry.kind}:${entry.id}:${entry.reasons.join('+')}`),
  );

  const runs = result.performance.data?.lab.runs ?? [];
  const CWV_FINDINGS = { lcp: 'PERFORMANCE.LCP.SLOW', cls: 'PERFORMANCE.CLS.HIGH' } as const;
  /**
   * Checked against the plan the reader actually gets. The gate used to read
   * `action_plan.groups`, a layer no client section prints, whose horizon came from the rank
   * the model happened to give the item — so it failed a report whose printed plan had the task
   * in «Сейчас» all along, and printed a raw gate code on the cover to say so (review § 2).
   */
  const clientActions = clientActionsOf(result).actions;
  const hasFieldReading = (finding: (typeof result.findings)[number]): boolean =>
    finding.facts.some((fact) => fact.measured_by === 'provider');
  add(
    'systemic_cwv_not_understated',
    'critical',
    (['lcp', 'cls'] as const).flatMap((code) => {
      const spread = cwvSpreadOf(runs, code);
      if (!spread.systemic) return [];
      const finding = result.findings.find((entry) => entry.code === CWV_FINDINGS[code]);
      if (finding === undefined) return [`${code}:systemic_without_finding`];
      // Real users disagreeing with the lab is a different, honest reading — not understatement.
      if (finding.inferences.some((entry) => entry.code === 'performance.field_and_lab_disagree')) {
        return [];
      }
      const problems: string[] = [];
      if (finding.confidence === 'low') problems.push('confidence_low');
      if (!finding.systemic) problems.push('scope_isolated');
      if (finding.severity !== 'high' && finding.severity !== 'critical') {
        problems.push('priority_below_high');
      }
      const task = clientActions.find(
        (action) => action.status !== 'withheld' && action.source_finding_ids.includes(finding.id),
      );
      // A lab reading alone keeps speed in «Позже»; real users suffering it may not wait longer
      // than «Далее».
      if (task === undefined) problems.push('not_in_plan');
      else if (hasFieldReading(finding) && task.horizon === 'later')
        problems.push('field_poor_in_later');
      return problems.map((problem) => `${code}:${problem}`);
    }),
  );

  // ── P0.1: evidence the report acts on must be of the right kind ─────────────

  const unsafe = unsafeClientSemanticsOf(result);
  add('foreign_brand_in_client_semantics', 'critical', unsafe.brandViolations);
  add('excluded_vertical_in_client_semantics', 'critical', unsafe.verticalViolations);
  add('intent_action_consistency', 'critical', intentActionContradictionsOf(result));
  add(
    'content_gap_evidence_valid',
    'critical',
    contentGapInvaliditiesOf(result).map((entry) => `${entry.gap.id}:${entry.problems.join('+')}`),
  );
  add('landing_mapping_consistency', 'critical', landingMappingInconsistenciesOf(result));
  add(
    'cwv_scope_supported',
    'critical',
    cwvScopeOverclaimsOf(result).map((entry) => `${entry.code}:site_scope_on_one_template`),
  );
  add('eligibility_consistency', 'major', eligibilityInconsistenciesOf(result));

  // ── P1: the client document says one thing per fact ────────────────────────
  add('llm_call_count_consistent', 'critical', llmAccountingViolationsOf(result));
  add('analyst_validation_loss_handled', 'critical', analystValidationLossViolationsOf(result));
  add('collection_status_consistent', 'critical', collectionStatusViolationsOf(result));
  add('intent_action_confidence_supported', 'critical', intentActionConfidenceViolationsOf(result));
  // ── P1.1: release hardening ────────────────────────────────────────────────
  add('performance_change_supported', 'critical', [
    // A load that is not a measurement of the page must not stand as one in this audit…
    ...runs
      .filter((run) => run.status === 'measured' && labRunValidityOf(run, runs).state === 'invalid')
      .map((run) => `invalid_sample_counted:${run.url}`),
    // …nor as a change against the previous one.
    ...(options.diff === undefined || options.diff === null
      ? []
      : performanceChangeViolationsOf(options.diff)),
  ]);
  add('analyst_repair_failure_graceful', 'critical', analystRepairGracefulViolationsOf(result));
  add('page_retargeting_supported', 'critical', pageRetargetingViolationsOf(result));

  // ── Final client pass: one action layer, and nothing printed it cannot support ──
  /**
   * Nothing the model wrote may still tell a reader to add something the audit found present,
   * or call a difference from the Top measured when the gap layer measured none (review § 4.2,
   * § 4.3, § 4.4).
   */
  add('llm_text_matches_measurements', 'critical', measurementContradictionsOf(result));
  add('trust_detectors_agree', 'critical', trustDetectorViolationsOf(result));
  add('false_absence_contradictions', 'critical', falseAbsenceViolationsOf(result));
  add('developer_task_evidence_supported', 'critical', developerTaskEvidenceViolationsOf(result));
  add('metadata_action_single_state', 'critical', metadataStateViolationsOf(result));
  add('consolidation_action_complete', 'critical', consolidationViolationsOf(result));
  add(
    'developer_brief_covers_critical_findings',
    'critical',
    developerCoverageViolationsOf(result),
  );
  add('high_overlap_has_next_action', 'critical', overlapActionViolationsOf(result));
  add('semantic_action_safety', 'critical', semanticActionSafetyViolationsOf(result));
  add('landing_mapping_single_source', 'critical', landingMappingSourceViolationsOf(result));
  // The other half of this gate — that the failure is actually stated on the page — is a
  // question about the rendered document, and the renderer answers it under the same code.
  add('analyst_completeness_disclosed', 'critical', analystActionLossViolationsOf(result));
  add(
    'audit_delta_comparable',
    'critical',
    options.diff === undefined || options.diff === null
      ? []
      : deltaComparabilityViolationsOf(options.diff),
  );

  for (const check of options.clientChecks ?? []) add(check.code, 'critical', check.violations);

  const failed = (severity: Check['severity']): boolean =>
    checks.some((check) => check.severity === severity && check.violations.length > 0);

  return {
    version: REPORT_QUALITY_VERSION,
    status: failed('critical') ? 'inconsistent' : failed('major') ? 'degraded' : 'ok',
    checks: checks.map((check) => ({
      code: check.code,
      severity: check.severity,
      passed: check.violations.length === 0,
      detail: check.violations.length === 0 ? null : check.violations.slice(0, 5).join('; '),
    })),
  };
}
