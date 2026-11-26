import { describe, expect, it } from 'vitest';
import type { FieldPerformanceAnswer, LabPerformanceMeasurement } from '@scanner/shared';
import {
  analyzePerformance,
  labMetricsOf,
  rateMetric,
  selectPerformanceSample,
  type LabOutcome,
  type SampledPage,
} from '../src/performance/analyze.js';
import { page, template, withRaw } from './contentFixtures.js';

const lab = (
  url: string,
  metrics: Partial<LabPerformanceMeasurement['metrics']> = {},
  extra: Partial<LabPerformanceMeasurement> = {},
): LabPerformanceMeasurement => ({
  url,
  finalUrl: url,
  status: 200,
  measuredAt: '2026-09-12T00:00:00.000Z',
  conditions: {
    profile: 'mobile_slow_4g',
    viewport: { width: 412, height: 823 },
    deviceScaleFactor: 1.75,
    cpuSlowdown: 4,
    downloadKbps: 1638,
    uploadKbps: 750,
    latencyMs: 150,
    cache: 'cold',
    observedAfterLoadMs: 3000,
  },
  metrics: {
    lcpMs: 1800,
    cls: 0.02,
    fcpMs: 1200,
    ttfbMs: 300,
    tbtMs: 120,
    domContentLoadedMs: 1500,
    loadMs: 2000,
    ...metrics,
  },
  lcpElement: null,
  resources: [{ type: 'script', requests: 4, bytes: 300_000 }],
  totalBytes: 800_000,
  requests: 20,
  largestImages: [],
  largestScripts: [],
  renderBlocking: [],
  blockedRequests: 0,
  durationMs: 4000,
  ...extra,
});

const sampled = (url: string): SampledPage => ({
  url,
  reason: 'home',
  templateId: 'tpl',
  pageType: 'home',
});

