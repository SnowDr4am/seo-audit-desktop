import { llmModelDisplayNames } from '@scanner/config';
import {
  reportFactsOf,
  type AnalystEvidenceRef,
  type AuditResult,
  type ReportFacts,
  type StrategicAnalysisData,
} from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { clientPhraseLabel, pathOf } from './searchViewModel.js';

export type AnalystRefView = {
  kind: string;
  kindLabel: string;
  ref: string;
  label: string;
};

export type AnalystRootCauseView = {
  id: string;
  title: string;
  explanation: string;
  confidenceLabel: string;
  claimLabel: string;
  areaLabels: string[];
  evidence: AnalystRefView[];
};

export type AnalystPriorityView = {
  rank: number;
  /**
   * The horizon of the task this priority is about, read off the one action layer the plan of
   * work, the executive list and the developer brief all print. `null` when no task carries it
   * — the analysis then states an opinion the plan has no entry for, and says so rather than
   * inventing a schedule for it (review § 4.1).
   */
  horizonLabel: string | null;
  /** Position of that task in the plan of work, so the reader can find it. */
  planOrder: number | null;
  planTitle: string | null;
  /** «В плане работ — №4», or the sentence saying the plan holds no task for this opinion. */
  positionLabel: string;
  title: string;
  /** `null` when every sentence of the action contradicted a measurement. */
  action: string | null;
  /** Printed in place of `action` when the measurement guard emptied it. */
  actionNote: string | null;
  /** Null when the model gave no reason of its own, so the action is not printed twice. */
  whyNow: string | null;
  /** What the guard removed, in words, so a shortened item is not read as a complete one. */
  redactedNotes: string[];
  effortLabel: string;
  confidenceLabel: string;
  directionLabel: string;
  evidence: AnalystRefView[];
  dependencies: string[];
  clusterLabels: string[];
  paths: string[];
};

/**
 * Printed when the model gave no assessment. Built by code from `facts` and the plan of work
 * only, and labelled as such: it restates measurements, never reads causes into them.
 */
export type MeasuredAssessmentView = {
  label: string;
  note: string;
  sentences: string[];
  stepsHeading: string;
  steps: { order: number; horizonLabel: string; title: string; statusLabel: string | null }[];
};

export type AnalystView = {
  /** True only when a validated analysis exists. Anything else renders as an honest note. */
  available: boolean;
  status: string;
  statusLabel: string;
  /** Why the analysis is missing. A deterministic summary is never dressed as AI. */
  unavailableNote: string | null;
  /** The badge every AI-written line sits under, so measurement stays distinguishable. */
  disclaimer: string;
  deterministicNote: string;
  summary: string | null;
  readinessLabel: string | null;
  constraint: string | null;
  /**
   * Printed in place of the assessment when a completed analysis has none: the block says the
   * assessment was not formed, instead of leaving a hole the reader takes for a broken report.
   */
  assessmentFallback: string | null;
  measuredAssessment: MeasuredAssessmentView | null;
  rootCauses: AnalystRootCauseView[];
  priorities: AnalystPriorityView[];
  prioritiesHeading: string;
  /** Says once, above the list, that the order here is the plan's and not a second one. */
  prioritiesNote: string;
  observations: { text: string; claimLabel: string; evidence: AnalystRefView[] }[];
  uncertainties: string[];
  doNotConclude: string[];
  /**
   * Measured, not written by the model: how much of the demand was actually looked up in the
   * result pages. It sits next to the model's cautions so "we checked part of it" cannot be
   * read as either "we checked everything" or "we have no ranking data" (polish § 3).
   */
  rankingCoverageNote: string | null;
  emptyLabel: string;
  /** Model, cost and what the guard rejected. Appendix material, never executive copy. */
  meta: { label: string; value: string }[];
};

const fill = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

/**
 * The three ranking states the audit distinguishes, collapsed into one sentence: nothing
 * checked, part checked, all checked. The numbers come from the stored SERP windows, never
 * from a constant (polish § 3).
 */
