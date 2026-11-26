import { describe, expect, it } from 'vitest';
import { parseStoredAuditResult, searchIndexVerdictOf } from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('1.23.0 index check', () => {
  it('reads an older audit as never checked, not as checked and empty', () => {
    const stored = clone(cp3AuditResult()) as Record<string, unknown>;
    stored['schema_version'] = '1.22.0';
    const search = stored['search_intelligence'] as { data: Record<string, unknown> };
    Reflect.deleteProperty(search.data, 'index');

    const migrated = parseStoredAuditResult(stored);

    expect(migrated.schema_version).toBe('1.24.0');
    expect(migrated.metadata.versions.schema).toBe('1.24.0');
    expect(migrated.search_intelligence.data?.index).toBeNull();
    expect(searchIndexVerdictOf(migrated.search_intelligence.data?.index).verdict).toBe('unknown');
  });

  it('keeps a stored check as it was', () => {
    const result = clone(cp3AuditResult());
    result.search_intelligence.data!.index = {
      status: 'checked',
      reason_code: null,
      checked_urls: 3,
      in_index_urls: 1,
      site_found_total: 12,
      host_found_total: 12,
      control_ok: true,
      collected_at: '2026-09-28T10:00:00.000Z',
      sample: [{ url: 'https://demo.example/', in_index: true }],
    };
    const reopened = parseStoredAuditResult(clone(result));
    expect(reopened.search_intelligence.data?.index).toEqual(
      result.search_intelligence.data!.index,
    );
    expect(searchIndexVerdictOf(reopened.search_intelligence.data?.index)).toMatchObject({
      verdict: 'partial',
      windowBeforeIndexing: false,
    });
  });
});
