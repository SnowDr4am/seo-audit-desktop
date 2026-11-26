import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';

/** An audit stored before opportunity@4: no result page checked, levels and targets uncapped. */
const legacyWithoutSerp = (): AuditResult => {
  const result = cp3AuditResult();
  const data = result.search_intelligence.data!;
  data.serp = [];
  data.serp_run = { ...data.serp_run, status: 'not_measured', reason: 'not_recorded' };
  data.summary.queries_in_top_10 = null;
  data.summary.queries_not_found = null;
  const first = data.opportunities[0]!;
  data.opportunities = [
    first,
    { ...first, id: 'op_002', type: 'optimize_existing', landing_url: null },
  ];
  data.topics = [
    ...data.topics,
    { ...data.topics[0]!, id: 't02', label: 'BreadcrumbList', sources: ['schema_type'] },
  ];
  result.opportunities = data.opportunities;
  return result;
};

describe('a legacy audit reopened in the current report', () => {
  const search = () => buildReportViewModel(legacyWithoutSerp()).search;

  it('does not print "optimize the existing page" without a page', () => {
    expect(search().opportunities.map((entry) => entry.id)).toEqual(['op_001']);
  });

  it('holds a high level down when no result page was checked', () => {
    const [opportunity] = search().opportunities;
    expect(opportunity?.level).toBe('medium');
    expect(opportunity?.capLabels.length).toBeGreaterThan(0);
    expect(search().metrics.find((metric) => metric.key === 'opportunities')?.value).toBe('0');
  });

  it('does not list a schema.org type as a site topic', () => {
    expect(search().topics.map((topic) => topic.label)).not.toContain('BreadcrumbList');
  });

  it('prints no positions for an unmeasured SERP', () => {
    expect(search().metrics.find((metric) => metric.key === 'found_within_depth')?.value).toBe('—');
  });
});
