import { llmModelDisplayNames, mainReportPolicy } from '@scanner/config';
import { internalIdentifiersIn, type AuditResult } from '@scanner/report-schema';
import { isActionablePlan } from './devBriefViewModel.js';
import { renderReportHtml } from './html.js';
import { buildReportViewModel, type ReportViewModel, type ViewRow } from './viewModel.js';

export type ClientCheck = { code: string; violations: string[] };

const MAX_VIOLATIONS = 5;

const decodeEntities = (value: string): string =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

/** The words a reader of the PDF actually sees: no markup, no stylesheet, no inlined images. */
export function clientTextOf(html: string): string {
  return decodeEntities(
    html
      .replace(/<head>[\s\S]*?<\/head>/i, ' ')
      .replace(/<style>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[\s ]+/g, ' ')
    .trim();
}

/** Identifier shapes (shared with the analyst guard) plus the routing ids of known models. */
export function internalKeyLeaksOf(text: string, allowed: string[] = []): string[] {
  const found = internalIdentifiersIn(text, allowed);
  for (const modelId of Object.keys(llmModelDisplayNames)) {
    if (text.includes(modelId)) found.push(`model_id:${modelId}`);
  }
  return [...new Set(found)];
}

/**
 * A heading whose section printed nothing under it. Tables, lists, paragraphs and nested
 * blocks all count as content; the next heading, or the end of the section, does not.
 */
export function emptyHeadingsOf(html: string): string[] {
  const out: string[] = [];
  const heading = /<(h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/g;
  for (let match = heading.exec(html); match !== null; match = heading.exec(html)) {
    const rest = html.slice(match.index + match[0].length).trimStart();
    // A section heading followed by its first subheading has content; a heading followed by one
    // of its own level or higher, or by the end of its block, does not.
    const sameOrHigher = match[1] === 'h2' ? /^<h2\b/ : /^<h[23]\b/;
    if (/^(<\/section>|<\/div>|<\/article>|$)/.test(rest) || sameOrHigher.test(rest)) {
      out.push(clientTextOf(match[2] ?? ''));
    }
  }
  return out;
}

const formatNumber = (value: number): string => new Intl.NumberFormat('ru-RU').format(value);

/** One aggregate, several sections: every place that prints it must print the same value. */
export function aggregateMismatchesOf(vm: ReportViewModel): string[] {
  const out: string[] = [];
  const serp = vm.facts.search.serp;
  const search = vm.search;

  if (search.available && serp.eligible_clusters !== null) {
    const ratio = `${formatNumber(serp.checked_clusters)} / ${formatNumber(serp.eligible_clusters)}`;
    const inWords = `${formatNumber(serp.checked_clusters)} из ${formatNumber(serp.eligible_clusters)}`;
    const metric = search.metrics.find((entry) => entry.key === 'serp_coverage');
    if (search.serpSelectionMeasured && metric !== undefined && metric.value !== ratio) {
      out.push(`serp_checked_clusters:metric ${metric.value}≠${ratio}`);
    }
    if (serp.state !== 'not_measured' && !search.serp.line.includes(inWords)) {
      out.push(`serp_checked_clusters:serp_line≠${inWords}`);
    }
    const note = vm.analyst.rankingCoverageNote;
    if (
      note !== null &&
      serp.checked_clusters > 0 &&
      serp.checked_clusters < serp.eligible_clusters &&
      !note.includes(inWords)
    ) {
      out.push(`serp_checked_clusters:analyst_note≠${inWords}`);
    }
    const clusters = search.metrics.find((entry) => entry.key === 'clusters');
    if (
      clusters !== undefined &&
      vm.facts.search.confirmed !== null &&
      clusters.value !== formatNumber(vm.facts.search.confirmed)
    ) {
      out.push(`confirmed_clusters:metric ${clusters.value}≠${vm.facts.search.confirmed}`);
    }
    const overlap = vm.facts.search.overlap_risks_confirmed ?? 0;
    if (search.overlap.riskTotal !== overlap) {
      out.push(`overlap_risks:search ${search.overlap.riskTotal}≠${overlap}`);
    }
  }

  const findings = vm.findingGroups.flatMap((group) => group.items);
  const rowAgainstFinding = (rows: ViewRow[], key: string, code: string): void => {
    const row = rows.find((entry) => entry.key === key);
    const finding = findings.find((entry) => entry.code === code);
    if (row === undefined || finding === undefined) return;
    if (row.value !== formatNumber(finding.affectedCount)) {
      out.push(`${key}:appendix ${row.value}≠finding ${finding.affectedCount}`);
    }
  };
  rowAgainstFinding(vm.hreflang, 'hreflang_missing_reciprocal', 'TECH.HREFLANG.MISSING_RECIPROCAL');
  rowAgainstFinding(vm.sitemaps, 'sitemap_missing_pages', 'TECH.SITEMAP.PAGE_NOT_LISTED');

  if (
    vm.header.status === 'COMPLETED' &&
    vm.statusNote === null &&
    vm.coverage.rows.some((row) => row.statusLabel === 'Проверено частично')
  ) {
    out.push('audit_status:completed_without_partial_note');
  }

  const calls = vm.appendix.find((row) => row.label === 'Запросов к модели');
  if (calls !== undefined && calls.value !== String(vm.facts.llm.calls)) {
    out.push(`llm_calls:appendix ${calls.value}≠${vm.facts.llm.calls}`);
  }
  return out;
}

/** "Топ-N" anywhere the search picture is described must be the depth that was checked. */
export function depthLabelMismatchesOf(vm: ReportViewModel): string[] {
  const depth = vm.facts.search.serp.depth;
  if (depth === null || !vm.search.available) return [];
  const texts = [
    ...vm.search.metrics.flatMap((metric) => [metric.label, metric.hint ?? '']),
    vm.search.serp.line,
    ...vm.search.clusters.map((cluster) => cluster.positionLabel),
    ...vm.search.opportunities.map((opportunity) => opportunity.positionLabel),
    ...vm.executive.headline.flatMap((metric) => [metric.label, metric.hint ?? '']),
    ...vm.executive.findings,
    vm.analyst.rankingCoverageNote ?? '',
    ...(vm.analyst.measuredAssessment?.sentences ?? []),
  ];
  const out = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/Топ-(\d+)/g)) {
      if (Number(match[1]) !== depth) out.add(`Топ-${match[1]}≠Топ-${depth}`);
    }
  }
  return [...out];
}

