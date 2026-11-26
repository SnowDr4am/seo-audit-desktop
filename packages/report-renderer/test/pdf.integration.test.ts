import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { cp1AuditResult, CP1_LONG_URL } from '../../report-schema/test/cp1Fixture.js';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { renderReportHtml } from '../src/html.js';
import { printStyles } from '../src/components/styles.js';
import { createPdfReportRenderer } from '../src/pdf.js';
import { buildReportViewModel } from '../src/viewModel.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-'));
const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

describe('report HTML', () => {
  it('inlines its styles so the PDF renderer needs no network', () => {
    const html = renderReportHtml(buildReportViewModel(minimalAuditResult()));
    expect(html).toContain('<style>');
    expect(html).not.toMatch(/<link\s+[^>]*rel="stylesheet"/);
    expect(html).not.toMatch(/src="https?:/);
  });

  it('states the values from the AuditResult verbatim', () => {
    const vm = buildReportViewModel(minimalAuditResult());
    expect(vm.pageBasics.map((row) => row.value)).toContain('Example Domain');
    const html = renderReportHtml(vm);
    expect(html).toContain('example.com');
    expect(html).toContain('<h2>Как собраны данные</h2>');
  });
});

describe('CP1 report HTML', () => {
  const html = (): string => renderReportHtml(buildReportViewModel(cp1AuditResult()));

  // The crawl and technical dumps are desktop evidence; the PDF ends with how the data was
  // gathered, and anything that needs fixing is already a task in the plan.
  it('ends with the method, not with the technical dumps', () => {
    const markup = html();
    expect(markup).toContain('<h2>Приложение</h2>');
    expect(markup).toContain('<h2>Как собраны данные</h2>');
    for (const heading of [
      'Сводка',
      'Обход сайта',
      'Технические находки',
      'Индексируемость и canonical',
      'Мета-данные и заголовки',
      'Структура и внутренние ссылки',
      'Исходный HTML и страница после JavaScript',
      'Страницы',
      'Приложение: границы проверки и методика',
      'Предупреждения',
    ]) {
      expect(markup).not.toContain(`<h2>${heading}</h2>`);
    }
  });

  it('states findings with their evidence rather than a JSON dump', () => {
    const markup = html();
    expect(markup).toContain('Страницы отвечают ошибкой 5xx');
    // The finding code identifies the rule for the audit, not for the reader.
    expect(markup).not.toContain('TECH.RENDER.CONTENT_ONLY_IN_DOM');
    expect(markup).not.toContain('"kind":"VERIFIED_FACT"');
  });

  it('lets a long URL wrap instead of overflowing the page', () => {
    const markup = html();
    expect(markup).toContain(decodeURI(new URL(CP1_LONG_URL).pathname).slice(0, 40));
    expect(printStyles).toContain('overflow-wrap: anywhere');
  });

  it('does not hide that the audit is partial', () => {
    const markup = html();
    expect(markup).toContain('Статус аудита: Частично выполнен');
    expect(markup).toContain('Браузер для рендеринга недоступен');
  });
});

describe('PDF rendering with Chromium', () => {
  it('produces a valid multi-byte-safe PDF file', async () => {
    const destination = path.join(outDir, 'report.pdf');
    const renderer = createPdfReportRenderer({ browsersDir });

    await renderer.renderPdfFor({ result: minimalAuditResult(), destinationPath: destination });

    const bytes = fs.readFileSync(destination);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(2_000);
    expect(bytes.subarray(-1024).toString('latin1')).toContain('%%EOF');

    const pageCount = (bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pageCount).toBeGreaterThan(0);
  });

  it('produces a multi-page PDF for a full CP1 audit', async () => {
    const destination = path.join(outDir, 'report-cp1.pdf');
    const renderer = createPdfReportRenderer({ browsersDir });

    await renderer.renderPdfFor({ result: cp1AuditResult(), destinationPath: destination });

    const bytes = fs.readFileSync(destination);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const pageCount = (bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pageCount).toBeGreaterThan(1);
  });
});
