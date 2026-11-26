import { describe, expect, it } from 'vitest';
import {
  assessCoverageSufficiency,
  opportunityInvariantViolations,
  parseStoredAuditResult,
  reportFactsOf,
  runReportQualityGates,
  type AuditResult,
  type SearchOpportunity,
} from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A 1.20.0 audit whose SERP stage never opened a page, as the Lumee run of 2026-09-14 did. */
const legacyWithoutSerp = (): Record<string, unknown> => {
  const stored = clone(cp3AuditResult());
  Reflect.set(stored, 'schema_version', '1.20.0');
  const data = stored.search_intelligence.data!;
  Reflect.deleteProperty(data, 'serp_run');
  Reflect.deleteProperty(data, 'seed_rejections');
  data.serp = [];
  data.clusters[0]!.serp_queries = [];
  data.coverage_score = { ...data.coverage_score!, sufficiency: null };
  data.summary.queries_in_top_10 = 0;
  data.summary.queries_not_found = 0;
  Reflect.deleteProperty(stored, 'report_quality');
  return stored as unknown as Record<string, unknown>;
};

describe('schema 1.21.0 migration of a legacy audit', () => {
  it('turns zero positions measured from no SERP into not measured', () => {
    const migrated = parseStoredAuditResult(legacyWithoutSerp());
    const data = migrated.search_intelligence.data!;

    expect(migrated.schema_version).toBe('1.24.0');
    expect(data.serp_run).toMatchObject({ status: 'not_measured', reason: 'not_recorded' });
    expect(data.summary.queries_in_top_10).toBeNull();
    expect(data.summary.queries_not_found).toBeNull();
    expect(migrated.report_quality).toBeNull();
  });

  it('withdraws a coverage number the stored evidence cannot carry', () => {
    const migrated = parseStoredAuditResult(legacyWithoutSerp());
    const coverage = migrated.search_intelligence.data!.coverage_score!;

    expect(coverage.value).toBeNull();
    expect(coverage.sufficiency?.state).toBe('insufficient_evidence');
    expect(coverage.sufficiency?.reasons).toContain('serp_not_measured');
    expect(migrated.scores.axes.search_coverage).toBeUndefined();
  });

  it('keeps the positions of a legacy audit that did check result pages', () => {
    const stored = clone(cp3AuditResult());
    Reflect.set(stored, 'schema_version', '1.20.0');
    Reflect.deleteProperty(stored.search_intelligence.data!, 'serp_run');

    const data = parseStoredAuditResult(stored).search_intelligence.data!;
    expect(data.serp_run.status).toBe('partial');
    expect(data.summary.queries_in_top_20).toBe(1);
  });
});

describe('report facts', () => {
  it('states unmeasured search presence as not measured, never as zero', () => {
    const facts = reportFactsOf(parseStoredAuditResult(legacyWithoutSerp()));

    expect(facts.search.serp.state).toBe('not_measured');
    expect(facts.search.serp.in_top_10).toBeNull();
    expect(facts.search.presence).toMatchObject({ state: 'not_measured', queries_with_site: null });
    expect(facts.search.coverage.value).toBeNull();
  });

  it('reads presence from the checked result pages only', () => {
    const facts = reportFactsOf(cp3AuditResult());

    expect(facts.search.serp.state).toBe('measured');
    expect(facts.search.presence).toMatchObject({
      state: 'observed_in_serp',
      queries_with_site: 1,
      checked_queries: 1,
      depth: 50,
    });
    expect(facts.search.confirmed_without_landing).toBeLessThanOrEqual(facts.search.confirmed!);
  });
});

