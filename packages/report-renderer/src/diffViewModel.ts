import { diffPolicy } from '@scanner/config';
import type { AuditDiff, AuditResult } from '@scanner/report-schema';
import { diffAudits } from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { formatReportDate } from './formatDate.js';
import { pathOf } from './searchViewModel.js';

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

export type DiffRowView = { label: string; value: string; note: string | null };

export type DiffGroupView = { title: string; rows: DiffRowView[]; emptyLabel: string };

export type DiffView = {
  available: boolean;
  /** Why there is no comparison: no baseline, another site, nothing stored. */
  unavailableLabel: string | null;
  header: DiffRowView[];
  warnings: string[];
  fixed: DiffGroupView;
  appeared: DiffGroupView;
  remaining: DiffGroupView;
  notRechecked: DiffGroupView;
  measured: DiffGroupView;
  /** Numbers describing the audit's own reach, printed as a description and not as a delta. */
  scope: DiffGroupView;
  search: DiffGroupView;
  performance: DiffGroupView;
  actions: DiffGroupView;
  disclaimer: string;
};

const LIMIT = 12;

const formatDate = (iso: string): string => formatReportDate(iso, 'ru');

const unavailable = (label: string, t: Translate): DiffView => {
  const group = (key: string): DiffGroupView => ({
    title: t(key),
    rows: [],
    emptyLabel: t('diff.none'),
  });
  return {
    available: false,
    unavailableLabel: label,
    header: [],
    warnings: [],
    fixed: group('diff.fixed'),
    appeared: group('diff.appeared'),
    remaining: group('diff.remaining'),
    notRechecked: group('diff.not_rechecked'),
    measured: group('diff.measured'),
    scope: group('diff.scope_metrics'),
    search: group('diff.search'),
    performance: group('diff.performance'),
    actions: group('diff.actions'),
    disclaimer: t('diff.disclaimer'),
  };
};

const findingLabel = (code: string, scope: string | null, t: Translate): string =>
  `${t(`finding.${code}.title`, code)}${scope === null ? '' : ` · ${pathOf(scope)}`}`;

/** Severity and confidence are stored as codes; the reader gets the words the report uses. */
const changeValue = (field: string, value: string, t: Translate): string => {
  if (field === 'scope') return t(`diff.scope.${value}`, value);
  if (field === 'severity' || field === 'confidence')
    return t(`diff.value.${field}.${value}`, value);
  return value;
};

/**
 * R12 on the page. The section answers four questions in order — what was fixed, what is new,
 * what is still open, and what this run did not look at — and the fourth is never folded into
 * the first. Below them, only numbers that two runs may honestly be compared on: a metric
 * whose denominator moved, a traffic window that overlaps the old one and a lab profile that
 * changed all say so instead of showing a delta.
 */
