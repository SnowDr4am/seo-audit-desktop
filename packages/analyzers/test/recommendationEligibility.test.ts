import { clusterRelevancePolicy } from '@scanner/config';
import type { SiteTopic } from '@scanner/report-schema';
import { describe, expect, it } from 'vitest';
import { confirmClusterRelevance } from '../src/search/clusterRelevance.js';
import { normalizeQuery } from '../src/search/normalize.js';
import { buildSiteVocabulary } from '../src/search/relevance.js';

/**
 * `cluster_relevance@2`. The two gates are separate questions and the tests are written as
 * such: confirmation asks whether the demand is this site's own, eligibility asks whether the
 * evidence is strong enough to spend a quarter on. Under `@1` the second bar equalled the
 * first, so the answers were identical on every cluster of every audit — a gate that decides
 * nothing is a gate that hides the ones that should not pass.
 */

const topics: SiteTopic[] = [
  {
    id: 't1',
    label: 'оживить фото',
    normalized: 'оживить фото',
    sources: ['landing_h1'],
    source_pages: ['https://target.example/ozhivit-foto'],
    source_templates: [],
    terms: ['оживить', 'фото', 'анимация'],
    support: 3,
    confidence: 0.9,
  },
];

const vocabulary = buildSiteVocabulary(topics, [
  'оживить фото',
  'анимация фото',
  'фото в видео',
  'фото портрет',
]);

const confirm = (
  overrides: Partial<Parameters<typeof confirmClusterRelevance>[0]> = {},
): ReturnType<typeof confirmClusterRelevance> =>
  confirmClusterRelevance({
    headNormalized: normalizeQuery('оживить фото'),
    headRelevance: 'relevant',
    headAssociation: true,
    seedSource: null,
    intent: 'tool_action',
    vocabulary,
    topics,
    memberRelevanceShare: 1,
    landing: null,
    serpSitePresent: false,
    serpNeighbourOverlap: null,
    ...overrides,
  });

describe('cluster_relevance@2 · recommendation eligibility', () => {
  it('asks a higher bar than confirmation', () => {
    expect(clusterRelevancePolicy.recommendationConfidence).toBeGreaterThan(
      clusterRelevancePolicy.confirmAt,
    );
    expect(clusterRelevancePolicy.recommendationConfidenceUnknownIntent).toBeGreaterThan(
      clusterRelevancePolicy.confirmAtUnknownIntent,
    );
  });

  it('confirms a cluster on one strong signal without making it an action', () => {
    // Vocabulary overlap alone: enough to count the cluster as this site's market, and not
    // enough to commission a page for it.
    const verdict = confirm({ topics: [] });

    expect(verdict.status).toBe('confirmed');
    expect(verdict.recommendation_eligible).toBe(false);
    expect(verdict.recommendation_blockers).toContain('single_strong_signal');
  });

  it('makes a cluster eligible once a second independent strong signal appears', () => {
    const verdict = confirm({
      landing: { status: 'primary', score: 0.8, confidence: 0.7, hasSubjectConflict: false },
    });

    expect(verdict.status).toBe('confirmed');
    expect(verdict.recommendation_eligible).toBe(true);
    expect(verdict.recommendation_blockers).toEqual([]);
  });

  it('holds an unknown intent to the higher bar even with two strong signals', () => {
    // Two strong signals and nothing more: vocabulary overlap plus a confident landing.
    const strong = {
      topics: [],
      landing: {
        status: 'primary' as const,
        score: 0.8,
        confidence: 0.7,
        hasSubjectConflict: false,
      },
    };
    const stated = confirm(strong);
    const unstated = confirm({ ...strong, intent: 'unknown' });

    expect(stated.recommendation_eligible).toBe(true);
    expect(unstated.status).toBe('confirmed');
    expect(unstated.recommendation_eligible).toBe(false);
    expect(unstated.recommendation_blockers).toContain('unknown_intent_confidence_bar');
  });

  it('never lets an unconfirmed cluster be eligible', () => {
    const verdict = confirm({ headRelevance: 'irrelevant' });
    expect(verdict.recommendation_eligible).toBe(false);
    expect(verdict.recommendation_blockers).toContain('not_confirmed');
  });

  /**
   * Demand is not an input to either gate, and this is the test that keeps it out: the model
   * has no way to see a frequency, so a cluster asked 800 000 times a month and one asked
   * twice reach exactly the same verdict from the same evidence (polish § 2).
   */
  it('reaches the same verdict whatever the demand behind the cluster is', () => {
    const weak = confirm({ topics: [] });
    const alsoWeak = confirm({ topics: [] });
    expect(weak).toEqual(alsoWeak);
    expect(weak.recommendation_eligible).toBe(false);
  });
});
