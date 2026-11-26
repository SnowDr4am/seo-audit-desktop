import { beyondLabRepeatability, diffPolicy, labSampleValidityPolicy } from '@scanner/config';
import type { AuditResult } from '../auditResult.js';
import type { Finding } from '../finding.js';
import type { PageRecord } from '../page.js';
import type { LabRun } from '../performance.js';
import { isValidLabRun, labConditionsKey } from '../performanceValidity.js';
import type { SectionId } from '../primitives.js';
import { diffClusters, diffTemplates, normalizeQuery, type ClusterDiffContext } from './match.js';
import type {
  ActionProgressEntry,
  ActionProgressState,
  AuditDiff,
  AuditSideSummary,
  DiffVerdict,
  FindingChange,
  FindingDiffEntry,
  MetricDiffEntry,
  PageDiffEntry,
  PerformanceComparability,
  PerformanceDiffEntry,
} from './types.js';

export * from './types.js';
export { diffClusters, diffTemplates, type ClusterDiffContext } from './match.js';

export const AUDIT_DIFF_VERSION = 'audit_diff@3';

const stripWww = (host: string): string => host.replace(/^www\./i, '').toLowerCase();

const SECTIONS: SectionId[] = ['technical', 'content', 'performance', 'geo_aeo'];

/** A section that produced no data on one of the two sides cannot be compared on it. */
const sectionStateOf = (result: AuditResult, section: SectionId): string => {
  const known: Partial<Record<SectionId, { status: string; data: unknown }>> = {
    technical: result.technical,
    content: result.content,
    performance: result.performance,
    geo_aeo: result.geo_aeo,
  };
  const entry = known[section];
  if (entry === undefined) return 'not_implemented';
  return entry.data === null ? `${entry.status}:no_data` : entry.status;
};

const analysed = (state: string): boolean => state === 'ok' || state === 'partial';

/**
 * A finding's identity across two audits: what it says, and where. A template id is not part
 * of it — the fingerprint is recomputed every crawl — so a template-scoped finding is
 * identified by the template's label, which is derived from the URL pattern and survives a
 * re-fingerprint. Everything else is the URL or the site.
 */
export const findingScopeKey = (finding: Finding, labelOf: (id: string) => string): string => {
  if (finding.scope.type === 'template') {
    const id = finding.scope.template_id;
    return `template:${id === undefined ? 'unknown' : labelOf(id)}`;
  }
  if (finding.scope.type === 'url') {
    return `url:${finding.scope.affected.sample_urls[0] ?? 'unknown'}`;
  }
  return 'site';
};

const identityOf = (finding: Finding, labelOf: (id: string) => string): string =>
  `${finding.code}::${findingScopeKey(finding, labelOf)}`;

const templateLabels = (result: AuditResult): Map<string, string> =>
  new Map(result.templates.templates.map((template) => [template.template_id, template.label]));

const scopeUrlsOf = (finding: Finding): string[] => [
  ...new Set([
    ...finding.scope.affected.sample_urls,
    ...finding.template_breakdown.flatMap((row) => row.sample_urls),
  ]),
];

/**
 * Whether the current crawl measured a page in a way that can answer the finding again. An
 * errored fetch still answers an HTTP finding, and a robots refusal still answers a robots
 * finding; for anything else a page that was not read is a page nobody looked at.
 */
const measuredBy = (page: PageRecord | undefined, code: string): boolean => {
  if (page === undefined) return false;
  if (page.error_code === null) return true;
  if (code.startsWith('TECH.HTTP.')) return true;
  return page.error_code === 'ROBOTS_DISALLOWED' && code.includes('ROBOTS');
};

/**
 * Whether this audit actually looked where the finding was stated. This is the rule that
 * keeps "we did not check" out of the "fixed" column: a URL outside the current crawl, a
 * template with no counterpart, too few of a site-wide finding's pages opened again, or a
 * section that never ran, all mean the same thing — the question was not asked again.
 *
 * Only URLs the previous crawl had as pages are held to re-measurement. A robots.txt or a
 * sitemap document in a sample is not a page either crawl opens, and such findings are
 * answered by the section running at all.
 */
