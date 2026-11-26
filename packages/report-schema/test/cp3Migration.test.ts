import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, parseAuditResult, parseStoredAuditResult } from '../src/index.js';
import { cp0AuditResultJson, minimalAuditResult } from './fixtures.js';
import { cp2AuditResult } from './cp2Fixture.js';
import { cp3AuditResult, searchIntelligenceFixture } from './cp3Fixture.js';

describe('CP3 schema', () => {
  it('accepts a full Search Intelligence payload', () => {
    const result = parseAuditResult(cp3AuditResult());
    expect(result.search_intelligence.data?.clusters).toHaveLength(1);
    expect(result.opportunities).toHaveLength(1);
    expect(result.scores.axes.search_coverage?.value).toBe(45);
  });

  it('keeps Technical Health and Search Coverage as separate axes', () => {
    const result = parseAuditResult(cp3AuditResult());
    expect(result.scores.axes.technical).toBeDefined();
    expect(result.scores.axes.search_coverage).toBeDefined();
    // A single blended "SEO score" is exactly what CP3 § 29 forbids.
    expect(result.scores.headline).toEqual({ page_formal: null, content_visibility: null });
  });

  it('defaults an audit that never ran the search stages to "not analyzed"', () => {
    const withoutSearch = { ...cp2AuditResult() } as Record<string, unknown>;
    delete withoutSearch['search_intelligence'];

    const result = parseAuditResult({ ...withoutSearch, schema_version: SCHEMA_VERSION });
    expect(result.search_intelligence.status).toBe('not_analyzed');
    // Not an empty cluster list, which would read as "nobody searches for this".
    expect(result.search_intelligence.data).toBeNull();
  });

  it('migrates a CP0 audit all the way to the current schema without a rescan', () => {
    const migrated = parseStoredAuditResult(cp0AuditResultJson());
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.metadata.versions.schema).toBe(SCHEMA_VERSION);
    expect(migrated.search_intelligence.status).toBe('not_analyzed');
    expect(migrated.opportunities).toEqual([]);
  });

  it('migrates a CP2 audit by version bump alone', () => {
    const stored = { ...cp2AuditResult(), schema_version: '1.2.0' } as Record<string, unknown>;
    delete stored['search_intelligence'];
    const metadata = stored['metadata'] as Record<string, unknown>;
    stored['metadata'] = {
      ...metadata,
      versions: { ...(metadata['versions'] as Record<string, unknown>), schema: '1.2.0' },
    };

    const migrated = parseStoredAuditResult(stored);
    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.templates.templates.length).toBeGreaterThan(0);
    expect(migrated.site_intelligence.data).not.toBeNull();
  });

  it('back-fills the provider usage fields CP3 added', () => {
    const legacy = {
      ...minimalAuditResult(),
      provider_usage: [
        {
          provider: 'yandex',
          operation: 'wordstat.topRequests',
          request_count: 1,
          cost_usd: 0,
          occurred_at: '2026-09-08T09:00:00.000Z',
        },
      ],
    };
    const result = parseAuditResult(legacy);
    expect(result.provider_usage[0]).toMatchObject({
      cache_hits: 0,
      failures: 0,
      cost_basis: 'estimated',
    });
  });

  it('refuses a demand level the model does not define', () => {
    const data = searchIntelligenceFixture();
    const broken = {
      ...cp3AuditResult(),
      search_intelligence: {
        status: 'ok' as const,
        data: {
          ...data,
          clusters: [
            { ...data.clusters[0]!, demand: { ...data.clusters[0]!.demand, level: 'enormous' } },
          ],
        },
        stage: 'WORDSTAT_EXPANSION' as const,
        completed_at: null,
      },
    };
    expect(() => parseAuditResult(broken)).toThrowError();
  });

  it('keeps "not found within top N" expressible and distinct from a rank', () => {
    const data = searchIntelligenceFixture();
    const notFound = {
      ...cp3AuditResult(),
      search_intelligence: {
        status: 'ok' as const,
        data: {
          ...data,
          serp: [{ ...data.serp[0]!, best_rank: null, not_found_within_top: 50 }],
        },
        stage: 'WORDSTAT_EXPANSION' as const,
        completed_at: null,
      },
    };
    const result = parseAuditResult(notFound);
    expect(result.search_intelligence.data?.serp[0]?.best_rank).toBeNull();
    expect(result.search_intelligence.data?.serp[0]?.not_found_within_top).toBe(50);
  });

  it('rejects rank 0, which would mean "not ranked" dressed up as a position', () => {
    const data = searchIntelligenceFixture();
    const zeroRank = {
      ...cp3AuditResult(),
      search_intelligence: {
        status: 'ok' as const,
        data: {
          ...data,
          serp: [{ ...data.serp[0]!, best_rank: 0 }],
        },
        stage: 'WORDSTAT_EXPANSION' as const,
        completed_at: null,
      },
    };
    expect(() => parseAuditResult(zeroRank)).toThrowError();
  });
});
