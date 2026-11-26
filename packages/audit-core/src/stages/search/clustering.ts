import {
  CLUSTERING_VERSION,
  classifyTrend,
  clusterKeywords,
  computeClusterDemand,
  contentTokens,
} from '@scanner/analyzers';
import type { KeywordCandidate, Warning } from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import type { SearchContext } from './context.js';
import type { WorkingCluster } from './model.js';

export type ClusteringInput = {
  keywords: KeywordCandidate[];
  frequencyMetric: string;
};

export type ClusteringOutput = {
  clusters: WorkingCluster[];
  keywords: KeywordCandidate[];
};

/** Monthly dynamics over two full years; the API wants the final day of the last period. */
function dynamicsWindow(now: Date): { fromDate: string; toDate: string } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const start = new Date(Date.UTC(end.getUTCFullYear() - 2, end.getUTCMonth() + 1, 1));
  return {
    fromDate: `${start.toISOString().slice(0, 10)}T00:00:00Z`,
    toDate: `${end.toISOString().slice(0, 10)}T00:00:00Z`,
  };
}

const titleCase = (value: string): string =>
  value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1);

export function createKeywordClusteringStage(
  search: SearchContext,
): Stage<ClusteringInput, ClusteringOutput> {
  return {
    id: 'KEYWORD_CLUSTERING',
    required: false,
    labelCode: 'stage.keyword_clustering',
    async run(ctx: StageContext, input: ClusteringInput) {
      try {
        ctx.reportProgress({
          current: 0,
          total: 2,
          labelCode: 'stage.keyword_clustering.grouping',
        });

        // Irrelevant keywords are kept in the data as evidence of what was filtered, but
        // they must not shape a cluster: that is what the filter was for.
        const clusterable = input.keywords.filter(
          (keyword) => keyword.relevance !== 'irrelevant' && keyword.frequency > 0,
        );

        const groups = clusterKeywords(
          clusterable.map((keyword) => ({
            normalized: keyword.normalized,
            original: keyword.query,
            frequency: keyword.frequency,
            intent: keyword.intent,
            intentConfidence: keyword.intent_confidence,
          })),
        );

        const byNormalized = new Map(clusterable.map((k) => [k.normalized, k] as const));
        const warnings: Warning[] = [];

        const clusters: WorkingCluster[] = groups.map((group) => {
          const members = group.members
            .map((member) => byNormalized.get(member.normalized))
            .filter((member): member is KeywordCandidate => member !== undefined);

          const demand = computeClusterDemand({
            frequencies: members.map((member) => member.frequency),
            frequencyMetric: input.frequencyMetric,
          });

          // Representatives are what the SERP stage will actually check, so they are the
          // head query plus the most lexically distinct alternatives, not the top three
          // spellings of the same thing.
          const headTokens = new Set(contentTokens(group.primary.normalized));
          const alternatives = members
            .filter((member) => member.normalized !== group.primary.normalized)
            .filter((member) =>
              contentTokens(member.normalized).some((token) => !headTokens.has(token)),
            )
            .slice(0, 2)
            .map((member) => member.query);

          return {
            clusterId: group.clusterId,
            label: titleCase(group.primary.original),
            primaryKeyword: group.primary.original,
            primaryNormalized: group.primary.normalized,
            keywords: members,
            intent: group.intent,
            intentConfidence: group.intentConfidence,
            intentSource: 'rule',
            demand,
            dynamics: null,
            representativeQueries: [group.primary.original, ...alternatives],
            evidenceCodes: group.evidenceCodes,
            confidence: group.confidence,
            serpQueries: [],
            bestRank: null,
            rankingUrls: [],
            notFoundWithinTop: null,
            landing: null,
            coverage: 'unknown',
            coverageReasons: [],
            cannibalization: null,
            relevance: {
              version: '',
              status: 'ambiguous',
              confidence: 0,
              recommendation_eligible: false,
              recommendation_blockers: ['not_confirmed'],
              signals: [],
              blockers: [],
            },
            opportunityId: null,
            algorithmVersion: CLUSTERING_VERSION,
          };
        });

        for (const cluster of clusters) {
          for (const keyword of cluster.keywords) keyword.cluster_id = cluster.clusterId;
        }

        clusters.sort(
          (a, b) =>
            b.demand.cluster_demand_index - a.demand.cluster_demand_index ||
            (a.primaryNormalized < b.primaryNormalized ? -1 : 1),
        );

        // Trends are per cluster head, never per keyword: a dynamics call for every phrase
        // would cost more than the whole rest of the audit and say the same thing.
        const demandProvider = search.session.demand;
        if (demandProvider !== null && search.budget.maxDynamicsCalls > 0) {
          ctx.reportProgress({
            current: 1,
            total: 2,
            labelCode: 'stage.keyword_clustering.trends',
          });
          // Trends are demand collection too, but they run after adjudication: the demand clock
          // restarts here so a slow model call does not silently cost the trend lookups.
          search.session.budget.startStage?.('demand', search.budget.demandStageDeadlineMs);
          const window = dynamicsWindow(new Date(search.now()));
          const targets = clusters.slice(0, search.budget.maxDynamicsCalls);

          for (const cluster of targets) {
            if (!search.session.budget.allows('wordstat.dynamics')) {
              search.session.budget.note('dynamics_budget');
              break;
            }
            try {
              const result = await demandProvider.getDynamics({
                phrase: cluster.primaryKeyword,
                regionId: search.settings.region.id,
                period: 'monthly',
                fromDate: window.fromDate,
                toDate: window.toDate,
              });
              search.session.budget.consume('wordstat.dynamics');
              const trend = classifyTrend(result.points);
              cluster.dynamics = {
                query: cluster.primaryKeyword,
                period: 'monthly',
                points: result.points,
                trend: trend.trend,
                trend_version: trend.version,
                change_ratio:
                  trend.changeRatio === null ? null : Number(trend.changeRatio.toFixed(4)),
                collected_at: result.collectedAt,
                cache_hit: result.cacheHit,
              };
            } catch (error) {
              const appError = AppError.from(error);
              warnings.push({
                code: appError.code,
                stage: 'KEYWORD_CLUSTERING',
                message: 'Trend data was not collected for a cluster',
              });
              if (
                appError.code === 'PROVIDER_AUTH_FAILED' ||
                appError.code === 'PROVIDER_PERMISSION_DENIED'
              ) {
                break;
              }
            }
          }
        }

        ctx.reportProgress({ current: 2, total: 2, labelCode: 'stage.keyword_clustering.done' });
        return { status: 'completed', warnings, data: { clusters, keywords: input.keywords } };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