function recheckedReason(
  finding: Finding,
  previousPages: Map<string, PageRecord>,
  current: AuditResult,
  currentPages: Map<string, PageRecord>,
  currentTemplateLabels: Set<string>,
  labelOfPrevious: (id: string) => string,
): string | null {
  const sectionState = sectionStateOf(current, finding.section);
  if (!analysed(sectionState)) return `section_not_analyzed:${finding.section}`;

  // A lab finding is answered again only by a valid lab load of its pages, not by the crawl:
  // a page the lab failed to measure this time is not a page whose speed was fixed.
  const labFinding =
    finding.section === 'performance' &&
    !finding.facts.some((fact) => fact.code.startsWith('performance.field_'));
  if (labFinding) {
    const runs = current.performance.data?.lab.runs ?? [];
    const validUrls = new Set(validRunsOf(runs).map((run) => run.url));
    const urls = scopeUrlsOf(finding);
    if (urls.length === 0) return validUrls.size === 0 ? 'performance_not_remeasured' : null;
    const remeasured = urls.filter((url) => validUrls.has(url)).length;
    return remeasured / urls.length >= diffPolicy.resolvedMinRecheckedShare
      ? null
      : 'performance_not_remeasured';
  }

  const pageUrls = scopeUrlsOf(finding).filter((url) => previousPages.has(url));
  const measured = pageUrls.filter((url) => measuredBy(currentPages.get(url), finding.code));

  if (finding.scope.type === 'url') {
    if (pageUrls.length === 0) return null;
    if (measured.length === pageUrls.length) return null;
    return pageUrls.some((url) => currentPages.has(url))
      ? 'url_not_measured_in_current_crawl'
      : 'url_outside_current_crawl';
  }

  if (finding.scope.type === 'template') {
    const id = finding.scope.template_id;
    const sameTemplate = id !== undefined && currentTemplateLabels.has(labelOfPrevious(id));
    if (!sameTemplate && measured.length === 0) return 'template_outside_current_crawl';
  }

  if (pageUrls.length === 0) return null;
  return measured.length / pageUrls.length >= diffPolicy.resolvedMinRecheckedShare
    ? null
    : 'insufficient_recheck_coverage';
}

const changesOf = (previous: Finding, current: Finding): FindingChange[] => {
  const changes: FindingChange[] = [];
  const add = (field: string, before: unknown, after: unknown): void => {
    if (String(before) === String(after)) return;
    changes.push({
      code: current.code,
      field,
      previous: String(before),
      current: String(after),
    });
  };
  add('scope', previous.scope.type, current.scope.type);
  add('severity', previous.severity, current.severity);
  add('confidence', previous.confidence, current.confidence);
  add('affected', previous.scope.affected.count, current.scope.affected.count);
  add('evidence', previous.evidence_ids.length, current.evidence_ids.length);
  add('template_prevalence', previous.template_breakdown.length, current.template_breakdown.length);
  return changes;
};

const sideOf = (result: AuditResult): AuditSideSummary => ({
  audit_id: result.audit_id,
  schema_version: result.schema_version,
  app_version: result.metadata.app_version,
  profile: result.metadata.profile,
  finished_at: result.metadata.finished_at,
  pages_fetched: result.crawl_summary.pages_fetched,
  crawl_limited_by: result.crawl_summary.limited_by,
});

const pageIndex = (result: AuditResult): Map<string, PageRecord> =>
  new Map(result.page_inventory.pages.map((page) => [page.normalized_url, page]));

/** A crawl that stopped early cannot say a URL is gone — only that it did not open it. */
const crawlWasExhaustive = (result: AuditResult): boolean =>
  result.crawl_summary.limited_by === 'not_limited';

function diffPages(previous: AuditResult, current: AuditResult): PageDiffEntry[] {
  const before = pageIndex(previous);
  const after = pageIndex(current);
  const exhaustive = crawlWasExhaustive(current);
  const entries: PageDiffEntry[] = [];

  for (const [url, page] of before) {
    const now = after.get(url);
    if (now === undefined) {
      entries.push({
        url,
        state: exhaustive ? 'disappeared' : 'not_rechecked',
        changes: [],
        not_rechecked_reason: exhaustive ? null : 'url_outside_current_crawl',
      });
      continue;
    }
    const changes: FindingChange[] = [];
    const add = (field: string, valueBefore: unknown, valueAfter: unknown): void => {
      if (String(valueBefore) === String(valueAfter)) return;
      changes.push({
        code: url,
        field,
        previous: String(valueBefore),
        current: String(valueAfter),
      });
    };
    add('http_status', page.http_status, now.http_status);
    add('indexable', page.indexable.value, now.indexable.value);
    add('canonical', page.canonical.state, now.canonical.state);
    add('title', page.raw?.title ?? null, now.raw?.title ?? null);
    add('h1', page.raw?.h1 ?? null, now.raw?.h1 ?? null);
    add('word_count', page.raw?.word_count ?? null, now.raw?.word_count ?? null);
    entries.push({
      url,
      state: changes.length === 0 ? 'still_present' : 'changed',
      changes,
      not_rechecked_reason: null,
    });
  }

  for (const url of after.keys()) {
    if (before.has(url)) continue;
    entries.push({ url, state: 'appeared', changes: [], not_rechecked_reason: null });
  }

  return entries;
}

const directionOf = (
  previous: number | null,
  current: number | null,
): MetricDiffEntry['direction'] => {
  if (previous === null || current === null) return 'unknown';
  return current > previous ? 'up' : current < previous ? 'down' : 'same';
};

/**
 * Comparable numbers only, each next to what it was measured over. The pair that matters is
 * Search Coverage and the crawl behind it: a score that fell while the crawl doubled did not
 * describe a worse site, it described a fuller measurement — and the note codes say so.
 */
