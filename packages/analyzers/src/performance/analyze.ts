import {
  CWV_THRESHOLDS_SOURCE,
  CWV_THRESHOLDS_VERSION,
  cwvThresholds,
  labSampleValidityPolicy,
  PERFORMANCE_POLICY_VERSION,
  payloadPolicy,
  serverResponsePolicy,
  type MetricThreshold,
} from '@scanner/config';
import {
  assessLabSample,
  coverageFromCounts,
  cwvSpreadOf,
  labConditionsKey,
  type Evidence,
  type FieldRecord,
  type Finding,
  type FindingCode,
  type LabRun,
  type PageRecord,
  type PageType,
  type PerformanceData,
  type PerformanceMetric,
  type PerformanceMetricCode,
  type TemplateCluster,
  type VerifiedFact,
} from '@scanner/report-schema';
import type {
  FieldMetricCode,
  FieldPerformanceAnswer,
  LabPerformanceMeasurement,
} from '@scanner/shared';
import { createFindingEmitter, SAMPLE_SIZE } from '../content/emit.js';

export const PERFORMANCE_ANALYSIS_VERSION = PERFORMANCE_POLICY_VERSION;

export type SampledPage = {
  url: string;
  reason: 'home' | 'landing' | 'template_representative' | 'render_anomaly';
  templateId: string | null;
  pageType: PageType;
};

/**
 * Which pages get a lab run. A throttled page load costs seconds, so the sample is small and
 * chosen, not drawn: the entry page, then the landings search mapped demand to, then one
 * representative per template (the widest templates first), then pages whose render already
 * looked wrong. Only fetched, indexable HTML pages are candidates — a page the index never
 * sees is not the one whose speed a visitor from search meets.
 */
export function selectPerformanceSample(input: {
  pages: PageRecord[];
  templates: TemplateCluster[];
  landings: string[];
  seedUrl: string;
  budget: number;
}): { selected: SampledPage[]; candidates: number; unmeasuredPages: number } {
  const candidates = new Map(
    input.pages
      .filter(
        (page) =>
          page.raw !== null &&
          page.http_status >= 200 &&
          page.http_status < 300 &&
          page.indexable.value,
      )
      .map((page) => [page.normalized_url, page] as const),
  );
  const chosen = new Map<string, SampledPage>();
  const take = (url: string, reason: SampledPage['reason']): void => {
    if (chosen.size >= input.budget || chosen.has(url)) return;
    const page = candidates.get(url);
    if (page === undefined) return;
    chosen.set(url, { url, reason, templateId: page.template_id, pageType: page.page_type });
  };

  take(input.seedUrl, 'home');
  for (const url of input.landings) take(url, 'landing');
  for (const template of [...input.templates].sort(
    (a, b) => b.coverage.observed - a.coverage.observed || (a.template_id < b.template_id ? -1 : 1),
  )) {
    const representative = template.representatives[0]?.url ?? template.urls[0];
    if (representative !== undefined) take(representative, 'template_representative');
  }
  for (const page of [...candidates.values()].sort((a, b) =>
    a.normalized_url < b.normalized_url ? -1 : 1,
  )) {
    if (page.render.diff_codes.length > 0 || page.render.state === 'failed') {
      take(page.normalized_url, 'render_anomaly');
    }
  }

  const selected = [...chosen.values()];
  return {
    selected,
    candidates: candidates.size,
    unmeasuredPages: Math.max(0, candidates.size - selected.length),
  };
}

const THRESHOLDS: Partial<Record<PerformanceMetricCode, MetricThreshold>> = cwvThresholds;

export const rateMetric = (
  code: PerformanceMetricCode,
  value: number,
): PerformanceMetric['rating'] => {
  const threshold = THRESHOLDS[code];
  if (threshold === undefined) return null;
  return value <= threshold.good ? 'good' : value > threshold.poor ? 'poor' : 'needs_improvement';
};

