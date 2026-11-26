import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { cp2AuditResult } from '../../report-schema/test/cp2Fixture.js';
import { cp3AuditResult, searchIntelligenceFixture } from '../../report-schema/test/cp3Fixture.js';
import { clientTextOf } from '../src/clientInspection.js';
import { renderReportHtml } from '../src/html.js';
import { createPdfReportRenderer } from '../src/pdf.js';
import { buildReportViewModel } from '../src/viewModel.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-cp3-'));
const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

const markup = (): string => renderReportHtml(buildReportViewModel(cp3AuditResult()));

// The PDF carries one demand table — which page answers which direction — and none of the
// collection internals (coverage score, growth-point scoring, SERP domain dumps, seeds, cache).
// Those stay in the view model for the desktop screen.
describe('CP3 report HTML', () => {
  it('prints the demand map and none of the search internals', () => {
    const html = markup();
    expect(html).toContain('<h2>Какая страница отвечает на какой спрос</h2>');
    for (const heading of [
      'Покрытие поискового спроса',
      'Точки роста',
      'Домены в выдаче',
      'Методика: поисковые данные',
      'Что означает каждое число про спрос',
    ]) {
      expect(html).not.toContain(heading);
    }
  });

  it('states the market and region in plain words, without the cache', () => {
    const text = clientTextOf(markup());
    expect(text).toContain('Яндекс');
    expect(text).toContain('регион: Россия');
    expect(text).not.toContain('кэш');
  });

  it('keeps the two cover scores and no third one from the search half', () => {
    const html = markup();
    expect(html).toContain('Оформление страниц');
    expect(html).toContain('Содержание и видимость');
    expect(html).not.toContain('Покрытие поискового спроса');
    expect(html).not.toContain('Technical Health');
  });

  it('calls the Wordstat number shows per month, not traffic or an index', () => {
    const html = markup();
    expect(html).toContain('Показов в месяц');
    expect(html).not.toContain('Индекс спроса');
  });

  it('leaves opportunity scoring on the desktop view', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.opportunities.map((entry) => entry.actionLabel)).toContain('Дожать до Топ-10');
    expect(renderReportHtml(vm)).not.toContain('Дожать до Топ-10');
  });

  it('keeps raw SERP presence on the desktop view', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.competitors.map((entry) => entry.domain)).toContain('competitor-a.example');
    expect(renderReportHtml(vm)).not.toContain('competitor-a.example</td>');
  });

  it('prints no provider cost', () => {
    const text = clientTextOf(markup());
    expect(text).not.toContain('₽');
    expect(text).not.toContain('оценка по прайсу');
  });

  it('stays a report rather than a keyword dump', () => {
    const data = searchIntelligenceFixture();
    const many = Array.from({ length: 300 }, (_, index) => ({
      ...data.clusters[0]!,
      cluster_id: `c_${index}`,
      primary_keyword: `длинный хвост ${index}`,
      label: `Длинный хвост ${index}`,
      demand: { ...data.clusters[0]!.demand, primary_query_frequency: 1_000 * (index + 1) },
    }));

    const html = renderReportHtml(
      buildReportViewModel({
        ...cp3AuditResult(),
        search_intelligence: {
          status: 'ok',
          data: { ...data, clusters: many },
          stage: 'WORDSTAT_EXPANSION',
          completed_at: null,
        },
      }),
    );

    const map = html.slice(html.indexOf('<h2>Какая страница отвечает на какой спрос</h2>'));
    const rendered = (map.match(/длинный хвост /g) ?? []).length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThanOrEqual(20);
    // And the cut is stated on the page rather than left for the reader to notice.
    expect(html).toMatch(/Ещё направлений с меньшим спросом: \d+/);
  });

  it('prints no demand map and says so when search did not run', () => {
    const html = renderReportHtml(
      buildReportViewModel({
        ...cp2AuditResult(),
        search_intelligence: {
          status: 'not_analyzed',
          reason_code: 'provider_not_configured',
          data: null,
          stage: 'WORDSTAT_EXPANSION',
          completed_at: null,
        },
      }),
    );
    expect(html).not.toContain('Какая страница отвечает на какой спрос');
    expect(html).toContain('Поисковый спрос и выдача — эта часть аудита не выполнялась');
    // The technical half of the report is unaffected.
    expect(html).toContain('<h2>План работ</h2>');
  });
});

describe('CP3 PDF rendering with Chromium', () => {
  it('produces a PDF for an audit with search data', async () => {
    const renderer = createPdfReportRenderer({ browsersDir });
    const destinationPath = path.join(outDir, 'cp3.pdf');

    await renderer.renderPdf({ result: cp3AuditResult(), destinationPath });

    const bytes = fs.readFileSync(destinationPath);
    expect(bytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(20_000);
  });
});