function rankingCoverageNote(facts: ReportFacts, t: Translate): string | null {
  const serp = facts.search.serp;
  const total = serp.eligible_clusters ?? 0;
  if (!facts.search.available || total === 0) return null;
  const checked = serp.checked_clusters;
  const depth = serp.depth ?? 0;
  if (checked === 0) return t('analyst.ranking_coverage_none');
  if (checked === total) return fill(t('analyst.ranking_coverage_full'), { total, depth });
  return fill(t('analyst.ranking_coverage_partial'), { checked, total, depth });
}

/** Every model request of the audit, whether or not the analysis itself completed. */
const requestRows = (facts: ReportFacts, t: Translate): { label: string; value: string }[] => [
  ...(facts.llm.calls + facts.llm.failed === 0
    ? []
    : [{ label: t('analyst.meta.requests'), value: String(facts.llm.calls) }]),
  ...(facts.llm.failed === 0
    ? []
    : [{ label: t('analyst.meta.failed_requests'), value: String(facts.llm.failed) }]),
];

type PlanTask = {
  order: number;
  horizon: string;
  title: string;
  whyText?: string;
  sourceGroupId: string | null;
  status?: string;
  statusLabel?: string | null;
  provisionalLabel?: string | null;
};

const HORIZON_RANK: Record<string, number> = { now: 0, next: 1, later: 2 };
const MEASURED_STEPS = 3;
const UNMEASURED_SECTIONS: ReadonlySet<string> = new Set([
  'not_measured',
  'failed',
  'skipped_budget',
]);

function measuredAssessmentOf(
  facts: ReportFacts,
  plan: readonly PlanTask[],
  t: Translate,
  label: string,
): MeasuredAssessmentView {
  const sentences: string[] = [];
  const health = facts.technical_health;
  if (health.value === null) sentences.push(t('analyst.measured.health_missing'));
  else {
    sentences.push(
      fill(
        t(
          health.confidence === null
            ? 'analyst.measured.health'
            : 'analyst.measured.health_confidence',
        ),
        {
          value: health.value,
          confidence:
            health.confidence === null ? '' : t(`analyst.confidence.${health.confidence}`),
        },
      ),
    );
  }

  const coverage = facts.search.coverage;
  if (facts.search.available) {
    const state = t(`coverage.sufficiency.state.${coverage.state}`);
    sentences.push(
      coverage.value === null
        ? fill(t('analyst.measured.coverage_missing'), { state })
        : fill(t('analyst.measured.coverage'), { value: coverage.value, state }),
    );
  }

  const presence = facts.search.presence;
  sentences.push(
    presence.state === 'not_measured' || presence.depth === null
      ? t('analyst.measured.presence_not_measured')
      : fill(
          t(
            presence.state === 'observed_in_serp'
              ? 'analyst.measured.presence_observed'
              : 'analyst.measured.presence_not_observed',
          ),
          {
            count: presence.queries_with_site ?? 0,
            checked: presence.checked_queries,
            depth: presence.depth,
          },
        ),
  );

  sentences.push(
    fill(t('analyst.measured.findings'), {
      critical: facts.findings.critical,
      high: facts.findings.high,
    }),
  );

  // The serp line above already says whether positions were measured, and the commercial row
  // is shown as partial elsewhere when competitor pages stand in for it.
  const unmeasured = Object.entries(facts.collection)
    .filter(
      ([section, status]) =>
        section !== 'serp' &&
        section !== 'commercial_factors' &&
        UNMEASURED_SECTIONS.has(status.state),
    )
    .map(([section]) => `«${t(`audit_section.${section}`)}»`);
  if (unmeasured.length > 0) {
    sentences.push(fill(t('analyst.measured.not_measured'), { sections: unmeasured.join(', ') }));
  }

  const steps = plan
    .filter((task) => task.status === 'actionable' || task.status === 'needs_review')
    .map((task, index) => ({ task, index }))
    .sort(
      (a, b) =>
        (HORIZON_RANK[a.task.horizon] ?? 3) - (HORIZON_RANK[b.task.horizon] ?? 3) ||
        Number((a.task.provisionalLabel ?? null) !== null) -
          Number((b.task.provisionalLabel ?? null) !== null) ||
        a.index - b.index,
    )
    .slice(0, MEASURED_STEPS)
    .map(({ task }) => ({
      order: task.order,
      horizonLabel: t(`analyst.horizon.${task.horizon}`),
      title: task.title,
      statusLabel: task.statusLabel ?? null,
    }));
  if (steps.length === 0) sentences.push(t('analyst.measured.no_steps'));

  return {
    label,
    note: t('analyst.measured.note'),
    sentences,
    stepsHeading: t('analyst.measured.steps'),
    steps,
  };
}

