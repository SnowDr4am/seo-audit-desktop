import { describe, expect, it } from 'vitest';
import { parseAuditResult, type AuditResult } from '@scanner/report-schema';
import { cp5AuditResult } from '../../report-schema/test/cp5Fixture.js';
import { clientTextOf, emptyHeadingsOf, inspectClientReport } from '../src/clientInspection.js';
import { renderReportHtml } from '../src/html.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { performanceAuditResult } from './contentFixture.js';

const htmlOf = (result: AuditResult, previous: AuditResult | null = null): string =>
  renderReportHtml(buildReportViewModel(result, { previous }));

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The same run, stored with a homepage load that lost its stylesheet and shipped a fraction. */
const collapsedLab = (result: AuditResult): AuditResult => {
  const copy = clone(result) as unknown as {
    performance: { data: { lab: { runs: Record<string, unknown>[] } } };
    audit_id: string;
  };
  copy.audit_id = '01J0000000000000000000P11B';
  for (const run of copy.performance.data.lab.runs) {
    run['resources'] = [
      { type: 'document', requests: 1, bytes: 7_377 },
      { type: 'stylesheet', requests: 1, bytes: 0 },
      { type: 'script', requests: 8, bytes: 13_168 },
    ];
    run['total_bytes'] = 20_545;
    run['requests'] = 10;
    run['metrics'] = (run['metrics'] as Record<string, unknown>[]).map((metric) =>
      metric['code'] === 'cls' ? { ...metric, value: 0, rating: 'good' } : metric,
    );
  }
  return parseAuditResult(copy);
};

describe('P1.1 · the client document stays whole when a measurement or a repair failed', () => {
  it('states that the assessment was not formed instead of printing an empty block', () => {
    const base = cp5AuditResult();
    const result: AuditResult = {
      ...base,
      strategic_analysis: {
        ...base.strategic_analysis,
        data: {
          ...base.strategic_analysis.data!,
          executive_assessment: null,
          assessment_fallback: { reason_code: 'repair_failed' },
        },
      },
    };
    const view = buildReportViewModel(result).analyst;
    expect(view.available).toBe(true);
    expect(view.summary).toBeNull();
    expect(view.assessmentFallback).toContain('Общая оценка не сформирована');

    // The completed analysis is in the PDF; with no executive assessment it says so honestly
    // (the root causes and priorities below still carry the synthesis) and leaves no empty heading.
    const html = htmlOf(result);
    expect(clientTextOf(html)).toContain('Общая оценка не сформирована');
    expect(emptyHeadingsOf(html)).toEqual([]);
    expect(view.rootCauses.length).toBeGreaterThan(0);
  });

  it('prints an invalid lab sample as an incomplete measurement, never as a fast page', () => {
    const result = collapsedLab(performanceAuditResult());
    const view = buildReportViewModel(result).performance;
    const run = view.labRuns[0]!;

    expect(run.statusLabel).toContain('замер неполный');
    expect(run.statusLabel).toContain('стили страницы не загрузились');
    expect(run.metrics.filter((metric) => metric.measured)).toEqual([]);
    expect(
      run.metrics.map((metric) => metric.ratingLabel).filter((label) => label !== null),
    ).toEqual([]);
    expect(view.coverageLabel).toContain('надёжно измерено 0 из 1');
  });

  it('says a speed comparison is unreliable instead of printing an improvement', () => {
    const previous = performanceAuditResult();
    const current = collapsedLab(previous);
    const changes = buildReportViewModel(current, { previous }).changes;
    const described = [
      ...changes.warnings,
      ...changes.performance.rows.map((row) => `${row.label} ${row.value} ${row.note ?? ''}`),
    ].join(' ');
    expect(described).toContain('Сравнение скорости ненадёжно из-за различий в измерениях');
    // Speed comparisons are desktop evidence; the PDF prints no speed delta at all.
    const text = clientTextOf(htmlOf(current, previous));
    expect(text).not.toMatch(/LCP · [^\n]*→/);
    const checks = inspectClientReport(current, previous);
    expect(checks.find((check) => check.code === 'client_sections_not_empty')?.violations).toEqual(
      [],
    );
  });
});
