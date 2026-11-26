import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  parseStoredAuditResult,
  safeParseAuditResult,
  type AuditResult,
  type PerformanceData,
} from '../src/index.js';
import { minimalAuditResult } from './fixtures.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const data = (overrides: Partial<PerformanceData> = {}): PerformanceData => ({
  version: 'performance@1',
  policy_version: 'performance@1',
  thresholds_version: 'web_dev_cwv@2024',
  thresholds_source: 'web.dev',
  lab: {
    provider: 'lab:chromium',
    status: 'measured',
    reason_code: null,
    conditions: null,
    runs: [
      {
        url: 'https://example.com/',
        final_url: 'https://example.com/',
        http_status: 200,
        selection_reason: 'home',
        template_id: null,
        page_type: 'home',
        status: 'measured',
        error_code: null,
        measured_at: '2026-09-12T00:00:00.000Z',
        metrics: [
          {
            code: 'lcp',
            source: 'lab',
            status: 'measured',
            value: 2100,
            rating: 'good',
            reason_code: null,
            diagnostic: false,
          },
          {
            code: 'inp',
            source: 'lab',
            status: 'not_measured',
            value: null,
            rating: null,
            reason_code: 'lab_has_no_interaction',
            diagnostic: false,
          },
        ],
        resources: [],
        total_bytes: 0,
        requests: 0,
        largest_images: [],
        largest_scripts: [],
        render_blocking: [],
        lcp_element: null,
        blocked_requests: 0,
        evidence_id: null,
      },
    ],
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
    selected: 1,
    measured: 1,
    failed: 0,
    not_started: 0,
    unmeasured_pages: 1,
    by_reason: { home: 1 },
  },
  summary: { lab_pages_measured: 1, field_records: 0, findings_total: 0, provider_requests: 0 },
  disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
  ...overrides,
});

const issuesOf = (mutate: (value: PerformanceData) => void): string => {
  const result = clone(minimalAuditResult()) as AuditResult;
  const value = data();
  mutate(value);
  result.performance = {
    status: 'partial',
    reason_code: 'provider_not_configured',
    data: value,
    stage: 'PERFORMANCE',
    completed_at: null,
  };
  const parsed = safeParseAuditResult(result);
  return parsed.ok ? '' : parsed.issues.map((issue) => issue.message).join(' | ');
};

describe('R9 schema — performance', () => {
  it('migrates a pre-R9 audit by version bump alone and leaves it "not measured"', () => {
    const stored = clone(minimalAuditResult()) as Record<string, unknown>;
    stored['schema_version'] = '1.13.0';
    const migrated = parseStoredAuditResult(stored);

    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.performance.status).toBe('not_implemented');
    expect(migrated.performance.data).toBeNull();
  });

  it('accepts a lab-only section as it stands', () => {
    expect(issuesOf(() => undefined)).toBe('');
  });

  it('refuses a lab INP: a page load has no interaction to measure', () => {
    const issues = issuesOf((value) => {
      const inp = value.lab.runs[0]!.metrics[1]!;
      inp.status = 'measured';
      inp.value = 180;
    });
    expect(issues).toContain('lab INP cannot be measured');
  });

  it('refuses a field row inside the lab block, and a zero standing for "not measured"', () => {
    expect(
      issuesOf((value) => {
        value.lab.runs[0]!.metrics[0]!.source = 'field';
      }),
    ).toContain('a field metric inside a lab block');
    expect(
      issuesOf((value) => {
        value.lab.runs[0]!.metrics[1]!.value = 0;
      }),
    ).toContain('status not_measured with value 0');
  });

  it('refuses a sample that counts more pages than it chose', () => {
    expect(
      issuesOf((value) => {
        value.sampling.selected = 5;
      }),
    ).toContain('more pages selected than the budget or the candidates');
  });
});