function diffMetrics(
  previous: AuditResult,
  current: AuditResult,
  performance: PerformanceComparability,
  clusters: AuditDiff['clusters'],
): MetricDiffEntry[] {
  // Technical Health carries the lab findings, so a lab sample that cannot be compared makes
  // the score delta a difference in measurement, not in the site.
  const scoresPerformance = (result: AuditResult): boolean =>
    (result.scores.axes.technical?.contributions ?? []).some((row) =>
      row.signal_code.startsWith('PERFORMANCE.'),
    );
  const performanceShift =
    !performance.comparable && (scoresPerformance(previous) || scoresPerformance(current));

  /**
   * The other half of the same problem. The audit spends one cold load per page per run, so two
   * readings of one metric that differ by less than the profile's repeatability are the same
   * measurement said twice. When such a reading is what moved a score built on it, the score
   * moved inside the noise of its own input and the delta is not a statement about the site.
   */
  const labNoiseShift = ((): boolean => {
    if (!scoresPerformance(previous) && !scoresPerformance(current)) return false;
    const before = previous.performance.data?.lab.runs ?? [];
    const after = new Map(
      (current.performance.data?.lab.runs ?? []).map((run) => [run.url, run] as const),
    );
    for (const run of before) {
      const other = after.get(run.url);
      if (other === undefined) continue;
      for (const metric of run.metrics) {
        if (metric.status !== 'measured') continue;
        const now = other.metrics.find((entry) => entry.code === metric.code);
        if (now === undefined || now.status !== 'measured') continue;
        if (metric.value === null || now.value === null || metric.value === now.value) continue;
        if (!beyondLabRepeatability(metric.code, metric.value, now.value)) return true;
      }
    }
    return false;
  })();

  /**
   * Search Coverage is a share taken over the confirmed clusters, so two values of it compare
   * only when the same clusters sit underneath both. A cluster that appeared, disappeared or
   * was substantially recomposed changes what is being averaged, and the number then moves
   * because the grouping moved. That is how «покрытие 40 → 36» reached a client as a
   * regression on a site nobody had touched: the audit had regrouped twelve clusters between
   * the two runs and compared the two shares anyway.
   */
  const clusterCompositionShift = clusters.some((entry) =>
    [
      'new',
      'disappeared',
      'merged',
      'split',
      'changed',
      'non_comparable',
      'insufficient_match',
    ].includes(entry.state),
  );
  const entries: MetricDiffEntry[] = [];
  const pagesBefore = previous.crawl_summary.pages_fetched;
  const pagesAfter = current.crawl_summary.pages_fetched;
  const coverageShift =
    pagesBefore === 0
      ? pagesAfter > 0
      : Math.abs(pagesAfter - pagesBefore) / pagesBefore > diffPolicy.coverageShiftRatio;
  const coverageNote = coverageShift
    ? pagesAfter > pagesBefore
      ? ['coverage_widened']
      : ['coverage_narrowed']
    : [];

  const clustersScoredBefore = previous.search_intelligence.data?.coverage_score?.clusters_scored;
  const clustersScoredAfter = current.search_intelligence.data?.coverage_score?.clusters_scored;

  const axis = (code: 'technical' | 'search_coverage'): MetricDiffEntry => {
    const before = previous.scores.axes[code]?.value ?? null;
    const after = current.scores.axes[code]?.value ?? null;
    // Search Coverage is a share of confirmed clusters, so the cluster denominator has to hold
    // still as well as the crawl — a score over 12 clusters and one over 40 are not one scale.
    const clusterShift =
      code === 'search_coverage' &&
      clustersScoredBefore !== undefined &&
      clustersScoredAfter !== undefined &&
      (clustersScoredBefore === 0
        ? clustersScoredAfter > 0
        : Math.abs(clustersScoredAfter - clustersScoredBefore) / clustersScoredBefore >
          diffPolicy.coverageShiftRatio);
    const measuredBoth = before !== null && after !== null;
    const labShift = code === 'technical' && (performanceShift || labNoiseShift);
    const compositionShift = code === 'search_coverage' && clusterCompositionShift;
    return {
      code,
      kind: 'site_state' as const,
      previous: before,
      current: after,
      direction: directionOf(before, after),
      comparability:
        !measuredBoth || coverageShift || clusterShift || labShift || compositionShift
          ? 'non_comparable'
          : 'comparable',
      previous_denominator:
        code === 'search_coverage' && clustersScoredBefore !== undefined
          ? `pages_fetched:${pagesBefore}|clusters_scored:${clustersScoredBefore}`
          : `pages_fetched:${pagesBefore}`,
      current_denominator:
        code === 'search_coverage' && clustersScoredAfter !== undefined
          ? `pages_fetched:${pagesAfter}|clusters_scored:${clustersScoredAfter}`
          : `pages_fetched:${pagesAfter}`,
      note_codes: [
        ...coverageNote,
        ...(coverageShift ? ['denominator_changed'] : []),
        ...(clusterShift ? ['cluster_denominator_changed'] : []),
        ...(labShift ? ['performance_measurement_differs'] : []),
        ...(compositionShift ? ['cluster_composition_changed'] : []),
        ...(before === null ? ['not_measured_before'] : []),
        ...(after === null ? ['not_measured_now'] : []),
      ],
    };
  };

  entries.push(axis('technical'), axis('search_coverage'));

  const clustersBefore = previous.search_intelligence.data?.clusters.length ?? null;
  const clustersAfter = current.search_intelligence.data?.clusters.length ?? null;
  const checkedBefore = previous.search_intelligence.data?.summary.serp_queries_checked ?? null;
  const checkedAfter = current.search_intelligence.data?.summary.serp_queries_checked ?? null;
  const serpShift = checkedBefore !== checkedAfter;
  // How many clusters an audit built is a property of the audit: its seeds, its budget and its
  // clustering. It is printed as a description of the run, never as demand the site lost.
  entries.push({
    code: 'search_clusters',
    kind: 'audit_scope',
    previous: clustersBefore,
    current: clustersAfter,
    direction: directionOf(clustersBefore, clustersAfter),
    // How many clusters an audit built is not a share of anything, so a regrouping does not
    // make the two counts unreadable — a regrouping is exactly what the two counts describe.
    comparability: serpShift ? 'non_comparable' : 'comparable',
    previous_denominator: `serp_queries_checked:${checkedBefore ?? 'unknown'}`,
    current_denominator: `serp_queries_checked:${checkedAfter ?? 'unknown'}`,
    note_codes: serpShift ? ['denominator_changed'] : [],
  });

  return entries;
}

