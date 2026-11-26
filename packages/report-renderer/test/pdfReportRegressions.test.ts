import { describe, expect, it } from 'vitest';
import type { SerpResultClassification } from '@scanner/report-schema';
import { metadataReviewReasons, templateWhereLabel } from '../src/clientActionViewModel.js';
import { createTranslator } from '../src/i18n/index.js';
import { serpMixOf } from '../src/mainViewModel.js';

const classification = (
  query: string,
  rank: number,
  kind: SerpResultClassification['kind'],
): SerpResultClassification => ({
  version: 'serp_result_classification@test',
  url: `https://${query}-${rank}.example/`,
  domain: `${query}-${rank}.example`,
  rank,
  kind,
  confidence: 1,
  signals: [],
  blockers: [],
  source: 'serp',
  query,
  cluster_id: null,
});

describe('PDF report regressions', () => {
  const t = createTranslator('ru');

  it('uses one actual record population for every SERP-mix group including unknown', () => {
    const input = [
      classification('q1', 1, 'product_business'),
      classification('q1', 2, 'content'),
      classification('q2', 1, 'aggregator_marketplace'),
      classification('q2', 2, 'search_engine_owned'),
      classification('q2', 3, 'unknown'),
      classification('q2', 11, 'unknown'),
    ];
    const mix = serpMixOf(input, 10);

    expect(mix.records).toBe(5);
    expect(mix.queries).toBe(2);
    expect(Object.values(mix.counts).reduce((sum, count) => sum + count, 0)).toBe(mix.records);
  });

  it('finishes a shortened blocker list with an exact reason count', () => {
    const text = metadataReviewReasons(
      [
        'cluster_not_confirmed',
        'serp_not_checked_for_cluster',
        'mapping_subject_conflict',
        'head_query_not_actionable',
      ],
      t,
    );
    expect(text).toMatch(/; и ещё 2 причины$/);
    expect(text).not.toContain('и другое');
  });

  it.each([
    ['общий шаблон 1', 'общий шаблон 1 · 3 стр.'],
    ['шаблон /en/* + /ru/* #1', 'шаблон /en/* + /ru/* #1 · 3 стр.'],
    ['/catalog/*', 'шаблон /catalog/* · 3 стр.'],
  ])('adds the template prefix exactly once for %s', (source, expected) => {
    expect(templateWhereLabel(source, 3, t)).toBe(expected);
  });
});
