import {
  analyzeContent,
  analyzeSiteSignals,
  type ContentCluster,
  type ScriptBundleEvidence,
  type SiteSignalsAnalysis,
} from '@scanner/analyzers';
import type {
  CompetitorIntelligenceData,
  ContentData,
  Finding,
  KeywordCluster,
  SearchIntelligenceData,
} from '@scanner/report-schema';
import { isUnsupportedCluster } from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import type { ClassifyOutput } from './classify.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { RenderSampleOutput } from './renderSample.js';
import type { TechnicalOutput } from './technical.js';

const CONTENT_RULESET_VERSION = 'ruleset@1';

export type ContentStageInput = {
  crawl: CrawlRawOutput;
  technical: TechnicalOutput;
  classify: ClassifyOutput | null;
  search: SearchIntelligenceData | null;
  competitors: CompetitorIntelligenceData | null;
  seedUrl: string;
  /** The DOM after JavaScript for the pages the render sample opened; `null` without Chromium. */
  render?: RenderSampleOutput | null;
  /** The site's own script files as SITE_PROBE read them; `null` when the probe did not run. */
  scripts?: ScriptBundleEvidence | null;
  sitemapUrls?: string[];
  market?: string | null;
  nextFindingId: () => string;
  generatedAt: string;
};

export type ContentStageOutput = {
  data: ContentData;
  findings: Finding[];
  /** Public analytics, commercial and trust signals; `null` if their analysis failed. */
  signals: SiteSignalsAnalysis | null;
};

/**
 * R6 CONTENT. Reads what the crawl and CP4 already downloaded and nothing else — no network,
 * no model. It runs after the competitor block because "what is missing from this page" is
 * only answerable against pages of the same kind, and those are the ones CP4 fetched. With no
 * competitor pages the stage still runs: it measures every page it can and states no
 * expectation it cannot evidence (AUDIT_PIPELINE.md § 7).
 */
