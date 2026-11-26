import { describe, expect, it } from 'vitest';
import { reportFactsOf } from '../src/reportFacts.js';
import {
  scoreVisibility,
  visibilityInputOf,
  type VisibilityInput,
} from '../src/visibilityScore.js';
import { cp5AuditResult } from './cp5Fixture.js';

const base: VisibilityInput = {
  index: { checked: 10, inIndex: 10 },
  serp: { bestRanks: [1, 3, 8, 12, null] },
  coverage: 80,
  landingTextRatios: [1.1, 0.9, 1.2],
  commercial: { price: true, reviews: true, legal: true, contacts: true },
};

describe('content and visibility score', () => {
  it('scores a site found in the index and the Top high', () => {
    expect(scoreVisibility(base).value).toBeGreaterThanOrEqual(75);
  });

  it('keeps a site out of the index at or below 15 however good its pages are', () => {
    const score = scoreVisibility({ ...base, index: { checked: 14, inIndex: 0 } });
    expect(score.value).toBeLessThanOrEqual(15);
    expect(score.capped_by).toBe('not_indexed');
  });

  it('drops an unmeasured part instead of scoring it as zero', () => {
    const withoutIndex = scoreVisibility({ ...base, index: null });
    expect(withoutIndex.parts.find((part) => part.part === 'index')?.value).toBeNull();
    expect(withoutIndex.value).toBeGreaterThan(50);
  });

  it('says nothing when nothing was measured', () => {
    expect(
      scoreVisibility({
        index: null,
        serp: null,
        coverage: null,
        landingTextRatios: null,
        commercial: { price: null, reviews: null, legal: null, contacts: null },
      }).value,
    ).toBeNull();
  });

  it('counts thin landings and missing trust elements against the site', () => {
    const thin = scoreVisibility({
      ...base,
      landingTextRatios: [0.25, 0.3],
      commercial: { price: false, reviews: false, legal: false, contacts: true },
    });
    expect(thin.value!).toBeLessThan(scoreVisibility(base).value!);
  });
});

describe('visibility inputs read off a stored audit', () => {
  it('reads what was measured and leaves the index unmeasured on an audit that never asked', () => {
    const result = cp5AuditResult();
    const input = visibilityInputOf(result);
    expect(input.index).toBeNull();
    expect(input.coverage).toBe(reportFactsOf(result).search.coverage.value);
    expect(input.commercial).toEqual({ price: null, reviews: null, legal: null, contacts: null });
  });

  it('caps the score of an audit whose index check found nothing', () => {
    const result = cp5AuditResult();
    result.search_intelligence.data!.index = {
      status: 'checked',
      reason_code: null,
      checked_urls: 8,
      in_index_urls: 0,
      site_found_total: 0,
      host_found_total: 0,
      control_ok: true,
      collected_at: null,
      sample: [],
    };
    const facts = reportFactsOf(result);
    expect(facts.scores.visibility.value).not.toBeNull();
    expect(facts.scores.visibility.value!).toBeLessThanOrEqual(10);
  });

  it('states the build score without the speed penalty', () => {
    const facts = reportFactsOf(cp5AuditResult());
    expect(facts.scores.build).toBe(Math.round(100 - facts.technical_health.penalty.from_other));
  });
});
