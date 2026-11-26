import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, parseStoredAuditResult, serpSelectionMeasured } from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A 1.8.0 audit, i.e. one written before two-wave SERP recorded how it spent its budget. */
const storedBeforeR2 = (): Record<string, unknown> => {
  const stored = clone(cp3AuditResult()) as Record<string, unknown>;
  stored['schema_version'] = '1.8.0';
  const search = stored['search_intelligence'] as { data: Record<string, unknown> };
  (search.data['limits'] as Record<string, unknown>)['budget_version'] = 'search_budget@1';
  const queries = search.data['serp'] as Record<string, unknown>[];
  for (const query of queries) delete query['selection_reason'];
  const summary = search.data['summary'] as Record<string, unknown>;
  for (const key of [
    'serp_clusters_checked',
    'serp_clusters_skipped',
    'serp_selection',
    'serp_skipped_reasons',
  ]) {
    delete summary[key];
  }
  return stored;
};

describe('R2 schema — SERP selection bookkeeping', () => {
  it('migrates a pre-R2 audit by version bump alone', () => {
    const migrated = parseStoredAuditResult(storedBeforeR2());

    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.metadata.versions.schema).toBe(SCHEMA_VERSION);
    expect(migrated.search_intelligence.data?.clusters).toHaveLength(1);
  });

  /**
   * The point of the migration. That run selected its queries by head-query confidence and
   * never recorded a reason; deriving one now — or deriving "0 skipped" from the fact that
   * nothing was written down — would credit it with a decision it never made.
   */
  it('does not invent a selection reason for a run that never recorded one', () => {
    const data = parseStoredAuditResult(storedBeforeR2()).search_intelligence.data!;

    expect(data.serp.every((query) => query.selection_reason === null)).toBe(true);
    expect(data.summary.serp_selection).toEqual([]);
    expect(data.summary.serp_skipped_reasons).toEqual([]);
    expect(data.summary.serp_clusters_checked).toBe(0);
    expect(data.summary.serp_clusters_skipped).toBe(0);
    // …and the report is told those zeros are absences, so it prints "не измерялось" rather
    // than a count that would read as "this run checked nothing" (R1).
    expect(serpSelectionMeasured(data)).toBe(false);
  });

  it('keeps the reasons an R2 audit did record', () => {
    const data = parseStoredAuditResult(clone(cp3AuditResult())).search_intelligence.data!;

    expect(data.serp[0]?.selection_reason).toBe('confirmed_cluster');
    expect(data.summary.serp_clusters_checked).toBe(1);
    expect(serpSelectionMeasured(data)).toBe(true);
  });
});