const validRunsOf = (runs: LabRun[]): LabRun[] => runs.filter((run) => isValidLabRun(run, runs));

/**
 * Whether the two lab samples can be compared at all. The same conditions, the same pages
 * measured validly on both sides, and no page whose load collapsed or grew by a whole multiple
 * between the two runs: a homepage that shipped 75 KB once and 800 KB the other time was not
 * sped up, it did not load. Anything else makes every lab number, the Technical Health delta
 * and every performance finding verdict unfit to be stated as a change.
 */
export function performanceComparabilityOf(
  previous: AuditResult,
  current: AuditResult,
): PerformanceComparability {
  const before = previous.performance.data;
  const after = current.performance.data;
  if (before === null && after === null) return { comparable: true, note_codes: [] };
  if (before === null) return { comparable: false, note_codes: ['not_measured_before'] };
  if (after === null) return { comparable: false, note_codes: ['not_measured_now'] };
  if (before.lab.runs.length === 0 && after.lab.runs.length === 0) {
    return { comparable: true, note_codes: [] };
  }

  const notes = new Set<string>();
  const keyBefore = labConditionsKey(before.lab.conditions);
  const keyAfter = labConditionsKey(after.lab.conditions);
  if (keyBefore !== keyAfter || keyBefore === 'unknown') notes.add('lab_profile_differs');

  const validBefore = validRunsOf(before.lab.runs);
  const validAfter = validRunsOf(after.lab.runs);
  const urlsBefore = new Set(validBefore.map((run) => run.url));
  const urlsAfter = new Set(validAfter.map((run) => run.url));
  const selectedBefore = new Set(before.lab.runs.map((run) => run.url));
  const selectedAfter = new Set(after.lab.runs.map((run) => run.url));
  if (validBefore.length === 0) notes.add('performance_sample_invalid_before');
  if (validAfter.length === 0) notes.add('performance_sample_invalid_now');
  for (const url of urlsBefore) {
    if (urlsAfter.has(url)) continue;
    notes.add(
      selectedAfter.has(url) ? 'performance_sample_invalid_now' : 'performance_pages_differ',
    );
  }
  for (const url of urlsAfter) {
    if (urlsBefore.has(url)) continue;
    notes.add(
      selectedBefore.has(url) ? 'performance_sample_invalid_before' : 'performance_pages_differ',
    );
  }

  const labelsBefore = templateLabels(previous);
  const labelsAfter = templateLabels(current);
  const templatesOf = (runs: LabRun[], labels: Map<string, string>): string =>
    [
      ...new Set(
        runs.map((run) => (run.template_id === null ? '' : (labels.get(run.template_id) ?? ''))),
      ),
    ]
      .sort()
      .join('|');
  if (templatesOf(validBefore, labelsBefore) !== templatesOf(validAfter, labelsAfter)) {
    notes.add('performance_templates_differ');
  }

  const loadedAfter = new Map(
    after.lab.runs.filter((run) => run.status !== 'failed').map((run) => [run.url, run] as const),
  );
  for (const run of before.lab.runs) {
    const other = loadedAfter.get(run.url);
    if (run.status === 'failed' || other === undefined) continue;
    const [small, large] = run.total_bytes <= other.total_bytes ? [run, other] : [other, run];
    if (
      large.total_bytes >= labSampleValidityPolicy.minReferenceBytes &&
      small.total_bytes * labSampleValidityPolicy.transferCollapseRatio < large.total_bytes &&
      small.requests * labSampleValidityPolicy.requestCollapseRatio < large.requests
    ) {
      notes.add('transfer_profile_differs');
    }
  }

  return { comparable: notes.size === 0, note_codes: [...notes].sort() };
}

