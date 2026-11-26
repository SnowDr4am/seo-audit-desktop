import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { reportConfig } from '@scanner/config';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { cp5AuditResult } from '../../report-schema/test/cp5Fixture.js';
import { renderReportHtml } from '../src/html.js';
import { buildReportViewModel } from '../src/viewModel.js';

const hasPdftotext = ((): boolean => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-p1-'));
afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

const HEADINGS = [
  'План работ',
  'Задание для разработчика',
  'Приложение',
  'Какая страница отвечает на какой спрос',
  'Что есть у конкурентов и нет у вас',
  'Остальные находки',
  'Как собраны данные',
  'Что не проверялось',
];
const ANCHOR = '<section class="flowing"><h2>Какая страница отвечает на какой спрос</h2>';

/**
 * The page break is Chromium's decision, so it is checked in Chromium's output: a spacer moves
 * the appendix tables down the page millimetre by millimetre, and no page of any of the
 * resulting PDFs may end on one of their headings.
 */
describe.skipIf(!hasPdftotext)('P1 · a heading never ends a page', () => {
  it('does not create a sparse intermediate page or orphan the appendix divider', async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH = createAppPaths(resolveAppDataDir()).browsersDir;
    const { chromium } = await import('playwright-core');
    const html = renderReportHtml(buildReportViewModel(cp5AuditResult()));
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      const file = path.join(outDir, 'representative.pdf');
      await page.pdf({
        path: file,
        format: reportConfig.page.format,
        margin: reportConfig.page.margin,
        printBackground: true,
      });
      const pages = execFileSync('pdftotext', ['-layout', file, '-'])
        .toString('utf8')
        .split('\f')
        .filter((text) => text.trim() !== '');

      for (const [index, text] of pages.slice(1, -1).entries()) {
        const visible = text.replace(/\s+/g, '');
        expect(visible.length, `page ${index + 2} is almost empty`).toBeGreaterThan(120);
      }
      const appendixPage = pages.find((text) => text.includes('Приложение'));
      expect(appendixPage).toBeDefined();
      expect(appendixPage!.replace(/\s+/g, '').length).toBeGreaterThan(160);
      const devPage = pages.find((text) => text.includes('Задание для разработчика'));
      expect(devPage).toContain('Коды ответа страниц');
    } finally {
      await browser.close();
    }
  }, 60_000);

  it('keeps each appendix heading with what follows it wherever the page breaks', async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH = createAppPaths(resolveAppDataDir()).browsersDir;
    const { chromium } = await import('playwright-core');
    const html = renderReportHtml(buildReportViewModel(cp5AuditResult()));
    expect(html).toContain(ANCHOR);

    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      for (let spacer = 150; spacer <= 265; spacer += 5) {
        await page.setContent(
          html.replace(ANCHOR, `<div style="height:${spacer}mm"></div>${ANCHOR}`),
          { waitUntil: 'load' },
        );
        const file = path.join(outDir, `spacer-${spacer}.pdf`);
        await page.pdf({
          path: file,
          format: reportConfig.page.format,
          margin: reportConfig.page.margin,
          printBackground: true,
        });
        const pages = execFileSync('pdftotext', ['-layout', file, '-'])
          .toString('utf8')
          .split('\f');
        for (const text of pages) {
          const lines = text
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line !== '');
          const last = lines.at(-1);
          if (last === undefined) continue;
          expect(HEADINGS, `spacer ${spacer} mm`).not.toContain(last);
        }
      }
    } finally {
      await browser.close();
    }
  }, 180_000);
});
