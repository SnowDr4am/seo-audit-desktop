import {
  buildSiteVocabulary,
  extractSiteTopics,
  generateSeedPlan,
  stableSnapshotOf,
} from '@scanner/analyzers';
import type {
  PageRecord,
  SeedQuery,
  SeedRejection,
  SiteTopic,
  TemplateCluster,
} from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import type { SearchContext } from './context.js';

export type TopicDiscoveryInput = {
  pages: PageRecord[];
  templates: TemplateCluster[];
  anchors: { to: string; anchor: string | null }[];
};

export type TopicDiscoveryOutput = {
  topics: SiteTopic[];
  seeds: SeedQuery[];
  /** Phrases the site offered that were never sent to the demand provider, with the reason. */
  rejections: SeedRejection[];
  vocabulary: ReturnType<typeof buildSiteVocabulary>;
};

/** Pages whose job is to present what the site sells, as opposed to one item or one article. */
const PRODUCT_PAGE_TYPES: ReadonlySet<string> = new Set(['home', 'landing', 'pricing', 'category']);

/**
 * The first search stage does no I/O at all: what the site is about is already in the pages
 * the crawl brought back. Getting this right is what keeps the expensive stages cheap — every
 * bad seed costs a provider call and pollutes the whole semantic core (CP3 § 5, § 6).
 */
export function createSearchTopicsStage(
  search: SearchContext,
): Stage<TopicDiscoveryInput, TopicDiscoveryOutput> {
  return {
    id: 'SEARCH_TOPIC_DISCOVERY',
    required: false,
    labelCode: 'stage.search_topics',
    async run(ctx: StageContext, input: TopicDiscoveryInput) {
      ctx.reportProgress({ current: 0, total: 1, labelCode: 'stage.search_topics.reading_site' });
      try {
        const topics = extractSiteTopics({
          pages: input.pages,
          templates: input.templates,
          anchors: input.anchors,
          seedUrl: search.seedUrl,
          host: search.host,
        });

        const plan = generateSeedPlan({
          topics,
          pages: input.pages,
          templates: input.templates,
          seedUrl: search.seedUrl,
          host: search.host,
          maxSeeds: search.budget.maxSeeds,
        });

        // One document per page, not one per field: `buildSiteVocabulary` reads how many of
        // the site's *pages* a word appears on to decide which words discriminate, and a
        // denominator of "titles plus H1s" would answer a different question.
        const leadOf = (page: PageRecord): string[] => {
          const snapshot = stableSnapshotOf(page);
          if (snapshot === null) return [];
          return [[snapshot.title ?? '', snapshot.h1 ?? '', ...snapshot.h1s].join(' ')];
        };
        const documents = input.pages.flatMap(leadOf);
        const productDocuments = input.pages
          .filter((page) => PRODUCT_PAGE_TYPES.has(page.page_type))
          .flatMap(leadOf);

        ctx.reportProgress({ current: 1, total: 1, labelCode: 'stage.search_topics.done' });
        return {
          status: 'completed',
          data: {
            topics,
            seeds: plan.seeds,
            rejections: plan.rejections,
            vocabulary: buildSiteVocabulary(topics, documents, productDocuments),
          },
        };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
