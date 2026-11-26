import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, parseAuditResult, parseStoredAuditResult } from '../src/index.js';
import { cp0AuditResultJson } from './fixtures.js';
import { cp3AuditResult } from './cp3Fixture.js';
import { cp4AuditResult } from './cp4Fixture.js';

describe('CP4 schema', () => {
  it('rides the current schema version', () => {
    expect(SCHEMA_VERSION).toBe('1.24.0');
  });

  it('accepts a full Competitor Intelligence payload', () => {
    const result = parseAuditResult(cp4AuditResult());
    expect(result.competitor_intelligence.data?.candidates).toHaveLength(7);
    expect(result.competitor_intelligence.data?.gaps).toHaveLength(2);
    expect(result.competitor_intelligence.data?.versions.classification).toBe(
      'serp_result_classification@2',
    );
    // The three verdicts the calibration pass separated are all expressible.
    const kinds = result.competitor_intelligence.data!.candidates.map(
      (candidate) => candidate.kind,
    );
    expect(kinds).toContain('competing_tool_or_section');
    const locked = result.competitor_intelligence.data!.candidates.find(
      (candidate) => candidate.domain === 'locked.example',
    );
    expect(locked?.qualified).toBe(true);
    expect(locked?.comparable).toBe(false);
    expect(locked?.evidence_state).toBe('inaccessible');
  });

  it('defaults an audit that never ran the competitor stages to "not analyzed"', () => {
    const withoutCompetitors = { ...cp3AuditResult() } as Record<string, unknown>;
    delete withoutCompetitors['competitor_intelligence'];

    const result = parseAuditResult({ ...withoutCompetitors, schema_version: SCHEMA_VERSION });
    expect(result.competitor_intelligence.status).toBe('not_analyzed');
    // Not an empty competitor list, which would read as "nobody else ranks for this".
    expect(result.competitor_intelligence.data).toBeNull();
  });

  it('migrates a CP3 audit by version bump alone', () => {
    const stored = { ...cp3AuditResult(), schema_version: '1.3.0' } as Record<string, unknown>;
    const metadata = stored['metadata'] as Record<string, unknown>;
    stored['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.3.0' },
    };
    delete stored['competitor_intelligence'];

    const migrated = parseStoredAuditResult(stored);
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.metadata.versions.schema).toBe(SCHEMA_VERSION);
    expect(migrated.search_intelligence.data).not.toBeNull();
    expect(migrated.competitor_intelligence.status).toBe('not_analyzed');
  });

  it('migrates a CP0 audit all the way to the current schema without a rescan', () => {
    const migrated = parseStoredAuditResult(cp0AuditResultJson());
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.competitor_intelligence.data).toBeNull();
  });

  it('reads a CP4 audit written before the calibration pass without reinterpreting it', () => {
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
    stored['competitor_intelligence'] = { ...section, data: { ...data, candidates } };

    const migrated = parseStoredAuditResult(stored);
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);

    const upgraded = migrated.competitor_intelligence.data!.candidates;
    // What the old audit did measure is carried over under the new names: the set its
    // denominators counted was exactly "qualified and crawled".
    const alpha = upgraded.find((candidate) => candidate.domain === 'alpha.example');
    expect(alpha?.comparable).toBe(true);
    expect(alpha?.evidence_state).toBe('confirmed');
    // The one question those runs never asked stays unanswered rather than being guessed.
    expect(alpha?.business_evidence).toBe('unread');

    const locked = upgraded.find((candidate) => candidate.domain === 'locked.example');
    expect(locked?.comparable).toBe(false);
    expect(locked?.evidence_state).toBe('inaccessible');

    const journal = upgraded.find((candidate) => candidate.domain === 'journal.example');
    expect(journal?.comparable).toBe(false);
    expect(journal?.evidence_state).toBe('not_attempted');
  });

  it('refuses a competitor kind the model does not define', () => {
    const result = cp4AuditResult();
    const data = result.competitor_intelligence.data!;
    const broken = {
      ...result,
      competitor_intelligence: {
        ...result.competitor_intelligence,
        data: {
          ...data,
          candidates: [{ ...data.candidates[0]!, kind: 'obvious_competitor' }],
        },
      },
    };
    expect(() => parseAuditResult(broken)).toThrowError();
  });

  it('refuses a prevalence outside 0..1', () => {
    const result = cp4AuditResult();
    const data = result.competitor_intelligence.data!;
    const broken = {
      ...result,
      competitor_intelligence: {
        ...result.competitor_intelligence,
        data: {
          ...data,
          gaps: [{ ...data.gaps[0]!, competitor_prevalence: 1.4 }],
        },
      },
    };
    expect(() => parseAuditResult(broken)).toThrowError();
  });
});
