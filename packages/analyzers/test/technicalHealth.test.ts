import { describe, expect, it } from 'vitest';
import type { CrawlCoverage, Finding, TemplateFinding } from '@scanner/report-schema';
import { scoreTechnicalHealth } from '../src/score/technicalHealth.js';

const coverage: CrawlCoverage = {
  discovered: 40,
  observed: 40,
  rendered: 5,
  ratio: 1,
  sampled: false,
};

const templateRow = (overrides: Partial<TemplateFinding> = {}): TemplateFinding => ({
  template_id: 'tpl',
  code: 'TECH.META.DESCRIPTION_MISSING',
  severity: 'medium',
  affected: 19,
  observed: 20,
  coverage: 0.95,
  kind: 'systemic',
  sample_urls: [],
  ...overrides,
});

const finding = (overrides: Partial<Finding> = {}): Finding => ({
  id: '01J0000000000000000000000A',
  code: 'TECH.META.DESCRIPTION_MISSING',
  section: 'technical',
  severity: 'medium',
  confidence: 'high',
  scope: { type: 'site', affected: { count: 1, total: 40, sample_urls: [] } },
  template_breakdown: [],
  systemic: false,
  facts: [],
  inferences: [],
  recommendation: null,
  evidence_ids: [],
  impact: { axis: 'technical', estimate: 'medium', rationale_code: 'x' },
  effort: { size: 'S', who: 'dev' },
  priority: { rank: 1, score: 1, inputs: {} },
  provenance: {
    produced_by: 'analyzer:test@1',
    ruleset_version: 'ruleset@1',
    generated_at: '2026-09-07T10:00:00.000Z',
  },
  ...overrides,
});

const score = (findings: Finding[], observed = 40, indexable = 40): number =>
  scoreTechnicalHealth({
    findings,
    coverage,
    indexablePages: indexable,
    observedPages: observed,
  }).value;

describe('technical health score', () => {
  it('is 100 when nothing was found', () => {
    expect(score([])).toBe(100);
  });

  it('is deterministic and versioned', () => {
    const input = {
      findings: [finding()],
      coverage,
      indexablePages: 40,
      observedPages: 40,
    };
    const first = scoreTechnicalHealth(input);
    expect(first).toEqual(scoreTechnicalHealth(input));
    expect(first.version).toBe('technical-health@3');
  });

  it('punishes a systemic template problem harder than an isolated one', () => {
    const isolated = finding({
      scope: { type: 'url', affected: { count: 1, total: 40, sample_urls: [] } },
    });
    const systemic = finding({
      scope: {
        type: 'template',
        template_id: 'tpl',
        affected: { count: 19, total: 40, sample_urls: [] },
      },
      systemic: true,
      template_breakdown: [templateRow()],
    });
    expect(score([systemic])).toBeLessThan(score([isolated]));
  });

  it('does not multiply the penalty by the number of affected URLs', () => {
    const few = finding({
      template_breakdown: [templateRow({ affected: 6, observed: 6, coverage: 1 })],
      scope: { type: 'site', affected: { count: 6, total: 40, sample_urls: [] } },
    });
    const many = finding({
      template_breakdown: [templateRow({ affected: 600, observed: 600, coverage: 1 })],
      scope: { type: 'site', affected: { count: 600, total: 4000, sample_urls: [] } },
    });
    expect(score([few])).toBe(score([many]));
  });

  it('caps how much one severity class can remove', () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      finding({
        id: `01J000000000000000000000${index.toString(36).toUpperCase().padStart(2, '0')}`,
        code: `TECH.META.DESCRIPTION_MISSING`,
        severity: 'medium',
        scope: { type: 'site', affected: { count: 40, total: 40, sample_urls: [] } },
      }),
    );
    expect(score(many)).toBeGreaterThanOrEqual(100 - 25 - 1);
  });

  it('shares the lab speed cap in proportion, whatever order the findings sort in', () => {
    const lab = (code: string, rank: number, count: number, severity: Finding['severity']) =>
      finding({
        id: `01J00000000000000000000${code.length}${rank}`,
        code,
        section: 'performance',
        severity,
        priority: { rank, score: 1, inputs: {} },
        scope: { type: 'site', affected: { count, total: 3, sample_urls: [] } },
      });
    const lcp = lab('PERFORMANCE.LCP.SLOW', 2, 3, 'high');
    const cls = lab('PERFORMANCE.CLS.HIGH', 1, 2, 'high');
    const deltas = (findings: Finding[]) => {
      const result = scoreTechnicalHealth({
        findings,
        coverage,
        indexablePages: 40,
        observedPages: 40,
      });
      return Object.fromEntries(result.contributions.map((row) => [row.signal_code, row]));
    };
    const first = deltas([lcp, cls]);
    const swapped = deltas([
      { ...lcp, priority: { rank: 1, score: 1, inputs: {} } },
      { ...cls, priority: { rank: 2, score: 1, inputs: {} } },
    ]);

    const lcpDelta = first['PERFORMANCE.LCP.SLOW']!.delta;
    const clsDelta = first['PERFORMANCE.CLS.HIGH']!.delta;
    expect(Math.abs(lcpDelta)).toBeGreaterThan(Math.abs(clsDelta));
    expect(Math.abs(lcpDelta + clsDelta)).toBeCloseTo(12, 1);
    expect(swapped['PERFORMANCE.LCP.SLOW']!.delta).toBe(lcpDelta);
    expect(swapped['PERFORMANCE.CLS.HIGH']!.delta).toBe(clsDelta);
    expect(first['PERFORMANCE.LCP.SLOW']!.raw).toMatchObject({
      capped: { by: ['performance'] },
    });
  });

  it('does not mark an uncapped contribution as capped', () => {
    const result = scoreTechnicalHealth({
      findings: [finding()],
      coverage,
      indexablePages: 40,
      observedPages: 40,
    });
    expect(result.contributions[0]!.raw).not.toHaveProperty('capped');
  });

  it('weighs a low-confidence finding less than a certain one', () => {
    const certain = finding({ confidence: 'high' });
    const unsure = finding({ confidence: 'low' });
    expect(score([unsure])).toBeGreaterThan(score([certain]));
  });

  it('explains every point it removed', () => {
    const result = scoreTechnicalHealth({
      findings: [finding()],
      coverage,
      indexablePages: 40,
      observedPages: 40,
    });
    const removed = result.contributions.reduce((sum, row) => sum + Math.abs(row.delta), 0);
    expect(result.value).toBe(Math.round(100 - removed));
    expect(result.contributions[0]!.signal_code).toBe('TECH.META.DESCRIPTION_MISSING');
  });

  it('takes indexability into account as its own named contribution', () => {
    const result = scoreTechnicalHealth({
      findings: [],
      coverage,
      indexablePages: 20,
      observedPages: 40,
    });
    expect(result.contributions.map((row) => row.signal_code)).toEqual([
      'SCORE.INDEXABILITY_SHARE',
    ]);
    expect(result.value).toBe(95);
  });

  it('marks a score built on a small sample instead of scaling it', () => {
    const sampled = scoreTechnicalHealth({
      findings: [],
      coverage: { ...coverage, ratio: 0.07, sampled: true },
      indexablePages: 40,
      observedPages: 40,
    });
    expect(sampled.value).toBe(100);
    expect(sampled.notes).toContain('score.based_on_small_sample');
  });

  it('is marked experimental', () => {
    const result = scoreTechnicalHealth({
      findings: [],
      coverage,
      indexablePages: 40,
      observedPages: 40,
    });
    expect(result.experimental).toBe(true);
    expect(result.notes).toContain('score.experimental');
  });
});
