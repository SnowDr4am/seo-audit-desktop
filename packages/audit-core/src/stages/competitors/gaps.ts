import {
  applyOwnSiteSignals,
  buildCompetitiveGaps,
  buildPageProfile,
  detectContactChannels,
  detectFreeAccess,
  roleOfLink,
} from '@scanner/analyzers';
import type { HtmlExtraction, ScriptBundleEvidence } from '@scanner/analyzers';
import {
  newLandingBlockersOf,
  type CompetitiveGap,
  type CompetitorCandidate,
  type CompetitorPageProfile,
  type PageRecord,
} from '@scanner/report-schema';
import type { Stage, StageContext } from '../../stage.js';
import type { WorkingCluster } from '../search/model.js';
import { normalizeDomain, type CompetitorContext } from './context.js';

export type CompetitiveGapsInput = {
  clusters: WorkingCluster[];
  pages: PageRecord[];
  extractions: Map<string, HtmlExtraction>;
  candidates: CompetitorCandidate[];
  competitorProfiles: CompetitorPageProfile[];
  /** With these, the site-wide free-access and contact detectors correct the page profiles. */
  seedUrl?: string;
  renderedExtractions?: Map<string, HtmlExtraction>;
  scripts?: ScriptBundleEvidence | null;
};

export type CompetitiveGapsOutput = {
  targetProfiles: CompetitorPageProfile[];
  gaps: CompetitiveGap[];
  clustersCompared: number;
};

/** The site's own pages are already on disk, so the target side of the comparison is free. */
const MAX_TARGET_PROFILES = 40;

/**
 * COMPETITIVE_GAPS. Reduces the audited site's own pages to the same profile shape as the
 * competitors' and states the differences with their denominators attached. It draws no
 * conclusion about rankings: "4 of the 5 pages we read state a price, this one does not" is
 * the whole claim (CP4 § 7, § 10, § 15).
 */
export function createCompetitiveGapsStage(
  competitors: CompetitorContext,
): Stage<CompetitiveGapsInput, CompetitiveGapsOutput> {
  return {
    id: 'COMPETITIVE_GAPS',
    required: false,
    labelCode: 'stage.competitive_gaps',
    async run(ctx: StageContext, input: CompetitiveGapsInput) {
      const crawled = input.candidates.filter(
        (candidate) => candidate.qualified && candidate.crawled,
      );
      if (crawled.length === 0) return { status: 'skipped', reasonCode: 'no_crawled_competitors' };

      const landingUrls = new Set(
        input.clusters
          .map((cluster) => cluster.landing?.primary_url)
          .filter((url): url is string => typeof url === 'string'),
      );

      // Landings first: they are the pages the comparison is actually about. The rest fill
      // the domain-level view of commercial and trust facts.
      const ordered = [
        ...input.pages.filter((page) => landingUrls.has(page.normalized_url)),
        ...input.pages.filter((page) => !landingUrls.has(page.normalized_url)),
      ];

      const pageProfiles: CompetitorPageProfile[] = [];
      for (const page of ordered) {
        if (pageProfiles.length >= MAX_TARGET_PROFILES) break;
        const extraction = input.extractions.get(page.normalized_url);
        if (extraction === undefined) continue;
        pageProfiles.push(
          buildPageProfile({
            url: page.normalized_url,
            domain: normalizeDomain(competitors.host),
            isTarget: true,
            role: landingUrls.has(page.normalized_url)
              ? 'ranking'
              : roleOfLink(page.normalized_url, page.raw?.title ?? ''),
            clusterId: null,
            query: null,
            rank: null,
            fetchedAt: page.raw?.fetched_at ?? null,
            httpStatus: page.http_status,
            fromRendered: false,
            extraction,
          }),
        );
      }

      const ownSitePages = input.pages
        .filter(
          (page) => page.error_code === null && page.http_status >= 200 && page.http_status < 300,
        )
        .flatMap((page) => {
          const extraction = input.extractions.get(page.normalized_url);
          return extraction === undefined
            ? []
            : [
                {
                  url: page.normalized_url,
                  static: extraction,
                  rendered: input.renderedExtractions?.get(page.normalized_url) ?? null,
                },
              ];
        });
      const scripts = input.scripts ?? null;
      const contactChannels =
        input.seedUrl === undefined
          ? []
          : detectContactChannels({ pages: ownSitePages, bundles: scripts });
      const targetProfiles =
        input.seedUrl === undefined
          ? pageProfiles
          : applyOwnSiteSignals(pageProfiles, {
              freeAccess: detectFreeAccess({
                seedUrl: input.seedUrl,
                pages: ownSitePages,
                bundles: scripts,
              }),
              contactChannels,
            });

      ctx.reportProgress({ current: 1, total: 2, labelCode: 'stage.competitive_gaps.comparing' });

      const comparable = input.clusters.filter((cluster) =>
        crawled.some((candidate) => candidate.cluster_ids.includes(cluster.clusterId)),
      );

      const shapes = new Map(
        input.clusters.map(
          (cluster) =>
            [
              cluster.clusterId,
              {
                cluster_id: cluster.clusterId,
                landing: cluster.landing,
                cannibalization: cluster.cannibalization,
                coverage: cluster.coverage,
              },
            ] as const,
        ),
      );

      const gaps = buildCompetitiveGaps({
        clusters: comparable.map((cluster) => ({
          clusterId: cluster.clusterId,
          label: cluster.label,
          targetUrl: cluster.landing?.primary_url ?? null,
          queries:
            cluster.serpQueries.length > 0 ? cluster.serpQueries : cluster.representativeQueries,
          // "No page" only when nothing on the site could be improved instead: a candidate or an
          // overlap means the answer is an existing page. Shared intent is checked once the
          // intent layer has run (`newLandingContradictions` in the pipeline).
          landingMissing:
            (cluster.landing?.primary_url ?? null) === null &&
            newLandingBlockersOf(shapes.get(cluster.clusterId)!, [], shapes).length === 0,
        })),
        targetProfiles,
        competitorProfiles: input.competitorProfiles,
        competitors: input.candidates,
      });

      ctx.reportProgress({ current: 2, total: 2, labelCode: 'stage.competitive_gaps.done' });

      return {
        status: 'completed',
        data: {
          targetProfiles,
          // A site with a working support channel is not told to "show a way to reach support"
          // because one landing does not repeat the block the home page carries.
          gaps:
            contactChannels.length === 0
              ? gaps
              : gaps.filter((gap) => gap.factor !== 'support' && gap.factor !== 'contacts_support'),
          clustersCompared: comparable.length,
        },
      };
    },
  };
}
