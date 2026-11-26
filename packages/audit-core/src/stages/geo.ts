import { analyzeGeo } from '@scanner/analyzers';
import type {
  CompetitorIntelligenceData,
  ContentData,
  Finding,
  GeoAeoData,
  SearchIntelligenceData,
} from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import { clustersOf } from './content.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { TechnicalOutput } from './technical.js';

const GEO_RULESET_VERSION = 'ruleset@1';

export type GeoStageInput = {
  crawl: CrawlRawOutput;
  technical: TechnicalOutput;
  content: ContentData;
  search: SearchIntelligenceData | null;
  competitors: CompetitorIntelligenceData | null;
  seedUrl: string;
  siteKind?: 'commercial' | 'informational' | 'unknown';
  offerMarkupReported?: boolean;
  nextFindingId: () => string;
  generatedAt: string;
};

export type GeoStageOutput = { data: GeoAeoData; findings: Finding[] };

/**
 * R8 GEO/AEO. Runs on the pages the content stage analysed and the competitor pages CP4 read,
 * with no network and no model: every signal is a property of markup the audit already holds.
 * It is skipped — never failed — when the content stage produced no page to read.
 */
export function createGeoStage(): Stage<GeoStageInput, GeoStageOutput> {
  return {
    id: 'GEO_AEO',
    required: false,
    labelCode: 'stage.geo_aeo',
    async run(ctx: StageContext, input: GeoStageInput) {
      if (input.content.pages.length === 0) {
        return { status: 'skipped', reasonCode: 'no_readable_content' };
      }
      ctx.reportProgress({ current: 0, total: 1, labelCode: 'stage.geo_aeo.analyzing' });
      try {
        const analysis = analyzeGeo({
          contentPages: input.content.pages,
          pages: input.crawl.pages,
          extractions: input.crawl.extractions,
          templates: input.technical.templates,
          clusters: clustersOf(input.search),
          competitorProfiles: input.competitors?.competitor_profiles ?? [],
          seedUrl: input.seedUrl,
          ...(input.siteKind === undefined ? {} : { siteKind: input.siteKind }),
          ...(input.offerMarkupReported === undefined
            ? {}
            : { offerMarkupReported: input.offerMarkupReported }),
          evidenceForPage: (url) => input.crawl.evidenceByUrl.get(url) ?? [],
          nextFindingId: input.nextFindingId,
          generatedAt: input.generatedAt,
          rulesetVersion: GEO_RULESET_VERSION,
        });
        ctx.reportProgress({
          current: analysis.data.summary.pages_analyzed,
          total: analysis.data.summary.pages_analyzed,
          labelCode: 'stage.geo_aeo.done',
        });
        return { status: 'completed', data: analysis };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