const row = (
  code: PerformanceMetricCode,
  source: 'lab' | 'field',
  value: number | null,
  missingReason: string,
  diagnostic = false,
): PerformanceMetric => ({
  code,
  source,
  status: value === null ? 'not_measured' : 'measured',
  value,
  rating: value === null || code === 'tbt' ? null : rateMetric(code, value),
  reason_code: value === null ? missingReason : null,
  diagnostic,
});

/** The metric rows of one lab run. INP is listed only to say the lab cannot have it. */
export function labMetricsOf(measurement: LabPerformanceMeasurement): PerformanceMetric[] {
  const metrics = measurement.metrics;
  return [
    row('lcp', 'lab', metrics.lcpMs, 'no_entry_reported'),
    row('cls', 'lab', metrics.cls, 'no_entry_reported'),
    row('ttfb', 'lab', metrics.ttfbMs, 'no_entry_reported'),
    row('fcp', 'lab', metrics.fcpMs, 'no_entry_reported', true),
    row('tbt', 'lab', metrics.tbtMs, 'no_entry_reported', true),
    row('inp', 'lab', null, 'lab_has_no_interaction'),
  ];
}

const FIELD_CODES: FieldMetricCode[] = ['lcp', 'inp', 'cls', 'ttfb', 'fcp'];

export type LabOutcome = {
  page: SampledPage;
  measurement: LabPerformanceMeasurement | null;
  errorCode: string | null;
  started: boolean;
  /** Why a page was never started: `BUDGET_EXHAUSTED`, `RENDERER_UNAVAILABLE`. */
  skipCode?: string;
};

export type FieldOutcome = { key: string; answer: FieldPerformanceAnswer };

export type PerformanceAnalysisInput = {
  sample: { selected: SampledPage[]; candidates: number; unmeasuredPages: number };
  budget: number;
  lab: {
    provider: string | null;
    status: PerformanceData['lab']['status'];
    reasonCode: string | null;
    outcomes: LabOutcome[];
  };
  field: {
    provider: string | null;
    status: PerformanceData['field']['status'];
    reasonCode: string | null;
    outcomes: FieldOutcome[];
  };
  providerRequests: number;
  templates: TemplateCluster[];
  seedUrl: string;
  /** The previous audit's lab section: a load that collapsed against it is not a measurement. */
  previous?: PerformanceData | null;
  /** Words the crawl read per URL, the footprint a rendered sample is held against. */
  crawlWords?: Map<string, number>;
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

export type PerformanceAnalysis = {
  data: PerformanceData;
  findings: Finding[];
  evidence: Evidence[];
};

/** Render-blocking files every one of the given runs loaded. */
const sharedRenderBlocking = (runs: LabRun[]): string[] => {
  const [first, ...rest] = runs.map(
    (run) => new Set(run.render_blocking.map((entry) => entry.url)),
  );
  if (first === undefined) return [];
  return [...first]
    .filter((url) => rest.every((set) => set.has(url)))
    .sort()
    .slice(0, SAMPLE_SIZE);
};

const FINDING_OF: Partial<Record<PerformanceMetricCode, FindingCode>> = {
  lcp: 'PERFORMANCE.LCP.SLOW',
  inp: 'PERFORMANCE.INP.SLOW',
  cls: 'PERFORMANCE.CLS.HIGH',
};

const medianOf = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
};

const slowServerRating = (rating: PerformanceMetric['rating']): boolean =>
  rating === 'poor' ||
  (serverResponsePolicy.affectedFrom === 'needs_improvement' && rating === 'needs_improvement');

/**
 * R9. Field and lab kept as two sources to the end. A finding is raised only past the policy's
 * `poor` line on a value that was actually measured, and it carries every measured value of
 * that metric from both sources — when they disagree the finding shows both and says so,
 * instead of choosing the convenient one. Severity rises only when real users (field) are
 * behind the number. No finding promises a ranking effect; the policy lines are the published
 * Web Vitals bands and this app's payload lines, each named in the section.
 */