export function buildDiffView(
  current: AuditResult,
  previous: AuditResult | null,
  t: Translate,
): DiffView {
  if (previous === null) {
    return unavailable(t('diff.no_baseline'), t);
  }
  const diff: AuditDiff = diffAudits(previous, current);
  if (diff.relation !== 'same_host') {
    return unavailable(t('diff.different_host'), t);
  }

  const header: DiffRowView[] = [
    {
      label: t('diff.baseline'),
      // The date identifies the baseline for a reader; its ULID identifies it for storage.
      value:
        diff.previous.finished_at === null
          ? '—'
          : fill(t('diff.baseline_value'), { date: formatDate(diff.previous.finished_at) }),
      note: null,
    },
    {
      label: t('diff.schema'),
      value: `${diff.previous.schema_version} → ${diff.current.schema_version}`,
      note: diff.note_codes.includes('schema_differs') ? t('diff.note.schema_differs') : null,
    },
    {
      label: t('diff.coverage'),
      value: fill(t('diff.pages'), {
        previous: diff.previous.pages_fetched,
        current: diff.current.pages_fetched,
      }),
      note: diff.note_codes.includes('coverage_widened')
        ? t('diff.note.coverage_widened')
        : diff.note_codes.includes('coverage_narrowed')
          ? t('diff.note.coverage_narrowed')
          : null,
    },
  ];

  const warnings = diff.note_codes
    .filter((code) => code !== 'schema_differs')
    .map((code) => t(`diff.note.${code}`, ''))
    .filter((warning) => warning !== '');

  const byVerdict = (verdict: string): DiffRowView[] =>
    diff.findings
      .filter((entry) => entry.verdict === verdict)
      .slice(0, LIMIT)
      .map((entry) => ({
        label: findingLabel(entry.code, entry.title_scope, t),
        value:
          entry.verdict === 'changed'
            ? entry.changes
                .map((change) =>
                  fill(t('diff.change'), {
                    field: t(`diff.field.${change.field}`, change.field),
                    previous: changeValue(change.field, change.previous, t),
                    current: changeValue(change.field, change.current, t),
                  }),
                )
                .join('; ')
            : t(`diff.verdict.${entry.verdict}`),
        note:
          entry.not_rechecked_reason === null
            ? null
            : t(
                `diff.reason.${entry.not_rechecked_reason.split(':')[0]}`,
                entry.not_rechecked_reason,
              ),
      }));

  const changed = byVerdict('changed');
  const metricRow = (metric: AuditDiff['metrics'][number]): DiffRowView => ({
    label: t(`diff.metric.${metric.code}`, metric.code),
    value:
      metric.comparability === 'comparable'
        ? fill(t('diff.metric_value'), {
            previous: metric.previous ?? '—',
            current: metric.current ?? '—',
          })
        : t('diff.non_comparable'),
    note:
      metric.note_codes.length === 0
        ? null
        : metric.note_codes.map((code) => t(`diff.note.${code}`, code)).join('; '),
  });
  // Numbers about the site, and numbers about this run's own reach. The second group is never
  // laid out as progress: an audit that built 58 clusters where the last one built 63 measured
  // the demand differently, and the site did not lose anything.
  const measured: DiffRowView[] = diff.metrics
    .filter((metric) => (metric.kind ?? 'site_state') === 'site_state')
    .map(metricRow);
  const scope: DiffRowView[] = diff.metrics
    .filter((metric) => metric.kind === 'audit_scope')
    .map((metric) => ({
      ...metricRow(metric),
      value:
        metric.comparability === 'comparable'
          ? fill(t('diff.scope_value'), {
              previous: metric.previous ?? '—',
              current: metric.current ?? '—',
            })
          : t('diff.non_comparable'),
    }));

  /**
   * Clusters answer "what changed in the demand picture", not "how did the grouping move". The
   * matcher already folds a merge into one event; here the rows are only the substantive ones,
   * and when too little of the previous run could be matched, no row is printed at all — the
   * summary says the comparison is weak instead of listing reclustering as news.
   */
  const previousClusters = previous.search_intelligence.data?.clusters.length ?? 0;
  const matchedPrevious = new Set(
    diff.clusters
      .filter((entry) => entry.current_ids.length > 0)
      .flatMap((entry) => entry.previous_ids),
  ).size;
  const weakMatch =
    diff.note_codes.includes('cluster_algorithm_differs') ||
    (previousClusters > 0 &&
      matchedPrevious / previousClusters < diffPolicy.clusterConfidentMatchShare);
  const counts = {
    matched: diff.clusters.filter(
      (entry) => entry.previous_ids.length > 0 && entry.current_ids.length > 0,
    ).length,
    fresh: diff.clusters.filter((entry) => entry.state === 'new').length,
    gone: diff.clusters.filter((entry) => entry.state === 'disappeared').length,
    changed: diff.clusters.filter((entry) => ['changed', 'merged', 'split'].includes(entry.state))
      .length,
    unmatched: diff.clusters.filter(
      (entry) => entry.state === 'non_comparable' || entry.state === 'insufficient_match',
    ).length,
  };
  // A cluster rejected as research evidence is not the site's demand in either audit.
  const confirmedIds = (result: AuditResult): Set<string> =>
    new Set(
      (result.search_intelligence.data?.clusters ?? [])
        .filter((cluster) => cluster.relevance.status === 'confirmed')
        .map((cluster) => cluster.cluster_id),
    );
  const confirmedNow = confirmedIds(current);
  const confirmedBefore = confirmedIds(previous);
  const isClientCluster = (entry: AuditDiff['clusters'][number]): boolean =>
    entry.current_ids.length > 0
      ? entry.current_ids.some((id) => confirmedNow.has(id))
      : entry.previous_ids.some((id) => confirmedBefore.has(id));
  const seenRows = new Set<string>();
  /**
   * Пересборка кластеров — это механика измерения, а не новость про сайт: строка «вошёл в
   * другой кластер (кластеров до: 2, после: 1)» описывает, как аудит сгруппировал запросы в
   * этот раз. В клиентский отчёт идут только появившиеся и исчезнувшие кластеры; остальное
   * сворачивается в итоговую строку под таблицей.
   */
  const clientStates = new Set(['new', 'disappeared']);
  const search: DiffRowView[] = weakMatch
    ? []
    : diff.clusters
        .filter((entry) => clientStates.has(entry.state) && isClientCluster(entry))
        .filter((entry) => {
          const key = `${entry.label}|${entry.state}`;
          if (seenRows.has(key)) return false;
          seenRows.add(key);
          return true;
        })
        .slice(0, LIMIT)
        .map((entry) => ({
          label: entry.label,
          value: t(`diff.cluster.${entry.state}`),
          note:
            entry.previous_ids.length > 1 || entry.current_ids.length > 1
              ? fill(t('diff.cluster_parts'), {
                  previous: entry.previous_ids.length,
                  current: entry.current_ids.length,
                })
              : null,
        }));
  if (diff.clusters.length > 0) {
    search.push({
      label: t('diff.cluster_summary_label'),
      value: fill(t('diff.cluster_summary'), counts),
      note: weakMatch ? t('diff.cluster_weak_match') : null,
    });
  }

  // Samples that cannot be compared say so once; no speed number is printed as a change.
  const labUnreliable = diff.performance_comparability?.comparable === false;
  const performance: DiffRowView[] = diff.performance
    .filter((entry) => !(labUnreliable && entry.source === 'lab'))
    .filter((entry) => entry.comparability === 'comparable' && entry.previous !== entry.current)
    .slice(0, LIMIT)
    .map((entry) => ({
      label: `${entry.metric.toUpperCase()} · ${pathOf(entry.scope)}`,
      value: fill(t('diff.metric_value'), {
        previous: entry.previous ?? '—',
        current: entry.current ?? '—',
      }),
      note: t(`diff.performance_source.${entry.source}`),
    }));
  const performanceSkipped = diff.performance.filter(
    (entry) => entry.comparability !== 'comparable' && !(labUnreliable && entry.source === 'lab'),
  );
  if (labUnreliable) {
    performance.unshift({
      label: t('diff.performance_unreliable'),
      value: t('diff.non_comparable'),
      note: (diff.performance_comparability?.note_codes ?? [])
        .map((code) => t(`diff.note.${code}`, ''))
        .filter((label) => label !== '')
        .join('; '),
    });
  }
  if (performanceSkipped.length > 0) {
    performance.push({
      label: t('diff.performance_not_comparable'),
      value: String(performanceSkipped.length),
      note: [...new Set(performanceSkipped.flatMap((entry) => entry.note_codes))]
        .map((code) => t(`diff.note.${code}`, code))
        .join('; '),
    });
  }

  // One row per task title and state: three "clarify the landing" groups of the old plan are
  // one line with their findings added up, and a title with no words of its own is not printed.
  const actionRows = new Map<
    string,
    {
      label: string;
      state: string;
      resolved: number;
      open: number;
      unchecked: number;
      total: number;
    }
  >();
  for (const entry of diff.actions) {
    const label = t(entry.title_code, '');
    if (label === '') continue;
    const key = `${label}|${entry.state}`;
    const row = actionRows.get(key) ?? {
      label,
      state: entry.state,
      resolved: 0,
      open: 0,
      unchecked: 0,
      total: 0,
    };
    row.resolved += entry.findings_resolved;
    row.open += entry.findings_open;
    row.unchecked += entry.findings_not_rechecked;
    row.total += entry.findings_total;
    actionRows.set(key, row);
  }
  const actions: DiffRowView[] = [...actionRows.values()].map((row) => ({
    label: row.label,
    value: t(`diff.action.${row.state}`),
    note: fill(t('diff.action_counts'), {
      resolved: row.resolved,
      open: row.open,
      unchecked: row.unchecked,
      total: row.total,
    }),
  }));

  return {
    available: true,
    unavailableLabel: null,
    header,
    warnings,
    fixed: { title: t('diff.fixed'), rows: byVerdict('resolved'), emptyLabel: t('diff.none') },
    appeared: { title: t('diff.appeared'), rows: byVerdict('new'), emptyLabel: t('diff.none') },
    remaining: {
      title: t('diff.remaining'),
      rows: [...byVerdict('persistent'), ...changed],
      emptyLabel: t('diff.none'),
    },
    notRechecked: {
      title: t('diff.not_rechecked'),
      rows: byVerdict('not_rechecked'),
      emptyLabel: t('diff.none'),
    },
    measured: { title: t('diff.measured'), rows: measured, emptyLabel: t('diff.none') },
    scope: { title: t('diff.scope_metrics'), rows: scope, emptyLabel: t('diff.none') },
    search: { title: t('diff.search'), rows: search, emptyLabel: t('diff.none') },
    performance: {
      title: t('diff.performance'),
      rows:
        performance.length === 0
          ? performance
          : [...performance, { label: t('diff.performance_sample_note'), value: '', note: null }],
      emptyLabel: t('diff.none'),
    },
    actions: { title: t('diff.actions'), rows: actions, emptyLabel: t('diff.none') },
    disclaimer: t('diff.disclaimer'),
  };
}