const LAB_DIFF_METRICS = ['lcp', 'cls', 'ttfb', 'fcp', 'tbt'] as const;

/**
 * Lab numbers compare only under identical conditions and between valid samples, and field
 * numbers only for the same scope and form factor. "LCP improved" between a desktop run with no
 * throttling and a mobile slow-4G one — or between a normal load and one that never loaded its
 * stylesheets — is not a measurement of anything.
 */
function diffPerformance(
  previous: AuditResult,
  current: AuditResult,
  comparability: PerformanceComparability,
): PerformanceDiffEntry[] {
  const before = previous.performance.data;
  const after = current.performance.data;
  if (before === null || after === null) return [];
  const entries: PerformanceDiffEntry[] = [];

  const valueOf = (run: LabRun | undefined, runs: LabRun[], code: string): number | null => {
    if (run === undefined || !isValidLabRun(run, runs)) return null;
    const metric = run.metrics.find((entry) => entry.code === code);
    return metric === undefined || metric.status !== 'measured' ? null : metric.value;
  };

  const runsAfter = new Map(after.lab.runs.map((run) => [run.url, run] as const));
  for (const previousRun of before.lab.runs) {
    const run = runsAfter.get(previousRun.url);
    if (run === undefined) continue;
    const validBefore = isValidLabRun(previousRun, before.lab.runs);
    const validAfter = isValidLabRun(run, after.lab.runs);
    for (const code of LAB_DIFF_METRICS) {
      const was = valueOf(previousRun, before.lab.runs, code);
      const now = valueOf(run, after.lab.runs, code);
      if (was === null && now === null) continue;
      const notes = [
        ...(validBefore ? [] : ['performance_sample_invalid_before']),
        ...(validAfter ? [] : ['performance_sample_invalid_now']),
        ...comparability.note_codes,
      ];
      // One cold load against one cold load. Inside the profile's repeatability band the two
      // numbers are one measurement said twice, and «было 2772, стало 897» over them describes
      // the lab rather than the site.
      const withinNoise =
        was !== null && now !== null && was !== now && !beyondLabRepeatability(code, was, now);
      if (withinNoise) notes.push('within_lab_repeatability');
      const comparable = comparability.comparable && was !== null && now !== null && !withinNoise;
      entries.push({
        source: 'lab',
        metric: code,
        scope: run.url,
        previous: was,
        current: now,
        comparability: comparable ? 'comparable' : 'non_comparable',
        note_codes: comparable ? [] : [...new Set(notes)],
      });
    }
  }

  const recordsBefore = new Map(
    before.field.records.map((record) => [`${record.scope}:${record.key}`, record]),
  );
  for (const record of after.field.records) {
    const was = recordsBefore.get(`${record.scope}:${record.key}`);
    if (was === undefined) continue;
    const sameForm = was.form_factor === record.form_factor;
    const sameProvider = before.field.provider === after.field.provider;
    for (const metric of record.metrics) {
      if (metric.status !== 'measured') continue;
      const previousMetric = was.metrics.find((entry) => entry.code === metric.code);
      if (previousMetric === undefined || previousMetric.status !== 'measured') continue;
      const notes = [
        ...(sameForm ? [] : ['form_factor_differs']),
        ...(sameProvider ? [] : ['provider_differs']),
      ];
      entries.push({
        source: 'field',
        metric: metric.code,
        scope: `${record.scope}:${record.key}`,
        previous: previousMetric.value,
        current: metric.value,
        comparability: notes.length === 0 ? 'comparable' : 'non_comparable',
        note_codes: notes,
      });
    }
  }

  return entries;
}

/**
 * What happened to the previous plan. The unit is the finding, not the group id: the grouping
 * key changed between `action_plan@1` and `@2`, and a task must not count as done because the
 * algorithm that named it was rewritten.
 */
