import {
  classifySerpResult,
  qualifyCompetitors,
  SERP_CLASSIFICATION_VERSION,
  type SiteVocabulary,
  type TargetArchetype,
} from '@scanner/analyzers';
import type {
  CompetitorCandidate,
  Evidence,
  RepresentativeQuery,
  SearchOpportunity,
  SerpQueryRecord,
  SerpResultClassification,
  Warning,
} from '@scanner/report-schema';
import { AppError, ulid } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import type { WorkingCluster } from '../search/model.js';
import { normalizeDomain, type CompetitorContext } from './context.js';

export type QualificationInput = {
  clusters: WorkingCluster[];
  serp: SerpQueryRecord[];
  opportunities: SearchOpportunity[];
  vocabulary: SiteVocabulary;
  targetArchetype: TargetArchetype;
};

export type QualificationOutput = {
  representativeQueries: RepresentativeQuery[];
  classifications: SerpResultClassification[];
  candidates: CompetitorCandidate[];
  /** Result URL → the title and snippet the engine showed. Needed by qualification only. */
  serpText: Map<string, string>;
  extraSerpUsed: number;
  evidence: Evidence[];
  stoppedBy: string[];
};

/** Below this CP4 has too little evidence to name competitors, and buys a little more. */
const MIN_REPRESENTATIVE_SERPS = 3;

