import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { cp2AuditResult } from '../../report-schema/test/cp2Fixture.js';
import { cp1AuditResult, CP1_LONG_URL } from '../../report-schema/test/cp1Fixture.js';
import { renderReportHtml } from '../src/html.js';
import { createPdfReportRenderer } from '../src/pdf.js';
import { buildReportViewModel } from '../src/viewModel.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-cp2-'));
const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

const markup = (screenshots?: Record<string, string>): string =>
  renderReportHtml(
    buildReportViewModel(cp2AuditResult(), screenshots === undefined ? {} : { screenshots }),
  );

// The technical appendix (structure, templates, hreflang, Open Graph, images, headings, host and
// TLS) is evidence for the desktop screen. Whatever in it needs work is already a task in the
// plan, so the PDF does not print it a second time.
describe('CP2 report HTML', () => {
  it('keeps the technical appendix on the desktop view, out of the PDF', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.templates.length).toBeGreaterThan(0);
    expect(vm.hreflang.length).toBeGreaterThan(0);
    expect(vm.hostTls.length).toBeGreaterThan(0);
    const html = renderReportHtml(vm);
    for (const heading of [
      'Техническое состояние сайта',
      'Структура сайта',
      'Шаблоны страниц',
      'Языковые версии (hreflang)',
      'Open Graph и соцсети',
      'Изображения',
      'Иерархия заголовков',
      'Хост и HTTPS',
      'Методика',
    ]) {
      expect(html).not.toContain(`<h2>${heading}</h2>`);
    }
    expect(html).toContain('<h2>Как собраны данные</h2>');
  });

  it('describes a template rather than dumping its URLs', () => {
    const template = buildReportViewModel(cp2AuditResult()).templates.find((entry) =>
      entry.label.includes('/preset/*'),
    )!;
    expect(template.pageTypeLabel).toBe('Карточка');
    expect(template.systemic.length + template.exceptions.length).toBeGreaterThan(0);
  });

  it('never states template coverage as a share of the whole site', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    const labels = vm.templates.flatMap((entry) =>
      [...entry.systemic, ...entry.exceptions].map((row) => row.observedLabel),
    );
    expect(labels.join(' ')).toContain('5 из 6');
    expect(renderReportHtml(vm)).not.toContain('83% всех страниц');
  });

  it('names the template by its pattern, never by its fingerprint', () => {
    const html = markup();
    expect(html).not.toContain('fingerprint tpl-preset');
    expect(html).not.toContain('tpl-preset');
  });

  it('omits screenshots when the bytes were not supplied', () => {
    expect(markup()).not.toContain('<img');
  });

  it('leaves supplied screenshots to the desktop view', () => {
    const shots = { 'screenshots/tpl-preset/p0.jpg': 'data:image/jpeg;base64,AAAA' };
    const vm = buildReportViewModel(cp2AuditResult(), { screenshots: shots });
    expect(vm.screenshotsShown.map((shot) => shot.dataUri)).toContain(
      'data:image/jpeg;base64,AAAA',
    );
    expect(renderReportHtml(vm)).not.toContain('data:image/jpeg;base64,AAAA');
  });

  it('still lets a long URL wrap', () => {
    expect(markup()).toContain(decodeURI(new URL(CP1_LONG_URL).pathname).slice(0, 40));
  });

  it('renders a partial CP2 audit that has no site intelligence', () => {
    const partial = cp2AuditResult({
      site_intelligence: {
        status: 'partial',
        reason_code: 'internal_error',
        data: null,
        stage: 'CLASSIFY',
        completed_at: null,
      },
      templates: { templates: [] },
      artifacts: { screenshots: [] },
    });
    const html = renderReportHtml(buildReportViewModel(partial));
    expect(html).toContain('<h2>Как собраны данные</h2>');
    expect(html).not.toContain('Шаблоны страниц');
  });
});

describe('CP2 PDF rendering with Chromium', () => {
  it('produces a readable multi-page PDF and stays a report, not a URL dump', async () => {
    const destination = path.join(outDir, 'report-cp2.pdf');
    const renderer = createPdfReportRenderer({ browsersDir });

    await renderer.renderPdfFor({ result: cp2AuditResult(), destinationPath: destination });

    const bytes = fs.readFileSync(destination);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const pageCount = (bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pageCount).toBeGreaterThan(1);
    expect(pageCount).toBeLessThan(40);
  });

  it('renders without failing when a screenshot file is missing', async () => {
    const destination = path.join(outDir, 'report-cp2-noshot.pdf');
    const renderer = createPdfReportRenderer({ browsersDir });

    await renderer.renderPdfFor({
      result: cp2AuditResult(),
      destinationPath: destination,
      auditDir: path.join(outDir, 'nowhere'),
    });

    expect(fs.readFileSync(destination).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('still renders a CP1 audit that never had CP2 data', async () => {
    const destination = path.join(outDir, 'report-cp1-compat.pdf');
    const renderer = createPdfReportRenderer({ browsersDir });

    await renderer.renderPdfFor({ result: cp1AuditResult(), destinationPath: destination });
    expect(fs.readFileSync(destination).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