function diffActions(
  previous: AuditResult,
  verdicts: Map<string, DiffVerdict>,
  identityByFindingId: Map<string, string>,
): ActionProgressEntry[] {
  return previous.action_plan.groups.map((group): ActionProgressEntry => {
    const states = group.finding_ids.map((id) => {
      const identity = identityByFindingId.get(id);
      return identity === undefined ? 'not_rechecked' : (verdicts.get(identity) ?? 'not_rechecked');
    });
    const resolved = states.filter((state) => state === 'resolved').length;
    const notRechecked = states.filter((state) => state === 'not_rechecked').length;
    const open = states.length - resolved - notRechecked;

    const state: ActionProgressState =
      states.length === 0
        ? 'superseded'
        : resolved === states.length
          ? 'resolved'
          : notRechecked === states.length
            ? 'not_rechecked'
            : resolved > 0
              ? 'partially_resolved'
              : 'still_open';

    return {
      group_id: group.id,
      title_code: group.title_code,
      remediation_code: group.remediation_code,
      state,
      findings_total: states.length,
      findings_resolved: resolved,
      findings_open: open,
      findings_not_rechecked: notRechecked,
    };
  });
}

/**
 * R12. The whole comparison, computed from two stored audits and nothing else — no provider,
 * no network, no cached verdict. Both sides are expected to have been parsed through the
 * migration chain already, so a diff across schema versions compares the same shape.
 *
 * A pair from two different hosts produces a diff with `relation: 'different_host'` and no
 * entries: the one thing it must never do is silently compare two sites.
 */