const opportunityRank: Record<string, number> = {
  very_high: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * COMPETITOR_QUALIFICATION. Turns the result pages the audit already holds into a set of
 * classified domains and a verdict on each: the layer that keeps a forum thread and a
 * product page from being compared as though they were the same kind of thing (CP4 § 2, § 3).
 */
export function createCompetitorQualificationStage(
  competitors: CompetitorContext,
): Stage<QualificationInput, QualificationOutput> {
  return {
    id: 'COMPETITOR_QUALIFICATION',
    required: false,
    labelCode: 'stage.competitor_qualification',
    async run(ctx: StageContext, input: QualificationInput) {
      const warnings: Warning[] = [];
      const stoppedBy: string[] = [];

      // Only semantics CP3 confirmed as this site's own may choose competitors. An ambiguous
      // cluster would pick the competitors of a question we never established is ours
      // (CP4 § 1).
      const eligible = input.clusters.filter(
        (cluster) =>
          cluster.relevance.status === 'confirmed' && cluster.relevance.recommendation_eligible,
      );
      if (eligible.length === 0) return { status: 'skipped', reasonCode: 'no_confirmed_clusters' };

      const opportunityByCluster = new Map(
        input.opportunities.map((opportunity) => [opportunity.cluster_id, opportunity] as const),
      );
      const serpByQuery = new Map(input.serp.map((record) => [record.query, record] as const));

      const scored = eligible
        .map((cluster) => {
          const opportunity = opportunityByCluster.get(cluster.clusterId);
          const checked = cluster.serpQueries
            .map((query) => serpByQuery.get(query))
            .filter((record): record is SerpQueryRecord => record !== undefined);
          return { cluster, opportunity, checked };
        })
        .sort((a, b) => {
          const left = opportunityRank[a.opportunity?.level ?? 'low'] ?? 4;
          const right = opportunityRank[b.opportunity?.level ?? 'low'] ?? 4;
          if (left !== right) return left - right;
          const score = (b.opportunity?.score ?? 0) - (a.opportunity?.score ?? 0);
          if (score !== 0) return score;
          return (
            b.cluster.demand.primary_query_frequency - a.cluster.demand.primary_query_frequency
          );
        });

      // Spread the budget over distinct intents and distinct landing targets before spending
      // it on a second query for a question already covered (CP4 § 1).
      const chosen: { record: SerpQueryRecord; cluster: WorkingCluster; reasons: string[] }[] = [];
      const seenIntents = new Set<string>();
      const seenLandings = new Set<string>();

      for (const pass of [0, 1]) {
        for (const entry of scored) {
          if (chosen.length >= competitors.budget.maxRepresentativeSerps) break;
          const record = entry.checked[0];
          if (record === undefined) continue;
          if (chosen.some((item) => item.record.query === record.query)) continue;

          const landing = entry.cluster.landing?.primary_url ?? 'none';
          const fresh = !seenIntents.has(entry.cluster.intent) || !seenLandings.has(landing);
          if (pass === 0 && !fresh) continue;

          const reasons: string[] = [];
          const level = entry.opportunity?.level;
          if (level === 'high' || level === 'very_high') reasons.push('high_opportunity');
          if (entry.cluster.demand.level === 'high' || entry.cluster.demand.level === 'very_high') {
            reasons.push('confirmed_demand');
          }
          if (!seenIntents.has(entry.cluster.intent)) reasons.push('distinct_intent');
          if (!seenLandings.has(landing)) reasons.push('distinct_landing');
          if (reasons.length === 0) reasons.push('confirmed_cluster');

          seenIntents.add(entry.cluster.intent);
          seenLandings.add(landing);
          chosen.push({ record, cluster: entry.cluster, reasons });
        }
      }

      const representativeQueries: RepresentativeQuery[] = chosen.map((entry) => ({
        query: entry.record.query,
        cluster_id: entry.cluster.clusterId,
        cluster_label: entry.cluster.label,
        intent: entry.cluster.intent,
        source: 'cp3_serp',
        reasons: entry.reasons,
      }));

      const evidence: Evidence[] = [];
      let extraSerpUsed = 0;
      const extraRecords: { record: SerpQueryRecord; cluster: WorkingCluster }[] = [];

      // Only when CP3's evidence is genuinely too thin. Re-checking a query whose result page
      // is already on disk would be paying twice for the same answer (CP4 § 1).
      if (
        chosen.length < MIN_REPRESENTATIVE_SERPS &&
        competitors.session?.serp !== null &&
        competitors.session?.serp !== undefined
      ) {
        const provider = competitors.session.serp;
        const session = competitors.session;
        const missing = scored.filter((entry) => entry.checked.length === 0);
        const depth = Math.min(competitors.budget.maxCandidateDomains, provider.maxDepth);

        for (const entry of missing) {
          if (extraSerpUsed >= competitors.budget.maxExtraSerpQueries) {
            stoppedBy.push('serp_budget');
            break;
          }
          const query = entry.cluster.representativeQueries[0] ?? entry.cluster.primaryKeyword;
          if (!session.budget.allows('search.web.sync')) {
            stoppedBy.push('serp_budget');
            break;
          }
          try {
            const response = await provider.search({
              query,
              regionId: competitors.settings.region.id,
              language: competitors.settings.language,
              depth,
              mode: 'sync',
            });
            session.budget.consume('search.web.sync');
            extraSerpUsed += 1;

            const results = response.documents.map((document) => {
              const domain = normalizeDomain(document.domain);
              return {
                rank: document.rank,
                url: document.url,
                domain,
                title: document.title,
                snippet: document.snippet,
                is_target: competitors.ownDomains.has(domain),
              };
            });

            const record: SerpQueryRecord = {
              query,
              normalized: entry.cluster.primaryNormalized,
              cluster_id: entry.cluster.clusterId,
              // Bought by competitor qualification, not by the SERP wave, so it is outside
              // that wave's selection and its coverage arithmetic.
              selection_reason: null,
              engine: competitors.settings.engine,
              region_id: competitors.settings.region.id,
              mode: response.mode,
              collected_at: response.collectedAt,
              cache_hit: response.cacheHit,
              depth_checked: response.depthChecked,
              found_total: response.foundTotal,
              results,
              site_positions: results
                .filter((result) => result.is_target)
                .map((result) => ({ rank: result.rank, url: result.url })),
              best_rank: results.find((result) => result.is_target)?.rank ?? null,
              not_found_within_top: results.some((result) => result.is_target)
                ? null
                : response.depthChecked,
              evidence_ref: null,
            };
            extraRecords.push({ record, cluster: entry.cluster });
            representativeQueries.push({
              query,
              cluster_id: entry.cluster.clusterId,
              cluster_label: entry.cluster.label,
              intent: entry.cluster.intent,
              source: 'new_serp',
              reasons: ['cp3_evidence_insufficient'],
            });
            evidence.push({
              id: ulid(),
              type: 'serp_result',
              source: `provider:${provider.meta.id}`,
              observed_at: response.collectedAt,
              keyword: query,
              value: {
                api_version: provider.meta.apiVersion,
                stage: 'COMPETITOR_QUALIFICATION',
                depth_checked: response.depthChecked,
                cache_hit: response.cacheHit,
              },
            });
          } catch (error) {
            warnings.push({
              code: AppError.from(error).code,
              stage: 'COMPETITOR_QUALIFICATION',
              message: 'An extra result page could not be checked',
            });
            break;
          }
        }
      }

      const usedRecords = [
        ...chosen.map((entry) => ({ record: entry.record, cluster: entry.cluster })),
        ...extraRecords,
      ];

      const classifications: SerpResultClassification[] = [];
      const serpText = new Map<string, string>();

      for (const entry of usedRecords) {
        for (const result of entry.record.results) {
          const domain = normalizeDomain(result.domain);
          if (domain === '' || competitors.ownDomains.has(domain)) continue;
          serpText.set(result.url, `${result.title ?? ''} ${result.snippet ?? ''}`);
          classifications.push(
            classifySerpResult({
              url: result.url,
              domain,
              rank: result.rank,
              title: result.title,
              snippet: result.snippet,
              query: entry.record.query,
              clusterId: entry.record.cluster_id,
            }),
          );
        }
      }

      if (classifications.length === 0) {
        return { status: 'skipped', reasonCode: 'no_serp_results', warnings };
      }

      ctx.reportProgress({
        current: 1,
        total: 2,
        labelCode: 'stage.competitor_qualification.qualifying',
      });

      const candidates = qualifyCompetitors({
        classifications,
        serpText,
        clusters: eligible.map((cluster) => ({
          clusterId: cluster.clusterId,
          label: cluster.label,
          intent: cluster.intent,
          recommendationEligible: cluster.relevance.recommendation_eligible,
        })),
        vocabulary: input.vocabulary,
        targetArchetype: input.targetArchetype,
        maxCandidates: competitors.budget.maxCandidateDomains,
        maxQualified: competitors.budget.maxQualifiedCompetitors,
      });

      ctx.reportProgress({
        current: 2,
        total: 2,
        labelCode: 'stage.competitor_qualification.done',
      });

      competitors.logger.info('competitors qualified', {
        classified: classifications.length,
        candidates: candidates.length,
        qualified: candidates.filter((candidate) => candidate.qualified).length,
        classification_version: SERP_CLASSIFICATION_VERSION,
        target_archetype: input.targetArchetype.kind ?? 'unknown',
      });

      return {
        status: 'completed',
        warnings,
        data: {
          representativeQueries,
          classifications,
          candidates,
          serpText,
          extraSerpUsed,
          evidence,
          stoppedBy: [...new Set(stoppedBy)],
        },
      };
    },
  };
}
