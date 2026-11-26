import {
  buildOpportunity,
  landingStateFor,
  landingTargetOf,
  scoreSearchCoverage,
  serpSelectionPriorityFor,
  technicalReadinessFor,
  visibilityFor,
  type SerpSelectionPriority,
} from '@scanner/analyzers';
import {
  coverageSufficiencyPolicy,
  opportunityPolicy,
  type LandingState,
  type TechnicalReadiness,
} from '@scanner/config';
import {
  assessCoverageSufficiency,
  opportunityInvariantViolations,
  type CrawlKeyPages,
  type Finding,
  type SearchCoverageScore,
  type SearchOpportunity,
  type Warning,
} from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import type { WorkingCluster } from './model.js';

export type OpportunityInput = {
  clusters: WorkingCluster[];
  /** Technical findings, used to judge whether a mapped page is ready to act on. */
  findings: Finding[];
  /** What the crawl knew and read of the site's key pages; `null` when not recorded. */
  keyPages?: CrawlKeyPages | null;
  crawlCutShort?: boolean;
};

export type OpportunityOutput = {
  clusters: WorkingCluster[];
  opportunities: SearchOpportunity[];
  coverageScore: SearchCoverageScore;
};

/** What the SERP wave needs from the preliminary pass and nothing else. */
export type PreliminaryOutput = {
  priorities: Map<string, SerpSelectionPriority>;
};

type LandingInputs = {
  landingUrl: string | null;
  landing: LandingState;
  technical: TechnicalReadiness;
};

/**
 * The two inputs of the opportunity model that do not depend on a result page: which of the
 * site's own pages answers the cluster, and whether that page is in a state worth acting on.
 * Both passes read them through this function, so the preliminary priority and the final
 * score can never disagree about what the crawl found.
 */
const landingInputsOf = (
  clusters: WorkingCluster[],
  findings: Finding[],
): Map<string, LandingInputs> => {
  const findingsByUrl = new Map<string, { severity: string }[]>();
  for (const finding of findings) {
    for (const url of finding.scope.affected.sample_urls) {
      findingsByUrl.set(url, [...(findingsByUrl.get(url) ?? []), { severity: finding.severity }]);
    }
  }

  return new Map(
    clusters.map((cluster) => {
      const landingUrl = landingTargetOf(cluster.landing);
      return [
        cluster.clusterId,
        {
          landingUrl,
          landing: landingStateFor(cluster.landing, cluster.coverage),
          technical: technicalReadinessFor(
            cluster.landing,
            landingUrl === null ? [] : (findingsByUrl.get(landingUrl) ?? []),
          ),
        },
      ] as const;
    }),
  );
};

/**
 * The eligibility gate. Only a cluster the confirmation model tied to this site's actual
 * product may become a recommendation — and nothing about how often the query is asked can
 * open that gate. opportunity@1 filtered on the head keyword's relevance verdict alone, which
 * a one-word query sharing the site's commonest word could pass; that is how "create a
 * landing page for «фотография это»" reached VERY HIGH on a photo editor. Excluded clusters
 * are not deleted: they stay in `clusters` with their verdict and blockers, visible as
 * research (polish § 2, § 5).
 */
const eligibleOf = (clusters: WorkingCluster[]): WorkingCluster[] =>
  clusters.filter((cluster) => cluster.relevance.recommendation_eligible);

/**
 * Scoring run before a single result page has been bought, for one purpose: deciding which
 * clusters are worth buying one for (R2). Nothing it produces reaches the audit — the
 * opportunities a reader sees are built by the final pass, after the positions are in.
 */