export function landingStateContradictionsOf(vm: ReportViewModel): string[] {
  const out: string[] = [];
  for (const pair of vm.search.intent.pairs) {
    if (pair.landingState === 'none' && pair.landingPaths.length > 0) {
      out.push(`${pair.key}:none_with_url`);
    }
    if (pair.landingState !== 'none' && pair.landingPaths.length === 0) {
      out.push(`${pair.key}:${pair.landingState}_without_url`);
    }
  }
  for (const cluster of vm.search.clusters) {
    if (cluster.landingStatus === 'none' && cluster.landingPath !== null) {
      out.push(`${cluster.id}:none_with_url`);
    }
  }
  return out;
}

export function developerTaskProblemsOf(vm: ReportViewModel): string[] {
  const out: string[] = [];
  for (const task of [...vm.devBrief.tasks, ...vm.devBrief.planTasks]) {
    if (task.action === '') out.push(`${task.id}:no_action_text`);
    if (task.where.length === 0) out.push(`${task.id}:no_location`);
    if (/:\s*0(\D|$)/.test(task.problem)) out.push(`${task.id}:zero_problem`);
  }
  for (const task of vm.devBrief.planTasks) {
    if (task.plan === null || !isActionablePlan(task.plan)) out.push(`${task.id}:no_action`);
  }
  return out;
}

/**
 * `developer_brief_covers_critical_findings` on the rendered model: every developer-owned task
 * the plan of work prints as something to do is also in the brief, and the promise that the
 * brief can be forwarded on its own is made only when that holds.
 */
function developerBriefCoverageOf(vm: ReportViewModel): string[] {
  const printed = new Set(vm.devBrief.tasks.map((task) => task.id));
  const missing = vm.clientActions.actions
    .filter((action) => action.owner === 'developer' && action.status === 'actionable')
    .filter((action) => !printed.has(action.id))
    .map((action) => `${action.id}:not_in_brief`);
  const promised = vm.devBrief.selfContained;
  return [
    ...missing,
    ...(promised && missing.length > 0 ? ['self_contained_claimed_with_gaps'] : []),
  ];
}

/**
 * `client_action_consistency`: one normalized task, one state everywhere. A task the layer
 * withheld is printed nowhere; a task it marked `needs_review` is never laid out as a step to
 * carry out, in the plan, in «С чего начать» or in the brief.
 */
