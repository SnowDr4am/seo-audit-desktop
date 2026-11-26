import { describe, expect, it } from 'vitest';
import type { CrawlCoverage, PerformanceData, TemplateCluster } from '@scanner/report-schema';
import type { LabPerformanceMeasurement } from '@scanner/shared';
import {
  analyzePerformance,
  type LabOutcome,
  type SampledPage,
} from '../src/performance/analyze.js';
import { scoreTechnicalHealth } from '../src/score/technicalHealth.js';
import { template } from './contentFixtures.js';

const HOME = 'https://tool.example/';
const TOOL_A = 'https://tool.example/ru/restore-photo';
const TOOL_B = 'https://tool.example/ru/enhance-photo';

const templates: TemplateCluster[] = [
  { ...template, template_id: 'tpl-home', fingerprint: 'tpl-home', label: '/' },
  { ...template, template_id: 'tpl-tool', fingerprint: 'tpl-tool', label: '/ru/*' },
];

/** A normal throttled load of a tool page: the shape the Lumee runs had. */
const lab = (
  url: string,
  metrics: Partial<LabPerformanceMeasurement['metrics']> = {},
  extra: Partial<LabPerformanceMeasurement> = {},
): LabPerformanceMeasurement => ({
  url,
  finalUrl: url,
  status: 200,
  measuredAt: '2026-09-15T00:00:00.000Z',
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
    lcpMs: 4400,
    cls: 0.46,
    fcpMs: 2500,
    ttfbMs: 950,
    tbtMs: 100,
    domContentLoadedMs: 3000,
    loadMs: 5000,
    ...metrics,
  },
  lcpElement: { tag: 'h1', url: null },
  resources: [
    { type: 'script', requests: 30, bytes: 390_000 },
    { type: 'font', requests: 4, bytes: 122_000 },
    { type: 'stylesheet', requests: 1, bytes: 38_867 },
    { type: 'document', requests: 1, bytes: 12_712 },
  ],
  totalBytes: 577_000,
  requests: 43,
  largestImages: [],
  largestScripts: [],
  renderBlocking: [],
  blockedRequests: 0,
  durationMs: 9000,
  dom: { elements: 900, words: 1100 },
  ...extra,
});

const normalHome = lab(
  HOME,
  { lcpMs: 2584, cls: 0.2771, fcpMs: 2584, ttfbMs: 1004 },
  { totalBytes: 818_372, requests: 68 },
);

/** The anomalous run of 01M2JD52: 75 KB, 13 requests, the stylesheet never finished, CLS 0. */
const collapsedHome = lab(
  HOME,
  { lcpMs: 1384, cls: 0, fcpMs: 1384, ttfbMs: 997, tbtMs: 0 },
  {
    resources: [
      { type: 'image', requests: 3, bytes: 54_936 },
      { type: 'script', requests: 8, bytes: 13_168 },
      { type: 'document', requests: 1, bytes: 7_377 },
      { type: 'stylesheet', requests: 1, bytes: 0 },
    ],
    totalBytes: 75_481,
    requests: 13,
    dom: { elements: 400, words: 280 },
  },
);

const page = (url: string): SampledPage => ({
  url,
  reason: url === HOME ? 'home' : 'landing',
  templateId: url === HOME ? 'tpl-home' : 'tpl-tool',
  pageType: url === HOME ? 'home' : 'landing',
});

const measured = (measurement: LabPerformanceMeasurement): LabOutcome => ({
  page: page(measurement.url),
  measurement,
  errorCode: null,
  started: true,
});

const failed = (url: string): LabOutcome => ({
  page: page(url),
  measurement: null,
  errorCode: 'RENDER_FAILED',
  started: true,
});

