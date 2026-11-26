import { describe, expect, it } from 'vitest';
import { analystInputLimits } from '@scanner/config';
import { parseAuditResult, type AuditResult } from '@scanner/report-schema';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { buildAnalystInput, buildRefIndex } from '../src/stages/analyst/input.js';

const bundle = () => buildAnalystInput(cp4AuditResult());

/** The audit with one lab-measured page and no field source. */
const labOnlyAudit = (audit: AuditResult): unknown => ({
  ...audit,
  performance: {
    status: 'partial',
    reason_code: 'provider_not_configured',
    stage: 'PERFORMANCE',
    completed_at: null,
    data: {
      version: 'performance@1',
      policy_version: 'performance@1',
      thresholds_version: 'web_dev_cwv@2024',
      thresholds_source: 'web.dev',
      lab: {
        provider: 'lab:chromium',
        status: 'measured',
        conditions: null,
        runs: [
          {
            url: 'https://example.com/',
            final_url: 'https://example.com/',
            http_status: 200,
            selection_reason: 'home',
            template_id: null,
            page_type: 'home',
            status: 'measured',
            measured_at: '2026-09-12T00:00:00.000Z',
            metrics: [
              { code: 'lcp', source: 'lab', status: 'measured', value: 2100, rating: 'good' },
              { code: 'cls', source: 'lab', status: 'measured', value: 0.01, rating: 'good' },
              { code: 'ttfb', source: 'lab', status: 'measured', value: 300, rating: 'good' },
              { code: 'fcp', source: 'lab', status: 'measured', value: 1500, rating: 'good' },
              {
                code: 'inp',
                source: 'lab',
                status: 'not_measured',
                value: null,
                rating: null,
                reason_code: 'lab_has_no_interaction',
              },
            ],
          },
        ],
      },
      field: {
        provider: null,
        status: 'provider_not_configured',
        reason_code: 'provider_not_configured',
      },
      sampling: {
        budget: 3,
        candidates: 4,
        selected: 1,
        measured: 1,
        failed: 0,
        not_started: 0,
        unmeasured_pages: 3,
      },
      summary: { lab_pages_measured: 1, field_records: 0, findings_total: 0, provider_requests: 0 },
      disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
    },
  },
});

