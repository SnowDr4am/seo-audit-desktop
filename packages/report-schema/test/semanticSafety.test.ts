import { describe, expect, it } from 'vitest';
import {
  clientActionsOf,
  landingMappingSourceViolationsOf,
  runReportQualityGates,
  semanticActionSafetyViolationsOf,
  withholdUnsafeRecommendations,
  type AuditResult,
} from '../src/index.js';
import {
  clusterWith,
  finalAuditResult,
  landingOf,
  opportunityOf,
  overlapOf,
  pagePlanOf,
  sharedIntentRelation,
  PAGE_A,
  PAGE_B,
} from './finalClientFixture.js';

const failed = (result: AuditResult): string[] =>
  runReportQualityGates(result)
    .checks.filter((check) => !check.passed)
    .map((check) => check.code);

const PAGE_C = 'https://demo.example/ru/sozdat-ai-foto';

describe('semantic_action_safety', () => {
  it('flags a Title/H1 rewrite for a cluster whose head is a quoted line', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'Фотография на которой меня нет',
          landing: landingOf(PAGE_A, 0.9),
          relevance: {
            status: 'confirmed',
            recommendation_eligible: true,
            query_class: 'sentence_fragment',
          } as never,
        }),
      ],
      pages: [
        pagePlanOf(PAGE_A, {
          action: 'replace',
          value: 'Фотография на которой меня нет — Lumee',
          clusters: ['Фотография на которой меня нет'],
        }),
      ],
    });
    expect(semanticActionSafetyViolationsOf(result).join(' ')).toContain('cluster_not_actionable');

    // The filter in front of the report turns it into no rewrite at all, and the gate is green on
    // what would actually be printed.
    const withheld = withholdUnsafeRecommendations(result);
    const metadata = clientActionsOf(withheld).actions.filter(
      (action) => action.type === 'metadata',
    );
    expect(
      metadata.flatMap((action) => action.metadata).every((entry) => entry.proposed === null),
    ).toBe(true);
    expect(semanticActionSafetyViolationsOf(withheld)).toEqual([]);
    expect(failed(withheld)).not.toContain('semantic_action_safety');
  });

  it('flags a ready rewrite whose result page is not a product market', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          landing: landingOf(PAGE_A, 0.9),
          relevance: {
            status: 'confirmed',
            recommendation_eligible: true,
            query_class: 'product_relevant',
            serp_content: {
              class: 'entertainment_media',
              results: 10,
              media_share: 0.8,
              adult_share: 0,
              tool_share: 0,
              category_share: 0,
              sample_domains: [],
            },
          } as never,
        }),
      ],
      pages: [pagePlanOf(PAGE_A, { action: 'replace', value: 'Новый заголовок' })],
    });
    const actions = clientActionsOf(result).actions.filter((action) => action.type === 'metadata');
    expect(actions.every((action) => action.status !== 'actionable')).toBe(true);
    expect(actions.flatMap((action) => action.metadata)[0]?.blocker_codes).toContain(
      'serp_intent_not_product',
    );
  });

  it('flags a page move no merge verdict supports', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          landing: landingOf(PAGE_A),
          demand: { primary_query_frequency: 200_000 } as never,
        }),
        clusterWith({
          cluster_id: 'cluster_b',
          landing: landingOf(PAGE_B),
          demand: { primary_query_frequency: 1000 } as never,
        }),
      ],
      relations: [sharedIntentRelation('cluster_a', 'cluster_b', { confidence: 0.85 })],
      opportunities: [opportunityOf({ id: 'op_1', cluster_id: 'cluster_a' })],
    });
    // Without a merge verdict the plan asks for a decision, never for a move.
    const landing = clientActionsOf(result).actions.filter((action) => action.landing !== null);
    expect(landing.every((action) => !action.destructive)).toBe(true);
    expect(semanticActionSafetyViolationsOf(result)).toEqual([]);
  });

  it('flags an opportunity on a head the result page showed to be a work, and the filter removes it', () => {
    // An audit stored before the verdict gated eligibility: confirmed on wording, a cartoon by SERP.
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'Легенда об аватаре аанге',
          landing: landingOf(null),
          relevance: {
            status: 'confirmed',
            recommendation_eligible: true,
            query_class: 'entertainment_media',
          } as never,
        }),
      ],
      opportunities: [
        opportunityOf({
          id: 'op_1',
          cluster_id: 'Легенда об аватаре аанге',
          type: 'create_landing',
          landing_url: null,
        }),
      ],
    });
    expect(semanticActionSafetyViolationsOf(result)).toContain(
      'opportunity:op_1:cluster_not_actionable',
    );
    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.opportunities).toEqual([]);
    expect(semanticActionSafetyViolationsOf(withheld)).toEqual([]);
  });
});

describe('landing_mapping_single_source', () => {
  const mapped = (candidates: string[]) => ({
    ...landingOf(null)!,
    status: 'ambiguous' as const,
    state: 'ambiguous' as const,
    secondary_urls: candidates,
    candidate_urls: candidates,
  });

  it('holds when every section reads the cluster candidates', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'Генерация фото нейросетью',
          landing: mapped([PAGE_A, PAGE_C]),
          cannibalization: overlapOf([PAGE_A, PAGE_C]),
          demand: { primary_query_frequency: 35_313 } as never,
        }),
      ],
    });
    const action = clientActionsOf(result).actions.find((entry) => entry.landing !== null);
    expect(action?.landing?.candidate_urls.sort()).toEqual([PAGE_A, PAGE_C].sort());
    expect(landingMappingSourceViolationsOf(result)).toEqual([]);
  });

  it('breaks when the overlap names a page the mapping never offered', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'Генерация фото нейросетью',
          landing: mapped([PAGE_A, PAGE_C]),
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: { primary_query_frequency: 35_313 } as never,
        }),
      ],
    });
    expect(landingMappingSourceViolationsOf(result).join(' ')).toContain(
      'overlap_outside_candidates',
    );
    expect(failed(result)).toContain('landing_mapping_single_source');
  });
});
