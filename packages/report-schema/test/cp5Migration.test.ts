import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, parseAuditResult, parseStoredAuditResult } from '../src/index.js';
import { cp0AuditResultJson } from './fixtures.js';
import { cp4AuditResult } from './cp4Fixture.js';
import { cp5AuditResult, strategicAnalysisFixture } from './cp5Fixture.js';

describe('CP5 schema', () => {
  it('rides the current schema version', () => {
    expect(SCHEMA_VERSION).toBe('1.24.0');
  });

  it('accepts a full strategic analysis payload', () => {
    const result = parseAuditResult(cp5AuditResult());
    const data = result.strategic_analysis.data!;

    expect(data.version).toBe('ai_analyst@1');
    expect(data.analysis_status).toBe('completed');
    expect(data.root_causes).toHaveLength(2);
    expect(data.priorities).toHaveLength(2);
    expect(data.do_not_conclude.length).toBeGreaterThan(0);
    // Fact, comparison, inference and recommendation are separate fields, not a writing style.
    expect(data.root_causes.map((cause) => cause.inference_type)).toContain(
      'comparative_observation',
    );
  });

  it('expresses an analysis that ran and found no model', () => {
    const analysis = {
      ...strategicAnalysisFixture(),
      analysis_status: 'unavailable' as const,
      reason_code: 'provider_not_configured',
      executive_assessment: null,
      root_causes: [],
      priorities: [],
    };
    const result = parseAuditResult({
      ...cp5AuditResult(),
      strategic_analysis: {
        status: 'ok',
        data: analysis,
        stage: 'AI_ANALYST',
        completed_at: null,
      },
    });

    // Distinguishable from "never asked": the section has data, and the data says why.
    expect(result.strategic_analysis.data?.analysis_status).toBe('unavailable');
  });

  it('defaults an audit that never ran the analyst to "not analyzed"', () => {
    const withoutAnalysis = { ...cp4AuditResult() } as Record<string, unknown>;
    delete withoutAnalysis['strategic_analysis'];

    const result = parseAuditResult({ ...withoutAnalysis, schema_version: SCHEMA_VERSION });
    expect(result.strategic_analysis.status).toBe('not_analyzed');
    expect(result.strategic_analysis.data).toBeNull();
  });

  it('migrates a CP4 audit by version bump alone', () => {
    const stored = { ...cp4AuditResult(), schema_version: '1.5.0' } as Record<string, unknown>;
    const metadata = stored['metadata'] as Record<string, unknown>;
    stored['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.5.0' },
    };
    delete stored['strategic_analysis'];

    const migrated = parseStoredAuditResult(stored);
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.metadata.versions.schema).toBe(SCHEMA_VERSION);
    // Everything CP0-CP4 measured survives the bump untouched.
    expect(migrated.search_intelligence.data).not.toBeNull();
    expect(migrated.competitor_intelligence.data?.gaps).toHaveLength(2);
    // Nobody ever asked a model about this audit, and reopening it must not go and ask one.
    expect(migrated.strategic_analysis.status).toBe('not_analyzed');
    expect(migrated.strategic_analysis.data).toBeNull();
  });

  it('migrates a CP0 audit all the way to the current schema without a rescan', () => {
    const migrated = parseStoredAuditResult(cp0AuditResultJson());
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.strategic_analysis.data).toBeNull();
    expect(migrated.page_inventory.pages.length).toBeGreaterThan(0);
  });

  it('round-trips a stored CP5 audit unchanged', () => {
    const stored = JSON.parse(JSON.stringify(cp5AuditResult())) as unknown;
    const reopened = parseStoredAuditResult(stored);
    expect(reopened.strategic_analysis.data?.root_causes).toHaveLength(2);
    expect(reopened.strategic_analysis.data?.usage.live_executions).toBe(1);
  });
});
