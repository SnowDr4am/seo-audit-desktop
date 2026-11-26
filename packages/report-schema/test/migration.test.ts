import { describe, expect, it } from 'vitest';
import { parseStoredAuditResult, SCHEMA_VERSION } from '../src/index.js';
import { migrateAuditResult } from '../src/migrations/index.js';
import { cp0AuditResultJson, minimalAuditResult } from './fixtures.js';

describe('AuditResult migrations', () => {
  it('opens an audit saved by CP0 without a rescan', () => {
    const migrated = parseStoredAuditResult(cp0AuditResultJson());

    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.metadata.versions.schema).toBe(SCHEMA_VERSION);
    expect(migrated.target.final_url).toBe('https://example.com/');
  });

  it('keeps what CP0 actually measured', () => {
    const page = parseStoredAuditResult(cp0AuditResultJson()).page_inventory.pages[0]!;

    expect(page.raw?.title).toBe('Example Domain');
    expect(page.raw?.h1_count).toBe(1);
    expect(page.raw?.text_chars).toBe(127);
  });

  it('does not invent CP1 data that CP0 never collected', () => {
    const migrated = parseStoredAuditResult(cp0AuditResultJson());
    const page = migrated.page_inventory.pages[0]!;

    expect(migrated.technical.status).toBe('not_implemented');
    expect(migrated.technical.data).toBeNull();
    expect(page.raw?.hreflang).toEqual([]);
    expect(page.raw?.structured_data.block_count).toBe(0);
    expect(page.canonical.state).toBe('missing');
    expect(page.robots.state).toBe('unknown');
  });

  it('leaves a current audit untouched', () => {
    const current = minimalAuditResult();
    expect(migrateAuditResult(current)).toEqual(current);
  });

  it('refuses an audit written by a newer major version instead of downgrading it', () => {
    const future = { ...cp0AuditResultJson(), schema_version: '2.0.0' };
    expect(() => migrateAuditResult(future)).toThrowError(/newer version/i);
  });
});