export function analyzePerformance(input: PerformanceAnalysisInput): PerformanceAnalysis {
  const evidence: Evidence[] = [];
  const addEvidence = (
    url: string,
    source: Evidence['source'],
    value: unknown,
    at: string,
  ): string => {
    const id = input.nextId();
    evidence.push({ id, type: 'performance_metric', source, url, observed_at: at, value });
    return id;
  };

  const provisional: LabRun[] = input.lab.outcomes.map((outcome) => {
    const measurement = outcome.measurement;
    const base = {
      url: outcome.page.url,
      selection_reason: outcome.page.reason,
      template_id: outcome.page.templateId,
      page_type: outcome.page.pageType,
      validity: null,
    };
    if (measurement === null) {
      return {
        ...base,
        final_url: null,
        http_status: null,
        status: 'failed' as const,
        error_code:
          outcome.errorCode ??
          (outcome.started ? 'RENDER_FAILED' : (outcome.skipCode ?? 'NOT_STARTED')),
        measured_at: null,
        metrics: [],
        resources: [],
        total_bytes: 0,
        requests: 0,
        largest_images: [],
        largest_scripts: [],
        render_blocking: [],
        lcp_element: null,
        blocked_requests: 0,
        dom: null,
        evidence_id: null,
      };
    }
    return {
      ...base,
      final_url: measurement.finalUrl,
      http_status: measurement.status,
      status: 'measured' as const,
      error_code: null,
      measured_at: measurement.measuredAt,
      metrics: labMetricsOf(measurement),
      resources: measurement.resources,
      total_bytes: measurement.totalBytes,
      requests: measurement.requests,
      largest_images: measurement.largestImages,
      largest_scripts: measurement.largestScripts,
      render_blocking: measurement.renderBlocking,
      lcp_element: measurement.lcpElement,
      blocked_requests: measurement.blockedRequests,
      dom: measurement.dom ?? null,
      evidence_id: null,
    };
  });

  const conditions = input.lab.outcomes.find((outcome) => outcome.measurement !== null)?.measurement
    ?.conditions;
  const conditionsData: PerformanceData['lab']['conditions'] =
    conditions === undefined
      ? null
      : {
          profile: conditions.profile,
          viewport: conditions.viewport,
          device_scale_factor: conditions.deviceScaleFactor,
          cpu_slowdown: conditions.cpuSlowdown,
          download_kbps: conditions.downloadKbps,
          upload_kbps: conditions.uploadKbps,
          latency_ms: conditions.latencyMs,
          cache: conditions.cache,
          observed_after_load_ms: conditions.observedAfterLoadMs,
        };
  const previous = input.previous ?? null;
  const previousRuns =
    previous !== null &&
    conditionsData !== null &&
    labConditionsKey(previous.lab.conditions) === labConditionsKey(conditionsData)
      ? new Map(previous.lab.runs.map((run) => [run.url, run] as const))
      : new Map<string, LabRun>();

  /**
   * A sample is believed only after what it loaded is checked: the numbers of a page that never
   * painted or lost its stylesheets are ideal and describe nothing. An invalid sample keeps its
   * load profile for the report and its raw numbers in evidence; its metric rows say
   * `invalid_sample`, so no finding, score or comparison can read a value from them.
   */
  const runs: LabRun[] = provisional.map((run, index) => {
    const measurement = input.lab.outcomes[index]!.measurement;
    if (run.status !== 'measured' || measurement === null) return run;
    const assessment = assessLabSample(run, {
      peers: provisional,
      previous: previousRuns.get(run.url) ?? null,
      crawlWords: input.crawlWords?.get(run.url) ?? null,
    });
    const validity = { ...assessment, policy_version: labSampleValidityPolicy.version };
    const evidenceId = addEvidence(
      measurement.url,
      'rendered',
      {
        lab: measurement.metrics,
        conditions: measurement.conditions,
        total_bytes: measurement.totalBytes,
        validity: assessment,
      },
      measurement.measuredAt,
    );
    if (assessment.state === 'valid') return { ...run, validity, evidence_id: evidenceId };
    return {
      ...run,
      status: 'invalid' as const,
      error_code: 'INVALID_SAMPLE',
      validity,
      evidence_id: evidenceId,
      metrics: run.metrics.map((metric) => ({
        ...metric,
        status: 'not_measured' as const,
        value: null,
        rating: null,
        reason_code: metric.code === 'inp' ? metric.reason_code : 'invalid_sample',
      })),
    };
  });

  const records: FieldRecord[] = [];
  const noDataKeys: string[] = [];
  for (const outcome of input.field.outcomes) {
    if (outcome.answer.state === 'no_data') {
      noDataKeys.push(outcome.key);
      continue;
    }
    const record = outcome.answer.record;
    records.push({
      scope: record.scope,
      key: record.key,
      form_factor: record.formFactor,
      collection_period:
        record.collectionPeriod === null
          ? null
          : {
              first_date: record.collectionPeriod.firstDate,
              last_date: record.collectionPeriod.lastDate,
            },
      metrics: FIELD_CODES.map((code) =>
        row(code, 'field', record.p75[code] ?? null, 'not_in_field_record', code === 'fcp'),
      ),
      evidence_id: addEvidence(
        record.key,
        `provider:${input.field.provider ?? 'field'}`,
        { p75: record.p75, collection_period: record.collectionPeriod, scope: record.scope },
        input.generatedAt,
      ),
    });
  }

  const measuredRuns = runs.filter((run) => run.status === 'measured');
  const evidenceByUrl = new Map<string, string[]>();
  const note = (url: string, id: string | null): void => {
    if (id !== null) evidenceByUrl.set(url, [...(evidenceByUrl.get(url) ?? []), id]);
  };
  for (const run of measuredRuns) note(run.url, run.evidence_id);
  for (const record of records) {
    note(record.scope === 'url' ? record.key : input.seedUrl, record.evidence_id);
  }
  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: (url) => evidenceByUrl.get(url) ?? [],
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => measuredRuns.length,
  });

  const metricOf = (metrics: PerformanceMetric[], code: PerformanceMetricCode) =>
    metrics.find((metric) => metric.code === code && metric.status === 'measured');

  for (const [code, findingCode] of Object.entries(FINDING_OF) as [
    PerformanceMetricCode,
    FindingCode,
  ][]) {
    const labRows = measuredRuns
      .map((run) => ({ run, metric: metricOf(run.metrics, code) }))
      .filter(
        (entry): entry is { run: LabRun; metric: PerformanceMetric } => entry.metric !== undefined,
      );
    const fieldRows = records
      .map((record) => ({ record, metric: metricOf(record.metrics, code) }))
      .filter(
        (entry): entry is { record: FieldRecord; metric: PerformanceMetric } =>
          entry.metric !== undefined,
      );

    const labPoor = labRows.filter((entry) => entry.metric.rating === 'poor');
    const fieldPoor = fieldRows.filter((entry) => entry.metric.rating === 'poor');
    if (labPoor.length === 0 && fieldPoor.length === 0) continue;

    const disagree =
      (labPoor.length > 0 && fieldRows.some((entry) => entry.metric.rating === 'good')) ||
      (fieldPoor.length > 0 && labRows.some((entry) => entry.metric.rating === 'good'));
    const originOnly =
      labPoor.length === 0 && fieldPoor.every((entry) => entry.record.scope === 'origin');

    const facts: VerifiedFact[] = [];
    if (labRows.length > 0) {
      facts.push({
        kind: 'VERIFIED_FACT',
        code: `performance.lab_${code}`,
        value: labRows
          .map((entry) => ({
            url: entry.run.url,
            value: entry.metric.value,
            rating: entry.metric.rating,
          }))
          .slice(0, SAMPLE_SIZE),
        measured_by: 'crawler',
        evidence_ids: labRows
          .map((entry) => entry.run.evidence_id)
          .filter((id): id is string => id !== null),
      });
    }
    if (fieldRows.length > 0) {
      facts.push({
        kind: 'VERIFIED_FACT',
        code: `performance.field_${code}_p75`,
        value: fieldRows
          .map((entry) => ({
            key: entry.record.key,
            scope: entry.record.scope,
            value: entry.metric.value,
            rating: entry.metric.rating,
            period: entry.record.collection_period?.last_date ?? null,
          }))
          .slice(0, SAMPLE_SIZE),
        measured_by: 'provider',
        evidence_ids: fieldRows
          .map((entry) => entry.record.evidence_id)
          .filter((id): id is string => id !== null),
      });
    }

    /**
     * The same poor value on every measured page, or on every measured page of one template, is
     * a reproduced result rather than one throttled load. Its confidence rests on the spread
     * that was measured; what causes it is not claimed, only the shared template and the
     * render-blocking files all the poor pages loaded are named as where to look.
     */
    const spread = code === 'lcp' || code === 'cls' ? cwvSpreadOf(runs, code) : null;
    const systemic = spread !== null && spread.systemic && labPoor.length > 0 && !disagree;
    if (systemic) {
      facts.push({
        kind: 'VERIFIED_FACT',
        code: `performance.lab_${code}_spread`,
        value: {
          poor: spread.poor,
          measured: spread.measured,
          scope: spread.scope,
          templates_measured: spread.templatesMeasured,
          templates: spread.poorTemplates,
          shared_render_blocking: sharedRenderBlocking(labPoor.map((entry) => entry.run)),
        },
        measured_by: 'crawler',
        evidence_ids: labPoor
          .map((entry) => entry.run.evidence_id)
          .filter((id): id is string => id !== null),
      });
    }

    emit(findingCode, {
      urls: [
        ...labPoor.map((entry) => entry.run.url),
        ...fieldPoor.map((entry) =>
          entry.record.scope === 'url' ? entry.record.key : input.seedUrl,
        ),
      ],
      siteWide: originOnly,
      systemic,
      // Systemic on one template is not systemic on the site: two poor pages of one template
      // prove that template, and the rest of the site was never measured.
      ...(systemic && spread.scope === 'template' && spread.poorTemplates.length === 1
        ? { templateId: spread.poorTemplates[0]! }
        : {}),
      ...(fieldPoor.length > 0 || systemic ? { severity: 'high' as const } : {}),
      confidence: (fieldPoor.length > 0 || systemic) && !disagree ? 'high' : 'medium',
      facts,
      inference: disagree
        ? {
            code: 'performance.field_and_lab_disagree',
            basedOn: facts.map((entry) => entry.code),
            contested: true,
          }
        : {
            code:
              fieldPoor.length > 0
                ? `performance.${code}_poor_for_real_visitors`
                : systemic
                  ? `performance.${code}_poor_across_${spread.scope === 'site' ? 'measured_pages' : 'template'}`
                  : `performance.${code}_poor_in_one_throttled_load`,
            basedOn: facts.map((entry) => entry.code),
            contested: fieldPoor.length === 0 && !systemic,
          },
      recommendation: { code: `performance.fix_${code}` },
    });
  }

  /**
   * Server response time from its own policy line. A slow answer on every measured page is a
   * systemic signal by measurement; what makes the server slow — cache, rendering, a backend
   * call — is not measured, so the finding names the path to check and never a cause.
   */
  {
    const labRows = measuredRuns
      .map((run) => ({ run, metric: metricOf(run.metrics, 'ttfb') }))
      .filter(
        (entry): entry is { run: LabRun; metric: PerformanceMetric } =>
          entry.metric !== undefined && entry.metric.value !== null,
      );
    const fieldRows = records
      .map((record) => ({ record, metric: metricOf(record.metrics, 'ttfb') }))
      .filter(
        (entry): entry is { record: FieldRecord; metric: PerformanceMetric } =>
          entry.metric !== undefined,
      );
    const labSlow = labRows.filter((entry) => slowServerRating(entry.metric.rating));
    const fieldSlow = fieldRows.filter((entry) => slowServerRating(entry.metric.rating));

    if (labSlow.length > 0 || fieldSlow.length > 0) {
      const disagree =
        (labSlow.length > 0 && fieldRows.some((entry) => entry.metric.rating === 'good')) ||
        (fieldSlow.length > 0 && labRows.some((entry) => entry.metric.rating === 'good'));
      const measuredTemplates = new Set(
        labRows.map((entry) => entry.run.template_id).filter((id): id is string => id !== null),
      );
      const slowTemplates = new Set(
        labSlow.map((entry) => entry.run.template_id).filter((id): id is string => id !== null),
      );
      const systemic =
        !disagree &&
        labRows.length >= serverResponsePolicy.minMeasuredPages &&
        labSlow.length / labRows.length >= serverResponsePolicy.minAffectedShare;
      const scope = !systemic
        ? 'isolated'
        : measuredTemplates.size >= serverResponsePolicy.minTemplatesForSite
          ? 'site'
          : 'template';
      const values = labRows.map((entry) => entry.metric.value!);

      const facts: VerifiedFact[] = [];
      if (labRows.length > 0) {
        facts.push(
          {
            kind: 'VERIFIED_FACT',
            code: 'performance.lab_ttfb',
            value: labRows
              .map((entry) => ({
                url: entry.run.url,
                value: entry.metric.value,
                rating: entry.metric.rating,
              }))
              .slice(0, SAMPLE_SIZE),
            measured_by: 'crawler',
            evidence_ids: labRows
              .map((entry) => entry.run.evidence_id)
              .filter((id): id is string => id !== null),
          },
          {
            kind: 'VERIFIED_FACT',
            code: 'performance.lab_ttfb_spread',
            value: {
              affected: labSlow.length,
              measured: labRows.length,
              median_ms: medianOf(values),
              min_ms: Math.min(...values),
              max_ms: Math.max(...values),
              scope,
            },
            measured_by: 'crawler',
            evidence_ids: labSlow
              .map((entry) => entry.run.evidence_id)
              .filter((id): id is string => id !== null),
          },
        );
      }
      if (fieldRows.length > 0) {
        facts.push({
          kind: 'VERIFIED_FACT',
          code: 'performance.field_ttfb_p75',
          value: fieldRows
            .map((entry) => ({
              key: entry.record.key,
              scope: entry.record.scope,
              value: entry.metric.value,
              rating: entry.metric.rating,
              period: entry.record.collection_period?.last_date ?? null,
            }))
            .slice(0, SAMPLE_SIZE),
          measured_by: 'provider',
          evidence_ids: fieldRows
            .map((entry) => entry.record.evidence_id)
            .filter((id): id is string => id !== null),
        });
      }

      const fieldBacked = fieldSlow.length > 0 && !disagree;
      emit('PERFORMANCE.TTFB.SLOW', {
        urls: [
          ...labSlow.map((entry) => entry.run.url),
          ...fieldSlow.map((entry) =>
            entry.record.scope === 'url' ? entry.record.key : input.seedUrl,
          ),
        ],
        siteWide:
          labSlow.length === 0 && fieldSlow.every((entry) => entry.record.scope === 'origin'),
        systemic,
        ...(scope === 'template' && slowTemplates.size === 1
          ? { templateId: [...slowTemplates][0]! }
          : {}),
        severity: fieldSlow.some((entry) => entry.metric.rating === 'poor')
          ? 'high'
          : systemic ||
              fieldSlow.length > 0 ||
              labSlow.some((entry) => entry.metric.rating === 'poor')
            ? 'medium'
            : 'low',
        // The lab adds its emulated round trip to every first byte, so a lab-only reading is
        // held at medium even when it repeats on every page; real visitors can raise it.
        confidence: fieldBacked ? 'high' : systemic ? 'medium' : 'low',
        facts,
        inference: disagree
          ? {
              code: 'performance.field_and_lab_disagree',
              basedOn: facts.map((entry) => entry.code),
              contested: true,
            }
          : {
              code: fieldBacked
                ? 'performance.ttfb_poor_for_real_visitors'
                : systemic
                  ? `performance.ttfb_slow_across_${scope === 'site' ? 'measured_pages' : 'template'}`
                  : 'performance.ttfb_slow_on_some_measured_pages',
              basedOn: facts.map((entry) => entry.code),
              contested: !fieldBacked && !systemic,
            },
        recommendation: { code: 'performance.check_server_response' },
      });
    }
  }

  const payload = (
    findingCode: FindingCode,
    type: 'script' | 'image',
    limit: number,
    largest: (run: LabRun) => { url: string; bytes: number }[],
  ): void => {
    const heavy = measuredRuns
      .map((run) => ({
        run,
        bytes: run.resources.find((entry) => entry.type === type)?.bytes ?? 0,
      }))
      .filter((entry) => entry.bytes > limit);
    emit(findingCode, {
      urls: heavy.map((entry) => entry.run.url),
      confidence: 'high',
      facts: [
        {
          kind: 'VERIFIED_FACT',
          code: `performance.lab_${type}_bytes`,
          value: heavy
            .map((entry) => ({
              url: entry.run.url,
              bytes: entry.bytes,
              limit,
              largest: largest(entry.run)
                .slice(0, 3)
                .map((item) => item.url),
            }))
            .slice(0, SAMPLE_SIZE),
          measured_by: 'crawler',
          evidence_ids: heavy
            .map((entry) => entry.run.evidence_id)
            .filter((id): id is string => id !== null),
        },
      ],
      inference: {
        code: `performance.${type}_payload_over_policy_line`,
        basedOn: [`performance.lab_${type}_bytes`],
      },
      recommendation: { code: `performance.reduce_${type}_payload` },
    });
  };
  payload(
    'PERFORMANCE.JS.HEAVY',
    'script',
    payloadPolicy.jsHeavyBytes,
    (run) => run.largest_scripts,
  );
  payload(
    'PERFORMANCE.IMAGE.HEAVY',
    'image',
    payloadPolicy.imageHeavyBytes,
    (run) => run.largest_images,
  );

  const byReason: Record<string, number> = {};
  for (const page of input.sample.selected)
    byReason[page.reason] = (byReason[page.reason] ?? 0) + 1;

  const invalidRuns = runs.filter((run) => run.status === 'invalid').length;
  const failedRuns = input.lab.outcomes.filter(
    (outcome) => outcome.started && outcome.measurement === null,
  ).length;
  const notStarted = input.lab.outcomes.filter((outcome) => !outcome.started).length;
  // An invalid sample is a page the lab did not measure, whatever state the loop reported.
  const labMeasuredStates = new Set(['measured', 'partial', 'failed']);
  const labStatus: PerformanceData['lab']['status'] =
    invalidRuns > 0 && labMeasuredStates.has(input.lab.status)
      ? measuredRuns.length === 0
        ? 'failed'
        : 'partial'
      : input.lab.status;
  const labReason =
    labStatus !== input.lab.status || (invalidRuns > 0 && input.lab.reasonCode === null)
      ? (input.lab.reasonCode ?? 'invalid_sample')
      : input.lab.reasonCode;

  return {
    data: {
      version: PERFORMANCE_ANALYSIS_VERSION,
      policy_version: PERFORMANCE_POLICY_VERSION,
      thresholds_version: CWV_THRESHOLDS_VERSION,
      thresholds_source: CWV_THRESHOLDS_SOURCE,
      lab: {
        provider: input.lab.provider,
        status: labStatus,
        reason_code: labReason,
        conditions: conditionsData,
        runs,
        coverage:
          input.lab.provider === null
            ? null
            : coverageFromCounts({
                selected: input.sample.selected.length,
                valid: measuredRuns.length,
                invalid: invalidRuns,
                failed: failedRuns,
                notStarted,
              }),
      },
      field: {
        provider: input.field.provider,
        status: input.field.status,
        reason_code: input.field.reasonCode,
        no_data_keys: noDataKeys,
        records,
      },
      sampling: {
        budget: input.budget,
        candidates: input.sample.candidates,
        selected: input.sample.selected.length,
        measured: measuredRuns.length,
        invalid: invalidRuns,
        failed: failedRuns,
        not_started: notStarted,
        unmeasured_pages: input.sample.unmeasuredPages,
        by_reason: byReason,
      },
      summary: {
        lab_pages_measured: measuredRuns.length,
        field_records: records.length,
        findings_total: findings.length,
        provider_requests: input.providerRequests,
      },
      disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
    },
    findings,
    evidence,
  };
}
