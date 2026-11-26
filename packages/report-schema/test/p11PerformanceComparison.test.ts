import { describe, expect, it } from 'vitest';
import {
  diffAudits,
  parseAuditResult,
  performanceChangeViolationsOf,
  runReportQualityGates,
  type AuditDiff,
  type AuditResult,
} from '../src/index.js';
import { technicalDataFixture } from './cp1Fixture.js';
import { findingWith, minimalAuditResult } from './fixtures.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const HOME = 'https://example.com/';
const TOOL = 'https://example.com/ru/tool';

const page = (url: string): Record<string, unknown> => ({
  url,
  final_url: url,
  normalized_url: url,
  http_status: 200,
  redirect_chain: [],
  depth: 1,
  discovered_via: ['link'],
  discovered_from: null,
  template_id: url === HOME ? 'tpl-home' : 'tpl-tool',
  page_type: url === HOME ? 'home' : 'landing',
  page_type_confidence: 0.8,
  page_type_reasons: [],
  screenshot_ref: null,
  raw: null,
  rendered: null,
  indexable: { value: true, blocked_by: [], reason_code: null },
  robots: { state: 'allowed', rule: null, matched_user_agent: null },
  x_robots_tag: null,
  canonical: { raw: null, resolved: null, state: 'self', target_status: null },
  inlink_count: 1,
  outlink_count: 1,
  render: {
    state: 'not_selected',
    reason_code: null,
    diff_codes: [],
    error_code: null,
    duration_ms: null,
  },
  attempts: 1,
  duration_ms: 10,
  error_code: null,
  selection_reason: null,
});

const template = (id: string, label: string, urls: string[]): Record<string, unknown> => ({
  template_id: id,
  fingerprint: id,
  algorithm_version: 'fingerprint@1',
  label,
  page_type: 'landing',
  page_type_confidence: 0.8,
  page_type_reasons: [],
  url_patterns: [label],
  coverage: {
    observed: urls.length,
    discovered: urls.length,
    ratio: 1,
    rendered: 0,
    screenshots: 0,
  },
  indexable: urls.length,
  depth: { min: 1, max: 1, avg: 1 },
  inlinks: { min: 1, max: 1, avg: 1 },
  outlinks: { min: 1, max: 1, avg: 1 },
  characteristics: [],
  urls,
  representatives: [],
  findings: [],
  outliers: [],
  evidence_ids: [],
});

type Load = { cls: number; lcp: number; bytes: number; requests: number; stylesheetBytes?: number };

const NORMAL: Load = { cls: 0.46, lcp: 4400, bytes: 818_000, requests: 68 };
/** Stored before validity was recorded: `status: measured`, the stylesheet never finished. */
const COLLAPSED: Load = { cls: 0, lcp: 1384, bytes: 75_481, requests: 13, stylesheetBytes: 0 };

const metric = (code: string, value: number, poorAbove: number) => ({
  code,
  source: 'lab',
  status: 'measured',
  value,
  rating: value > poorAbove ? 'poor' : 'good',
  reason_code: null,
  diagnostic: code === 'fcp',
});

const run = (url: string, load: Load | 'failed'): Record<string, unknown> => ({
  url,
  final_url: load === 'failed' ? null : url,
  http_status: load === 'failed' ? null : 200,
  selection_reason: url === HOME ? 'home' : 'landing',
  template_id: url === HOME ? 'tpl-home' : 'tpl-tool',
  page_type: url === HOME ? 'home' : 'landing',
  status: load === 'failed' ? 'failed' : 'measured',
  error_code: load === 'failed' ? 'RENDER_FAILED' : null,
  measured_at: load === 'failed' ? null : '2026-09-15T00:00:00.000Z',
  metrics:
    load === 'failed'
      ? []
      : [
          metric('lcp', load.lcp, 4000),
          metric('cls', load.cls, 0.25),
          metric('fcp', load.lcp, 3000),
        ],
  resources:
    load === 'failed'
      ? []
      : [
          { type: 'document', requests: 1, bytes: 7_377 },
          { type: 'stylesheet', requests: 1, bytes: load.stylesheetBytes ?? 38_867 },
          { type: 'script', requests: Math.max(1, load.requests - 2), bytes: load.bytes - 50_000 },
        ],
  total_bytes: load === 'failed' ? 0 : load.bytes,
  requests: load === 'failed' ? 0 : load.requests,
  largest_images: [],
  largest_scripts: [],
  render_blocking: [],
  lcp_element: null,
  blocked_requests: 0,
  evidence_id: null,
});

