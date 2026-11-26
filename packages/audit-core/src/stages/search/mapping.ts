import {
  classifyCoverage,
  classifyQueryQuality,
  classifySerpContent,
  computeClusterDemand,
  confirmClusterRelevance,
  queryClassFromSerp,
  contentTokens,
  detectCannibalization,
  jaccard,
  mapClusterToLanding,
  matchVocabulary,
  scoreAllPages,
  type SiteVocabulary,
} from '@scanner/analyzers';
import { intentDocumentTypes, landingMappingPolicy } from '@scanner/config';
import {
  buildSerpBrandLexicon,
  domainBrandLabel,
  foreignBrandEvidenceOf,
  siteWordPredicate,
  type CannibalizationRisk,
  type LandingMapping,
  type PageRecord,
  type SeedQuery,
  type SerpQueryRecord,
  type SiteTopic,
} from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import type { SearchContext } from './context.js';
import type { WorkingCluster } from './model.js';

export type MappingInput = {
  clusters: WorkingCluster[];
  pages: PageRecord[];
  topics: SiteTopic[];
  seeds: SeedQuery[];
  vocabulary: SiteVocabulary;
  /** Result pages already collected, used as confirmation evidence at no extra cost. */
  serp: SerpQueryRecord[];
};

export type MappingOutput = {
  clusters: WorkingCluster[];
  mappings: LandingMapping[];
  cannibalization: CannibalizationRisk[];
};

/**
 * Which wave this run is. The mapping is the same code either way — every SERP-derived input
 * it reads (`rankingUrls`, `bestRank`, `serpQueries`, the result-page domains) is optional
 * and already degrades to "not checked" when it is absent. So the core wave is this stage
 * with the SERP inputs empty, and the refinement is this stage with them filled in; there is
 * no second implementation to keep in step with the first (R2).
 *
 * What the phase decides is bookkeeping: which `StageId` the run is recorded under. Two runs
 * writing one `StageRecord` would leave resume with the second attempt's timings over the
 * first attempt's work.
 */
export type MappingPhase = 'core' | 'refine';

