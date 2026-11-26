import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@scanner/report-schema';
import { cp2AuditResult } from '../../report-schema/test/cp2Fixture.js';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { ArtifactStore } from '../src/artifactStore.js';
import { AuditRepository, StageRepository } from '../src/auditRepository.js';
import { openDatabase } from '../src/database.js';
import { ProviderCacheRepository } from '../src/providerCache.js';

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp3-'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const openDb = () => openDatabase(path.join(dataDir, 'scanner.db'));

describe('CP3 persistence', () => {
  it('round-trips the whole Search Intelligence section through disk', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp3AuditResult();

    store.writeAuditResult(result);
    const reopened = store.readAuditResult(result.audit_id);

    const data = reopened.search_intelligence.data;
    expect(data?.topics).toHaveLength(1);
    expect(data?.clusters[0]?.demand.primary_query_frequency).toBe(46770);
    expect(data?.serp[0]?.best_rank).toBe(14);
    expect(data?.competitors[0]?.domain).toBe('competitor-a.example');
    expect(data?.coverage_score?.value).toBe(45);
    expect(reopened.opportunities[0]?.type).toBe('push_near_top');
  });

  it('keeps the collection timestamp, so a reopened audit can state its data age', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp3AuditResult();
    store.writeAuditResult(result);

    const reopened = store.readAuditResult(result.audit_id);
    expect(reopened.search_intelligence.data?.freshness.collected_at).toBe(
      '2026-09-08T09:05:00.000Z',
    );
  });

  it('reopens a CP2 audit unchanged after the CP3 bump', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp2AuditResult();
    store.writeAuditResult(result);

    const reopened = store.readAuditResult(result.audit_id);
    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    expect(reopened.site_intelligence.data?.templates).toHaveLength(2);
    expect(reopened.search_intelligence.status).toBe('not_analyzed');
  });

  it('indexes the search columns without making them a second source of truth', () => {
    const db = openDb();
    const audits = new AuditRepository(db);
    const result = cp3AuditResult();

    audits.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: result.schema_version,
      createdAt: result.metadata.created_at,
    });
    audits.saveResult(result, path.join(dataDir, 'audit.json'));

    const summary = audits.get(result.audit_id);
    expect(summary.search_coverage).toBe(45);
    expect(summary.search_clusters).toBe(1);
    expect(summary.search_opportunities).toBe(1);
    db.close();
  });

  it('leaves search columns null for an audit that never ran the search stages', () => {
    const db = openDb();
    const audits = new AuditRepository(db);
    const result = cp2AuditResult();

    audits.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: result.schema_version,
      createdAt: result.metadata.created_at,
    });
    audits.saveResult(result, path.join(dataDir, 'audit.json'));

    // `null`, not 0: a zero would read as "covers none of the demand" (CP3 § 34).
    expect(audits.get(result.audit_id).search_coverage).toBeNull();
    db.close();
  });

  it('records the CP3 stages in order', () => {
    const db = openDb();
    const audits = new AuditRepository(db);
    const stages = new StageRepository(db);
    const result = cp3AuditResult();

    audits.create({
      auditId: result.audit_id,
      inputUrl: result.target.input_url,
      host: result.target.host,
      profile: 'quick',
      appVersion: '0.1.0',
      schemaVersion: result.schema_version,
      createdAt: result.metadata.created_at,
    });

    const ids = ['WORDSTAT_EXPANSION', 'SEARCH_SERP', 'SEARCH_OPPORTUNITIES'] as const;
    ids.forEach((stage, index) => {
      stages.upsert(
        {
          audit_id: result.audit_id,
          stage,
          status: 'completed',
          started_at: null,
          completed_at: null,
          progress: { current: 1, total: 1, label_code: `stage.${stage}` },
          attempt: 1,
          errors: [],
          warnings: [],
          output_ref: null,
        },
        index,
      );
    });

    expect(stages.listFor(result.audit_id).map((record) => record.stage)).toEqual([...ids]);
    db.close();
  });
});

describe('provider cache', () => {
  const entry = (expiresAt: string) => ({
    provider: 'yandex',
    operation: 'wordstat.topRequests',
    payload: { totalCount: 46770 },
    fetchedAt: '2026-09-08T09:00:00.000Z',
    expiresAt,
  });

  it('serves a stored answer back', () => {
    const db = openDb();
    const cache = new ProviderCacheRepository(db, () => '2026-09-08T10:00:00.000Z');

    cache.set('key-1', entry('2026-09-15T09:00:00.000Z'));
    const hit = cache.get('key-1');

    expect(hit?.payload).toEqual({ totalCount: 46770 });
    expect(hit?.fetchedAt).toBe('2026-09-08T09:00:00.000Z');
    db.close();
  });

  it('treats an expired answer as a miss and removes it', () => {
    const db = openDb();
    const cache = new ProviderCacheRepository(db, () => '2026-09-20T00:00:00.000Z');

    cache.set('key-1', entry('2026-09-15T09:00:00.000Z'));
    expect(cache.get('key-1')).toBeNull();
    // The second lookup proves the expired row was deleted rather than re-checked forever.
    expect(cache.get('key-1')).toBeNull();
    db.close();
  });

  it('survives an audit: the cache is not scoped to one run', () => {
    const file = path.join(dataDir, 'scanner.db');
    const first = openDatabase(file);
    new ProviderCacheRepository(first, () => '2026-09-08T10:00:00.000Z').set(
      'key-1',
      entry('2026-09-15T09:00:00.000Z'),
    );
    first.close();

    const second = openDatabase(file);
    const hit = new ProviderCacheRepository(second, () => '2026-09-09T10:00:00.000Z').get('key-1');
    expect(hit?.payload).toEqual({ totalCount: 46770 });
    second.close();
  });

  it('prunes expired rows', () => {
    const db = openDb();
    const cache = new ProviderCacheRepository(db, () => '2026-09-08T10:00:00.000Z');
    cache.set('fresh', entry('2026-09-15T09:00:00.000Z'));
    cache.set('stale', entry('2026-09-08T09:30:00.000Z'));

    expect(cache.prune('2026-09-08T10:00:00.000Z')).toBe(1);
    expect(cache.get('fresh')).not.toBeNull();
    db.close();
  });
});
