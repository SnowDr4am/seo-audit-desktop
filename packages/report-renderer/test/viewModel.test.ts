import { describe, expect, it } from 'vitest';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { buildReportViewModel } from '../src/viewModel.js';

describe('buildReportViewModel', () => {
  it('carries the AuditResult values through unchanged', () => {
    const result = minimalAuditResult();
    const vm = buildReportViewModel(result);

    const value = (rows: { key: string; value: string }[], key: string): string =>
      rows.find((row) => row.key === key)!.value;

    expect(value(vm.overview, 'input_url')).toBe('example.com');
    expect(value(vm.overview, 'final_url')).toBe('https://example.com/');
    expect(value(vm.overview, 'http_status')).toBe('200');
    expect(value(vm.pageBasics, 'title')).toBe('Example Domain');
    expect(value(vm.pageBasics, 'h1')).toBe('Example Domain');
    expect(value(vm.pageBasics, 'text_chars')).toContain('127');
  });

  it('never invents a number the AuditResult does not carry', () => {
    const result = minimalAuditResult();
    result.page_inventory.pages = [];
    result.target.final_url = null;
    result.target.http_status = null;

    const vm = buildReportViewModel(result);
    expect(vm.pageBasics.find((row) => row.key === 'title')?.value).toBe('отсутствует');
    expect(vm.overview.find((row) => row.key === 'http_status')?.value).toBe('—');
  });

  it('lists every analytical section with an honest status', () => {
    const vm = buildReportViewModel(minimalAuditResult());

    expect(vm.coverage.rows).toHaveLength(8);
    expect(vm.coverage.rows[0]?.statusLabel).toBe('Не проверялось');
    expect(vm.coverage.rows[0]?.reasonLabel).toBe('Раздел появится в следующих версиях приложения');
    expect(vm.coverage.rows.every((row) => row.status === 'not_measured')).toBe(true);
  });

  it('renders the redirect chain instead of hiding it', () => {
    const result = minimalAuditResult();
    result.target.redirect_chain = [{ url: 'http://example.com/', status: 301 }];

    const vm = buildReportViewModel(result);
    expect(vm.overview.find((row) => row.key === 'redirects')?.value).toContain('301');
  });

  it('resolves the audit status into a localized label', () => {
    const result = minimalAuditResult();
    result.metadata.status = 'FAILED';
    expect(buildReportViewModel(result).header.statusLabel).toBe('Не выполнен');
  });
});