const unavailable = (
  t: Translate,
  status: string,
  note: string | null,
  coverage: string | null,
  facts: ReportFacts,
  measuredAssessment: MeasuredAssessmentView | null = null,
): AnalystView => ({
  available: false,
  status,
  statusLabel: t(`analyst.status.${status}`),
  unavailableNote: note,
  disclaimer: t('analyst.disclaimer'),
  deterministicNote: t('analyst.deterministic_note'),
  summary: null,
  readinessLabel: null,
  constraint: null,
  assessmentFallback: null,
  measuredAssessment,
  rootCauses: [],
  priorities: [],
  prioritiesHeading: t('analyst.priorities'),
  prioritiesNote: t('analyst.priorities.note'),
  observations: [],
  uncertainties: [],
  doNotConclude: [],
  rankingCoverageNote: coverage,
  emptyLabel: t('analyst.empty'),
  meta: requestRows(facts, t),
});

/**
 * Turns a reference into something a reader can check. The label comes from the audit, not
 * from the model: the analyst was only ever allowed to name an id, and the words next to it
 * are the ones the deterministic report already uses for that object (CP5 § 13).
 */
function resolver(
  result: AuditResult,
  t: Translate,
): (ref: AnalystEvidenceRef) => AnalystRefView | null {
  const findings = new Map(result.findings.map((finding) => [finding.id, finding]));
  const clusters = new Map(
    (result.search_intelligence.data?.clusters ?? []).map((cluster) => [
      cluster.cluster_id,
      cluster,
    ]),
  );
  const opportunities = new Map(
    result.opportunities.map((opportunity) => [opportunity.id, opportunity]),
  );
  const gaps = new Map(
    (result.competitor_intelligence.data?.gaps ?? []).map((gap) => [gap.id, gap]),
  );

  // A reference the report cannot name is dropped from the line rather than printed as its id:
  // `c_ec1eb86c68eb` tells a reader nothing and a raw evidence id even less.
  const named = (label: string | undefined): string | null =>
    label === undefined || label === '' ? null : label;

  return (ref) => {
    const kindLabel = t(`analyst.ref.${ref.kind}`);
    const base = { kind: ref.kind, kindLabel, ref: ref.ref };
    const view = (label: string | null): AnalystRefView | null =>
      label === null ? null : { ...base, label };

    if (ref.kind === 'finding') {
      const code = findings.get(ref.ref)?.code;
      return view(code === undefined ? null : named(t(`finding.${code}.title`, '')));
    }
    if (ref.kind === 'cluster') {
      const label = named(clusters.get(ref.ref)?.label);
      return view(label === null ? null : clientPhraseLabel(label));
    }
    if (ref.kind === 'opportunity') {
      const label = named(opportunities.get(ref.ref)?.cluster_label);
      return view(label === null ? null : clientPhraseLabel(label));
    }
    if (ref.kind === 'gap') {
      const gap = gaps.get(ref.ref);
      return view(gap === undefined ? null : named(t(`gap.factor.${gap.factor}`, '')));
    }
    if (ref.kind === 'url') return view(pathOf(ref.ref));
    if (ref.kind === 'competitor') return view(named(ref.ref));
    return null;
  };
}

/**
 * `why_now` is a different question from `action`, and a model that repeats the action there
 * leaves the item without a reason. The deterministic fallback is the one the plan of work
 * already prints for the same task — severity, how many findings and how many pages — so the
 * line says why the work is where it is instead of saying the action twice (review § 4.2).
 */