let counter = 0;
const analyze = (options: {
  outcomes?: LabOutcome[];
  field?: { key: string; answer: FieldPerformanceAnswer }[];
  fieldStatus?: 'measured' | 'provider_not_configured';
}) =>
  analyzePerformance({
    sample: {
      selected: (options.outcomes ?? []).map((outcome) => outcome.page),
      candidates: 10,
      unmeasuredPages: 8,
    },
    budget: 3,
    lab: {
      provider: 'lab:chromium',
      status: 'measured',
      reasonCode: null,
      outcomes: options.outcomes ?? [],
    },
    field: {
      provider: options.field === undefined ? null : 'crux',
      status:
        options.fieldStatus ??
        (options.field === undefined ? 'provider_not_configured' : 'measured'),
      reasonCode: options.field === undefined ? 'provider_not_configured' : null,
      outcomes: options.field ?? [],
    },
    providerRequests: options.field?.length ?? 0,
    templates: [template],
    seedUrl: 'https://a.example/',
    nextId: () => `id${(counter += 1)}`,
    generatedAt: '2026-09-12T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });

const measured = (
  url: string,
  metrics: Partial<LabPerformanceMeasurement['metrics']> = {},
  extra: Partial<LabPerformanceMeasurement> = {},
): LabOutcome => ({
  page: sampled(url),
  measurement: lab(url, metrics, extra),
  errorCode: null,
  started: true,
});

const field = (key: string, scope: 'url' | 'origin', p75: Record<string, number>) => ({
  key,
  answer: {
    state: 'ok' as const,
    record: {
      scope,
      key,
      formFactor: 'PHONE' as const,
      collectionPeriod: { firstDate: '2026-08-14', lastDate: '2026-09-10' },
      p75,
    },
  },
});

describe('performance@1 — lab and field as two sources', () => {
  it('lists INP in a lab run only to say a page load cannot measure it', () => {
    const inp = labMetricsOf(lab('https://a.example/')).find((metric) => metric.code === 'inp');

    expect(inp).toMatchObject({
      status: 'not_measured',
      value: null,
      reason_code: 'lab_has_no_interaction',
    });
  });

  it('rates against the published bands and never rates TBT as if it were INP', () => {
    expect(rateMetric('lcp', 2400)).toBe('good');
    expect(rateMetric('lcp', 3000)).toBe('needs_improvement');
    expect(rateMetric('lcp', 4200)).toBe('poor');
    expect(rateMetric('cls', 0.3)).toBe('poor');
    const tbt = labMetricsOf(lab('https://a.example/', { tbtMs: 900 })).find(
      (metric) => metric.code === 'tbt',
    );
    expect(tbt?.rating).toBeNull();
    expect(tbt?.diagnostic).toBe(true);
  });

  it('raises no finding on a page inside the bands', () => {
    const outcome = analyze({ outcomes: [measured('https://a.example/')] });

    expect(outcome.findings).toEqual([]);
    expect(outcome.data.sampling).toMatchObject({ measured: 1, unmeasured_pages: 8, budget: 3 });
    expect(outcome.data.field.status).toBe('provider_not_configured');
  });

  it('states a slow lab LCP as a contested reading of one throttled load', () => {
    const outcome = analyze({ outcomes: [measured('https://a.example/', { lcpMs: 5200 })] });
    const finding = outcome.findings.find((entry) => entry.code === 'PERFORMANCE.LCP.SLOW')!;

    expect(finding.severity).toBe('medium');
    expect(finding.confidence).toBe('medium');
    expect(finding.facts.map((fact) => [fact.code, fact.measured_by])).toEqual([
      ['performance.lab_lcp', 'crawler'],
    ]);
    expect(finding.inferences[0]).toMatchObject({
      code: 'performance.lcp_poor_in_one_throttled_load',
      contested: true,
    });
    expect(finding.evidence_ids.length).toBeGreaterThan(0);
  });

  it('shows both sources when they disagree, instead of choosing the convenient one', () => {
    const outcome = analyze({
      outcomes: [measured('https://a.example/', { lcpMs: 5200 })],
      field: [field('https://a.example', 'origin', { lcp: 2100, cls: 0.05 })],
    });
    const finding = outcome.findings.find((entry) => entry.code === 'PERFORMANCE.LCP.SLOW')!;

    expect(finding.facts.map((fact) => fact.code)).toEqual([
      'performance.lab_lcp',
      'performance.field_lcp_p75',
    ]);
    expect(finding.inferences[0]).toMatchObject({
      code: 'performance.field_and_lab_disagree',
      contested: true,
    });
  });

  it('raises severity only when real users are behind the number, and scopes an origin record to the site', () => {
    const outcome = analyze({
      outcomes: [measured('https://a.example/')],
      field: [field('https://a.example', 'origin', { inp: 650, lcp: 2000 })],
    });
    const inp = outcome.findings.find((entry) => entry.code === 'PERFORMANCE.INP.SLOW')!;

    expect(inp.severity).toBe('high');
    expect(inp.scope.type).toBe('site');
    expect(inp.facts).toHaveLength(1);
    expect(inp.facts[0]?.measured_by).toBe('provider');
    expect(
      outcome.data.field.records[0]?.metrics.find((metric) => metric.code === 'inp')?.source,
    ).toBe('field');
  });

  it('flags JavaScript past the policy line with the bytes and the heaviest files', () => {
    const outcome = analyze({
      outcomes: [
        measured(
          'https://a.example/',
          {},
          {
            resources: [{ type: 'script', requests: 30, bytes: 1_600_000 }],
            largestScripts: [{ url: 'https://a.example/vendor.js', bytes: 900_000 }],
          },
        ),
      ],
    });
    const finding = outcome.findings.find((entry) => entry.code === 'PERFORMANCE.JS.HEAVY')!;

    const value = finding.facts[0]?.value as { bytes: number; largest: string[] }[];
    expect(value[0]?.bytes).toBe(1_600_000);
    expect(value[0]?.largest).toEqual(['https://a.example/vendor.js']);
  });

  it('keeps every metric row on its own source and never merges lab into field', () => {
    const outcome = analyze({
      outcomes: [measured('https://a.example/')],
      field: [field('https://a.example', 'origin', { lcp: 2100 })],
      fieldStatus: 'measured',
    });

    const labSources = new Set(outcome.data.lab.runs[0]!.metrics.map((metric) => metric.source));
    const fieldSources = new Set(
      outcome.data.field.records[0]!.metrics.map((metric) => metric.source),
    );
    expect([...labSources]).toEqual(['lab']);
    expect([...fieldSources]).toEqual(['field']);
    // The same metric code exists on both sides with two different values; neither is averaged.
    const labLcp = outcome.data.lab.runs[0]!.metrics.find((metric) => metric.code === 'lcp');
    const fieldLcp = outcome.data.field.records[0]!.metrics.find((metric) => metric.code === 'lcp');
    expect(labLcp?.value).not.toBe(fieldLcp?.value);
  });

  it('states the throttling profile of a lab number in its own evidence', () => {
    const outcome = analyze({ outcomes: [measured('https://a.example/')] });
    const evidence = outcome.evidence.find((entry) => entry.type === 'performance_metric')!;
    const value = evidence.value as { conditions: { profile: string; cpu_slowdown?: number } };

    expect(evidence.source).toBe('rendered');
    expect(value.conditions).toMatchObject({
      profile: 'mobile_slow_4g',
      cpuSlowdown: 4,
      downloadKbps: 1638,
      cache: 'cold',
    });
  });

  it('records a page the deadline never reached as not started, not as measured', () => {
    const outcome = analyze({
      outcomes: [
        measured('https://a.example/'),
        {
          page: sampled('https://a.example/b'),
          measurement: null,
          errorCode: null,
          started: false,
        },
      ],
    });

    expect(outcome.data.sampling).toMatchObject({
      selected: 2,
      measured: 1,
      not_started: 1,
      failed: 0,
    });
    expect(outcome.data.lab.runs[1]).toMatchObject({
      status: 'failed',
      error_code: 'NOT_STARTED',
      metrics: [],
    });
  });
});

describe('performance sampling', () => {
  it('takes the entry page, the landings, then one page per template, within the budget', () => {
    const records = [
      withRaw(page('https://a.example/', { template_id: 't0', page_type: 'home' }), 'Главная'),
      withRaw(page('https://a.example/rent', { template_id: 't1' }), 'Аренда'),
      withRaw(page('https://a.example/catalog/1', { template_id: 'tpl' }), 'Карточка 1'),
      withRaw(page('https://a.example/catalog/2', { template_id: 'tpl' }), 'Карточка 2'),
      withRaw(
        page('https://a.example/hidden', {
          indexable: { value: false, blocked_by: ['meta'], reason_code: null },
        }),
        'Закрыто',
      ),
    ];
    const sample = selectPerformanceSample({
      pages: records,
      templates: [
        {
          ...template,
          urls: ['https://a.example/catalog/1', 'https://a.example/catalog/2'],
          representatives: [
            { url: 'https://a.example/catalog/2', reason_codes: [], findings: 0 },
          ] as never,
        },
      ],
      landings: ['https://a.example/rent', 'https://a.example/hidden'],
      seedUrl: 'https://a.example/',
      budget: 3,
    });

    expect(sample.selected.map((entry) => [entry.url, entry.reason])).toEqual([
      ['https://a.example/', 'home'],
      ['https://a.example/rent', 'landing'],
      ['https://a.example/catalog/2', 'template_representative'],
    ]);
    // A noindex page is not a candidate: search visitors never land on it.
    expect(sample.candidates).toBe(4);
    expect(sample.unmeasuredPages).toBe(1);
  });
});
