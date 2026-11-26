import { getProfile } from '@scanner/config';
import type { ClusterRelevanceRecord } from '@scanner/report-schema';
import { describe, expect, it } from 'vitest';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildAnalystInput, buildRefIndex } from '../src/stages/analyst/input.js';
import { validateAnalystAnswer } from '../src/stages/analyst/validate.js';
import { createSearchOpportunitiesStage } from '../src/stages/search/opportunities.js';
import type { WorkingCluster } from '../src/stages/search/model.js';
import type { StageContext } from '../src/stage.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';

/** A well-formed answer, so the only thing under test is the sentence in the summary. */
const answerWith = (summary: string): Record<string, unknown> => ({
  executive_assessment: {
    short_summary: summary,
    readiness: 'early',
    main_constraint: 'Страницы раскрывают меньше информации',
  },
  root_causes: [
    {
      id: 'rc_1',
      title: 'Коммерческая информация раскрыта слабее',
      explanation: 'На прочитанных страницах топа есть цена, на странице сайта её нет.',
      confidence: 'medium',
      inference_type: 'comparative_observation',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
      affected_areas: ['commercial'],
    },
  ],
  priorities: [
    {
      rank: 1,
      title: 'Раскрыть цену',
      action: 'Показать стоимость на целевой странице.',
      why_now: 'Это отличие измерено на прочитанных страницах конкурентов.',
      expected_direction: 'improves_comparability',
      effort: 'low',
      confidence: 'medium',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
    },
  ],
});

const ctx: StageContext = {
  auditId: 'a',
  profile: getProfile('quick'),
  logger: {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => ctx.logger,
  } as unknown as StageContext['logger'],
  reportProgress: () => undefined,
};

const relevance = (eligible: boolean): ClusterRelevanceRecord => ({
  version: 'cluster_relevance@2',
  status: 'confirmed',
  confidence: eligible ? 0.88 : 0.62,
  recommendation_eligible: eligible,
  signals: [{ code: 'distinctive_term_match', weight: 0.34, detail: null }],
  blockers: [],
  recommendation_blockers: eligible ? [] : ['single_strong_signal'],
});

const cluster = (id: string, eligible: boolean, frequency: number): WorkingCluster => ({
  clusterId: id,
  label: id,
  primaryKeyword: id,
  primaryNormalized: id,
  keywords: [],
  intent: 'commercial',
  intentConfidence: 0.8,
  intentSource: 'rule',
  demand: {
    version: 'search_demand@1',
    primary_query_frequency: frequency,
    keyword_count: 4,
    cluster_demand_index: frequency,
    level: frequency > 100_000 ? 'very_high' : 'low',
    frequency_metric: 'wordstat_monthly',
  },
  dynamics: null,
  representativeQueries: [id],
  evidenceCodes: [],
  confidence: 0.8,
  serpQueries: [id],
  bestRank: 5,
  rankingUrls: [],
  notFoundWithinTop: null,
  landing: null,
  coverage: 'no_dedicated_landing',
  coverageReasons: [],
  cannibalization: null,
  relevance: relevance(eligible),
  opportunityId: null,
  algorithmVersion: 'keyword_cluster@1',
});

describe('recommendation eligibility gates the action list', () => {
  it('builds an opportunity only for a recommendation-eligible cluster', async () => {
    const clusters = [cluster('eligible', true, 900), cluster('confirmed_only', false, 800_000)];
    const outcome = await createSearchOpportunitiesStage().run(ctx, { clusters, findings: [] });

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;

    // The huge frequency is on the cluster that may NOT be recommended: demand does not open
    // the gate, and a confirmed-only cluster stays research rather than becoming an action.
    expect(outcome.data.opportunities.map((entry) => entry.cluster_id)).toEqual(['eligible']);
    expect(clusters[1]!.opportunityId).toBeNull();
  });

  it('keeps the Search Coverage denominator on confirmed clusters, not eligible ones', async () => {
    const clusters = [cluster('eligible', true, 900), cluster('confirmed_only', false, 800_000)];
    const outcome = await createSearchOpportunitiesStage().run(ctx, { clusters, findings: [] });

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') return;

    expect(outcome.data.coverageScore.clusters_scored).toBe(2);
    expect(outcome.data.coverageScore.clusters_excluded).toBe(0);
  });
});

describe('analyst_input@2 · sampled crawl', () => {
  const sampled = (): ReturnType<typeof cp4AuditResult> => {
    const result = clone(cp4AuditResult());
    result.crawl_summary.limited_by = 'profile_max_pages';
    result.site_intelligence.data!.coverage = {
      discovered: 2178,
      observed: 40,
      rendered: 5,
      ratio: 0.018,
      sampled: true,
    };
    for (const entry of result.search_intelligence.data!.clusters) {
      entry.relevance.status = 'confirmed';
      entry.coverage = 'no_dedicated_landing';
    }
    return result;
  };

  it('tells the model how much of the site the coverage number describes', () => {
    const bundle = buildAnalystInput(sampled());
    const search = bundle['search'] as Record<string, unknown>;
    const scope = search['coverage_scope'] as Record<string, unknown>;

    expect(scope['scope']).toBe('sampled_site_observation');
    expect(scope['pages_observed']).toBe(40);
    expect(scope['pages_discovered']).toBe(2178);

    const uncertainty = bundle['uncertainty'] as Record<string, unknown>;
    expect((uncertainty['limitations'] as string[]).join(' ')).toContain(
      'search_coverage_scope:sampled',
    );
  });

  it('rejects a whole-site coverage claim built on a sample', () => {
    const audit = sampled();
    const index = buildRefIndex(audit, buildAnalystInput(audit));
    const result = validateAnalystAnswer(
      answerWith('Сайт покрывает лишь малую часть спроса.'),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dropped.some((entry) => entry.code === 'scope_overclaim')).toBe(true);
  });

  it('accepts the same evidence stated as an observation about the sample', () => {
    const audit = sampled();
    const index = buildRefIndex(audit, buildAnalystInput(audit));
    const summary = 'В исследованной выборке покрытие подтверждённых кластеров низкое.';
    const result = validateAnalystAnswer(answerWith(summary), index);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.executive_assessment?.short_summary).toBe(summary);
  });

  it('leaves the same sentence alone on a crawl that was not a sample', () => {
    const audit = clone(cp4AuditResult());
    const index = buildRefIndex(audit, buildAnalystInput(audit));
    const summary = 'Сайт покрывает лишь малую часть спроса.';
    const result = validateAnalystAnswer(answerWith(summary), index);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dropped.some((entry) => entry.code === 'scope_overclaim')).toBe(false);
  });
});