export function createContentStage(): Stage<ContentStageInput, ContentStageOutput> {
  return {
    id: 'CONTENT',
    required: false,
    labelCode: 'stage.content',
    async run(ctx: StageContext, input: ContentStageInput) {
      ctx.reportProgress({ current: 0, total: 1, labelCode: 'stage.content.analyzing' });

      const readable = input.crawl.pages.filter(
        (page) => page.raw !== null && input.crawl.extractions.has(page.normalized_url),
      );
      if (readable.length === 0) {
        return { status: 'skipped', reasonCode: 'no_readable_content' };
      }

      try {
        const analysis = analyzeContent({
          pages: input.crawl.pages,
          extractions: input.crawl.extractions,
          templates: input.technical.templates,
          seedUrl: input.seedUrl,
          clusters: clustersOf(input.search),
          competitorProfiles: input.competitors?.competitor_profiles ?? [],
          links: input.crawl.links.map((edge) => ({
            from: edge.from,
            to: edge.to,
            anchor: edge.anchor,
          })),
          ...(input.render === undefined || input.render === null
            ? {}
            : { renderedExtractions: input.render.extractions }),
          evidenceForPage: (url) => input.crawl.evidenceByUrl.get(url) ?? [],
          nextFindingId: input.nextFindingId,
          generatedAt: input.generatedAt,
          rulesetVersion: CONTENT_RULESET_VERSION,
        });

        let signals: SiteSignalsAnalysis | null = null;
        try {
          signals = analyzeSiteSignals({
            pages: input.crawl.pages,
            extractions: input.crawl.extractions,
            ...(input.render === undefined || input.render === null
              ? {}
              : { renderedExtractions: input.render.extractions }),
            scriptBundles: input.scripts ?? null,
            knownUrls: [...(input.sitemapUrls ?? []), ...input.crawl.links.map((edge) => edge.to)],
            seedUrl: input.seedUrl,
            market: input.search?.settings.market ?? input.market ?? null,
            templates: input.technical.templates,
            evidenceForPage: (url) => input.crawl.evidenceByUrl.get(url) ?? [],
            nextFindingId: input.nextFindingId,
            generatedAt: input.generatedAt,
            rulesetVersion: CONTENT_RULESET_VERSION,
          });
        } catch (error) {
          ctx.logger.warn('site signals not analysed', { code: AppError.from(error).code });
        }

        ctx.reportProgress({
          current: analysis.data.summary.pages_analyzed,
          total: analysis.data.summary.pages_analyzed,
          labelCode: 'stage.content.done',
        });
        return { status: 'completed', data: { ...analysis, signals } };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}

/**
 * The demand side of a page, as CP3/R2 measured it. Only a *confident* mapping is carried:
 * a cluster whose landing is `ambiguous` or `no_confident_landing` names no page, and
 * proposing a Title for a page nobody mapped would be inventing the page's purpose.
 */
export function clustersOf(search: SearchIntelligenceData | null): ContentCluster[] {
  if (search === null) return [];

  /**
   * R4. The SERP intent relations this cluster takes part in, indexed by cluster. The page
   * plan reads them to answer one question the audit could not answer before: is the
   * neighbouring demand a second page, or the same page said differently? A `shared_intent`
   * neighbour is content to cover here; only a `separate_intent` one is a page to split off.
   */
  const byCluster = new Map<string, { shared: string[]; separate: string[] }>();
  for (const relation of search.intent_relations) {
    if (relation.status === 'insufficient_serp_evidence') continue;
    const key = relation.status === 'shared_intent' ? 'shared' : 'separate';
    for (const [self, other] of [
      [relation.cluster_a_id, relation.cluster_b_id],
      [relation.cluster_b_id, relation.cluster_a_id],
    ] as const) {
      const entry = byCluster.get(self) ?? { shared: [], separate: [] };
      entry[key].push(other);
      byCluster.set(self, entry);
    }
  }
  const clusterById = new Map(
    search.clusters.map((cluster) => [cluster.cluster_id, cluster] as const),
  );
  const landingOf = (cluster: KeywordCluster | undefined): string | null =>
    cluster?.landing !== undefined &&
    cluster.landing !== null &&
    cluster.landing.status === 'primary'
      ? cluster.landing.primary_url
      : null;

  return search.clusters
    .filter((cluster) => cluster.relevance.status === 'confirmed')
    .map((cluster) => {
      const landing =
        cluster.landing !== null && cluster.landing.status === 'primary'
          ? cluster.landing.primary_url
          : null;
      const risk = cluster.cannibalization;
      return {
        clusterId: cluster.cluster_id,
        label: cluster.label,
        headQuery: cluster.primary_keyword,
        queries: cluster.representative_queries,
        landingUrl: landing,
        // Only URLs the audit actually saw competing for this demand. A page is never asked
        // to give something up on the strength of a similar path.
        overlapWith:
          risk === null || landing === null
            ? []
            : risk.urls
                .filter((url) => url !== landing)
                .map((url) => ({ url, evidenceUrls: risk.ranking_urls })),
        sharedIntentWith: (byCluster.get(cluster.cluster_id)?.shared ?? [])
          .map((id) => clusterById.get(id))
          .filter((entry): entry is KeywordCluster => entry !== undefined)
          // A page is not told to cover demand the semantic layer refused to act on.
          .filter((entry) => !isUnsupportedCluster(entry))
          .map((entry) => ({
            clusterId: entry.cluster_id,
            label: entry.label,
            headQuery: entry.primary_keyword,
            queries: entry.representative_queries,
            landingUrl: landingOf(entry),
          })),
        separateIntentWith: (byCluster.get(cluster.cluster_id)?.separate ?? [])
          .map((id) => clusterById.get(id))
          .filter((entry): entry is KeywordCluster => entry !== undefined)
          .map((entry) => ({
            clusterId: entry.cluster_id,
            label: entry.label,
            headQuery: entry.primary_keyword,
          })),
        intent: cluster.intent,
        demand: cluster.demand.primary_query_frequency,
        mappingConfidence: landing === null ? null : (cluster.landing?.confidence ?? null),
        subjectConflict: cluster.landing?.subject_conflict ?? false,
        serpChecked:
          cluster.serp_queries.length > 0 ||
          cluster.best_rank !== null ||
          cluster.not_found_within_top !== null,
        recommendationEligible: cluster.relevance.recommendation_eligible,
        queryClass: cluster.relevance.query_class ?? null,
      } satisfies ContentCluster;
    });
}
