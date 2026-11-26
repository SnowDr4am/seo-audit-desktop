import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@scanner/report-schema';
import { cp2AuditResult } from '../../report-schema/test/cp2Fixture.js';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { cp0AuditResultJson } from '../../report-schema/test/fixtures.js';
import { ArtifactStore } from '../src/artifactStore.js';

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp2-'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('CP2 persistence', () => {
  it('round-trips templates, screenshots and the score', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp2AuditResult();

    store.writeAuditResult(result);
    const reopened = store.readAuditResult(result.audit_id);

    expect(reopened.site_intelligence.data?.templates).toHaveLength(2);
    expect(reopened.site_intelligence.data?.templates[0]?.coverage.discovered).toBe(153);
    expect(reopened.artifacts.screenshots[0]?.ref).toBe('screenshots/tpl-preset/p0.jpg');
    expect(reopened.scores.axes.technical?.value).toBe(84);
    expect(reopened.findings.some((finding) => finding.systemic)).toBe(true);
  });

  it('stores a screenshot as a file and reads it back', () => {
    const store = new ArtifactStore(dataDir);
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    const ref = store.writeBinaryArtifact(
      '01J0000000000000000000000A',
      'screenshots/t/p.jpg',
      bytes,
    );
    expect(ref).toBe('screenshots/t/p.jpg');
    expect([...store.readArtifact('01J0000000000000000000000A', ref)]).toEqual([...bytes]);
  });

  it('refuses to read an artifact outside the audit directory', () => {
    const store = new ArtifactStore(dataDir);
    expect(() => store.readArtifact('01J0000000000000000000000A', '../../etc/passwd')).toThrow(
      /escapes the audit directory/,
    );
  });

  it('opens a CP1 audit and fills the CP2 fields with honest defaults', () => {
    const store = new ArtifactStore(dataDir);
    const legacy = { ...cp1AuditResult(), schema_version: '1.1.0' } as unknown as Record<
      string,
      unknown
    >;
    const metadata = legacy['metadata'] as Record<string, unknown>;
    legacy['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.1.0' },
    };
    delete legacy['site_intelligence'];
    delete legacy['artifacts'];

    const auditId = legacy['audit_id'] as string;
    fs.mkdirSync(store.paths.auditDir(auditId), { recursive: true });
    fs.writeFileSync(store.paths.auditResultFile(auditId), JSON.stringify(legacy), 'utf8');

    const reopened = store.readAuditResult(auditId);
    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    expect(reopened.site_intelligence.status).toBe('not_analyzed');
    expect(reopened.site_intelligence.data).toBeNull();
    expect(reopened.artifacts.screenshots).toEqual([]);
    expect(reopened.technical.data?.hreflang.pages_with_hreflang).toBe(0);
    expect(reopened.technical.data?.host.checked).toBe(false);
    expect(reopened.findings[0]?.template_breakdown).toEqual([]);
  });

  it('still opens an audit written by CP0', () => {
    const store = new ArtifactStore(dataDir);
    const legacy = cp0AuditResultJson();
    const auditId = legacy['audit_id'] as string;

    fs.mkdirSync(store.paths.auditDir(auditId), { recursive: true });
    fs.writeFileSync(store.paths.auditResultFile(auditId), JSON.stringify(legacy), 'utf8');

    const reopened = store.readAuditResult(auditId);
    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    expect(reopened.technical.data).toBeNull();
    expect(reopened.site_intelligence.data).toBeNull();
    expect(reopened.page_inventory.pages[0]?.raw?.images.total).toBe(0);
  });
});
