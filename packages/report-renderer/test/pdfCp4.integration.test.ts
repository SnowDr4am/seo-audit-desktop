import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { renderReportHtml } from '../src/html.js';
import { createPdfReportRenderer } from '../src/pdf.js';
import { buildReportViewModel } from '../src/viewModel.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-cp4-'));
const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

const markup = (): string => renderReportHtml(buildReportViewModel(cp4AuditResult()));

// The PDF keeps the comparison with the Top in the main part and one table of measured
// differences in the appendix. Competitor cards, the SERP evidence and the crawl budget are for
// the desktop screen: an executor acts on the difference, not on how it was collected.
describe('CP4 report HTML', () => {
  it('compares with the Top before the appendix and lists the measured differences after it', () => {
    const html = markup();
    const comparison = html.indexOf('<h2>Кто в топе и чем отличается</h2>');
    const divider = html.indexOf('<h2>Приложение</h2>');
    const gaps = html.indexOf('<h2>Что есть у конкурентов и нет у вас</h2>');
    expect(comparison).toBeGreaterThan(-1);
    expect(comparison).toBeLessThan(divider);
    expect(divider).toBeLessThan(gaps);
    expect(html).toContain('alpha.example');
  });

  it('names the qualified competitor and where it meets the site, not how it was scored', () => {
    const card = buildReportViewModel(cp4AuditResult()).competitors.competitors.find(
      (entry) => entry.domain === 'alpha.example',
    )!;
    expect(card.kindLabel).toBe('Прямой продуктовый конкурент');
    expect(card.overlapLabel).toContain('Пересечение:');
    const html = markup();
    expect(html).not.toContain('Повторяется в проверенных выдачах');
    expect(html).not.toContain('Итоговый потолок квалификации');
  });

  it('states each gap as "N of M" against a named landing', () => {
    const html = markup();
    expect(html).toContain('Что есть у конкурентов и нет у вас');
    expect(html).toContain('есть у 4 из 5');
    expect(html).toContain('нет на /ru/ai-fotosessiya');
    expect(html).toContain('Требования к исходным данным');
  });

  it('keeps the evidence and the budget out of the PDF', () => {
    expect(buildReportViewModel(cp4AuditResult()).competitors.budget.length).toBeGreaterThan(0);
    const html = markup();
    expect(html).not.toContain('Конкуренты: доказательная база');
    expect(html).not.toContain('Бюджет обхода конкурентов');
    expect(html).not.toContain('Кто ещё встречается в выдаче');
  });

  it('adds no ranking claim of its own', () => {
    const html = markup();
    expect(html).toContain('Это не список факторов ранжирования');
    expect(html).not.toContain('фактор ранжирования, поэтому');
  });

  it('prints no competitor table when the comparison did not run', () => {
    const html = renderReportHtml(buildReportViewModel(cp3AuditResult()));
    expect(html).not.toContain('Что есть у конкурентов и нет у вас');
    // The rest of the report is unaffected.
    expect(html).toContain('Какая страница отвечает на какой спрос');
  });
});

describe('CP4 PDF rendering with Chromium', () => {
  it('produces a PDF for an audit with a competitor comparison', async () => {
    const renderer = createPdfReportRenderer({ browsersDir });
    const destinationPath = path.join(outDir, 'cp4.pdf');

    await renderer.renderPdf({ result: cp4AuditResult(), destinationPath });

    const bytes = fs.readFileSync(destinationPath);
    expect(bytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(20_000);
  });
});

describe('CP4 calibration in the PDF', () => {
  it('keeps a competing section apart from a confirmed business competitor', () => {
    const section = buildReportViewModel(cp4AuditResult()).competitors.sectionCompetitors.find(
      (entry) => entry.domain === 'lexicon.example',
    )!;
    expect(section.sectionNote).toContain('прямой бизнес-конкурент не подтверждён');
    expect(markup()).not.toContain('Конкурирующие страницы и разделы');
  });

  it('does not present an unreadable domain as one it investigated', () => {
    const locked = buildReportViewModel(cp4AuditResult()).competitors.inaccessible.find(
      (entry) => entry.domain === 'locked.example',
    )!;
    expect(locked.evidenceLabel).toBe('страницы недоступны');
    // Neither a candidate row nor evidence for any comparison in the PDF.
    expect(markup()).not.toContain('locked.example');
  });

  it('states a merged observation once, naming every cluster behind it', () => {
    const gap = buildReportViewModel(cp4AuditResult()).competitors.gaps.find(
      (entry) => entry.factorLabel === 'Открытая цена',
    )!;
    expect(gap.clusterLabels).toEqual(expect.arrayContaining(['ИИ фотосессия', 'Нейросеть фото']));
    expect(markup().match(/<td class="field__value">Открытая цена/g)).toHaveLength(1);
  });

  it('prints no raw SERP-presence table and no note about one', () => {
    const html = markup();
    expect(html).not.toContain('сырое присутствие доменов');
    expect(html).not.toContain('Сайты конкурентов не обходились');
  });

  it('reports candidates, confirmed and compared as three separate counts', () => {
    const summary = buildReportViewModel(cp4AuditResult()).executive.findings.join(' ');
    expect(summary).toContain('Кандидатов из выдачи — 7');
    expect(summary).toContain('подтверждено конкурентов — 6');
    expect(summary).toContain('сравнено конкурентов по прочитанным страницам — 5');
    expect(markup()).not.toContain('квалифицированы 2 доменов');
  });

  it('shows commercial factors as partially covered rather than untouched', () => {
    const rows = buildReportViewModel(cp4AuditResult()).coverage.rows;
    const commercial = rows.find((row) => row.key === 'commercial_factors')!;
    expect(commercial.status).toBe('partial');
    expect(commercial.statusLabel).toBe('Проверено частично');
    expect(commercial.reasonLabel).toContain('цены, контакты и поддержка');
    expect(commercial.reasonLabel).toContain('не отдельный полный аудит');

    // A run with no comparable competitor keeps the honest "not measured" reading.
    const withoutCp4 = buildReportViewModel(cp3AuditResult()).coverage.rows;
    expect(withoutCp4.find((row) => row.key === 'commercial_factors')!.status).toBe('not_measured');
  });

  it('shows a competitor crawl warning in the report language', () => {
    const audit = cp4AuditResult();
    audit.warnings = [
      {
        code: 'HTTP_401',
        stage: 'COMPETITOR_CRAWL',
        message: 'A competitor page could not be read',
      },
    ];
    const vm = buildReportViewModel(audit);
    expect(vm.warnings[0]!.message).toBe('Страницу конкурента не удалось прочитать');
    expect(vm.warnings[0]!.code).toBe('HTTP_401');
  });
});