describe('analyst input builder', () => {
  it('aggregates instead of exporting: no page inventory, no keyword list', () => {
    const serialized = JSON.stringify(bundle());

    expect(serialized).not.toContain('page_inventory');
    expect(serialized).not.toContain('"keywords"');
    // Page snapshots are the crawler's business and never leave it.
    expect(serialized).not.toContain('noscript_chars');
    expect(serialized).not.toContain('spa_markers');
    expect(serialized).not.toContain('content_type');
  });

  it('never carries HTML', () => {
    const serialized = JSON.stringify(bundle());
    expect(serialized).not.toMatch(/<\/?[a-z][^>]*>/i);
    expect(serialized).not.toContain('<script');
    expect(serialized).not.toContain('<!DOCTYPE');
  });

  it('stays well under the size ceiling for a full CP4 audit', () => {
    const bytes = Buffer.byteLength(JSON.stringify(bundle()), 'utf8');
    expect(bytes).toBeLessThan(analystInputLimits.maxBundleBytes);
  });

  it('caps every list it carries', () => {
    const input = bundle() as Record<string, Record<string, unknown>>;
    expect((input['technical']!['findings'] as unknown[]).length).toBeLessThanOrEqual(
      analystInputLimits.maxFindings,
    );
    expect((input['search']!['clusters'] as unknown[]).length).toBeLessThanOrEqual(
      analystInputLimits.maxClusters,
    );
    expect((input['competitors']!['gaps'] as unknown[]).length).toBeLessThanOrEqual(
      analystInputLimits.maxGaps,
    );
  });

  it('keeps gap denominators attached to the observation', () => {
    const input = bundle() as Record<string, Record<string, unknown>>;
    const gaps = input['competitors']!['gaps'] as Record<string, unknown>[];
    for (const gap of gaps) {
      expect(typeof gap['competitor_present']).toBe('number');
      expect(typeof gap['competitor_count']).toBe('number');
    }
  });

  it('separates overlap risk from observed cannibalization', () => {
    const input = bundle() as Record<string, Record<string, unknown>>;
    const overlap = input['search']!['overlap'] as Record<string, unknown>;
    expect(overlap).toHaveProperty('landing_overlap_risks');
    expect(overlap).toHaveProperty('observed_cannibalization');
  });

  it('states what the audit did not establish', () => {
    const input = bundle() as Record<string, Record<string, unknown>>;
    const uncertainty = input['uncertainty']!;
    expect(Array.isArray(uncertainty['not_checked'])).toBe(true);
    // The autonomous boundary, stated rather than left to be inferred from an absence: the
    // model must not write a sentence about clicks, an index verdict or a link profile.
    expect(uncertainty['never_measured']).toContain('first_party_search_analytics');
    expect(uncertainty['never_measured']).toContain('search_console_clicks_impressions_ctr');
    expect(uncertainty['never_measured']).toContain('webmaster_index_status');
    expect(uncertainty['never_measured']).toContain('backlinks');
    expect(uncertainty['never_measured']).toContain('core_web_vitals');
    // R8 measures markup; it never observed an AI answer.
    expect(uncertainty['never_measured']).toContain('ai_search_visibility');
  });

  it('keeps the blanket core_web_vitals only while no performance metric was measured', () => {
    const input = bundle() as Record<string, Record<string, unknown>>;
    expect(input['uncertainty']!['never_measured']).toContain('core_web_vitals');
    expect(input['performance']).toEqual({
      available: false,
      reason_code: 'not_implemented_in_checkpoint',
    });
  });

  it('tells the model exactly which metrics it has, per source, once the lab measured some', () => {
    const audit = parseAuditResult(labOnlyAudit(cp4AuditResult()));
    const input = buildAnalystInput(audit) as Record<string, Record<string, unknown>>;
    const never = input['uncertainty']!['never_measured'] as string[];

    // A lab LCP exists and must not be refused; field data and INP do not and must not be invented.
    expect(never).not.toContain('core_web_vitals');
    expect(never).toContain('core_web_vitals_field_data');
    expect(never).toContain('performance_metric:inp');
    expect(never).not.toContain('performance_metric:lcp');
    const performance = input['performance']!;
    expect(performance['measured']).toEqual(
      expect.arrayContaining([{ metric: 'lcp', source: 'lab', pages: 1 }]),
    );
    expect(performance['not_measured']).toEqual(
      expect.arrayContaining([
        { metric: 'inp', source: 'lab', reason: 'lab_has_no_interaction' },
        { metric: 'lcp', source: 'field', reason: 'provider_not_configured' },
      ]),
    );
  });

  it('tells the model GEO/AEO was not measured rather than measured empty', () => {
    const input = bundle() as Record<string, Record<string, unknown>>;
    expect(input['geo']).toEqual({
      available: false,
      reason_code: 'not_implemented_in_checkpoint',
    });
  });

  it('says a missing section is unavailable rather than empty', () => {
    const audit = cp3AuditResult();
    const input = buildAnalystInput({
      ...audit,
      competitor_intelligence: {
        status: 'not_analyzed',
        reason_code: 'provider_not_configured',
        data: null,
        stage: 'COMPETITOR_QUALIFICATION',
        completed_at: null,
      },
    }) as Record<string, Record<string, unknown>>;

    expect(input['competitors']!['available']).toBe(false);
    expect(input['competitors']!['reason_code']).toBe('provider_not_configured');
    // Not an empty competitor list, which reads as "nobody else ranks for this".
    expect(input['competitors']).not.toHaveProperty('competitors');
  });

  it('indexes exactly the references the model was shown', () => {
    const audit = cp4AuditResult();
    const input = buildAnalystInput(audit);
    const index = buildRefIndex(audit, input);

    expect(index.clusterIds.has('c_aaaaaaaaaaaa')).toBe(true);
    expect(index.opportunityIds.has('op_001')).toBe(true);
    expect(index.gapIds.has('c_aaaaaaaaaaaa:commercial:public_pricing')).toBe(true);
    expect(index.competitors.has('alpha.example')).toBe(true);
    expect(index.clusterIds.has('c_not_a_cluster')).toBe(false);
  });

  it('admits stored competitor evidence URLs even when the bundle trimmed them', () => {
    const audit = cp4AuditResult();
    const index = buildRefIndex(audit, buildAnalystInput(audit));
    for (const profile of audit.competitor_intelligence.data!.competitor_profiles) {
      expect(index.urls.has(profile.url)).toBe(true);
    }
  });

  it('is deterministic: the same audit produces the same bundle', () => {
    expect(JSON.stringify(buildAnalystInput(cp4AuditResult()))).toBe(
      JSON.stringify(buildAnalystInput(cp4AuditResult())),
    );
  });
});
