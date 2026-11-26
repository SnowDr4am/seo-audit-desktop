import { describe, expect, it } from 'vitest';
import { parseStoredAuditResult } from '@scanner/report-schema';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { renderReportHtml } from '../src/html.js';
import { performanceAuditResult } from './contentFixture.js';

describe('performance in the report (R9)', () => {
  it('says speed was not measured on an audit stored before the section existed', () => {
    const stored = JSON.parse(JSON.stringify(minimalAuditResult())) as Record<string, unknown>;
    stored['schema_version'] = '1.13.0';
    const view = buildReportViewModel(parseStoredAuditResult(stored)).performance;

    expect(view.available).toBe(false);
    expect(view.unavailableLabel).toBe('Скорость в этом аудите не измерялась');
    expect(view.labRuns).toEqual([]);
  });

  it('prints lab and field as separate rows, and INP in the lab as not measured', () => {
    const view = buildReportViewModel(performanceAuditResult()).performance;
    const lab = view.labRuns[0]!;

    expect(lab.metrics.find((metric) => metric.code === 'lcp')).toMatchObject({
      value: '5,2 с',
      ratingLabel: 'плохо',
    });
    expect(lab.metrics.find((metric) => metric.code === 'inp')).toMatchObject({
      measured: false,
      value: 'в лаборатории не измеряется',
    });
    expect(view.fieldRecords[0]?.scopeLabel).toBe('весь сайт (origin)');
    expect(view.fieldRecords[0]?.metrics.find((metric) => metric.code === 'lcp')?.ratingLabel).toBe(
      'хорошо',
    );
    expect(view.conditionsLabel).toContain('CPU ×4');
    expect(view.samplingLabel).toContain('Измерено страниц: 1 из 1');
  });

  it('marks TBT as a diagnostic and keeps lab TTFB named as a lab reading', () => {
    const vm = buildReportViewModel(performanceAuditResult());
    const lab = vm.performance.labRuns[0]!;
    const tbt = lab.metrics.find((metric) => metric.code === 'tbt')!;

    expect(tbt.diagnosticLabel).toBe('диагностика, не Core Web Vital');
    expect(tbt.rating).toBeNull();
    expect(`${tbt.label}: ${tbt.value} — ${tbt.diagnosticLabel}`).toBe(
      'TBT: 450 мс — диагностика, не Core Web Vital',
    );
    // The lab dump is desktop detail; the PDF says in one line how speed was measured.
    expect(renderReportHtml(vm)).not.toContain('TBT: 450 мс');
    // The throttled lab reading must not read as what real visitors' servers answered.
    expect(vm.performance.conditionsLabel).toContain('холодный кэш');
    expect(lab.metrics.find((metric) => metric.code === 'ttfb')?.label).toBe('TTFB');
  });

  it('states how speed was measured in one line and puts the performance task in the brief', () => {
    const vm = buildReportViewModel(performanceAuditResult());
    const html = renderReportHtml(vm);

    expect(html).toMatch(/Скорость измерена в лаборатории/);
    expect(html).not.toContain('Лабораторные и полевые данные — разные источники');
    expect(vm.devBrief.markdown).toContain('Основной контент появляется поздно (LCP)');
    const finding = vm.findingGroups
      .flatMap((group) => group.items)
      .find((entry) => entry.code === 'PERFORMANCE.LCP.SLOW')!;
    expect(finding.facts.map((fact) => fact.label)).toEqual([
      'LCP в лаборатории',
      'LCP, полевые данные (p75)',
    ]);
    expect(finding.inference).toContain('расходятся');
  });
});
