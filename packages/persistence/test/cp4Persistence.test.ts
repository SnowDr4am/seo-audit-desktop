import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@scanner/report-schema';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { ArtifactStore } from '../src/artifactStore.js';

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp4-'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('CP4 persistence', () => {
  it('round-trips the whole Competitor Intelligence section through disk', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp4AuditResult();

    store.writeAuditResult(result);
    const reopened = store.readAuditResult(result.audit_id);

    const data = reopened.competitor_intelligence.data;
    expect(data?.candidates.filter((candidate) => candidate.qualified)).toHaveLength(6);
    // The three verdicts the calibration pass separated survive a round trip.
    expect(data?.candidates.filter((candidate) => candidate.comparable)).toHaveLength(5);
    expect(
      data?.candidates.find((candidate) => candidate.domain === 'locked.example')?.evidence_state,
    ).toBe('inaccessible');
    expect(data?.candidates.find((candidate) => candidate.domain === 'lexicon.example')?.kind).toBe(
      'competing_tool_or_section',
    );
    expect(data?.competitor_profiles).toHaveLength(2);
    expect(data?.gaps[0]?.evidence_urls).toEqual(['https://alpha.example/ai-photo']);
    expect(data?.budget.total_pages_fetched).toBe(11);
    expect(data?.budget.rendered_probes_used).toBe(1);
    expect(data?.summary.kind_counts.search_engine_owned).toBe(1);
  });

  it('reopens a CP3 audit unchanged after the CP4 bump', () => {
    const store = new ArtifactStore(dataDir);
    const stored = { ...cp3AuditResult(), schema_version: '1.3.0' } as Record<string, unknown>;
    const metadata = stored['metadata'] as Record<string, unknown>;
    stored['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.3.0' },
    };
    delete stored['competitor_intelligence'];

    const auditId = stored['audit_id'] as string;
    fs.mkdirSync(path.join(dataDir, 'audits', auditId), { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, 'audits', auditId, 'audit.json'),
      JSON.stringify(stored),
      'utf8',
    );

    const reopened = store.readAuditResult(auditId);
    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    expect(reopened.search_intelligence.data?.clusters).toHaveLength(1);
    expect(reopened.competitor_intelligence.status).toBe('not_analyzed');
    expect(reopened.competitor_intelligence.data).toBeNull();
  });

  it('keeps the evidence URLs a gap was counted from, so a reopened audit can prove it', () => {
    const store = new ArtifactStore(dataDir);
    const result = cp4AuditResult();
    store.writeAuditResult(result);

    const reopened = store.readAuditResult(result.audit_id);
    const pricing = reopened.competitor_intelligence.data?.gaps.find(
      (gap) => gap.factor === 'public_pricing',
    );
    expect(pricing?.provenance.scope).toBe('domain');
    expect(pricing?.evidence_urls).toEqual(['https://alpha.example/pricing']);
    // Merged provenance survives persistence: one observation, every cluster it was seen on.
    expect(pricing?.cluster_ids).toHaveLength(2);
    expect(pricing?.provenance.merged_observations).toBe(2);
  });
});

describe('CP4 calibration and older audits', () => {
  it('reopens a pre-calibration CP4 audit without contradicting its own numbers', () => {
    const store = new ArtifactStore(dataDir);
    const stored = JSON.parse(JSON.stringify(cp4AuditResult())) as Record<string, unknown>;
    stored['schema_version'] = '1.4.0';
    const metadata = stored['metadata'] as Record<string, unknown>;
    stored['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.4.0' },
    };
    const section = stored['competitor_intelligence'] as Record<string, unknown>;
    const data = section['data'] as Record<string, unknown>;
    const candidates = (data['candidates'] as Record<string, unknown>[]).map((candidate) => {
      const legacy = { ...candidate };
      delete legacy['evidence_state'];
      delete legacy['business_evidence'];
      delete legacy['comparable'];
      return legacy;
    });
    const summary = { ...(data['summary'] as Record<string, unknown>) };
    delete summary['comparable'];
    delete summary['inaccessible'];
    delete summary['section_competitors'];
    stored['competitor_intelligence'] = {
      ...section,
      data: { ...data, candidates, summary },
    };

    const auditId = stored['audit_id'] as string;
    fs.mkdirSync(path.join(dataDir, 'audits', auditId), { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, 'audits', auditId, 'audit.json'),
      JSON.stringify(stored),
      'utf8',
    );

    const reopened = store.readAuditResult(auditId);
    const migrated = reopened.competitor_intelligence.data!;
    expect(reopened.schema_version).toBe(SCHEMA_VERSION);
    // A stored report must never say "0 competitors compared" above the gaps it measured.
    expect(migrated.summary.comparable).toBeGreaterThan(0);
    expect(migrated.summary.comparable).toBe(
      migrated.candidates.filter((candidate) => candidate.comparable).length,
    );
    expect(migrated.gaps.length).toBeGreaterThan(0);
  });
});
