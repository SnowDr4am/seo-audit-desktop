import { z } from 'zod';
import { pageType } from './page.js';
import { isoTimestamp } from './primitives.js';

/**
 * `performance@1` (R9). Two sources kept apart all the way down: every metric row names its
 * source (`field` — real Chrome users at the 75th percentile, `lab` — one throttled cold load
 * in a local browser) and its own status. A metric nobody measured is a row that says so, never
 * a zero; a lab run carries an INP row only to state that a page load cannot measure it.
 */
export const performanceMetricCode = z.enum(['lcp', 'inp', 'cls', 'ttfb', 'fcp', 'tbt']);
export type PerformanceMetricCode = z.infer<typeof performanceMetricCode>;

export const performanceMetric = z.object({
  code: performanceMetricCode,
  source: z.enum(['field', 'lab']),
  status: z.enum(['measured', 'not_measured']),
  /** Milliseconds; unitless for CLS. `null` whenever `status` is not `measured`. */
  value: z.number().nullable(),
  /** Against the policy bands; `null` for a diagnostic metric or an unmeasured one. */
  rating: z.enum(['good', 'needs_improvement', 'poor']).nullable(),
  /** `lab_has_no_interaction`, `no_entry_reported`, `not_in_field_record`, … */
  reason_code: z.string().nullable().default(null),
  /** Only diagnostic in this source — TBT in the lab is not INP and carries no finding. */
  diagnostic: z.boolean().default(false),
});
export type PerformanceMetric = z.infer<typeof performanceMetric>;

export const labConditions = z.object({
  profile: z.string(),
  viewport: z.object({ width: z.number(), height: z.number() }),
  device_scale_factor: z.number(),
  cpu_slowdown: z.number(),
  download_kbps: z.number(),
  upload_kbps: z.number(),
  latency_ms: z.number(),
  cache: z.literal('cold'),
  observed_after_load_ms: z.number(),
});

export const labRun = z.object({
  url: z.string(),
  final_url: z.string().nullable(),
  http_status: z.number().int().nullable(),
  /** `home`, `landing`, `template_representative`, `render_anomaly`. */
  selection_reason: z.string(),
  template_id: z.string().nullable(),
  page_type: pageType,
  /**
   * `invalid`: the load finished, but what it produced is not a measurement of the page — it
   * never painted, lost its stylesheets or collapsed against a normal load of the same page.
   * Its metric rows are `not_measured` with `invalid_sample`; the raw numbers stay in evidence.
   */
  status: z.enum(['measured', 'failed', 'invalid']),
  error_code: z.string().nullable().default(null),
  /** `null` on runs stored before `lab_sample_validity@1`: assessed again when read. */
  validity: z
    .object({
      state: z.enum(['valid', 'invalid']),
      reason_codes: z.array(z.string()).default([]),
      policy_version: z.string(),
    })
    .nullable()
    .optional(),
  /** What the rendered document held when the metrics were read. `null` before it was recorded. */
  dom: z
    .object({ elements: z.number().int().nonnegative(), words: z.number().int().nonnegative() })
    .nullable()
    .optional(),
  measured_at: isoTimestamp.nullable(),
  metrics: z.array(performanceMetric).default([]),
  resources: z
    .array(
      z.object({
        type: z.enum(['document', 'script', 'stylesheet', 'image', 'font', 'media', 'other']),
        requests: z.number().int().nonnegative(),
        bytes: z.number().int().nonnegative(),
      }),
    )
    .default([]),
  total_bytes: z.number().int().nonnegative().default(0),
  requests: z.number().int().nonnegative().default(0),
  largest_images: z.array(z.object({ url: z.string(), bytes: z.number().int() })).default([]),
  largest_scripts: z.array(z.object({ url: z.string(), bytes: z.number().int() })).default([]),
  render_blocking: z.array(z.object({ url: z.string(), type: z.string() })).default([]),
  lcp_element: z.object({ tag: z.string(), url: z.string().nullable() }).nullable().default(null),
  /** Refused by the SSRF filter or the request cap; above zero the byte counts are a floor. */
  blocked_requests: z.number().int().nonnegative().default(0),
  evidence_id: z.string().nullable().default(null),
});
export type LabRun = z.infer<typeof labRun>;

export const fieldRecord = z.object({
  scope: z.enum(['origin', 'url']),
  key: z.string(),
  form_factor: z.enum(['PHONE', 'DESKTOP', 'ALL']),
  collection_period: z.object({ first_date: z.string(), last_date: z.string() }).nullable(),
  metrics: z.array(performanceMetric).default([]),
  evidence_id: z.string().nullable().default(null),
});
export type FieldRecord = z.infer<typeof fieldRecord>;

/**
 * Where a source stands. `provider_not_configured` is an ordinary, working state: the lab half
 * or the field half is simply not bound on this machine, and the section says which.
 */
export const sourceStatus = z.enum([
  'measured',
  'partial',
  'no_data',
  'provider_not_configured',
  'renderer_unavailable',
  'failed',
]);

/**
 * How much of the chosen lab sample is evidence. A score or a comparison built on lab numbers
 * reads this first: missing and invalid pages lower the coverage, they never read as good pages.
 */
export const labCoverage = z.object({
  selected: z.number().int().nonnegative(),
  valid: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  not_started: z.number().int().nonnegative(),
  state: z.enum(['complete', 'partial', 'none']),
  confidence: z.enum(['high', 'medium', 'low', 'none']),
});
export type LabCoverage = z.infer<typeof labCoverage>;

export const performanceData = z.object({
  version: z.string(),
  policy_version: z.string(),
  thresholds_version: z.string(),
  thresholds_source: z.string(),
  lab: z.object({
    provider: z.string().nullable(),
    status: sourceStatus,
    reason_code: z.string().nullable().default(null),
    conditions: labConditions.nullable(),
    runs: z.array(labRun).default([]),
    /** `null` before `lab_coverage@1`; `labCoverageOf` derives it for such audits. */
    coverage: labCoverage.nullable().optional(),
  }),
  field: z.object({
    provider: z.string().nullable(),
    status: sourceStatus,
    reason_code: z.string().nullable().default(null),
    /** Keys asked and answered with no record: too little traffic, or never seen. */
    no_data_keys: z.array(z.string()).default([]),
    records: z.array(fieldRecord).default([]),
  }),
  /** How the lab pages were chosen, and how much of the site stayed unmeasured. */
  sampling: z.object({
    budget: z.number().int().nonnegative(),
    candidates: z.number().int().nonnegative(),
    selected: z.number().int().nonnegative(),
    measured: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    /** Loaded, but the sample is not a measurement of the page (`lab_sample_validity@1`). */
    invalid: z.number().int().nonnegative().optional(),
    /** Selected but not started: the stage deadline arrived first. */
    not_started: z.number().int().nonnegative(),
    /** Crawled HTML pages no lab run looked at. */
    unmeasured_pages: z.number().int().nonnegative(),
    by_reason: z.record(z.number().int().nonnegative()).default({}),
  }),
  summary: z.object({
    lab_pages_measured: z.number().int().nonnegative(),
    field_records: z.number().int().nonnegative(),
    findings_total: z.number().int().nonnegative(),
    provider_requests: z.number().int().nonnegative(),
  }),
  disclaimer_code: z.literal('LAB_AND_FIELD_ARE_DIFFERENT_SOURCES'),
});
export type PerformanceData = z.infer<typeof performanceData>;
