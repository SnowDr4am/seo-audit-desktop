import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@scanner/report-schema';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { cp5AuditResult } from '../../report-schema/test/cp5Fixture.js';
import { ArtifactStore } from '../src/artifactStore.js';

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp5-'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const writeStored = (stored: Record<string, unknown>): string => {
  const auditId = stored['audit_id'] as string;
  fs.mkdirSync(path.join(dataDir, 'audits', auditId), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'audits', auditId, 'audit.json'),
    JSON.stringify(stored),
    'utf8',
  );
  return auditId;
};

describe('CP5 persistence', () => {
  it('round-trips the whole strategic analysis through disk', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp5AuditResult();

    store.writeAuditResult(result);
    const reopened = store.readAuditResult(result.audit_id);
    const data = reopened.strategic_analysis.data!;

    expect(data.analysis_status).toBe('completed');
    expect(data.root_causes).toHaveLength(2);
    expect(data.priorities.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(data.uncertainties).toHaveLength(2);
    expect(data.do_not_conclude).toHaveLength(2);
    // The refs are what makes the narrative checkable, so they have to survive the trip.
    expect(data.root_causes[0]?.evidence_refs[0]?.ref).toBe(
      'c_aaaaaaaaaaaa:commercial:public_pricing',
    );
    expect(data.usage.live_executions).toBe(1);
    expect(data.input_hash).toHaveLength(40);
  });

  it('never stores a credential alongside the analysis', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp5AuditResult();
    store.writeAuditResult(result);

    const raw = fs.readFileSync(
      path.join(dataDir, 'audits', result.audit_id, 'audit.json'),
      'utf8',
    );
    expect(raw).not.toContain('OPENROUTER_API_KEY');
    expect(raw).not.toContain('api_key');
    expect(raw).not.toContain('Bearer ');
    expect(raw).not.toContain('authorization');
  });

  it('reopens a CP4 audit unchanged after the CP5 bump', () => {
    const store = new ArtifactStore(dataDir);
    const stored = { ...cp4AuditResult(), schema_version: '1.5.0' } as Record<string, unknown>;
    const metadata = stored['metadata'] as Record<string, unknown>;
    stored['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.5.0' },
    };
    delete stored['strategic_analysis'];

    const reopened = store.readAuditResult(writeStored(stored));

    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    expect(reopened.search_intelligence.data?.clusters).toHaveLength(1);
    expect(reopened.competitor_intelligence.data?.gaps).toHaveLength(2);
    // Reopening must not invent an analysis for an audit nobody ever analysed.
    expect(reopened.strategic_analysis.status).toBe('not_analyzed');
    expect(reopened.strategic_analysis.data).toBeNull();
  });
});
