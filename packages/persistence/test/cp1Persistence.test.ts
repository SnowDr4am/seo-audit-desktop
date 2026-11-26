import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@scanner/report-schema';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { cp0AuditResultJson } from '../../report-schema/test/fixtures.js';
import { ArtifactStore } from '../src/artifactStore.js';
import { AuditRepository } from '../src/auditRepository.js';
import { openDatabase } from '../src/database.js';
import type { Db } from '../src/database.js';

let dataDir: string;
let db: Db;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp1-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('CP1 persistence', () => {
  it('projects the CP1 counters into the audit list', () => {
    const repo = new AuditRepository(db);
    const result = cp1AuditResult();

    repo.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: result.schema_version,
      createdAt: result.metadata.created_at,
    });
    repo.saveResult(result, '/tmp/audit.json');

    expect(repo.get(result.audit_id)).toMatchObject({
      status: 'PARTIAL',
      pages_crawled: 11,
      pages_rendered: 2,
      findings_total: 11,
      findings_error: 5,
      findings_warning: 5,
    });
  });

  it('round-trips a CP1 AuditResult through the artifact store', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp1AuditResult();

    store.writeAuditResult(result);
    const reopened = store.readAuditResult(result.audit_id);

    expect(reopened.technical.data?.crawl.pages_fetched).toBe(11);
    expect(reopened.findings).toHaveLength(11);
    expect(reopened.page_inventory.pages).toHaveLength(4);
  });

  it('opens an audit stored by CP0 without a rescan', () => {
    const store = new ArtifactStore(dataDir);
    const legacy = cp0AuditResultJson();
    const auditId = legacy['audit_id'] as string;

    fs.mkdirSync(store.paths.auditDir(auditId), { recursive: true });
    fs.writeFileSync(store.paths.auditResultFile(auditId), JSON.stringify(legacy), 'utf8');

    const reopened = store.readAuditResult(auditId);
    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    expect(reopened.page_inventory.pages[0]?.raw?.title).toBe('Example Domain');
    expect(reopened.technical.data).toBeNull();
  });

  it('keeps stage outputs and render dumps out of the JSON and on disk', () => {
    const store = new ArtifactStore(dataDir);
    const auditId = cp1AuditResult().audit_id;

    const stageRef = store.writeStageOutput(auditId, 'CRAWL_RAW', { pages: 11 });
    const renderRef = store.writeArtifact(auditId, 'render/page.html', '<html></html>');

    expect(stageRef).toBe('artifacts/stages/CRAWL_RAW.json');
    expect(fs.existsSync(store.artifactPath(auditId, stageRef))).toBe(true);
    expect(fs.readFileSync(store.artifactPath(auditId, renderRef), 'utf8')).toBe('<html></html>');
  });

  it('refuses to write an artifact outside the audit directory', () => {
    const store = new ArtifactStore(dataDir);
    const auditId = cp1AuditResult().audit_id;

    const ref = store.writeArtifact(auditId, '../../escaped.html', 'x');
    expect(store.artifactPath(auditId, ref)).toContain(store.paths.auditDir(auditId));
    expect(fs.existsSync(path.join(dataDir, 'escaped.html'))).toBe(false);
  });
});
