import { describe, expect, it } from 'vitest';
import type { TemplateCluster } from '@scanner/report-schema';
import { breakdownByTemplate, summarizeCoverage } from '../src/site/aggregate.js';

const cluster = (id: string, count: number): TemplateCluster => ({
  template_id: id,
  fingerprint: id,
  algorithm_version: 'fingerprint@1',
  label: `/${id}/*`,
  page_type: 'product',
  page_type_confidence: 0.9,
  page_type_reasons: [],
  url_patterns: [`/${id}/*`],
  coverage: { observed: count, discovered: count, ratio: 1, rendered: 0, screenshots: 0 },
  indexable: count,
  depth: { min: 1, max: 1, avg: 1 },
  inlinks: { min: 1, max: 1, avg: 1 },
  outlinks: { min: 1, max: 1, avg: 1 },
  characteristics: [],
  urls: Array.from({ length: count }, (_, index) => `https://example.com/${id}/${index}`),
  representatives: [],
  findings: [],
  outliers: [],
  evidence_ids: [],
});

describe('template aggregation', () => {
  it('calls a problem systemic when it covers most of a template', () => {
    const preset = cluster('preset', 20);
    const rows = breakdownByTemplate(preset.urls.slice(0, 19), [preset]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('systemic');
    expect(rows[0]!.affected).toBe(19);
    expect(rows[0]!.observed).toBe(20);
    expect(rows[0]!.coverage).toBeCloseTo(0.95, 2);
  });

  it('calls a rare problem an individual exception', () => {
    const article = cluster('article', 32);
    const rows = breakdownByTemplate(article.urls.slice(0, 2), [article]);
    expect(rows[0]!.kind).toBe('exception');
  });

  it('calls neither when the split is in between', () => {
    const article = cluster('article', 20);
    const rows = breakdownByTemplate(article.urls.slice(0, 8), [article]);
    expect(rows[0]!.kind).toBe('mixed');
  });

  it('never calls anything systemic in a template too small to judge', () => {
    const tiny = cluster('tiny', 2);
    const rows = breakdownByTemplate(tiny.urls, [tiny]);
    expect(rows[0]!.kind).toBe('mixed');
    expect(rows[0]!.coverage).toBe(1);
  });

  it('splits one finding across the templates it actually touches', () => {
    const preset = cluster('preset', 10);
    const article = cluster('article', 10);
    const rows = breakdownByTemplate([...preset.urls, article.urls[0]!], [preset, article]);
    expect(rows.map((row) => [row.template_id, row.affected, row.kind])).toEqual([
      ['preset', 10, 'systemic'],
      ['article', 1, 'exception'],
    ]);
  });

  it('counts observed pages, never the discovered population', () => {
    const preset = cluster('preset', 20);
    preset.coverage.discovered = 153;
    const rows = breakdownByTemplate(preset.urls.slice(0, 19), [preset]);
    expect(rows[0]!.observed).toBe(20);
  });
});

describe('crawl coverage', () => {
  it('reports the honest ratio and marks a small sample', () => {
    const coverage = summarizeCoverage({ discovered: 573, observed: 40, rendered: 5 });
    expect(coverage.ratio).toBeCloseTo(0.07, 2);
    expect(coverage.sampled).toBe(true);
  });

  it('does not mark a nearly complete crawl as sampled', () => {
    const coverage = summarizeCoverage({ discovered: 45, observed: 40, rendered: 5 });
    expect(coverage.sampled).toBe(false);
  });

  it('never claims to have found fewer URLs than it crawled', () => {
    const coverage = summarizeCoverage({ discovered: 3, observed: 10, rendered: 0 });
    expect(coverage.discovered).toBe(10);
    expect(coverage.ratio).toBe(1);
  });
});
