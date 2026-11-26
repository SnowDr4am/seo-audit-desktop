import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import { findingWith, minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { renderReportHtml } from '../src/html.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const withPages = (result: AuditResult, urls: string[], limitedBy: string): AuditResult => {
  const copy = clone(result);
  const template = copy.page_inventory.pages[0];
  copy.page_inventory.pages = urls.map((url, index) => ({
    ...(template ?? copy.page_inventory.pages[0]!),
    url,
    final_url: url,
    normalized_url: url,
    depth: index,
  }));
  copy.crawl_summary = {
    ...copy.crawl_summary,
    pages_fetched: urls.length,
    limited_by: limitedBy as AuditResult['crawl_summary']['limited_by'],
  };
  return copy;
};

describe('the changes section (R12)', () => {
  it('says there is nothing to compare with on a first audit', () => {
    const view = buildReportViewModel(minimalAuditResult()).changes;

    expect(view.available).toBe(false);
    expect(view.unavailableLabel).toBe('Это первый аудит этого сайта — сравнивать не с чем');
  });

  it('refuses a baseline from another site', () => {
    const previous = clone(minimalAuditResult());
    previous.target.host = 'other.example';

    const view = buildReportViewModel(minimalAuditResult(), { previous }).changes;

    expect(view.available).toBe(false);
    expect(view.unavailableLabel).toContain('другому сайту');
  });

  it('keeps "not rechecked" out of the fixed column and says why', () => {
    const base = minimalAuditResult();
    const previous = withPages(
      base,
      ['https://example.com/', 'https://example.com/a'],
      'not_limited',
    );
    previous.technical = {
      status: 'ok',
      data: clone(base).technical.data,
      stage: 'TECHNICAL',
      completed_at: null,
    } as AuditResult['technical'];
    const current = withPages(base, ['https://example.com/'], 'profile_max_pages');

    const view = buildReportViewModel(current, { previous }).changes;

    expect(view.available).toBe(true);
    expect(view.header.map((row) => row.label)).toContain('Охват обхода');
    expect(view.fixed.rows).toEqual([]);
    expect(view.warnings.join(' ')).toContain('у́же');
  });

  // The PDF prints only what changed on the site; a comparison with nothing fixed, new, left
  // or unchecked is desktop detail and stays out of it.
  it('prints the section in the PDF only when something changed', () => {
    const previous = withPages(minimalAuditResult(), ['https://example.com/'], 'not_limited');
    const vm = buildReportViewModel(minimalAuditResult(), { previous });
    const html = renderReportHtml(vm);
    const listed = [
      vm.changes.fixed,
      vm.changes.appeared,
      vm.changes.remaining,
      vm.changes.notRechecked,
    ].flatMap((group) => group.rows);

    expect(vm.changes.disclaimer).toContain('Сравнение считается из двух сохранённых аудитов');
    expect(html.includes('<h2>Изменения с прошлого аудита</h2>')).toBe(listed.length > 0);
    expect(html).not.toContain('Сравнение считается из двух сохранённых аудитов');
  });

  it('prints no comparison section without a previous audit', () => {
    const html = renderReportHtml(buildReportViewModel(minimalAuditResult()));
    expect(html).not.toContain('Изменения с прошлого аудита');
  });

  it('never leaks a raw verdict or note enum into the page', () => {
    const previous = withPages(minimalAuditResult(), ['https://example.com/'], 'not_limited');
    const html = renderReportHtml(buildReportViewModel(minimalAuditResult(), { previous }));

    expect(html).not.toContain('not_rechecked');
    expect(html).not.toContain('coverage_widened');
    expect(html).not.toContain('denominator_changed');
  });
  it('states a scope change in words instead of listing it as fixed and new', () => {
    const base = minimalAuditResult();
    const urls = [
      'https://example.com/',
      'https://example.com/login',
      'https://example.com/signup',
    ];
    const withTechnical = (result: AuditResult): AuditResult => ({
      ...result,
      technical: {
        status: 'ok',
        data: clone(base).technical.data,
        stage: 'TECHNICAL',
        completed_at: null,
      } as AuditResult['technical'],
    });
    const robots = (scope: Record<string, unknown>) =>
      findingWith({
        id: 'robots',
        code: 'TECH.INDEXABILITY.ROBOTS_BLOCKED',
        scope,
        template_breakdown: [],
        systemic: false,
      });
    const previous = withTechnical(withPages(base, urls, 'not_limited'));
    previous.findings = [
      robots({ type: 'site', affected: { count: 2, total: 3, sample_urls: urls.slice(1) } }),
    ] as unknown as AuditResult['findings'];
    const current = withTechnical(withPages(base, urls, 'not_limited'));
    current.findings = [
      robots({ type: 'url', affected: { count: 1, total: 3, sample_urls: urls.slice(1, 2) } }),
    ] as unknown as AuditResult['findings'];

    const view = buildReportViewModel(current, { previous }).changes;

    expect(view.fixed.rows).toEqual([]);
    expect(view.appeared.rows).toEqual([]);
    expect(view.remaining.rows.map((row) => row.value).join(' ')).toContain(
      'область находки: было весь сайт, стало страница',
    );
  });
});