const clsFinding = (id: string, urls: string[]) =>
  findingWith({
    id,
    code: 'PERFORMANCE.CLS.HIGH',
    section: 'performance',
    severity: urls.length > 1 ? 'high' : 'medium',
    confidence: urls.length > 1 ? 'high' : 'medium',
    systemic: urls.length > 1,
    scope:
      urls.length > 1
        ? { type: 'site', affected: { count: urls.length, total: urls.length, sample_urls: urls } }
        : { type: 'url', affected: { count: 1, total: 1, sample_urls: urls } },
  });

let counter = 0;
const audit = (loads: [Load | 'failed', Load | 'failed'], score: number): AuditResult => {
  counter += 1;
  const base = clone(minimalAuditResult()) as unknown as Record<string, unknown>;
  const runs = [run(HOME, loads[0]), run(TOOL, loads[1])];
  const poor = runs
    .filter((entry) => entry['status'] === 'measured')
    .filter((entry) =>
      (entry['metrics'] as { code: string; rating: string }[]).some(
        (row) => row.code === 'cls' && row.rating === 'poor',
      ),
    )
    .map((entry) => entry['url'] as string);
  const measured = runs.filter((entry) => entry['status'] === 'measured').length;
  return parseAuditResult({
    ...base,
    audit_id: `01J0000000000000000000P1${String(counter).padStart(2, '0')}`,
    target: { ...(base['target'] as Record<string, unknown>), host: 'example.com' },
    crawl_summary: {
      ...(base['crawl_summary'] as Record<string, unknown>),
      pages_fetched: 2,
      limited_by: 'not_limited',
    },
    page_inventory: { pages: [page(HOME), page(TOOL)] },
    technical: {
      status: 'ok',
      data: technicalDataFixture(),
      stage: 'TECHNICAL',
      completed_at: '2026-09-15T00:00:05.000Z',
    },
    templates: {
      templates: [template('tpl-home', '/', [HOME]), template('tpl-tool', '/ru/*', [TOOL])],
    },
    performance: {
      status: 'ok',
      stage: 'PERFORMANCE',
      completed_at: '2026-09-15T00:00:05.000Z',
      data: {
        version: 'performance@1',
        policy_version: 'performance@1',
        thresholds_version: 'web_dev_cwv@2024',
        thresholds_source: 'web.dev',
        lab: {
          provider: 'lab:chromium',
          status: measured === 2 ? 'measured' : 'partial',
          reason_code: null,
          conditions: {
            profile: 'mobile_slow_4g',
            viewport: { width: 412, height: 823 },
            device_scale_factor: 1.75,
            cpu_slowdown: 4,
            download_kbps: 1638,
            upload_kbps: 750,
            latency_ms: 150,
            cache: 'cold',
            observed_after_load_ms: 3000,
          },
          runs,
        },
        field: {
          provider: null,
          status: 'provider_not_configured',
          reason_code: 'provider_not_configured',
          no_data_keys: [],
          records: [],
        },
        sampling: {
          budget: 3,
          candidates: 2,
          selected: 2,
          measured,
          failed: 2 - measured,
          not_started: 0,
          unmeasured_pages: 0,
          by_reason: { home: 1, landing: 1 },
        },
        summary: {
          lab_pages_measured: measured,
          field_records: 0,
          findings_total: 1,
          provider_requests: 0,
        },
        disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
      },
    },
    findings: poor.length === 0 ? [] : [clsFinding(`f-cls-${counter}`, poor)],
    scores: {
      ...(base['scores'] as Record<string, unknown>),
      version: 'technical-health@3',
      axes: {
        technical: {
          value: score,
          status: 'ok',
          contributions: [
            {
              signal_code: 'PERFORMANCE.CLS.HIGH',
              raw: {},
              normalized: 1,
              weight: 1,
              delta: score - 100,
              evidence_ids: [],
            },
          ],
        },
      },
    },
  });
};

const performanceGate = (result: AuditResult, diff: AuditDiff | null) =>
  runReportQualityGates(result, { diff }).checks.find(
    (check) => check.code === 'performance_change_supported',
  )!;

