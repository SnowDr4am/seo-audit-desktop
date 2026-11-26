import { describe, expect, it } from 'vitest';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { aggregateMismatchesOf } from '../src/clientInspection.js';
import { formatReportDate } from '../src/formatDate.js';
import { renderReportHtml } from '../src/html.js';
import { buildReportViewModel } from '../src/viewModel.js';

const value = (rows: { key: string; value: string }[], key: string): string | undefined =>
  rows.find((row) => row.key === key)?.value;

describe('one number, one unit, one zone', () => {
  it('prints every timestamp in one labelled zone, whatever the host zone is', () => {
    expect(formatReportDate('2026-09-17T12:34:00.000Z', 'ru')).toMatch(/12:34 UTC$/);
    const vm = buildReportViewModel(cp1AuditResult());
    expect(vm.header.generatedAt).toMatch(/\d{2}:\d{2} UTC$/);
  });

  it('counts hreflang issues in pages, the unit the findings use', () => {
    const stored = cp1AuditResult();
    const hreflang = stored.technical.data!.hreflang;
    hreflang.pages_with_hreflang = 4;
    const pair = (url: string, target: string) => ({
      url,
      value: 'en',
      target,
      code: 'reciprocal_missing',
    });
    hreflang.missing_reciprocal = [
      pair('https://example.com/a', 'https://example.com/en/a'),
      pair('https://example.com/a', 'https://example.com/de/a'),
      pair('https://example.com/b', 'https://example.com/en/b'),
    ];

    const vm = buildReportViewModel(stored);
    const row = vm.hreflang.find((entry) => entry.key === 'hreflang_missing_reciprocal');
    expect(row?.value).toBe('2');
    expect(row?.label).toBe('Страниц без обратной ссылки');
  });

  it('flags an appendix count that disagrees with its finding', () => {
    const stored = cp1AuditResult();
    stored.technical.data!.sitemaps.crawled_urls_missing_from_sitemap = 48;
    const target = stored.findings[0]!;
    target.code = 'TECH.SITEMAP.PAGE_NOT_LISTED';
    target.scope.affected.count = 40;

    const vm = buildReportViewModel(stored);
    expect(aggregateMismatchesOf(vm)).toContain('sitemap_missing_pages:appendix 48≠finding 40');
  });

  it('names the population of each "not in sitemap" row', () => {
    const vm = buildReportViewModel(cp1AuditResult());
    const labels = [...vm.sitemaps, ...vm.architecture2, ...vm.architecture].map(
      (row) => row.label,
    );
    expect(labels).not.toContain('Обойдены, но не в sitemap');
  });

  it('lists sample addresses per exclusion rule, and says so only when there are any', () => {
    const stored = cp1AuditResult();
    const empty = renderReportHtml(buildReportViewModel(stored));
    expect(empty).not.toContain('правила обхода исключили');

    stored.crawl_summary.excluded = [
      {
        reason: 'faceted_navigation',
        count: 12,
        sample_urls: ['https://example.com/catalog?color=red&size=m', 'https://other.test/x'],
      },
    ];
    const vm = buildReportViewModel(stored);
    expect(value(vm.crawl, 'crawl_excluded')).toBe(
      'комбинация фильтров, а не отдельный документ: 12 — /catalog?color=red&size=m, https://other.test/x',
    );
    expect(renderReportHtml(vm)).toContain(
      'правила обхода исключили как не отдельные документы (комбинации фильтров, календари, зацикленные пути): 12.',
    );
  });

  it('does not print a bare «Завершён» over sections checked partially', () => {
    const stored = cp1AuditResult();
    stored.metadata.status = 'COMPLETED';
    const vm = buildReportViewModel(stored);

    expect(vm.coverage.rows.some((row) => row.statusLabel === 'Проверено частично')).toBe(true);
    expect(vm.statusNote).toContain('Технический аудит');
    expect(aggregateMismatchesOf(vm)).not.toContain('audit_status:completed_without_partial_note');
  });
});