export function createPreliminaryOpportunitiesStage(): Stage<OpportunityInput, PreliminaryOutput> {
  return {
    id: 'SEARCH_OPPORTUNITIES_PRELIMINARY',
    required: false,
    labelCode: 'stage.search_opportunities_preliminary',
    async run(ctx: StageContext, input: OpportunityInput) {
      try {
        ctx.reportProgress({
          current: 0,
          total: 1,
          labelCode: 'stage.search_opportunities_preliminary.scoring',
        });

        const inputs = landingInputsOf(input.clusters, input.findings);
        const priorities = new Map<string, SerpSelectionPriority>();

        // Every cluster is ranked, not only the recommendation-eligible ones: a confirmed
        // cluster that may not become an action still carries the Search Coverage score, and
        // its position is as much a measurement as anybody else's.
        for (const cluster of input.clusters) {
          const landing = inputs.get(cluster.clusterId)!;
          priorities.set(
            cluster.clusterId,
            serpSelectionPriorityFor({
              demand: cluster.demand.level,
              landing: landing.landing,
              technical: landing.technical,
              relevanceConfidence: cluster.relevance.confidence,
            }),
          );
        }

        ctx.reportProgress({
          current: 1,
          total: 1,
          labelCode: 'stage.search_opportunities_preliminary.done',
        });

        return { status: 'completed', data: { priorities } };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}

export function createSearchOpportunitiesStage(): Stage<OpportunityInput, OpportunityOutput> {
  return {
    id: 'SEARCH_OPPORTUNITIES',
    required: false,
    labelCode: 'stage.search_opportunities',
    async run(ctx: StageContext, input: OpportunityInput) {
      try {
        ctx.reportProgress({
          current: 0,
          total: 1,
          labelCode: 'stage.search_opportunities.scoring',
        });

        const inputs = landingInputsOf(input.clusters, input.findings);
        const opportunities: SearchOpportunity[] = [];
        const warnings: Warning[] = [];

        const keyPages = input.keyPages ?? null;
        const sufficiency = assessCoverageSufficiency({
          clusters: input.clusters.map((cluster) => ({
            relevanceStatus: cluster.relevance.status,
            serpChecked: cluster.serpQueries.length > 0,
            mappingStatus: cluster.landing?.status ?? null,
          })),
          seoLandings:
            keyPages === null
              ? null
              : { known: keyPages.seo_landings_known, crawled: keyPages.seo_landings_crawled },
          crawlCutShort: input.crawlCutShort ?? false,
        });
        const landingCrawlIncomplete =
          keyPages === null
            ? (input.crawlCutShort ?? false)
            : keyPages.seo_landings_known > 0 &&
              keyPages.seo_landings_crawled / keyPages.seo_landings_known <
                coverageSufficiencyPolicy.measuredLandingShare;

        for (const [index, cluster] of eligibleOf(input.clusters).entries()) {
          const landing = inputs.get(cluster.clusterId)!;
          const serpChecked = cluster.serpQueries.length > 0;

          const opportunity = buildOpportunity({
            id: `op_${String(index + 1).padStart(3, '0')}`,
            clusterId: cluster.clusterId,
            clusterLabel: cluster.label,
            primaryKeyword: cluster.primaryKeyword,
            primaryFrequency: cluster.demand.primary_query_frequency,
            demand: cluster.demand.level,
            visibility: visibilityFor(cluster.bestRank, cluster.notFoundWithinTop, serpChecked),
            landing: landing.landing,
            technical: landing.technical,
            landingUrl: landing.landingUrl,
            bestRank: cluster.bestRank,
            notFoundWithinTop: cluster.notFoundWithinTop,
            relevanceConfidence: cluster.relevance.confidence,
            // Everything the recommendation leans on has to have been measured before it is
            // allowed to be the loudest item in the report.
            conclusionProven:
              serpChecked &&
              sufficiency.state === 'measured' &&
              cluster.landing !== null &&
              cluster.landing.status !== 'ambiguous' &&
              cluster.landing.status !== 'no_confident_landing',
            evidenceSufficiency: sufficiency.state,
            landingCrawlIncomplete,
          });

          const violations = opportunityInvariantViolations(opportunity);
          if (violations.length > 0) {
            warnings.push({
              code: 'SEARCH_OPPORTUNITY_DROPPED_INCONSISTENT',
              stage: 'SEARCH_OPPORTUNITIES',
              message: 'An opportunity with an impossible page state was not reported',
              details: { cluster_id: cluster.clusterId, violations },
            });
            continue;
          }

          cluster.opportunityId = opportunity.id;
          opportunities.push(opportunity);
        }

        opportunities.sort(
          (a, b) =>
            b.score - a.score ||
            b.primary_query_frequency - a.primary_query_frequency ||
            (a.cluster_id < b.cluster_id ? -1 : 1),
        );

        const coverageScore = scoreSearchCoverage({
          clusters: input.clusters.map((cluster) => ({
            coverage: cluster.coverage,
            demandLevel: cluster.demand.level,
            bestRank: cluster.bestRank,
            serpChecked: cluster.serpQueries.length > 0,
            relevanceStatus: cluster.relevance.status,
            exclusionReason: cluster.relevance.blockers[0] ?? null,
          })),
          sufficiency,
        });

        ctx.reportProgress({
          current: 1,
          total: 1,
          labelCode: 'stage.search_opportunities.done',
        });

        return {
          status: 'completed',
          warnings,
          data: {
            clusters: input.clusters,
            // The shortlist stays in the data; the report shows the top slice so it stays a
            // set of decisions rather than a backlog dump (CP3 § 41). The two ceilings are
            // separate values: `Math.max(maxReported, 50)` made the configured one dead code.
            opportunities: opportunities.slice(0, opportunityPolicy.maxStored),
            coverageScore,
          },
        };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
