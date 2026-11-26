import { describe, expect, it } from 'vitest';
import { cp1AuditResult, CP1_LONG_URL } from '../../report-schema/test/cp1Fixture.js';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { buildReportViewModel } from '../src/viewModel.js';

const value = (rows: { key: string; value: string }[], key: string): string | undefined =>
  rows.find((row) => row.key === key)?.value;

describe('CP1 report view model', () => {
  it('summarises the crawl with the numbers from AuditResult', () => {
    const vm = buildReportViewModel(cp1AuditResult());

    expect(value(vm.metrics as never, 'pages_crawled')).toBe('11');
    expect(value(vm.metrics as never, 'rendered')).toBe('2');
    expect(value(vm.crawl, 'crawl_pages_fetched')).toBe('11');
    expect(value(vm.crawl, 'crawl_limited_by')).toBe('достигнут лимит страниц');
    expect(value(vm.crawl, 'crawl_duration')).toBe('1 мин 30 с');
  });

  /**
   * The `onPage` block above states how many pages carry a duplicated Title; the table below
   * it lists groups and is cut. The cut is declared on the table rather than left to read as
   * the whole of that number (R1).
   */
  it('declares the cut on the duplicate tables instead of quoting a full count over them', () => {
    const stored = cp1AuditResult();
    const duplicates = stored.technical.data!.duplicates;
    duplicates.titles = Array.from({ length: 22 }, (_, index) => ({
      value: `Заголовок ${index}`,
      count: 2,
      urls: ['https://example.com/a', 'https://example.com/b'],
    }));

    const vm = buildReportViewModel(stored);

    expect(vm.duplicates.titles.items).toHaveLength(8);
    expect(vm.duplicates.titles.scope).toMatchObject({ total: 22, shown: 8, truncated: true });
    expect(vm.duplicates.titles.scope.label).toBe('Показано 8 из 22');
    // A table that fits says nothing.
    expect(vm.duplicates.urlVariants.scope.truncated).toBe(false);
    expect(vm.duplicates.urlVariants.scope.label).toBeNull();
  });

  it('counts errors and warnings by finding severity', () => {
    const vm = buildReportViewModel(cp1AuditResult());

    expect(value(vm.metrics as never, 'errors')).toBe('5');
    expect(value(vm.metrics as never, 'warnings')).toBe('5');
  });

  it('groups findings by severity in rank order', () => {
    const vm = buildReportViewModel(cp1AuditResult());

    expect(vm.findingGroups.map((group) => group.severity)).toEqual([
      'critical',
      'high',
      'medium',
      'low',
      'info',
    ]);
    expect(vm.findingGroups[0]?.items[0]?.title).toBe('Страницы отвечают ошибкой 5xx');
  });

  it('resolves every finding code into a title and a description', () => {
    const vm = buildReportViewModel(cp1AuditResult());

    for (const group of vm.findingGroups) {
      for (const item of group.items) {
        expect(item.title).not.toBe(item.code);
        expect(item.description.length).toBeGreaterThan(10);
        expect(item.categoryLabel).not.toBe('');
      }
    }
  });

  it('says a page has no observed inlinks instead of calling it an orphan', () => {
    const vm = buildReportViewModel(cp1AuditResult());
    const lonely = vm.pages.find((page) => page.url.endsWith('/lonely'));

    // Unknown depth means the link walk never reached the page — not that nothing links to it.
    expect(lonely?.depth).toBe('не достигнута по ссылкам обхода');
  });

  it('describes robots-blocked pages honestly in the page table', () => {
    const vm = buildReportViewModel(cp1AuditResult());
    const blocked = vm.pages.find((page) => page.url.endsWith('/blocked'));

    expect(blocked?.indexable).toBe(false);
    expect(blocked?.indexabilityLabel).toBe('Запрещено robots.txt');
  });

  it('reports raw/rendered differences as observations', () => {
    const vm = buildReportViewModel(cp1AuditResult());
    const comparison = vm.renderComparisons.find((entry) => entry.url === CP1_LONG_URL);

    expect(comparison?.rawText).toContain('55');
    expect(comparison?.renderedText).toContain('4');
    expect(comparison?.differences).toContain(
      'Основной текст появляется только после исполнения JS',
    );
    expect(vm.renderComparisons[1]?.statusLabel).toBe('Ошибка рендера');
  });

  it('publishes the crawl limits so the reader knows what was not checked', () => {
    const vm = buildReportViewModel(cp1AuditResult());

    expect(value(vm.appendix, 'limit_max_pages')).toBe('40');
    expect(value(vm.appendix, 'limit_crawl_wall_clock')).toBe('5 мин 0 с');
    // Rule and policy versions stay in the audit data; the client appendix names limits only.
    expect(value(vm.appendix, 'ruleset_version')).toBeUndefined();
  });

  it('marks the technical section partial rather than complete', () => {
    const vm = buildReportViewModel(cp1AuditResult());
    const technical = vm.coverage.rows.find((row) => row.key === 'technical');

    expect(technical?.status).toBe('partial');
    expect(vm.header.statusLabel).toBe('Частично выполнен');
  });

  it('renders a CP0 audit without a technical section instead of failing', () => {
    const vm = buildReportViewModel(minimalAuditResult());

    expect(vm.analyzed).toBe(false);
    expect(vm.crawl).toEqual([]);
    expect(vm.findingGroups).toEqual([]);
    expect(vm.appendix).toEqual([]);
  });
});