let counter = 0;
const analyze = (
  outcomes: LabOutcome[],
  extra: { previous?: PerformanceData; crawlWords?: Map<string, number> } = {},
) =>
  analyzePerformance({
    sample: {
      selected: outcomes.map((outcome) => outcome.page),
      candidates: 40,
      unmeasuredPages: 37,
    },
    budget: 3,
    lab: { provider: 'lab:chromium', status: 'measured', reasonCode: null, outcomes },
    field: {
      provider: null,
      status: 'provider_not_configured',
      reasonCode: 'provider_not_configured',
      outcomes: [],
    },
    providerRequests: 0,
    templates,
    seedUrl: HOME,
    ...extra,
    nextId: () => `id${(counter += 1)}`,
    generatedAt: '2026-09-15T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });

const crawl: CrawlCoverage = {
  discovered: 40,
  observed: 40,
  rendered: 5,
  ratio: 1,
  sampled: false,
};

const scoreOf = (analysis: ReturnType<typeof analyze>) =>
  scoreTechnicalHealth({
    findings: analysis.findings,
    coverage: crawl,
    indexablePages: 40,
    observedPages: 40,
    performanceState: 'measured',
    performanceCoverage: analysis.data.lab.coverage ?? null,
  });

describe('P1.1 · a lab sample is believed only after what it loaded is checked', () => {
  it('does not read a blank or failed render as a good CLS', () => {
    const blank = analyze([
      measured(lab(HOME, { cls: 0, lcpMs: 900, fcpMs: 900 }, { dom: { elements: 12, words: 0 } })),
    ]);
    const run = blank.data.lab.runs[0]!;

    expect(run.status).toBe('invalid');
    expect(run.validity?.reason_codes).toContain('blank_document');
    const cls = run.metrics.find((metric) => metric.code === 'cls')!;
    expect(cls).toMatchObject({ status: 'not_measured', value: null, rating: null });
    expect(cls.reason_code).toBe('invalid_sample');
    expect(blank.data.lab.status).toBe('failed');
    expect(blank.data.lab.coverage).toMatchObject({ valid: 0, state: 'none', confidence: 'none' });

    const failure = analyze([failed(HOME)]);
    expect(failure.data.lab.runs[0]!.metrics).toEqual([]);
    expect(
      [...blank.data.lab.runs, ...failure.data.lab.runs].flatMap((entry) =>
        entry.metrics.filter((metric) => metric.rating === 'good'),
      ),
    ).toEqual([]);
    expect(scoreOf(blank).confidence).toBe('low');
  });

  it('records an invalid sample as not measured, keeping its raw numbers only in evidence', () => {
    const analysis = analyze([measured(collapsedHome), failed(TOOL_A), measured(lab(TOOL_B))]);
    const home = analysis.data.lab.runs.find((run) => run.url === HOME)!;

    expect(home.status).toBe('invalid');
    expect(home.error_code).toBe('INVALID_SAMPLE');
    expect(home.validity).toMatchObject({
      state: 'invalid',
      reason_codes: ['stylesheets_not_loaded'],
      policy_version: 'lab_sample_validity@1',
    });
    expect(home.metrics.filter((metric) => metric.status === 'measured')).toEqual([]);
    expect(analysis.data.sampling).toMatchObject({ measured: 1, invalid: 1, failed: 1 });
    expect(analysis.data.lab).toMatchObject({ status: 'partial', reason_code: 'invalid_sample' });
    expect(analysis.data.lab.coverage).toMatchObject({
      selected: 3,
      valid: 1,
      state: 'partial',
      confidence: 'low',
    });
    const evidence = analysis.evidence.find((entry) => entry.id === home.evidence_id)!;
    expect(evidence.value).toMatchObject({ lab: { cls: 0 }, validity: { state: 'invalid' } });
    // No finding rests on the invalid page.
    expect(
      analysis.findings.flatMap((finding) => finding.scope.affected.sample_urls),
    ).not.toContain(HOME);
  });

  it('does not let a partial render raise Technical Health above the full measurement', () => {
    const full = analyze([measured(normalHome), measured(lab(TOOL_A)), measured(lab(TOOL_B))]);
    const partial = analyze([measured(collapsedHome), failed(TOOL_A), measured(lab(TOOL_B))]);

    expect(full.data.lab.runs.every((run) => run.status === 'measured')).toBe(true);
    const fullScore = scoreOf(full);
    const partialScore = scoreOf(partial);

    expect(partialScore.value).toBeLessThanOrEqual(fullScore.value);
    expect(fullScore.confidence).toBe('high');
    expect(partialScore.confidence).toBe('low');
    expect(partialScore.notes).toContain('score.performance_coverage_incomplete');
    expect(partialScore.performanceCoverage).toMatchObject({ valid: 1, selected: 3 });
  });

  it('lowers coverage for a page that was not measured instead of raising the score', () => {
    const both = analyze([measured(lab(TOOL_A)), measured(lab(TOOL_B))]);
    const one = analyze([measured(lab(TOOL_A)), failed(TOOL_B)]);

    expect(scoreOf(one).value).toBeLessThanOrEqual(scoreOf(both).value);
    expect(one.data.lab.coverage).toMatchObject({ valid: 1, selected: 2, state: 'partial' });
    expect(scoreOf(one).confidence).toBe('low');
    const cls = scoreOf(one).contributions.find(
      (row) => row.signal_code === 'PERFORMANCE.CLS.HIGH',
    )!;
    expect(cls.raw).toMatchObject({
      scope: 'site',
      lab_sample: { valid: 1, selected: 2, basis: 'unrefuted_on_incomplete_sample' },
    });
  });

  it('marks a load that collapsed against the same page before, or against its template, as invalid', () => {
    const previous = analyze([measured(normalHome), measured(lab(TOOL_A))]).data;
    // Stylesheets arrived this time: only the collapse against the previous load gives it away.
    const lightHome = lab(
      HOME,
      { lcpMs: 1384, cls: 0, fcpMs: 1384 },
      { totalBytes: 75_481, requests: 13 },
    );
    const lightTool = lab(
      TOOL_B,
      { cls: 0, lcpMs: 1200, fcpMs: 1200 },
      { totalBytes: 60_000, requests: 10 },
    );

    const analysis = analyze([measured(lightHome), measured(lab(TOOL_A)), measured(lightTool)], {
      previous,
      crawlWords: new Map([[TOOL_A, 1200]]),
    });
    const byUrl = new Map(analysis.data.lab.runs.map((run) => [run.url, run]));

    expect(byUrl.get(HOME)?.validity?.reason_codes).toEqual(['transfer_collapsed_vs_previous']);
    expect(byUrl.get(TOOL_B)?.validity?.reason_codes).toEqual(['transfer_collapsed_vs_template']);
    expect(byUrl.get(TOOL_A)?.status).toBe('measured');

    const empty = analyze([measured(lab(TOOL_A, {}, { dom: { elements: 400, words: 20 } }))], {
      crawlWords: new Map([[TOOL_A, 1200]]),
    });
    expect(empty.data.lab.runs[0]?.validity?.reason_codes).toEqual(['content_footprint_missing']);
  });

  it('keeps normal loads valid, so real regressions still reach the report', () => {
    const analysis = analyze([measured(normalHome), measured(lab(TOOL_A)), measured(lab(TOOL_B))], {
      previous: analyze([measured(normalHome), measured(lab(TOOL_A))]).data,
      crawlWords: new Map([
        [HOME, 296],
        [TOOL_A, 1201],
      ]),
    });

    expect(analysis.data.lab.runs.map((run) => run.validity?.state)).toEqual([
      'valid',
      'valid',
      'valid',
    ]);
    expect(analysis.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining(['PERFORMANCE.CLS.HIGH', 'PERFORMANCE.LCP.SLOW']),
    );
  });
});
