import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { cp5AuditResult, strategicAnalysisFixture } from '../../report-schema/test/cp5Fixture.js';
import { renderReportHtml } from '../src/html.js';
import { createPdfReportRenderer } from '../src/pdf.js';
import { buildReportViewModel } from '../src/viewModel.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-cp5-'));
const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

const view = () => buildReportViewModel(cp5AuditResult());
const markup = (): string => renderReportHtml(view());

// The client PDF carries the analyst's narrative synthesis (the reference proposal has one): an
// assessment, the root causes and a comment on the plan. It is marked as interpretation and defers
// to the deterministic plan for the task order, so it complements the measurements rather than
// competing with them. It appears only when a completed analysis exists.
describe('CP5 report HTML', () => {
  it('opens with the diagnosis, then findings, the analyst comment and the plan before the appendix', () => {
    const html = markup();
    const diagnosis = html.indexOf('class="diagnosis"');
    const findings = html.indexOf('Что нашли:');
    const analyst = html.indexOf('<h2>Выводы и план действий</h2>');
    const plan = html.indexOf('<h2>План работ</h2>');
    const divider = html.indexOf('<h2>Приложение</h2>');

    expect(diagnosis).toBeGreaterThan(-1);
    expect(diagnosis).toBeLessThan(findings);
    expect(findings).toBeLessThan(analyst);
    expect(analyst).toBeLessThan(plan);
    expect(plan).toBeLessThan(divider);
  });

  it('carries the interpretation marker with the analysis in the PDF', () => {
    expect(view().analyst.disclaimer).toBe('Интерпретация на основе данных аудита');
    expect(markup()).toContain('Интерпретация на основе данных аудита');
  });

  it('prints the causes and the analyst comment on the plan', () => {
    const vm = view();
    expect(vm.analyst.rootCauses.length).toBeGreaterThan(0);
    expect(vm.analyst.priorities.map((priority) => priority.title).join(' ')).toContain(
      'Раскрыть цену и условия на целевой странице',
    );
    const html = markup();
    expect(html).toContain('Главные причины');
    expect(html).toContain(vm.analyst.prioritiesHeading);
  });

  it('prints what the audit cannot support in the PDF', () => {
    const { analyst } = view();
    expect([...analyst.doNotConclude, ...analyst.uncertainties].join(' ')).toContain(
      'Каннибализация не наблюдалась',
    );
    expect(markup()).toContain('Что пока нельзя утверждать');
  });

  it('keeps the measured competitor difference in the appendix', () => {
    const html = markup();
    const divider = html.indexOf('<h2>Приложение</h2>');
    const gaps = html.indexOf('Что есть у конкурентов и нет у вас');
    expect(gaps).toBeGreaterThan(divider);
    expect(html).toContain('есть у 4 из 5');
  });

  it('prints neither the model, its request count nor its input size', () => {
    const vm = view();
    expect(vm.appendix.some((row) => row.label === 'Запросов к модели')).toBe(true);
    const html = markup();
    expect(html).not.toContain('Запросов к модели');
    expect(html).not.toContain('Размер входных данных');
    expect(html).not.toContain('claude-sonnet-5');
  });

  it('never prints a credential', () => {
    const html = markup();
    expect(html).not.toContain('OPENROUTER_API_KEY');
    expect(html).not.toContain('Bearer ');
    expect(html.toLowerCase()).not.toContain('api-key');
  });

  it('omits the section when the analysis did not run, and the PDF stays whole', () => {
    const vm = buildReportViewModel({
      ...cp5AuditResult(),
      strategic_analysis: {
        status: 'ok',
        data: {
          ...strategicAnalysisFixture(),
          analysis_status: 'unavailable',
          reason_code: 'provider_not_configured',
          executive_assessment: null,
          root_causes: [],
          priorities: [],
          uncertainties: [],
          do_not_conclude: [],
        },
        stage: 'AI_ANALYST',
        completed_at: null,
      },
    });
    // The reason lives on the desktop view; the client PDF simply omits the section.
    expect(vm.analyst.unavailableNote).toContain('AI-анализ не выполнялся');
    const html = renderReportHtml(vm);
    expect(html).not.toContain('<h2>Выводы и план действий</h2>');
    expect(html).not.toContain('Главные причины');
    expect(html).toContain('Оформление страниц');
    expect(html).toContain('Что есть у конкурентов и нет у вас');
  });

  it('omits the section entirely for an audit that never asked a model', () => {
    const html = renderReportHtml(buildReportViewModel(cp4AuditResult()));
    expect(html).not.toContain('Выводы и план действий');
    expect(html).toContain('Содержание и видимость');
  });
});

describe('CP5 PDF rendering with Chromium', () => {
  it('produces a PDF for an audit with an analyst run', async () => {
    const renderer = createPdfReportRenderer({ browsersDir });
    const destinationPath = path.join(outDir, 'cp5.pdf');

    await renderer.renderPdf({ result: cp5AuditResult(), destinationPath });

    const bytes = fs.readFileSync(destinationPath);
    expect(bytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(20_000);
  });
});