const whyNowOf = (
  priority: { why_now: string; action: string; title: string },
  task: { whyText?: string } | undefined,
): string | null => {
  const text = priority.why_now.trim();
  const normalized = (value: string): string => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const repeats =
    text === '' ||
    normalized(text) === normalized(priority.action) ||
    normalized(text) === normalized(priority.title);
  if (!repeats) return text;
  const measured = task?.whyText ?? null;
  return measured === null || measured.trim() === '' ? null : measured;
};

const resolvedRefs = (
  refs: AnalystEvidenceRef[],
  resolve: (ref: AnalystEvidenceRef) => AnalystRefView | null,
): AnalystRefView[] => refs.map(resolve).filter((entry): entry is AnalystRefView => entry !== null);

const bytesLabel = (bytes: number): string => `${Math.round(bytes / 1024)} КБ`;

function metaRows(
  data: StrategicAnalysisData,
  t: Translate,
  facts: ReportFacts,
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const modelName = data.model_id === null ? undefined : llmModelDisplayNames[data.model_id];
  if (modelName !== undefined) rows.push({ label: t('analyst.meta.model'), value: modelName });
  rows.push(...requestRows(facts, t));
  rows.push({
    label: t('analyst.meta.cache'),
    value: data.from_cache ? t('analyst.meta.yes') : t('analyst.meta.no'),
  });
  // Labelled as an estimate wherever the provider did not report a charge (CP3 § 31).
  if (data.usage.cost_basis !== 'none' || facts.llm.cost_usd > 0) {
    rows.push({ label: t('analyst.meta.cost'), value: `$${facts.llm.cost_usd.toFixed(4)}` });
  }
  rows.push({ label: t('analyst.meta.input_size'), value: bytesLabel(data.input_bytes) });
  const repair = data.validation.repair;
  if (repair !== null && repair.needed) {
    rows.push({
      label: t('analyst.meta.repair'),
      value: t(`analyst.meta.repair.${repair.outcome}`, ''),
    });
  }
  if (data.validation.dropped.length > 0) {
    rows.push({
      label: t('analyst.meta.dropped'),
      value: String(data.validation.dropped.length),
    });
  }
  return rows;
}

/**
 * The CP5 view. The analysis is the model's own text, kept behind an explicit label so a
 * reader can always tell an interpretation from a measurement. A missing assessment is stated
 * as missing, and next to that statement sits `measuredAssessment`: measured numbers and the
 * plan's first tasks under their own label, never under the AI badge (CP5 § 13, § 15).
 */