function clientActionConsistencyOf(vm: ReportViewModel): string[] {
  const out: string[] = [];
  const byId = new Map(vm.clientActions.actions.map((action) => [action.id, action] as const));
  const seen = new Set<string>();
  for (const group of [
    ...vm.actionPlan.horizons.flatMap((horizon) => horizon.groups),
    ...vm.actionPlan.decisions,
  ]) {
    if (seen.has(group.id)) out.push(`${group.id}:printed_twice`);
    seen.add(group.id);
    if (group.status === 'withheld') out.push(`${group.id}:withheld_printed`);
    if (group.status !== 'actionable' && group.statusLabel === null) {
      out.push(`${group.id}:${group.status}_without_label`);
    }
  }
  for (const task of vm.devBrief.tasks) {
    const action = byId.get(task.id);
    if (action === undefined) out.push(`${task.id}:brief_task_outside_layer`);
    else if (action.status !== 'actionable') out.push(`${task.id}:brief_task_${action.status}`);
  }
  for (const step of vm.executive.actions) {
    if (!vm.actionPlan.executiveGroups.some((group) => group.title === step.title)) {
      out.push(`executive:${step.title}:outside_plan`);
    }
  }
  return out;
}

/**
 * `search_collection_label_consistent`: full and partial are different words, and every section
 * that mentions the result pages uses the same one. «Выдача — Проверено» beside «проверено 27
 * из 58» was the report telling a reader two things about one measurement.
 */
function searchCollectionLabelsOf(vm: ReportViewModel): string[] {
  const serp = vm.facts.search.serp;
  const state = vm.facts.collection.serp.state;
  const eligible = serp.eligible_clusters;
  if (eligible === null || eligible === 0) return [];
  const partial = serp.checked_clusters < eligible && serp.checked_clusters > 0;
  const out: string[] = [];
  if (partial && state === 'completed')
    out.push(`serp:completed_with_${serp.checked_clusters}_of_${eligible}`);
  const row = vm.coverage.rows.find((entry) => entry.key === 'serp');
  if (row !== undefined) {
    const expected = state === 'completed' ? 'ok' : state;
    if (row.status !== expected) out.push(`serp_row:${row.status}≠${expected}`);
    if (partial && row.reasonLabel === null) out.push('serp_row:partial_without_ratio');
  }
  return out;
}

/**
 * `analyst_completeness_disclosed` on the page. The client PDF carries the analyst's synthesis when
 * one completed, but the page must never call the result complete over a run that lost part of its
 * analysis — a claim of full results next to a partial synthesis is the failure this guards.
 */
export function analystDisclosureOf(vm: ReportViewModel, html: string): string[] {
  const text = clientTextOf(html);
  const out: string[] = [];
  if (vm.synthesisNote === null) return out;
  for (const claim of ['сохранены и полны', 'результаты полны']) {
    if (text.includes(claim)) out.push(`completeness_claimed:${claim}`);
  }
  return out;
}

/**
 * `client_score_explained`: a composite score whose penalty is almost all lab speed says so
 * next to itself. Without that sentence «Техническое состояние 64» reads as a verdict on
 * technical SEO that the audit found clean.
 */
function scoreExplanationOf(vm: ReportViewModel): string[] {
  const penalty = vm.facts.technical_health.penalty;
  const share = penalty.performance_share;
  if (vm.score === null || share === null) return [];
  return share >= 0.6 && vm.score.composition === null
    ? ['composite_score_without_composition']
    : [];
}

/**
 * `template_label_consistent`: one template, one name, everywhere. The plan of work printed
 * «шаблон /en/* #2» for the group the findings table and the appendix both called «общий
 * шаблон 3», and the two names described the same eleven URLs (review § 4.5).
 */
function templateLabelMismatchesOf(vm: ReportViewModel): string[] {
  const canonical = new Map(vm.templates.map((template) => [template.id, template.label] as const));
  const out = new Set<string>();
  const check = (id: string | null, label: string | null): void => {
    if (id === null || label === null) return;
    const expected = canonical.get(id);
    if (expected !== undefined && expected !== label) out.add(`${id}:${label}≠${expected}`);
  };
  for (const group of vm.findingGroups) {
    for (const item of group.items) {
      for (const row of item.templateRows) check(row.templateId, row.templateLabel);
    }
  }
  for (const page of vm.pages) check(page.templateId, page.templateLabel);
  return [...out];
}