export function diffAudits(previous: AuditResult, current: AuditResult): AuditDiff {
  const sameHost = stripWww(previous.target.host) === stripWww(current.target.host);
  const base: AuditDiff = {
    version: AUDIT_DIFF_VERSION,
    policy_version: diffPolicy.version,
    relation: sameHost ? 'same_host' : 'different_host',
    previous: sideOf(previous),
    current: sideOf(current),
    section_coverage: SECTIONS.map((section) => {
      const before = sectionStateOf(previous, section);
      const after = sectionStateOf(current, section);
      return {
        section,
        previous: before,
        current: after,
        comparable: analysed(before) && analysed(after),
      };
    }),
    findings: [],
    finding_totals: { new: 0, resolved: 0, persistent: 0, changed: 0, not_rechecked: 0 },
    pages: [],
    templates: [],
    clusters: [],
    metrics: [],
    performance: [],
    actions: [],
    note_codes: [],
  };

  if (!sameHost) {
    return { ...base, note_codes: ['different_host'] };
  }

  const previousLabels = templateLabels(previous);
  const currentLabels = templateLabels(current);
  const labelOfPrevious = (id: string): string => previousLabels.get(id) ?? id;
  const labelOfCurrent = (id: string): string => currentLabels.get(id) ?? id;

  const previousPages = pageIndex(previous);
  const currentPages = pageIndex(current);
  const currentTemplateLabels = new Set(currentLabels.values());

  const beforeFindings = new Map<string, Finding>();
  const identityByFindingId = new Map<string, string>();
  for (const finding of previous.findings) {
    const identity = identityOf(finding, labelOfPrevious);
    beforeFindings.set(identity, finding);
    identityByFindingId.set(finding.id, identity);
  }
  const afterFindings = new Map(
    current.findings.map((finding) => [identityOf(finding, labelOfCurrent), finding] as const),
  );

  const entries: FindingDiffEntry[] = [];
  const verdicts = new Map<string, DiffVerdict>();
  /** Current findings already accounted for by a previous one, so none is also reported new. */
  const consumed = new Set<string>();
  const performanceComparability = performanceComparabilityOf(previous, current);
  /**
   * With lab samples that cannot be compared, a performance finding still open is open — its
   * scale and severity moved with the sample, not with the site — one that disappeared was not
   * re-measured, and one that appeared is not reported as a regression.
   */
  const labUnchangeable = (finding: Finding): boolean =>
    finding.section === 'performance' && !performanceComparability.comparable;

  /**
   * The same rule stated over a different scope is the same finding moved, not one fixed and
   * another born: a site-wide robots rule on /login and /signup that is now a page-level rule
   * on /login alone. Overlapping URLs, or a side with no URLs at all, tie the two together.
   */
  const counterpartOf = (finding: Finding): { identity: string; finding: Finding } | null => {
    const urls = new Set(scopeUrlsOf(finding));
    const candidates = [...afterFindings.entries()]
      .filter(([identity, other]) => other.code === finding.code && !beforeFindings.has(identity))
      .map(([identity, other]) => {
        const otherUrls = scopeUrlsOf(other);
        const shared = otherUrls.filter((url) => urls.has(url)).length;
        const unscoped = urls.size === 0 || otherUrls.length === 0;
        return { identity, finding: other, shared, unscoped };
      })
      .filter((candidate) => candidate.shared > 0 || candidate.unscoped)
      .sort((a, b) => b.shared - a.shared || (a.identity < b.identity ? -1 : 1));
    // An already-claimed counterpart still counts: two old scopes folded into one new one
    // are both still open, and neither may be read as fixed.
    const best = candidates.find((candidate) => !consumed.has(candidate.identity)) ?? candidates[0];
    return best === undefined ? null : { identity: best.identity, finding: best.finding };
  };

  const entryOf = (
    finding: Finding,
    now: Finding | null,
    scopeKey: string,
    verdict: DiffVerdict,
    changes: FindingChange[],
    reason: string | null,
  ): FindingDiffEntry => ({
    code: finding.code,
    scope_key: scopeKey,
    section: finding.section,
    title_scope: (now ?? finding).scope.affected.sample_urls[0] ?? null,
    scope_urls: [...new Set([...scopeUrlsOf(finding), ...(now === null ? [] : scopeUrlsOf(now))])],
    verdict,
    severity: now?.severity ?? null,
    previous_severity: finding.severity,
    affected: now?.scope.affected.count ?? null,
    previous_affected: finding.scope.affected.count,
    changes,
    not_rechecked_reason: reason,
  });

  for (const [identity, finding] of beforeFindings) {
    const scopeKey = findingScopeKey(finding, labelOfPrevious);
    const now = afterFindings.get(identity);
    if (labUnchangeable(finding)) {
      const counterpart = now ?? counterpartOf(finding)?.finding;
      if (counterpart !== undefined) {
        if (now === undefined) {
          const moved = counterpartOf(finding);
          if (moved !== null) consumed.add(moved.identity);
        }
        verdicts.set(identity, 'persistent');
        entries.push(entryOf(finding, counterpart, scopeKey, 'persistent', [], null));
      } else {
        verdicts.set(identity, 'not_rechecked');
        entries.push(
          entryOf(
            finding,
            null,
            scopeKey,
            'not_rechecked',
            [],
            'performance_measurement_not_comparable',
          ),
        );
      }
      continue;
    }
    if (now !== undefined) {
      const changes = changesOf(finding, now);
      const verdict: DiffVerdict = changes.length === 0 ? 'persistent' : 'changed';
      verdicts.set(identity, verdict);
      entries.push(entryOf(finding, now, scopeKey, verdict, changes, null));
      continue;
    }

    const moved = counterpartOf(finding);
    if (moved !== null) {
      consumed.add(moved.identity);
      verdicts.set(identity, 'changed');
      entries.push(
        entryOf(
          finding,
          moved.finding,
          scopeKey,
          'changed',
          changesOf(finding, moved.finding),
          null,
        ),
      );
      continue;
    }

    const reason = recheckedReason(
      finding,
      previousPages,
      current,
      currentPages,
      currentTemplateLabels,
      labelOfPrevious,
    );
    const verdict: DiffVerdict = reason === null ? 'resolved' : 'not_rechecked';
    verdicts.set(identity, verdict);
    entries.push(entryOf(finding, null, scopeKey, verdict, [], reason));
  }

  for (const [identity, finding] of afterFindings) {
    if (beforeFindings.has(identity) || consumed.has(identity)) continue;
    if (labUnchangeable(finding)) continue;
    verdicts.set(identity, 'new');
    entries.push({
      code: finding.code,
      scope_key: findingScopeKey(finding, labelOfCurrent),
      section: finding.section,
      title_scope: finding.scope.affected.sample_urls[0] ?? null,
      scope_urls: scopeUrlsOf(finding),
      verdict: 'new',
      severity: finding.severity,
      previous_severity: null,
      affected: finding.scope.affected.count,
      previous_affected: null,
      changes: [],
      not_rechecked_reason: null,
    });
  }

  const totals = { ...base.finding_totals };
  for (const entry of entries) totals[entry.verdict] += 1;

  const notes: string[] = [];
  if (previous.schema_version !== current.schema_version) notes.push('schema_differs');
  if (previous.metadata.profile !== current.metadata.profile) notes.push('profile_differs');
  const pagesBefore = previous.crawl_summary.pages_fetched;
  const pagesAfter = current.crawl_summary.pages_fetched;
  if (
    pagesBefore > 0 &&
    Math.abs(pagesAfter - pagesBefore) / pagesBefore > diffPolicy.coverageShiftRatio
  ) {
    notes.push(pagesAfter > pagesBefore ? 'coverage_widened' : 'coverage_narrowed');
  }
  if (totals.not_rechecked > 0) notes.push('some_findings_not_rechecked');
  if (clusterContextOf(previous, current).algorithmChanged) notes.push('cluster_algorithm_differs');
  if (!performanceComparability.comparable) notes.push('performance_not_comparable');
  const clusters = diffClusters(
    previous.search_intelligence.data?.clusters ?? [],
    current.search_intelligence.data?.clusters ?? [],
    clusterContextOf(previous, current),
  );
  return {
    ...base,
    performance_comparability: performanceComparability,
    findings: entries.sort(
      (a, b) => a.code.localeCompare(b.code) || a.scope_key.localeCompare(b.scope_key),
    ),
    finding_totals: totals,
    pages: diffPages(previous, current),
    templates: diffTemplates(previous.templates.templates, current.templates.templates),
    clusters,
    metrics: diffMetrics(previous, current, performanceComparability, clusters),
    performance: diffPerformance(previous, current, performanceComparability),
    actions: diffActions(previous, verdicts, identityByFindingId),
    note_codes: notes,
  };
}