export function buildAnalystView(
  result: AuditResult,
  t: Translate,
  facts: ReportFacts = reportFactsOf(result),
  /**
   * The one action layer every client section prints. The analysis block reads its horizon and
   * its order off it rather than deciding either itself.
   */
  plan: readonly PlanTask[] = [],
): AnalystView {
  const taskOfGroup = new Map(
    plan
      .filter(
        (task): task is (typeof plan)[number] & { sourceGroupId: string } =>
          task.sourceGroupId !== null,
      )
      .map((task) => [task.sourceGroupId, task] as const),
  );
  const section = result.strategic_analysis;
  const data = section.data;
  const coverage = rankingCoverageNote(facts, t);

  if (data === null) return unavailable(t, 'not_analyzed', null, coverage, facts);
  if (data.analysis_status !== 'completed') {
    // "Не удалось" leaves the reader nothing to do. A missing key, a model the account cannot
    // reach and a throttled provider are three different repairs, and the stage already knows
    // which one it hit — so the note says it (CP5 § 12).
    const key =
      data.analysis_status === 'failed' || data.analysis_status === 'skipped_budget'
        ? 'analyst.failed_note'
        : 'analyst.unavailable_note';
    const reason = data.reason_code === null ? '' : t(`analyst.reason.${data.reason_code}`, '');
    const note = reason === '' ? t(key) : t(`${key}_because`, t(key)).replace('{reason}', reason);
    const label =
      reason === ''
        ? t('analyst.measured.label')
        : fill(t('analyst.measured.label_because'), { reason });
    return unavailable(
      t,
      data.analysis_status,
      note,
      coverage,
      facts,
      measuredAssessmentOf(facts, plan, t, label),
    );
  }

  const resolve = resolver(result, t);
  const clusterLabels = new Map(
    (result.search_intelligence.data?.clusters ?? []).map((cluster) => [
      cluster.cluster_id,
      clientPhraseLabel(cluster.label),
    ]),
  );

  return {
    available: true,
    status: data.analysis_status,
    statusLabel: t(`analyst.status.${data.analysis_status}`),
    unavailableNote: null,
    disclaimer: t('analyst.disclaimer'),
    deterministicNote: t('analyst.deterministic_note'),
    summary: data.executive_assessment?.short_summary ?? null,
    readinessLabel:
      data.executive_assessment === null
        ? null
        : t(`analyst.readiness.${data.executive_assessment.readiness}`),
    constraint: data.executive_assessment?.main_constraint ?? null,
    assessmentFallback:
      data.executive_assessment === null ? t('analyst.assessment_unavailable') : null,
    measuredAssessment:
      data.executive_assessment === null
        ? measuredAssessmentOf(facts, plan, t, t('analyst.measured.label_no_assessment'))
        : null,
    rootCauses: data.root_causes.map((cause) => ({
      id: cause.id,
      title: cause.title,
      explanation: cause.explanation,
      confidenceLabel: t(`analyst.confidence.${cause.confidence}`),
      claimLabel: t(`analyst.claim.${cause.inference_type}`),
      areaLabels: cause.affected_areas.map((area) => t(`analyst.area.${area}`)),
      evidence: resolvedRefs(cause.evidence_refs, resolve),
    })),
    priorities: data.priorities
      .map((priority) => {
        const task = priority.group_id === null ? undefined : taskOfGroup.get(priority.group_id);
        const action = priority.action.trim() === '' ? null : priority.action;
        return {
          rank: priority.rank,
          horizonLabel: task === undefined ? null : t(`analyst.horizon.${task.horizon}`),
          planOrder: task?.order ?? null,
          planTitle: task?.title ?? null,
          positionLabel:
            task === undefined
              ? t('analyst.no_plan_position')
              : fill(t('analyst.plan_position'), { order: task.order }),
          title: priority.title,
          action,
          actionNote:
            action !== null
              ? null
              : priority.action_fallback_code === null
                ? t('analyst.action_withheld')
                : t(priority.action_fallback_code, t('analyst.action_withheld')),
          whyNow: whyNowOf(priority, task),
          redactedNotes: priority.contradicted_claim_codes.map((code) =>
            t(`analyst.redacted.${code}`, t('analyst.redacted.generic')),
          ),
          effortLabel: t(`analyst.effort.${priority.effort}`),
          confidenceLabel: t(`analyst.confidence.${priority.confidence}`),
          directionLabel: t(`analyst.direction.${priority.expected_direction}`),
          evidence: resolvedRefs(priority.evidence_refs, resolve),
          dependencies: priority.dependencies,
          clusterLabels: priority.affected_clusters
            .map((id) => clusterLabels.get(id))
            .filter((label): label is string => label !== undefined),
          paths: priority.affected_urls.map(pathOf),
        };
      })
      /**
       * Ordered by the plan of work, not by the model's own ranks. The block is the analyst's
       * reading of the plan; printing it in a different order made it a second, competing list
       * of first steps — which is what the executive summary and the plan used to disagree
       * about (review § 4.1). A priority with no task in the plan sorts last, in its own order.
       */
      .sort(
        (a, b) =>
          (a.planOrder ?? Number.MAX_SAFE_INTEGER) - (b.planOrder ?? Number.MAX_SAFE_INTEGER) ||
          a.rank - b.rank,
      ),
    prioritiesHeading: t('analyst.priorities'),
    prioritiesNote: t('analyst.priorities.note'),
    observations: data.secondary_observations.map((observation) => ({
      text: observation.text,
      claimLabel: t(`analyst.claim.${observation.inference_type}`),
      evidence: resolvedRefs(observation.evidence_refs, resolve),
    })),
    uncertainties: data.uncertainties.map((item) => item.text),
    doNotConclude: data.do_not_conclude,
    rankingCoverageNote: coverage,
    emptyLabel: t('analyst.empty'),
    meta: metaRows(data, t, facts),
  };
}