const PAGINATED_URL = /\/page\/\d+\/?(?:[?#]|$)|[?&](?:page|paged|p)=\d+/;

/**
 * Queries the result pages show to name another site's product ("topaz photo ai" beside
 * topazlabs.com, «алиса редактор фото» on a page of Yandex titles). A member query leaves its
 * cluster — it is market data, not this site's demand — and the cluster's demand is restated
 * without it. A head query is not removed: the cluster keeps its identity and is rejected, and
 * the returned map says why. Only runs once there are result pages to read; an unknown word no
 * result names is left where it is.
 */
function detachForeignBrandQueries(input: {
  clusters: WorkingCluster[];
  serp: SerpQueryRecord[];
  vocabulary: SiteVocabulary;
  ownDomains: Iterable<string>;
  ownBrand: string | null;
}): Map<string, string> {
  const heads = new Map<string, string>();
  if (input.serp.length === 0) return heads;

  const ownDomains = [...input.ownDomains];
  const options = {
    isSiteWord: siteWordPredicate(input.vocabulary.tokens),
    ownBrands: input.ownBrand === null ? [] : [input.ownBrand],
  };
  const global = buildSerpBrandLexicon(input.serp, { domains: ownDomains });

  for (const cluster of input.clusters) {
    const lexicons = [
      buildSerpBrandLexicon(
        input.serp.filter((record) => record.cluster_id === cluster.clusterId),
        { domains: ownDomains },
      ),
      global,
    ];
    const evidenceOf = (query: string) => foreignBrandEvidenceOf(query, lexicons, options)[0];

    const head = evidenceOf(cluster.primaryNormalized);
    if (head !== undefined) {
      heads.set(cluster.clusterId, `${head.token}@${head.domain}`);
      continue;
    }

    const kept = cluster.keywords.filter((keyword) => {
      if (keyword.normalized === cluster.primaryNormalized) return true;
      if (evidenceOf(keyword.normalized) === undefined) return true;
      keyword.relevance = 'irrelevant';
      keyword.relevance_reasons = [...keyword.relevance_reasons, 'competitor_brand_serp'];
      keyword.relevance_source = 'rule';
      keyword.cluster_id = null;
      return false;
    });
    if (kept.length === cluster.keywords.length) continue;
    cluster.keywords = kept;
    cluster.representativeQueries = cluster.representativeQueries.filter((query) =>
      kept.some((keyword) => keyword.query === query),
    );
    cluster.demand = computeClusterDemand({
      frequencies: kept.map((keyword) => keyword.frequency),
      frequencyMetric: cluster.demand.frequency_metric,
    });
  }
  return heads;
}

/**
 * Landing mapping, coverage and cluster confirmation. This is the stage that turns "people
 * search for this" into "and here is the page that answers it, or the fact that there isn't
 * one" — the main output of CP3 (CP3 § 24, § 25).
 *
 * Confirmation runs here, after the mapping, because a page that confidently answers a
 * cluster is one of the strongest signals that the cluster is really about this product —
 * and because it must run before anything downstream is allowed to recommend or score.
 *
 * Running it twice is safe in the direction that matters: every SERP signal it can gain in
 * the second wave (`serp_site_present`, `serp_neighbour_overlap`, the `serp_ranking_url`
 * bonus) only adds weight, so a cluster confirmed without a result page is never un-confirmed
 * by one.
 */
export function createLandingMappingStage(
  search: SearchContext,
  phase: MappingPhase = 'core',
): Stage<MappingInput, MappingOutput> {
  const labelCode = phase === 'core' ? 'stage.landing_mapping' : 'stage.landing_mapping_refine';

  return {
    id: phase === 'core' ? 'LANDING_MAPPING' : 'LANDING_MAPPING_REFINE',
    required: false,
    labelCode,
    async run(ctx: StageContext, input: MappingInput) {
      try {
        // Page 7 of a listing and a login form answer no demand of their own; left in, they become
        // "candidates" in overlap tables and decisions nobody should be asked to make.
        const candidates = input.pages.filter(
          (page) =>
            page.error_code === null &&
            (page.raw !== null || page.rendered !== null) &&
            !landingMappingPolicy.neverLandingPageTypes.includes(page.page_type) &&
            !PAGINATED_URL.test(page.normalized_url),
        );

        const mappings: LandingMapping[] = [];
        const risks: CannibalizationRisk[] = [];

        const seedSources = new Map(input.seeds.map((seed) => [seed.query, seed.source] as const));
        const ownBrand = domainBrandLabel(search.host);
        // Brands of the domains the engine answered with. A label the site itself uses
        // ("photo" of a photo.com) is left out, or it would veto the site's own category.
        const foreignBrands = new Set(
          input.serp
            .flatMap((record) => record.results.map((result) => result.domain))
            .filter((domain) => !search.ownDomains.has(domain))
            .map(domainBrandLabel)
            .filter((label): label is string => label !== null && label !== ownBrand)
            .filter((label) => matchVocabulary([label], input.vocabulary).matched.length === 0),
        );
        const brandedHeads = detachForeignBrandQueries({
          clusters: input.clusters,
          serp: input.serp,
          vocabulary: input.vocabulary,
          ownDomains: search.ownDomains,
          ownBrand,
        });
        const serpDomains = new Map<string, string[]>();
        const serpSitePresent = new Set<string>();
        for (const record of input.serp) {
          if (record.cluster_id === null) continue;
          serpDomains.set(record.cluster_id, [
            ...(serpDomains.get(record.cluster_id) ?? []),
            ...record.results.slice(0, 20).map((result) => result.domain),
          ]);
          if (record.site_positions.length > 0) serpSitePresent.add(record.cluster_id);
        }

        let done = 0;
        for (const cluster of input.clusters) {
          ctx.reportProgress({
            current: done,
            total: input.clusters.length,
            labelCode: `${labelCode}.matching`,
          });
          done += 1;

          const clusterTokens = contentTokens(cluster.primaryNormalized);

          const mappingInput = {
            clusterId: cluster.clusterId,
            clusterTokens,
            intent: cluster.intent,
            pages: candidates,
            rankingUrls: cluster.rankingUrls,
            searchLanguage: search.settings.language,
          };

          const landing = mapClusterToLanding(mappingInput);
          const cannibalization = detectCannibalization({
            clusterId: cluster.clusterId,
            clusterTokens,
            scores: scoreAllPages(mappingInput),
            pages: candidates,
            rankingUrls: cluster.rankingUrls,
          });

          const coverage = classifyCoverage({
            landing,
            bestRank: cluster.bestRank,
            notFoundWithinTop: cluster.notFoundWithinTop,
            cannibalization,
            serpChecked: cluster.serpQueries.length > 0,
          });

          // A near-tie the mapper called ambiguous is an overlap risk whether or not the
          // detector's own tie rule fired; without a record behind it the coverage status and
          // the overlap table counted two different populations.
          let risk =
            cannibalization ??
            (coverage.status === 'cannibalization_risk' &&
            landing.status === 'ambiguous' &&
            landing.secondary_urls[0] !== undefined &&
            landing.runner_up_url !== null &&
            landing.runner_up_url !== landing.secondary_urls[0]
              ? {
                  cluster_id: cluster.clusterId,
                  kind: 'landing_overlap_risk' as const,
                  urls: [landing.secondary_urls[0], landing.runner_up_url].sort(),
                  reason_codes: ['close_mapping_scores'],
                  score_gap:
                    landing.runner_up_score === null
                      ? null
                      : Number((landing.score - landing.runner_up_score).toFixed(4)),
                  ranking_urls: [],
                }
              : null);
          // Two articles competing for a tool query are not two landings competing for it: the
          // site has no page of the kind the query wants, and "choose between the two posts" would
          // send the reader to the wrong decision.
          const typeOf = new Map(candidates.map((page) => [page.normalized_url, page.page_type]));
          const offIntentOnly =
            cluster.intent !== 'unknown' &&
            cluster.intent !== 'mixed' &&
            risk !== null &&
            risk.kind === 'landing_overlap_risk' &&
            risk.urls.every((url) => {
              const type = typeOf.get(url) ?? 'unknown';
              return (
                landingMappingPolicy.offIntentDocumentTypes.includes(type) &&
                !intentDocumentTypes[cluster.intent].includes(type)
              );
            });
          if (offIntentOnly) {
            risk = null;
            coverage.status = 'no_dedicated_landing';
            coverage.reasons = ['only_off_intent_documents_match'];
          }
          if (coverage.status === 'cannibalization_risk' && risk === null) {
            coverage.status = 'no_dedicated_landing';
            coverage.reasons = ['no_clear_page_for_cluster'];
          }

          // One candidate list per cluster, and every section prints this one: the mapper's own
          // candidates first, then any page the overlap detector added.
          cluster.landing = {
            ...landing,
            candidate_urls: [
              ...new Set([...(landing.candidate_urls ?? []), ...(risk?.urls ?? [])]),
            ],
          };
          cluster.cannibalization = risk;
          cluster.coverage = coverage.status;
          cluster.coverageReasons = coverage.reasons;

          if (risk !== null) risks.push(risk);
        }

        // Confirmation is a second pass because `serp_neighbour_overlap` compares a cluster
        // against clusters already confirmed; the order is demand-descending, which is the
        // order the clusters already arrive in, so the pass is deterministic.
        const confirmedDomains: string[][] = [];
        for (const cluster of input.clusters) {
          const head = cluster.keywords.find(
            (keyword) => keyword.normalized === cluster.primaryNormalized,
          );
          const relevantMembers = cluster.keywords.filter(
            (keyword) => keyword.relevance === 'relevant',
          ).length;
          const domains = serpDomains.get(cluster.clusterId) ?? null;
          const neighbourOverlap =
            domains === null || confirmedDomains.length === 0
              ? null
              : Math.max(...confirmedDomains.map((other) => jaccard(domains, other)));

          const headRecord =
            input.serp.find(
              (record) =>
                record.cluster_id === cluster.clusterId &&
                record.normalized === cluster.primaryNormalized,
            ) ?? input.serp.find((record) => record.cluster_id === cluster.clusterId);
          const serpContent =
            headRecord === undefined ? null : classifySerpContent(headRecord.results);
          const shape = classifyQueryQuality({
            query: cluster.primaryKeyword,
            normalized: cluster.primaryNormalized,
            vocabulary: input.vocabulary,
            intent: cluster.intent,
            ownBrands: new Set(ownBrand === null ? [] : [ownBrand]),
            serpContent,
          });
          const headQuality =
            serpContent === null
              ? shape
              : {
                  ...shape,
                  class: queryClassFromSerp(shape.class, serpContent),
                  reasons:
                    queryClassFromSerp(shape.class, serpContent) === shape.class
                      ? shape.reasons
                      : [...shape.reasons, `serp_${serpContent.class}`],
                };

          const relevance = confirmClusterRelevance({
            headQuality,
            serpContent,
            headNormalized: cluster.primaryNormalized,
            headRelevance: head?.relevance ?? 'ambiguous',
            headRelevanceSource: head?.relevance_source === 'ai' ? 'ai' : 'rule',
            headDemandOutlier: head?.relevance_reasons.includes('frequency_outlier') ?? false,
            foreignBrands,
            headForeignBrand: brandedHeads.get(cluster.clusterId) ?? null,
            headAssociation: head?.association ?? true,
            seedSource: head === undefined ? null : (seedSources.get(head.seed) ?? 'expansion'),
            intent: cluster.intent,
            vocabulary: input.vocabulary,
            topics: input.topics,
            memberRelevanceShare:
              cluster.keywords.length === 0 ? 0 : relevantMembers / cluster.keywords.length,
            landing:
              cluster.landing === null
                ? null
                : {
                    status: cluster.landing.status,
                    score: cluster.landing.score,
                    confidence: cluster.landing.confidence,
                    hasSubjectConflict: cluster.landing.subject_conflict,
                  },
            serpSitePresent: serpSitePresent.has(cluster.clusterId),
            serpNeighbourOverlap: neighbourOverlap,
          });

          cluster.relevance = relevance;
          if (cluster.landing !== null && relevance.status === 'rejected') {
            cluster.landing = { ...cluster.landing, state: 'rejected' };
          }
          if (relevance.status === 'confirmed' && domains !== null) confirmedDomains.push(domains);
          // The head stays the cluster's name; as a keyword it is no longer this site's demand.
          if (head !== undefined && brandedHeads.has(cluster.clusterId)) {
            head.relevance = 'irrelevant';
            head.relevance_reasons = [
              ...new Set([...head.relevance_reasons, 'competitor_brand_serp']),
            ];
            head.relevance_source = 'rule';
          }
        }

        for (const cluster of input.clusters) {
          if (cluster.landing !== null) mappings.push(cluster.landing);
        }

        search.logger.info('landing mapping finished', {
          phase,
          clusters: input.clusters.length,
          mapped: mappings.filter((mapping) => mapping.status === 'primary').length,
          risks: risks.length,
          confirmed: input.clusters.filter((cluster) => cluster.relevance.status === 'confirmed')
            .length,
        });

        ctx.reportProgress({
          current: input.clusters.length,
          total: Math.max(1, input.clusters.length),
          labelCode: `${labelCode}.done`,
        });

        return {
          status: 'completed',
          data: { clusters: input.clusters, mappings, cannibalization: risks },
        };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
