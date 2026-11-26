import {
  labCoverageOf,
  labRunValidityOf,
  type AuditResult,
  type PerformanceMetric,
} from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { pathOf } from './searchViewModel.js';

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

export type MetricCellView = {
  code: string;
  label: string;
  /** "3,1 с", "0,31", or the reason it was not measured. */
  value: string;
  rating: string | null;
  ratingLabel: string | null;
  measured: boolean;
  diagnostic: boolean;
  /** Set for a lab diagnostic (TBT): a number that carries no rating and no finding. */
  diagnosticLabel: string | null;
};

export type LabRunView = {
  url: string;
  path: string;
  reasonLabel: string;
  statusLabel: string;
  metrics: MetricCellView[];
  weightLabel: string | null;
  resources: string[];
  renderBlocking: string[];
  largest: string[];
};

export type FieldRecordView = {
  key: string;
  scopeLabel: string;
  periodLabel: string | null;
  metrics: MetricCellView[];
};

export type PerformanceView = {
  available: boolean;
  statusLabel: string;
  unavailableLabel: string | null;
  labStatusLabel: string;
  fieldStatusLabel: string;
  conditionsLabel: string | null;
  samplingLabel: string | null;
  /** Set when some selected pages gave no valid measurement: what the lab numbers stand on. */
  coverageLabel: string | null;
  samplingReasons: string[];
  labRuns: LabRunView[];
  fieldRecords: FieldRecordView[];
  thresholdsLabel: string;
  disclaimer: string;
};

