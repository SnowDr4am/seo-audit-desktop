import { describe, expect, it } from 'vitest';
import { clientActionsOf, runReportQualityGates, type AuditResult } from '../src/index.js';
import {
  clusterWith,
  finalAuditResult,
  landingOf,
  opportunityOf,
  overlapOf,
  sharedIntentRelation,
  PAGE_A,
  PAGE_B,
} from './finalClientFixture.js';

const unserved = (id: string, frequency: number) =>
  clusterWith({
    cluster_id: id,
    landing: landingOf(null),
    coverage: 'no_dedicated_landing',
    demand: {
      version: 'demand@1',
      primary_query_frequency: frequency,
      keyword_count: 3,
      cluster_demand_index: frequency,
      level: 'high',
      frequency_metric: 'yandex_wordstat_shows_30d',
    },
  });

const create = (id: string, frequency: number) =>
  opportunityOf({
    id: `op_${id}`,
    cluster_id: id,
    type: 'create_landing',
    landing_url: null,
    primary_query_frequency: frequency,
    inputs: {
      demand: 'high',
      visibility: 'not_found',
      landing: 'missing',
      technical: 'not_applicable',
    },
  });

const createActions = (result: AuditResult) =>
  clientActionsOf(result).actions.filter((action) => action.type === 'landing_create');

const failed = (result: AuditResult): string[] =>
  runReportQualityGates(result, {})
    .checks.filter((check) => !check.passed)
    .map((check) => check.code);

describe('a page to create is a task, not a table row', () => {
  it('states the query and its demand as a demand-level task', () => {
    const result = finalAuditResult({
      clusters: [unserved('оживить фото', 12000)],
      opportunities: [create('оживить фото', 12000)],
    });
    const [action] = createActions(result);
    expect(action).toMatchObject({
      tier: 4,
      status: 'actionable',
      owner: 'seo',
      title_code: 'client_action.landing.create.title',
      title_params: { cluster: 'Оживить фото', demand: 12000 },
      destructive: false,
      landing: null,
    });
    expect(failed(result)).not.toContain('no_contradictory_create_landing');
    expect(failed(result)).not.toContain('semantic_action_safety');
  });

  it('leaves demand below the bar in the tables', () => {
    const result = finalAuditResult({
      clusters: [unserved('раскрасить фото', 400)],
      opportunities: [create('раскрасить фото', 400)],
    });
    expect(createActions(result)).toEqual([]);
  });

  it('asks for no new page where the audit already has a candidate or an overlap', () => {
    const withCandidate = clusterWith({
      cluster_id: 'нейросеть для фото',
      landing: landingOf(PAGE_A),
    });
    const overlapping = clusterWith({
      cluster_id: 'обработка фото нейросетью',
      landing: landingOf(null),
      cannibalization: overlapOf([PAGE_A, PAGE_B]),
    });
    const result = finalAuditResult({
      clusters: [withCandidate, overlapping, unserved('ии аватар', 9000)],
      relations: [sharedIntentRelation('ии аватар', 'нейросеть для фото')],
      opportunities: [
        create('нейросеть для фото', 20000),
        create('обработка фото нейросетью', 20000),
        create('ии аватар', 9000),
      ],
    });
    expect(createActions(result)).toEqual([]);
  });

  it('asks for no new page for demand no page may be written for', () => {
    const rejected = clusterWith({
      cluster_id: 'текст песни',
      landing: landingOf(null),
      relevance: { query_class: 'entertainment_media' } as never,
    });
    const result = finalAuditResult({
      clusters: [rejected],
      opportunities: [create('текст песни', 50000)],
    });
    expect(createActions(result)).toEqual([]);
  });
});
