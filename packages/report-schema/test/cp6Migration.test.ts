import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  parseAuditResult,
  parseStoredAuditResult,
  safeParseAuditResult,
  type AuditResult,
} from '../src/index.js';
import { cp4AuditResult } from './cp4Fixture.js';
import { cp5AuditResult } from './cp5Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('CP6 schema', () => {
  it('rides the current schema version', () => {
    expect(SCHEMA_VERSION).toBe('1.24.0');
  });

  it('migrates a CP5 audit by version bump alone', () => {
    const stored = clone(cp5AuditResult()) as Record<string, unknown>;
    stored['schema_version'] = '1.6.0';

    const migrated = parseStoredAuditResult(stored);

    expect(migrated.schema_version).toBe('1.24.0');
    expect(migrated.metadata.versions.schema).toBe('1.24.0');
    // Nothing was recomputed: the sections are exactly what that run concluded.
    expect(migrated.strategic_analysis.data?.root_causes).toHaveLength(2);
    expect(migrated.competitor_intelligence.data?.summary.comparable).toBe(5);
  });

  it('leaves a reason code an earlier run chose alone', () => {
    const stored = clone(cp4AuditResult()) as Record<string, unknown>;
    stored['schema_version'] = '1.6.0';
    stored['competitor_intelligence'] = {
      status: 'not_analyzed',
      reason_code: 'not_in_profile',
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: null,
    };

    // A verdict this version would have written differently is still that run's verdict.
    expect(parseStoredAuditResult(stored).competitor_intelligence.reason_code).toBe(
      'not_in_profile',
    );
  });

  it('accepts the reason codes CP6 added', () => {
    const stored = clone(cp4AuditResult()) as Record<string, unknown>;
    stored['competitor_intelligence'] = {
      status: 'not_analyzed',
      reason_code: 'no_confirmed_clusters',
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: null,
    };

    expect(parseAuditResult(stored).competitor_intelligence.reason_code).toBe(
      'no_confirmed_clusters',
    );
  });
});

/**
 * The counts a report quotes come from one stage and the arrays behind them from another. A
 * reader has no way to tell which of the two is lying, so a contradiction must not be storable.
 */
describe('CP6 AuditResult invariants', () => {
  const issuesOf = (mutate: (result: AuditResult) => void): string[] => {
    const result = clone(cp5AuditResult());
    mutate(result);
    const parsed = safeParseAuditResult(result);
    return parsed.ok ? [] : parsed.issues.map((issue) => issue.message);
  };

  it('accepts the fixture as it stands', () => {
    expect(issuesOf(() => undefined)).toEqual([]);
  });

  it('refuses more comparable competitors than qualified ones', () => {
    const issues = issuesOf((result) => {
      result.competitor_intelligence.data!.summary.comparable = 9;
    });
    expect(issues.join(' ')).toContain('comparable competitors out of');
  });

  it('refuses more qualified competitors than candidates', () => {
    const issues = issuesOf((result) => {
      result.competitor_intelligence.data!.summary.qualified = 99;
    });
    expect(issues.join(' ')).toContain('qualified competitors out of');
  });

  it('refuses a gap numerator larger than its denominator', () => {
    const issues = issuesOf((result) => {
      result.competitor_intelligence.data!.gaps[0]!.competitor_present = 99;
    });
    expect(issues.join(' ')).toContain('competitors show the factor out of');
  });

  it('refuses a gap measured over more competitors than were readable', () => {
    const issues = issuesOf((result) => {
      result.competitor_intelligence.data!.summary.comparable = 2;
    });
    expect(issues.join(' ')).toContain('but only 2 were readable');
  });

  it('refuses more recommendation-eligible clusters than confirmed ones', () => {
    const issues = issuesOf((result) => {
      result.search_intelligence.data!.summary.clusters_recommendation_eligible = 99;
    });
    expect(issues.join(' ')).toContain('recommendation-eligible but only');
  });

  it('refuses a coverage denominator wider than the clusters discovered', () => {
    const issues = issuesOf((result) => {
      result.search_intelligence.data!.coverage_score!.clusters_total = 99;
    });
    expect(issues.join(' ')).toContain('counts more clusters than the');
  });

  it('refuses observed cannibalization without ranking evidence', () => {
    const issues = issuesOf((result) => {
      result.search_intelligence.data!.cannibalization = [
        {
          cluster_id: result.search_intelligence.data!.clusters[0]!.cluster_id,
          kind: 'observed_cannibalization',
          urls: ['https://example.com/a', 'https://example.com/b'],
          reason_codes: ['close_mapping_scores'],
          score_gap: 0.01,
          ranking_urls: [],
        },
      ];
    });
    expect(issues.join(' ')).toContain('requires at least two ranking URLs');
  });

  it('refuses an analyst reference that resolves to nothing', () => {
    const issues = issuesOf((result) => {
      result.strategic_analysis.data!.root_causes[0]!.evidence_refs = [
        { kind: 'finding', ref: 'F_INVENTED', label: '' },
      ];
    });
    expect(issues.join(' ')).toContain('resolves to nothing in this audit');
  });
});