/**
 * `metric_label_single_value`: one label, one metric. Two different word counts were printed
 * under «Слов в тексте» in two tables of one report — 1 570 in one, 2 068 in the other
 * (review § 5.2).
 */
function metricLabelCollisionsOf(vm: ReportViewModel): string[] {
  const out = new Set<string>();
  for (const benchmark of vm.competitors.contentBenchmarks) {
    const byLabel = new Map<string, string>();
    for (const metric of benchmark.metrics) {
      const known = byLabel.get(metric.label);
      if (known !== undefined && known !== metric.code) {
        out.add(`${benchmark.pageType}:${metric.label}:${known}≠${metric.code}`);
      }
      byLabel.set(metric.label, metric.code);
    }
  }
  return [...out];
}

/**
 * `analyst_reads_the_plan`: the analysis block states the horizon of the task the plan holds,
 * or states that the plan holds none. Anything else is a second schedule for one audit — the
 * defect that put «Контакты — Сейчас» on page three and «Контакты — Следующим шагом» on page
 * seven (review § 4.1).
 */
function analystPlanAlignmentOf(vm: ReportViewModel): string[] {
  const tasks = new Map([
    ...vm.actionPlan.horizons.flatMap((bucket) =>
      bucket.groups.map((group) => [group.order, bucket.label] as const),
    ),
    ...vm.actionPlan.decisions.map(
      (group) => [group.order, vm.actionPlan.horizonLabels[group.horizon]] as const,
    ),
  ]);
  const out: string[] = [];
  for (const priority of vm.analyst.priorities) {
    if (priority.planOrder === null) {
      if (priority.horizonLabel !== null) out.push(`${priority.rank}:horizon_without_task`);
      continue;
    }
    const expected = tasks.get(priority.planOrder);
    if (expected !== priority.horizonLabel) {
      out.push(`${priority.rank}:${priority.horizonLabel}≠${expected}`);
    }
  }
  return out;
}

type Ordered = { tier: number; urgent: boolean };

/** Urgent first, then the SEO level never goes back down. */
function orderViolationsOf(prefix: string, items: Ordered[]): string[] {
  const out: string[] = [];
  let seenCalm = false;
  let lastTier = -1;
  items.forEach((item, index) => {
    if (item.urgent) {
      if (seenCalm) out.push(`${prefix}#${index + 1}:urgent_after_regular`);
      return;
    }
    seenCalm = true;
    if (item.tier < lastTier)
      out.push(`${prefix}#${index + 1}:tier_${item.tier}_after_${lastTier}`);
    lastTier = Math.max(lastTier, item.tier);
  });
  return out;
}

/**
 * `tier_order_monotonic`: the first steps and the main findings are read in the SEO order — a
 * reader who meets page speed before indexing is told, by the layout alone, that speed matters
 * more.
 */
export function tierOrderViolationsOf(vm: ReportViewModel): string[] {
  return [
    ...orderViolationsOf('steps', vm.main.nextSteps.steps),
    ...orderViolationsOf('findings', vm.main.findings.items),
  ];
}

const SPEED_TIER = 10;
const FOUNDATION_MAX_TIER = 6;

/**
 * `speed_not_above_foundations`: a lab reading of page speed is never work for «Сейчас», and no
 * speed task stands above indexing, what the robot sees, structure, demand, content or trust.
 */
export function speedPlacementViolationsOf(vm: ReportViewModel): string[] {
  const out: string[] = [];
  const planned = vm.actionPlan.horizons.flatMap((horizon) => horizon.groups);
  for (const group of planned) {
    if (group.tier !== SPEED_TIER) continue;
    if (group.horizon === 'now') out.push(`${group.id}:speed_in_now`);
    const below = planned.find(
      (other) => other.tier <= FOUNDATION_MAX_TIER && other.order > group.order,
    );
    if (below !== undefined) out.push(`${group.id}:above_${below.id}`);
  }
  const items = vm.main.findings.items;
  items.forEach((item, index) => {
    if (item.tier !== SPEED_TIER) return;
    if (items.slice(index + 1).some((later) => later.tier <= FOUNDATION_MAX_TIER)) {
      out.push(`finding#${item.number}:speed_above_foundation`);
    }
  });
  return out;
}

const HYGIENE_TIER = 9;

