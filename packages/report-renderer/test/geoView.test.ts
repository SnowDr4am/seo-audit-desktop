import { describe, expect, it } from 'vitest';
import { parseStoredAuditResult } from '@scanner/report-schema';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { renderReportHtml } from '../src/html.js';
import { geoAuditResult } from './contentFixture.js';

describe('GEO/AEO in the report (R8)', () => {
  it('says "not checked" for an audit stored before the section existed, never zeros', () => {
    const stored = JSON.parse(JSON.stringify(cp1AuditResult())) as Record<string, unknown>;
    stored['schema_version'] = '1.12.0';
    stored['geo_aeo'] = {
      status: 'not_implemented',
      reason_code: 'not_implemented_in_checkpoint',
      data: null,
      stage: 'SEMANTIC_ANALYSIS',
      completed_at: null,
    };
    const geo = buildReportViewModel(parseStoredAuditResult(stored)).geo;

    expect(geo.available).toBe(false);
    expect(geo.unavailableLabel).toBe('GEO/AEO-сигналы в этом аудите не проверялись');
    expect(geo.metrics).toEqual([]);
  });

  it('prints what was measured, with the questions and their answer states', () => {
    const geo = buildReportViewModel(geoAuditResult()).geo;
    const page = geo.pages[0]!;

    expect(geo.metrics.find((metric) => metric.key === 'questions')?.value).toBe('2');
    expect(page.questions.map((question) => question.answerLabel)).toEqual([
      'прямой ответ',
      'ответа нет',
    ]);
    expect(page.clusterQuestions[0]?.statusLabel).toBe('такого вопроса на странице нет');
    expect(page.expectationNote).toContain('автор и дата не ожидаются');
    expect(page.scopeLabel).toContain('Сравнивать не с чем');
    expect(geo.benchmarkNote).toContain('не читались');
  });

  it('keeps the GEO tables on the desktop view and the finding in the plan', () => {
    const vm = buildReportViewModel(geoAuditResult());
    const html = renderReportHtml(vm);

    expect(vm.geo.disclaimer).toContain('не утверждает, что');
    expect(html).not.toContain('GEO / AEO: готовность к машинным ответам');
    // Задание разработчику собирается только из его собственных задач; работа редактора —
    // в плане работ, у которого с брифом один источник.
    const plan = vm.actionPlan.horizons.flatMap((horizon) => horizon.groups);
    expect(plan.flatMap((group) => group.findingTitles)).toContain(
      'На странице есть вопрос без прямого ответа',
    );
    expect(plan.map((group) => group.whatText ?? '').join(' ')).not.toMatch(/dev\.GEO\./);
  });

  it('shows the GEO finding with a reading that says what was not measured', () => {
    const findings = buildReportViewModel(geoAuditResult())
      .findingGroups.flatMap((group) => group.items)
      .filter((finding) => finding.section === 'geo_aeo');

    expect(findings.map((finding) => finding.code)).toEqual(['GEO.ANSWERS.NO_DIRECT_ANSWER']);
    expect(findings[0]?.inference).toContain('аудит не измерял');
    expect(findings[0]?.contested).toBe(true);
    expect(findings[0]?.categoryLabel).toBe('Ответы');
  });
});