describe('report quality gates', () => {
  const failed = (result: AuditResult): string[] =>
    runReportQualityGates(result)
      .checks.filter((check) => !check.passed)
      .map((check) => check.code);

  it('passes a report that agrees with itself', () => {
    const quality = runReportQualityGates(cp3AuditResult());
    expect(failed(cp3AuditResult())).toEqual([]);
    expect(quality.status).toBe('ok');
  });

  it('marks positions printed without a checked result page as inconsistent', () => {
    const result = cp3AuditResult();
    const data = result.search_intelligence.data!;
    data.serp = [];
    data.serp_run = {
      ...data.serp_run,
      status: 'not_measured',
      reason: 'stage_deadline_exhausted',
    };

    expect(failed(result)).toContain('serp_not_measured_has_no_positions');
    expect(failed(result)).toContain('no_high_confidence_serp_conclusion_without_serp');
    expect(runReportQualityGates(result).status).toBe('inconsistent');
  });

  it('refuses a coverage axis the evidence did not earn', () => {
    const result = cp3AuditResult();
    result.search_intelligence.data!.coverage_score = {
      ...result.search_intelligence.data!.coverage_score!,
      value: null,
    };

    expect(failed(result)).toContain('coverage_number_requires_sufficiency');
  });

  it('refuses "optimize the existing page" with no page', () => {
    const result = cp3AuditResult();
    result.opportunities = [
      { ...result.opportunities[0]!, type: 'optimize_existing', landing_url: null },
    ];

    expect(failed(result)).toContain('opportunity_target_consistent');
  });

  it('refuses overlap totals counted two different ways', () => {
    const result = cp3AuditResult();
    result.search_intelligence.data!.summary.landing_overlap_risks = 3;

    expect(failed(result)).toContain('overlap_totals_consistent');
  });
});

describe('coverage sufficiency', () => {
  const clusters = (count: number, checked: number) =>
    Array.from({ length: count }, (_, index) => ({
      relevanceStatus: 'confirmed',
      serpChecked: index < checked,
      mappingStatus: 'primary',
    }));

  it('is insufficient when no result page was checked', () => {
    const verdict = assessCoverageSufficiency({
      clusters: clusters(10, 0),
      seoLandings: { known: 10, crawled: 10 },
      crawlCutShort: false,
    });
    expect(verdict.state).toBe('insufficient_evidence');
    expect(verdict.reasons).toEqual(['serp_not_measured']);
  });

  it('is measured when the result pages and the landings were both read', () => {
    const verdict = assessCoverageSufficiency({
      clusters: clusters(5, 5),
      seoLandings: { known: 10, crawled: 9 },
      crawlCutShort: true,
    });
    expect(verdict).toMatchObject({ state: 'measured', reasons: [] });
  });

  it('is low confidence between the two bars', () => {
    expect(
      assessCoverageSufficiency({
        clusters: clusters(10, 4),
        seoLandings: { known: 10, crawled: 10 },
        crawlCutShort: false,
      }),
    ).toMatchObject({ state: 'low_confidence', reasons: ['serp_share_below_bar'] });
  });

  it('is insufficient when a cut crawl missed most landings', () => {
    const verdict = assessCoverageSufficiency({
      clusters: clusters(10, 10),
      seoLandings: { known: 26, crawled: 5 },
      crawlCutShort: true,
    });
    expect(verdict.state).toBe('insufficient_evidence');
    expect(verdict.reasons).toContain('landing_crawl_below_low_bar');
  });

  it('is insufficient on a cut crawl that recorded no landing lane', () => {
    const verdict = assessCoverageSufficiency({
      clusters: clusters(10, 10),
      seoLandings: null,
      crawlCutShort: true,
    });
    expect(verdict.reasons).toContain('landing_crawl_not_recorded_on_cut_crawl');
  });
});

describe('opportunity invariants', () => {
  const base = (): SearchOpportunity => cp3AuditResult().opportunities[0]!;

  it('accepts a consistent opportunity', () => {
    expect(opportunityInvariantViolations(base())).toEqual([]);
  });

  it('refuses a create-landing next to an existing page', () => {
    expect(
      opportunityInvariantViolations({
        ...base(),
        type: 'create_landing',
        inputs: { ...base().inputs, landing: 'missing', technical: 'ready' },
      }),
    ).toEqual(
      expect.arrayContaining(['create_landing_with_existing_page', 'missing_landing_with_url']),
    );
  });

  it('refuses "technically ready" about a page that does not exist', () => {
    expect(
      opportunityInvariantViolations({
        ...base(),
        type: 'create_landing',
        landing_url: null,
        inputs: { ...base().inputs, landing: 'missing', technical: 'ready' },
      }),
    ).toEqual(['technical_state_without_page']);
  });
});