const LABEL: Record<string, string> = {
  lcp: 'LCP',
  inp: 'INP',
  cls: 'CLS',
  ttfb: 'TTFB',
  fcp: 'FCP',
  tbt: 'TBT',
};

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1).replace('.', ',')} с`;
const kilobytes = (bytes: number): string => `${Math.round(bytes / 1024)} КБ`;

function metricView(metric: PerformanceMetric, t: Translate): MetricCellView {
  const measured = metric.status === 'measured' && metric.value !== null;
  return {
    code: metric.code,
    label: LABEL[metric.code] ?? metric.code,
    value: !measured
      ? t(
          `performance.not_measured.${metric.reason_code ?? 'unknown'}`,
          t('performance.not_measured'),
        )
      : metric.code === 'cls'
        ? metric.value!.toFixed(2).replace('.', ',')
        : metric.value! >= 1000
          ? seconds(metric.value!)
          : `${Math.round(metric.value!)} мс`,
    rating: metric.rating,
    ratingLabel: metric.rating === null ? null : t(`performance.rating.${metric.rating}`),
    measured,
    diagnostic: metric.diagnostic,
    diagnosticLabel: metric.diagnostic ? t('performance.diagnostic') : null,
  };
}

/**
 * R9 on the page. Lab and field are printed as two tables that never share a row; a metric
 * nobody measured prints why, and the section that measured nothing says "not measured"
 * rather than showing a fast site.
 */
export function buildPerformanceView(result: AuditResult, t: Translate): PerformanceView {
  const section = result.performance;
  const data = section.data;
  const base = {
    thresholdsLabel: t('performance.thresholds'),
    disclaimer: t('performance.disclaimer'),
  };

  if (data === null) {
    return {
      ...base,
      available: false,
      statusLabel: t(`status.${section.status}`),
      unavailableLabel:
        section.status === 'not_implemented' ||
        section.reason_code === undefined ||
        section.reason_code === 'not_implemented_in_checkpoint'
          ? t('performance.not_checked')
          : `${t('performance.not_checked')}: ${t(`reason.${section.reason_code}`).toLowerCase()}`,
      labStatusLabel: t('performance.source.not_run'),
      fieldStatusLabel: t('performance.source.not_run'),
      conditionsLabel: null,
      samplingLabel: null,
      coverageLabel: null,
      samplingReasons: [],
      labRuns: [],
      fieldRecords: [],
    };
  }

  const conditions = data.lab.conditions;
  const sampling = data.sampling;
  const coverage = labCoverageOf(data);
  const runs = data.lab.runs;
  /**
   * A stored run from before sample validity was recorded is judged again here, so a load that
   * lost its stylesheets never prints as a fast page — whatever the stored status says.
   */
  const validityOf = (run: (typeof runs)[number]) => labRunValidityOf(run, runs);
  return {
    ...base,
    available: true,
    statusLabel: t(`status.${section.status}`),
    unavailableLabel: null,
    labStatusLabel: t(`performance.source.${data.lab.status}`),
    fieldStatusLabel: t(`performance.source.${data.field.status}`),
    conditionsLabel:
      conditions === null
        ? null
        : fill(t('performance.conditions'), {
            width: conditions.viewport.width,
            cpu: conditions.cpu_slowdown,
            down: (conditions.download_kbps / 1024).toFixed(1).replace('.', ','),
            latency: conditions.latency_ms,
            observed: seconds(conditions.observed_after_load_ms),
          }),
    samplingLabel: fill(t('performance.sampling'), {
      measured: coverage?.valid ?? sampling.measured,
      selected: sampling.selected,
      budget: sampling.budget,
      unmeasured: sampling.unmeasured_pages,
      failed: Math.max(0, sampling.selected - (coverage?.valid ?? sampling.measured)),
    }),
    coverageLabel:
      coverage === null || coverage.selected === 0 || coverage.state === 'complete'
        ? null
        : fill(t('performance.coverage_incomplete'), {
            valid: coverage.valid,
            selected: coverage.selected,
          }),
    samplingReasons: Object.entries(sampling.by_reason).map(
      ([reason, count]) => `${t(`performance.reason.${reason}`, reason)}: ${count}`,
    ),
    labRuns: data.lab.runs.map((run) => {
      const validity = validityOf(run);
      const invalid = run.status !== 'failed' && validity.state === 'invalid';
      return {
        url: run.url,
        path: pathOf(run.url),
        reasonLabel: t(`performance.reason.${run.selection_reason}`, run.selection_reason),
        statusLabel: invalid
          ? fill(t('performance.run.invalid'), {
              reasons: validity.reason_codes
                .map((code) => t(`performance.invalid.${code}`, t('performance.invalid.other')))
                .filter((label, index, all) => all.indexOf(label) === index)
                .join('; '),
            })
          : run.status === 'measured'
            ? t('performance.run.measured')
            : fill(t('performance.run.failed'), {
                code: t(`error.${run.error_code}`, run.error_code ?? ''),
              }),
        metrics: run.metrics.map((metric) =>
          invalid
            ? metricView(
                {
                  ...metric,
                  status: 'not_measured',
                  value: null,
                  rating: null,
                  reason_code: metric.code === 'inp' ? metric.reason_code : 'invalid_sample',
                },
                t,
              )
            : metricView(metric, t),
        ),
        weightLabel:
          run.status !== 'failed'
            ? fill(t('performance.weight'), {
                total: kilobytes(run.total_bytes),
                requests: run.requests,
              }) + (run.blocked_requests > 0 ? ` · ${t('performance.weight_floor')}` : '')
            : null,
        resources: run.resources
          .filter((row) => row.bytes > 0)
          .map(
            (row) => `${t(`performance.resource.${row.type}`, row.type)}: ${kilobytes(row.bytes)}`,
          ),
        renderBlocking: run.render_blocking.map((entry) => pathOf(entry.url)),
        largest: [...run.largest_images.slice(0, 2), ...run.largest_scripts.slice(0, 2)].map(
          (entry) => `${pathOf(entry.url)} — ${kilobytes(entry.bytes)}`,
        ),
      };
    }),
    fieldRecords: data.field.records.map((record) => ({
      key: record.key,
      scopeLabel: t(`performance.field_scope.${record.scope}`),
      periodLabel:
        record.collection_period === null
          ? null
          : `${record.collection_period.first_date} — ${record.collection_period.last_date}`,
      metrics: record.metrics.map((metric) => metricView(metric, t)),
    })),
  };
}
