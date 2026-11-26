import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { cp5AuditResult } from '../../report-schema/test/cp5Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { renderReportHtml } from '../src/html.js';
import { inspectClientModel, inspectClientReport } from '../src/clientInspection.js';

const vmOf = (result: AuditResult = cp5AuditResult()) => buildReportViewModel(result);

describe('audit review 2026-09-16 — client document', () => {
  /**
   * § 5.4. The cover of a client report carried `systemic_cwv_not_understated` and nothing
   * else. The code stays in `report_quality`; the page says what it means.
   */
  it('states a failed consistency check in words, not as its code', () => {
    const base = cp5AuditResult();
    const result: AuditResult = {
      ...base,
      report_quality: {
        version: base.report_quality?.version ?? 'report_quality@1',
        status: 'inconsistent',
        checks: [
          {
            code: 'systemic_cwv_not_understated',
            severity: 'critical',
            passed: false,
            detail: 'cls:not_in_now',
          },
        ],
      },
    };
    const quality = vmOf(result).quality!;
    const check = quality.failed[0]!;

    expect(check.label).not.toBe(check.code);
    expect(check.label).toContain('скорости');
    expect(check.humanMessage).toContain('CLS');
    expect(check.humanMessage).toContain('«Сейчас»');

    const html = renderReportHtml(vmOf(result));
    expect(html).not.toContain('systemic_cwv_not_understated');
    expect(html).toContain('Системная проблема скорости не попала в срочные задачи');
  });

  /**
   * § 4.1. One horizon per task. The plan of work is the list; the analysis block reads its
   * horizon and its position off that list instead of deciding either.
   */
  it('gives every task one horizon and one position, shared by every section', () => {
    const vm = vmOf();
    const plan = vm.actionPlan;
    const horizonOf = new Map<string, string>();
    for (const bucket of plan.horizons) {
      for (const task of bucket.groups) {
        expect(horizonOf.has(task.id)).toBe(false);
        horizonOf.set(task.id, bucket.key);
        expect(task.horizon).toBe(bucket.key);
      }
    }
    for (const task of plan.executiveGroups) {
      expect(horizonOf.get(task.id)).toBe(task.horizon);
    }
    for (const priority of vm.analyst.priorities) {
      if (priority.planOrder === null) {
        expect(priority.horizonLabel).toBeNull();
        continue;
      }
      const task = plan.horizons
        .flatMap((bucket) => bucket.groups)
        .find((entry) => entry.order === priority.planOrder)!;
      expect(priority.horizonLabel).toBe(
        { now: 'Сейчас', next: 'Следующим шагом', later: 'Позже' }[task.horizon],
      );
    }
  });

  /** § 4.2. `why_now` is a different question from `action`, and never the same sentence. */
  it('never prints the action twice as its own reason', () => {
    const base = cp5AuditResult();
    const analysis = base.strategic_analysis.data!;
    const echoed: AuditResult = {
      ...base,
      strategic_analysis: {
        ...base.strategic_analysis,
        data: {
          ...analysis,
          priorities: analysis.priorities.map((priority) => ({
            ...priority,
            why_now: priority.action,
          })),
        },
      },
    };
    for (const priority of vmOf(echoed).analyst.priorities) {
      expect(priority.whyNow).not.toBe(priority.action);
    }
  });

  /** § 5.2. One label, one metric. */
  it('labels the page own word count apart from the whole document', () => {
    const vm = vmOf(cp4AuditResult());
    const rows = vm.competitors.contentBenchmarks.flatMap((benchmark) => benchmark.metrics);
    const labels = rows.map((row) => row.label);
    expect(new Set(labels).size).toBe(labels.length);
    const own = rows.find((row) => row.code === 'content_word_count');
    const whole = rows.find((row) => row.code === 'word_count');
    if (own !== undefined && whole !== undefined) {
      expect(own.label).toBe('Слов в тексте');
      expect(whole.label).not.toBe(own.label);
      // The client metric is the one a reader meets first.
      expect(rows.indexOf(own)).toBeLessThan(rows.indexOf(whole));
    }
  });

  /** § 5.6. The audit's date and the search data's date are two different facts. */
  it('states the collection date of the search data beside the audit date', () => {
    const result = cp4AuditResult();
    result.search_intelligence.data!.freshness = {
      collected_at: '2026-01-02T08:00:00.000Z',
      oldest_evidence_at: '2026-01-02T08:00:00.000Z',
      newest_evidence_at: '2026-01-02T08:00:00.000Z',
      from_cache: true,
    };
    const html = renderReportHtml(vmOf(result));
    const method = html.slice(html.indexOf('<h2>Как собраны данные</h2>'));
    expect(method).toContain('Дата аудита:');
    expect(method).toContain('Спрос и выдача сняты: 2 января 2026 г.');
    expect(method).not.toContain('кэш');
  });

  /** § 5.5. One problem, one row. */
  it('collapses findings that state the same defect about the same pages', () => {
    const base = cp5AuditResult();
    const first = base.findings[0]!;
    const repeated: AuditResult = {
      ...base,
      findings: [
        ...base.findings,
        { ...first, id: `${first.id}-copy-1` },
        { ...first, id: `${first.id}-copy-2` },
      ],
    };
    const rowsOf = (result: AuditResult): number =>
      buildReportViewModel(result)
        .findingGroups.flatMap((group) => group.items)
        .filter((item) => item.code === first.code).length;

    expect(rowsOf(repeated)).toBe(rowsOf(base));
  });
});

describe('audit review 2026-09-16 — consistency gates over the rendered document', () => {
  it('passes its own consistency checks on a complete audit', () => {
    const checks = inspectClientReport(cp5AuditResult());
    const failedCodes = checks.filter((check) => check.violations.length > 0);
    expect(failedCodes).toEqual([]);
  });

  it('catches a second schedule for one audit', () => {
    const vm = vmOf();
    const html = renderReportHtml(vm);
    const withSecondSchedule = {
      ...vm,
      analyst: {
        ...vm.analyst,
        priorities: vm.analyst.priorities.map((priority) => ({
          ...priority,
          horizonLabel: 'Сейчас',
        })),
      },
    };
    const checks = inspectClientModel(withSecondSchedule, html);
    const alignment = checks.find((check) => check.code === 'analyst_reads_the_plan')!;
    expect(alignment.violations.length).toBeGreaterThan(0);
  });

  it('catches two metrics printed under one label', () => {
    const vm = vmOf(cp4AuditResult());
    const metric = (code: string, median: string) => ({
      code,
      label: 'Слов в тексте',
      rangeLabel: '1 485 – 2 150',
      medianLabel: median,
      targetLabel: '1 174',
    });
    const collided = {
      ...vm,
      competitors: {
        ...vm.competitors,
        contentBenchmarks: [
          {
            pageType: 'landing',
            pageTypeLabel: 'Посадочная',
            pagesMeasured: 3,
            domainCount: 2,
            targetPath: null,
            metrics: [metric('word_count', '2 068'), metric('content_word_count', '1 570')],
          },
        ],
      },
    } as typeof vm;
    const checks = inspectClientModel(collided, renderReportHtml(vm));
    const labels = checks.find((check) => check.code === 'metric_label_single_value')!;
    expect(labels.violations.length).toBeGreaterThan(0);
  });
});
