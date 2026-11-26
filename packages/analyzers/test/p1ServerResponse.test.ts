import { describe, expect, it } from 'vitest';
import type { LabPerformanceMeasurement } from '@scanner/shared';
import { analyzePerformance, type LabOutcome } from '../src/performance/analyze.js';
import { template } from './contentFixtures.js';

const lab = (url: string, ttfbMs: number): LabPerformanceMeasurement => ({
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
    ttfbMs,
    tbtMs: 120,
    domContentLoadedMs: 1500,
    loadMs: 2000,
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
});

const measured = (url: string, ttfbMs: number, templateId: string): LabOutcome => ({
  page: { url, reason: 'landing', templateId, pageType: 'landing' },
  measurement: lab(url, ttfbMs),
  errorCode: null,
  started: true,
});

let counter = 0;
const analyze = (outcomes: LabOutcome[]) =>
  analyzePerformance({
    sample: {
      selected: outcomes.map((outcome) => outcome.page),
      candidates: 10,
      unmeasuredPages: 7,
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
    templates: [template],
    seedUrl: 'https://a.example/',
    nextId: () => `ttfb${(counter += 1)}`,
    generatedAt: '2026-09-12T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  }).findings.find((finding) => finding.code === 'PERFORMANCE.TTFB.SLOW');

describe('P1 · server response time (TTFB)', () => {
  it('raises a systemic finding when every measured page answers past the policy line', () => {
    const finding = analyze([
      measured('https://a.example/', 982, 'tpl_home'),
      measured('https://a.example/ru/one', 979, 'tpl_landing'),
      measured('https://a.example/ru/two', 2772, 'tpl_landing'),
    ]);

    expect(finding).toBeDefined();
    expect(finding!.systemic).toBe(true);
    expect(finding!.severity).toBe('medium');
    expect(finding!.confidence).toBe('medium');
    expect(finding!.scope.affected).toMatchObject({ count: 3, total: 3 });
    const spread = finding!.facts.find((fact) => fact.code === 'performance.lab_ttfb_spread');
    expect(spread?.value).toEqual({
      affected: 3,
      measured: 3,
      median_ms: 982,
      min_ms: 979,
      max_ms: 2772,
      scope: 'site',
    });
    expect(finding!.inferences[0]?.code).toBe('performance.ttfb_slow_across_measured_pages');
  });

  it('keeps one slow page an isolated, low-confidence reading', () => {
    const finding = analyze([
      measured('https://a.example/', 300, 'tpl_home'),
      measured('https://a.example/ru/one', 350, 'tpl_landing'),
      measured('https://a.example/ru/two', 950, 'tpl_landing'),
    ]);

    expect(finding!.systemic).toBe(false);
    expect(finding!.severity).toBe('low');
    expect(finding!.confidence).toBe('low');
    expect(finding!.inferences[0]).toMatchObject({
      code: 'performance.ttfb_slow_on_some_measured_pages',
      contested: true,
    });
  });

  it('names the path to check and states no backend cause', () => {
    const finding = analyze([
      measured('https://a.example/', 982, 'tpl_home'),
      measured('https://a.example/ru/one', 979, 'tpl_landing'),
    ]);

    expect(finding!.recommendation?.code).toBe('performance.check_server_response');
    const codes = JSON.stringify([finding!.inferences, finding!.facts.map((fact) => fact.code)]);
    expect(codes).not.toMatch(/database|cdn|cache|query/i);
  });

  it('raises nothing inside the good band', () => {
    expect(
      analyze([
        measured('https://a.example/', 300, 'tpl_home'),
        measured('https://a.example/ru/one', 420, 'tpl_landing'),
      ]),
    ).toBeUndefined();
  });
});
