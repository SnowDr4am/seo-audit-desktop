import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { ArtifactStore } from '../src/artifactStore.js';
import { AuditRepository, StageRepository } from '../src/auditRepository.js';
import { openDatabase, runMigrations } from '../src/database.js';
import type { Db } from '../src/database.js';

let dataDir: string;
let db: Db;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-test-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('migrations', () => {
  it('creates the CP0 tables', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name);

    expect(tables).toEqual(
      expect.arrayContaining([
        'schema_migrations',
        'audits',
        'stages',
        'provider_usage',
        'llm_usage',
        'settings',
      ]),
    );
  });

  it('is idempotent when run again on an existing database', () => {
    expect(runMigrations(db)).toBe(0);
    expect(() => runMigrations(db)).not.toThrow();
  });
});

describe('AuditRepository', () => {
  const seed = (repo: AuditRepository, result = minimalAuditResult()) => {
    repo.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: '1.0.0',
      createdAt: result.metadata.created_at,
    });
    return result;
  };

  it('projects the indexed columns from the AuditResult', () => {
    const repo = new AuditRepository(db);
    const result = seed(repo);
    repo.saveResult(result, '/tmp/audit.json');

    const summary = repo.get(result.audit_id);
    expect(summary).toMatchObject({
      status: 'COMPLETED',
      final_url: 'https://example.com/',
      http_status: 200,
      title: 'Example Domain',
      has_pdf: false,
    });
  });

  it('reports an unknown audit as a domain error', () => {
    expect(() => new AuditRepository(db).get('01J000000000000000000000ZZ')).toThrowError(
      /AUDIT_NOT_FOUND|unknown/,
    );
  });
});

describe('StageRepository', () => {
  it('round-trips a stage record and keeps pipeline order', () => {
    const audits = new AuditRepository(db);
    const stages = new StageRepository(db);
    const result = minimalAuditResult();

    audits.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: '1.0.0',
      createdAt: result.metadata.created_at,
    });

    stages.upsert(
      {
        audit_id: result.audit_id,
        stage: 'CRAWL_RAW',
        status: 'completed',
        started_at: '2026-09-04T10:00:01.000Z',
        completed_at: '2026-09-04T10:00:02.000Z',
        progress: { current: 1, total: 1, label_code: 'stage.crawl_raw.done' },
        attempt: 1,
        errors: [],
        warnings: [],
        output_ref: null,
      },
      1,
    );

    stages.upsert(
      {
        audit_id: result.audit_id,
        stage: 'DISCOVERY',
        status: 'completed',
        started_at: '2026-09-04T10:00:00.000Z',
        completed_at: '2026-09-04T10:00:01.000Z',
        progress: { current: 2, total: 2, label_code: 'stage.discovery.done' },
        attempt: 1,
        errors: [],
        warnings: [],
        output_ref: null,
      },
      0,
    );

    const listed = stages.listFor(result.audit_id);
    expect(listed.map((record) => record.stage)).toEqual(['DISCOVERY', 'CRAWL_RAW']);
    expect(listed[1]?.progress.label_code).toBe('stage.crawl_raw.done');
  });

  it('updates an existing stage instead of duplicating it', () => {
    const audits = new AuditRepository(db);
    const stages = new StageRepository(db);
    const result = minimalAuditResult();

    audits.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: '1.0.0',
      createdAt: result.metadata.created_at,
    });

    const base = {
      audit_id: result.audit_id,
      stage: 'DISCOVERY' as const,
      started_at: null,
      completed_at: null,
      progress: { current: 0, total: 2, label_code: 'stage.discovery' },
      attempt: 1,
      errors: [],
      warnings: [],
      output_ref: null,
    };

    stages.upsert({ ...base, status: 'running' }, 0);
    stages.upsert({ ...base, status: 'completed' }, 0);

    const listed = stages.listFor(result.audit_id);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.status).toBe('completed');
  });
});

describe('ArtifactStore', () => {
  it('writes and reads back a schema-valid AuditResult', () => {
    const store = new ArtifactStore(dataDir);
    const result = minimalAuditResult();

    const file = store.writeAuditResult(result);
    expect(fs.existsSync(file)).toBe(true);
    expect(store.readAuditResult(result.audit_id)).toEqual(result);
  });

  it('keeps blobs on disk under audits/<id>/ rather than in the database', () => {
    const store = new ArtifactStore(dataDir);
    const result = minimalAuditResult();
    store.writeAuditResult(result);

    expect(store.paths.auditDir(result.audit_id)).toBe(
      path.join(dataDir, 'audits', result.audit_id),
    );
    expect(store.hasPdf(result.audit_id)).toBe(false);
  });

  /**
   * Artifact names come from `encodeURIComponent` over an audited URL, which leaves `*`
   * untouched. The name then writes on Linux and fails on Windows, so the audit that produced
   * it cannot be reopened on the platform it was packaged for.
   */
  it('writes an artifact name every packaged platform accepts', () => {
    const store = new ArtifactStore(dataDir);
    const result = minimalAuditResult();
    store.writeAuditResult(result);

    const ref = store.writeArtifact(result.audit_id, 'render/https%3A%2F%2Fa.example%2F*.html', '');

    expect(ref).toBe('artifacts/render/https%3A%2F%2Fa.example%2F_.html');
    expect(store.readArtifact(result.audit_id, ref).toString()).toBe('');
  });

  it('escapes a name Windows reserves as a device', () => {
    const store = new ArtifactStore(dataDir);
    const result = minimalAuditResult();
    store.writeAuditResult(result);

    expect(store.writeArtifact(result.audit_id, 'render/nul.html', '')).toBe(
      'artifacts/render/_nul.html',
    );
  });

  it('keeps an artifact reference inside the audit directory', () => {
    const store = new ArtifactStore(dataDir);
    const result = minimalAuditResult();
    store.writeAuditResult(result);

    expect(store.writeArtifact(result.audit_id, '../../escape.json', '{}')).toBe(
      'artifacts/escape.json',
    );
  });
});

describe('ArtifactStore on data left by earlier versions', () => {
  it('reports an audit whose folder was deleted by hand as not found', () => {
    const store = new ArtifactStore(dataDir);
    expect(() => store.readAuditResult('01M2N1M1HVY14HFG44GYYR7CC2')).toThrowError(
      expect.objectContaining({ code: 'AUDIT_NOT_FOUND' }),
    );
  });

  it('opens an audit written before the crawl safety guard was recorded', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp1AuditResult();
    const stored = JSON.parse(JSON.stringify(result));
    expect(stored.technical.data.crawl.limits.safety_max_pages).toBeGreaterThan(0);
    delete stored.technical.data.crawl.limits.safety_max_pages;
    fs.mkdirSync(path.join(dataDir, 'audits', result.audit_id), { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, 'audits', result.audit_id, 'audit.json'),
      JSON.stringify(stored),
    );
    expect(store.readAuditResult(result.audit_id).audit_id).toBe(result.audit_id);
  });
});