describe('P1.1 · a speed comparison states only what both samples measured', () => {
  it('compares two valid measurements of the same pages', () => {
    const previous = audit([NORMAL, NORMAL], 64);
    const current = audit([NORMAL, { ...NORMAL, cls: 0.05, bytes: 790_000 }], 72);
    const diff = diffAudits(previous, current);

    expect(diff.performance_comparability).toEqual({ comparable: true, note_codes: [] });
    expect(
      diff.performance.find((entry) => entry.metric === 'cls' && entry.scope === TOOL),
    ).toMatchObject({ comparability: 'comparable', previous: 0.46, current: 0.05 });
    expect(diff.metrics.find((entry) => entry.code === 'technical')?.comparability).toBe(
      'comparable',
    );
    expect(performanceGate(current, diff).passed).toBe(true);
  });

  it('blocks every categorical change when the current sample did not load', () => {
    // 01M2JD52 against the run before it: CLS "fixed", Technical Health 64 → 90.
    const previous = audit([NORMAL, NORMAL], 64);
    const current = audit([COLLAPSED, 'failed'], 90);
    const diff = diffAudits(previous, current);

    expect(diff.performance_comparability?.comparable).toBe(false);
    expect(diff.performance_comparability?.note_codes).toEqual(
      expect.arrayContaining(['performance_sample_invalid_now', 'transfer_profile_differs']),
    );
    expect(diff.performance.filter((entry) => entry.comparability === 'comparable')).toEqual([]);
    expect(diff.metrics.find((entry) => entry.code === 'technical')).toMatchObject({
      comparability: 'non_comparable',
      note_codes: expect.arrayContaining(['performance_measurement_differs']),
    });
    const cls = diff.findings.filter((entry) => entry.code === 'PERFORMANCE.CLS.HIGH');
    expect(cls.map((entry) => entry.verdict)).not.toContain('resolved');
    expect(cls.map((entry) => entry.verdict)).not.toContain('changed');
    expect(diff.note_codes).toContain('performance_not_comparable');
    expect(performanceGate(current, diff).passed).toBe(false);
    expect(performanceGate(current, diff).detail).toContain('invalid_sample_counted');
  });

  it('blocks the change just as well when the invalid sample is the old one', () => {
    const previous = audit([COLLAPSED, NORMAL], 90);
    const current = audit([NORMAL, NORMAL], 64);
    const diff = diffAudits(previous, current);

    expect(diff.performance_comparability?.note_codes).toContain(
      'performance_sample_invalid_before',
    );
    expect(
      diff.performance.filter(
        (entry) => entry.scope === HOME && entry.comparability === 'comparable',
      ),
    ).toEqual([]);
    expect(
      diff.findings
        .filter((entry) => entry.section === 'performance')
        .map((entry) => entry.verdict),
    ).not.toEqual(expect.arrayContaining(['new']));
    expect(performanceGate(current, diff).passed).toBe(true);
  });

  it('fails performance_change_supported on a comparison that states a false improvement', () => {
    const previous = audit([NORMAL, NORMAL], 64);
    const current = audit([COLLAPSED, NORMAL], 90);
    const honest = diffAudits(previous, current);
    const tampered: AuditDiff = {
      ...honest,
      metrics: honest.metrics.map((entry) =>
        entry.code === 'technical'
          ? { ...entry, comparability: 'comparable', note_codes: [] }
          : entry,
      ),
      performance: honest.performance.map((entry) => ({
        ...entry,
        comparability: 'comparable',
        note_codes: [],
      })),
      findings: honest.findings.map((entry) =>
        entry.section === 'performance'
          ? { ...entry, verdict: 'resolved', not_rechecked_reason: null }
          : entry,
      ),
    };

    const violations = performanceChangeViolationsOf(tampered);
    expect(violations).toContain('technical_health_delta_stated');
    expect(violations.some((entry) => entry.startsWith('lab_delta_stated:'))).toBe(true);
    expect(violations.some((entry) => entry.startsWith('performance_verdict_stated:'))).toBe(true);
    expect(performanceChangeViolationsOf(honest)).toEqual([]);
    expect(performanceGate(current, tampered).passed).toBe(false);
    expect(runReportQualityGates(current, { diff: tampered }).status).toBe('inconsistent');
  });
});