/** Every query a run collected, clustered or not: what "asked again" is measured against. */
const collectedQueries = (result: AuditResult): Set<string> | null => {
  const data = result.search_intelligence.data;
  if (data === null) return null;
  return new Set(
    [
      ...data.keywords.map((keyword) => keyword.normalized),
      ...data.clusters.flatMap((cluster) => cluster.keywords),
    ]
      .map(normalizeQuery)
      .filter((query) => query !== ''),
  );
};

const CLUSTER_ALGORITHM_VERSIONS = [
  'normalization',
  'relevance',
  'cluster_relevance',
  'clustering',
] as const;

function clusterContextOf(previous: AuditResult, current: AuditResult): ClusterDiffContext {
  const before = previous.search_intelligence.data;
  const after = current.search_intelligence.data;
  const algorithmChanged =
    before !== null &&
    after !== null &&
    CLUSTER_ALGORITHM_VERSIONS.some(
      (key) =>
        before.versions[key] !== '' &&
        after.versions[key] !== '' &&
        before.versions[key] !== after.versions[key],
    );
  return {
    algorithmChanged,
    previousQueries: collectedQueries(previous),
    currentQueries: collectedQueries(current),
  };
}

const VERDICTS: DiffVerdict[] = ['new', 'resolved', 'persistent', 'changed', 'not_rechecked'];

/**
 * The statements a comparison may never make at once. Empty on every diff `diffAudits`
 * produces; the pre-report quality gate calls it so a regression reaches nobody as a report.
 */
export function diffInvariantViolations(diff: AuditDiff): string[] {
  const violations: string[] = [];

  const byIdentity = new Map<string, DiffVerdict>();
  for (const entry of diff.findings) {
    const identity = `${entry.code}::${entry.scope_key}`;
    const earlier = byIdentity.get(identity);
    if (earlier !== undefined) {
      violations.push(`finding ${identity} is both ${earlier} and ${entry.verdict}`);
    }
    byIdentity.set(identity, entry.verdict);
    if (entry.verdict === 'resolved' && entry.not_rechecked_reason !== null) {
      violations.push(`finding ${identity} is resolved with a not-rechecked reason`);
    }
    if (entry.verdict === 'not_rechecked' && entry.not_rechecked_reason === null) {
      violations.push(`finding ${identity} is not rechecked without a reason`);
    }
  }

  const resolved = diff.findings.filter((entry) => entry.verdict === 'resolved');
  for (const fresh of diff.findings.filter((entry) => entry.verdict === 'new')) {
    for (const gone of resolved) {
      if (gone.code !== fresh.code) continue;
      const urls = new Set(gone.scope_urls);
      const overlap =
        gone.scope_urls.length === 0 ||
        fresh.scope_urls.length === 0 ||
        fresh.scope_urls.some((url) => urls.has(url));
      if (overlap) {
        violations.push(
          `${fresh.code} is reported resolved at ${gone.scope_key} and new at ${fresh.scope_key}`,
        );
      }
    }
  }

  for (const verdict of VERDICTS) {
    const counted = diff.findings.filter((entry) => entry.verdict === verdict).length;
    if (diff.finding_totals[verdict] !== counted) {
      violations.push(
        `finding_totals.${verdict} is ${diff.finding_totals[verdict]}, entries hold ${counted}`,
      );
    }
  }

  return violations;
}

/**
 * `performance_change_supported`: statements about a change in speed the two samples cannot
 * carry. Empty on every diff `diffAudits` produces; a hand-built or stale comparison that prints
 * a lab delta, a Technical Health delta or a performance verdict over non-comparable samples
 * fails here.
 */
export function performanceChangeViolationsOf(diff: AuditDiff): string[] {
  const comparability = diff.performance_comparability;
  if (comparability === undefined || comparability.comparable) {
    return diff.performance
      .filter(
        (entry) =>
          entry.comparability === 'comparable' &&
          entry.note_codes.some((code) => code.startsWith('performance_sample_invalid')),
      )
      .map((entry) => `lab_delta_on_invalid_sample:${entry.metric}:${entry.scope}`);
  }
  return [
    ...diff.performance
      .filter((entry) => entry.source === 'lab' && entry.comparability === 'comparable')
      .map((entry) => `lab_delta_stated:${entry.metric}:${entry.scope}`),
    ...diff.metrics
      .filter(
        (entry) =>
          entry.code === 'technical' &&
          entry.comparability === 'comparable' &&
          entry.previous !== entry.current,
      )
      .map(() => 'technical_health_delta_stated'),
    ...diff.findings
      .filter(
        (entry) =>
          entry.section === 'performance' &&
          (entry.verdict === 'new' || entry.verdict === 'resolved' || entry.verdict === 'changed'),
      )
      .map((entry) => `performance_verdict_stated:${entry.code}:${entry.verdict}`),
  ];
}

export { normalizeQuery };