/** `main_findings_bounded`: a short list, hygiene folded into one line, every card complete. */
export function mainFindingsViolationsOf(vm: ReportViewModel): string[] {
  const items = vm.main.findings.items;
  const out: string[] = [];
  if (items.length > mainReportPolicy.mainFindings) out.push(`count_${items.length}`);
  const hygiene = items.filter((item) => item.tier === HYGIENE_TIER).length;
  if (hygiene > 1) out.push(`hygiene_rows_${hygiene}`);
  for (const item of items) {
    const empty = [
      item.title.trim() === '' ? 'title' : null,
      item.why.trim() === '' ? 'why' : null,
      item.risk.trim() === '' ? 'risk' : null,
      item.facts.every((fact) => fact.trim() === '') ? 'fact' : null,
      item.todo.trim() === '' ? 'todo' : null,
    ].filter((part): part is string => part !== null);
    if (empty.length > 0) out.push(`finding#${item.number}:empty_${empty.join('+')}`);
  }
  return out;
}

/**
 * `cover_two_scores`: the first page carries the diagnosis and both numbers, and none of the
 * audit's own doubts. «Низкая уверенность» next to the headline number is a sentence about the
 * method, and the method is described in the appendix.
 */
export function coverViolationsOf(vm: ReportViewModel, html: string): string[] {
  const out: string[] = [];
  const cover = vm.main.cover;
  if (cover.diagnosis.trim() === '') out.push('no_diagnosis');
  for (const key of ['build', 'visibility'] as const) {
    const score = cover.scores.find((entry) => entry.key === key);
    if (score === undefined || score.label.trim() === '') out.push(`no_${key}_score`);
  }
  const header = /<header class="cover cover--main">([\s\S]*?)<\/header>/.exec(html);
  const text = clientTextOf(header?.[1] ?? '').toLowerCase();
  if (header === null) out.push('cover_not_rendered');
  if (text.includes('уверенност')) out.push('confidence_on_cover');
  return out;
}

/** The checks behind the client-facing quality gates, over one rendered model. */
export function inspectClientModel(vm: ReportViewModel, html: string): ClientCheck[] {
  const cap = (violations: string[]): string[] => violations.slice(0, MAX_VIOLATIONS);
  return [
    {
      code: 'no_internal_keys_in_client_output',
      violations: cap(internalKeyLeaksOf(clientTextOf(html), [vm.header.auditId])),
    },
    { code: 'aggregate_metrics_consistent', violations: cap(aggregateMismatchesOf(vm)) },
    { code: 'serp_depth_label_consistent', violations: cap(depthLabelMismatchesOf(vm)) },
    { code: 'landing_state_consistent', violations: cap(landingStateContradictionsOf(vm)) },
    { code: 'developer_tasks_actionable', violations: cap(developerTaskProblemsOf(vm)) },
    {
      code: 'developer_brief_covers_critical_findings',
      violations: cap(developerBriefCoverageOf(vm)),
    },
    { code: 'client_action_consistency', violations: cap(clientActionConsistencyOf(vm)) },
    { code: 'search_collection_label_consistent', violations: cap(searchCollectionLabelsOf(vm)) },
    { code: 'client_score_explained', violations: cap(scoreExplanationOf(vm)) },
    { code: 'analyst_completeness_disclosed', violations: cap(analystDisclosureOf(vm, html)) },
    { code: 'client_sections_not_empty', violations: cap(emptyHeadingsOf(html)) },
    { code: 'template_label_consistent', violations: cap(templateLabelMismatchesOf(vm)) },
    { code: 'metric_label_single_value', violations: cap(metricLabelCollisionsOf(vm)) },
    { code: 'analyst_reads_the_plan', violations: cap(analystPlanAlignmentOf(vm)) },
    { code: 'tier_order_monotonic', violations: cap(tierOrderViolationsOf(vm)) },
    { code: 'speed_not_above_foundations', violations: cap(speedPlacementViolationsOf(vm)) },
    { code: 'main_findings_bounded', violations: cap(mainFindingsViolationsOf(vm)) },
    { code: 'cover_two_scores', violations: cap(coverViolationsOf(vm, html)) },
  ];
}

export function inspectClientReport(
  result: AuditResult,
  previous: AuditResult | null = null,
): ClientCheck[] {
  const vm = buildReportViewModel(result, { previous });
  return inspectClientModel(vm, renderReportHtml(vm));
}
