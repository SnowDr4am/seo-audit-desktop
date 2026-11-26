import {
  compareRawRendered,
  extractFromHtml,
  selectRenderTargets,
  type HtmlExtraction,
  type RenderSelectionCandidate,
} from '@scanner/analyzers';
import { classifyLink, normalizeUrl } from '@scanner/crawler';
import { crawlPolicy, type AuditProfile } from '@scanner/config';
import type { Evidence, TechnicalData } from '@scanner/report-schema';
import { AppError, ulid, type PageRendererPort } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { DiscoveryOutput } from './discovery.js';

export type RenderSampleInput = { discovery: DiscoveryOutput; crawl: CrawlRawOutput };

export type RenderSampleOutput = {
  report: TechnicalData['render'];
  evidence: Evidence[];
  evidenceByUrl: Map<string, string[]>;
  /** The rendered DOM, extracted, per rendered normalized URL — for checks that need both views. */
  extractions: Map<string, HtmlExtraction>;
};

export type RenderSampleDeps = {
  renderer: PageRendererPort | null;
  /** Persists the rendered DOM next to the audit; evidence keeps only the reference. */
  writeArtifact?: (relativePath: string, content: string) => string;
};

const emptyReport = (budget: number, errorCode: string | null): TechnicalData['render'] => ({
  available: false,
  budget,
  selected: 0,
  rendered: 0,
  failed: 0,
  error_code: errorCode,
  comparisons: [],
});

/**
 * RENDER_SAMPLE (ADR-0013). Degradable by design: without Chromium the stage is `skipped`
 * with a warning and the technical audit keeps every deterministic finding it already has.
 */
export function createRenderSampleStage(
  profile: AuditProfile,
  deps: RenderSampleDeps,
): Stage<RenderSampleInput, RenderSampleOutput> {
  return {
    id: 'RENDER_SAMPLE',
    required: false,
    labelCode: 'stage.render_sample',
    async run(ctx: StageContext, input: RenderSampleInput) {
      const budget = profile.maxRenderPages;
      if (deps.renderer === null || budget === 0) {
        return {
          status: 'skipped',
          reasonCode: deps.renderer === null ? 'renderer_unavailable' : 'not_in_profile',
        };
      }

      const pages = input.crawl.pages;
      const home = pages.find((page) => page.normalized_url === input.discovery.normalizedUrl);

      const candidates: RenderSelectionCandidate[] = pages
        .filter((page) => page.raw !== null && page.error_code === null)
        .map((page) => ({
          url: page.normalized_url,
          isHome: page.normalized_url === input.discovery.normalizedUrl,
          depth: page.depth,
          textChars: page.raw!.text_chars,
          h1Count: page.raw!.h1_count,
          title: page.raw!.title,
          spaMarkers: page.raw!.spa_markers,
          noscriptChars: page.raw!.noscript_chars,
          indexable: page.http_status >= 200 && page.http_status < 300,
          crawlSelectionReason: page.selection_reason,
        }));

      const selection = selectRenderTargets(candidates, {
        budget,
        minRawTextChars: crawlPolicy.render.minRawTextChars,
        homeTitle: home?.raw?.title ?? null,
      });

      if (selection.length === 0) {
        return {
          status: 'completed',
          data: {
            report: emptyReport(budget, null),
            evidence: [],
            evidenceByUrl: new Map(),
            extractions: new Map(),
          },
        };
      }

      const comparisons: TechnicalData['render']['comparisons'] = [];
      const evidence: Evidence[] = [];
      const evidenceByUrl = new Map<string, string[]>();
      const extractions = new Map<string, HtmlExtraction>();
      let rendered = 0;
      let failed = 0;
      let fatalError: string | null = null;

      for (const [index, target] of selection.entries()) {
        ctx.reportProgress({
          current: index,
          total: selection.length,
          labelCode: 'stage.render_sample.rendering',
        });

        const page = pages.find((candidate) => candidate.normalized_url === target.url)!;
        const rawSnapshot = page.raw!;
        const headingTotal = (counts: Record<string, number>): number =>
          Object.values(counts).reduce((sum, value) => sum + value, 0);
        const rawFacts = {
          text_chars: rawSnapshot.text_chars,
          title: rawSnapshot.title,
          h1: rawSnapshot.h1,
          canonical: page.canonical.resolved,
          internal_links: rawSnapshot.internal_link_count,
          structured_data_types: rawSnapshot.structured_data.types,
          meta_robots: rawSnapshot.meta_robots,
          heading_count: headingTotal(rawSnapshot.heading_counts),
        };

        try {
          const result = await deps.renderer.render(page.final_url);
          const extraction = extractFromHtml(result.html);
          extractions.set(page.normalized_url, extraction);

          let internalLinks = 0;
          let externalLinks = 0;
          for (const link of extraction.links) {
            const classified = classifyLink(link.href, result.finalUrl, input.discovery.host);
            if (classified.kind === 'crawlable') internalLinks += 1;
            else if (classified.kind === 'external') externalLinks += 1;
          }

          // Normalized exactly like the raw canonical, or the two sides would differ over
          // parameter order alone and the diff would fire on every rendered page.
          const renderedCanonical =
            extraction.canonical === null
              ? null
              : (normalizeUrl(extraction.canonical, result.finalUrl) ?? extraction.canonical);

          const renderedFacts = {
            text_chars: extraction.textChars,
            title: extraction.title,
            h1: extraction.h1,
            canonical: renderedCanonical,
            internal_links: internalLinks,
            structured_data_types: extraction.structuredData.types,
            meta_robots: extraction.metaRobots,
            heading_count: headingTotal(extraction.headingCounts),
          };

          const diffCodes = compareRawRendered(
            {
              textChars: rawFacts.text_chars,
              title: rawFacts.title,
              h1: rawFacts.h1,
              h1Count: rawSnapshot.h1_count,
              canonical: rawFacts.canonical,
              metaDescription: rawSnapshot.meta_description,
              metaRobots: rawFacts.meta_robots,
              internalLinks: rawFacts.internal_links,
              structuredDataTypes: rawFacts.structured_data_types,
              headingCount: rawFacts.heading_count,
            },
            {
              textChars: renderedFacts.text_chars,
              title: renderedFacts.title,
              h1: renderedFacts.h1,
              h1Count: extraction.h1Count,
              canonical: renderedFacts.canonical,
              metaDescription: extraction.metaDescription,
              metaRobots: renderedFacts.meta_robots,
              internalLinks: renderedFacts.internal_links,
              structuredDataTypes: renderedFacts.structured_data_types,
              headingCount: renderedFacts.heading_count,
            },
          );

          const artifactRef = deps.writeArtifact?.(
            `render/${encodeURIComponent(page.normalized_url).slice(-120)}.html`,
            result.html,
          );

          page.rendered = {
            fetched_at: result.completedAt,
            http_status: result.status ?? page.http_status,
            content_type: 'text/html',
            bytes: Buffer.byteLength(result.html, 'utf8'),
            title: extraction.title,
            h1: extraction.h1,
            h1_count: extraction.h1Count,
            text_chars: extraction.textChars,
            truncated: false,
            title_length: extraction.titleLength,
            meta_description: extraction.metaDescription,
            description_length: extraction.descriptionLength,
            meta_robots: extraction.metaRobots,
            robots_directives: extraction.robotsDirectives,
            canonical: extraction.canonical,
            lang: extraction.lang,
            h1s: extraction.h1s,
            heading_counts: extraction.headingCounts,
            hreflang: extraction.hreflang,
            word_count: extraction.wordCount,
            internal_link_count: internalLinks,
            external_link_count: externalLinks,
            nofollow_link_count: extraction.links.filter((link) => link.nofollow).length,
            structured_data: {
              block_count: extraction.structuredData.blockCount,
              types: extraction.structuredData.types,
              malformed_count: extraction.structuredData.malformedCount,
              malformed_samples: extraction.structuredData.malformedSamples,
            },
            social: {
              og_title: extraction.social.ogTitle,
              og_description: extraction.social.ogDescription,
              og_image: extraction.social.ogImage,
              og_type: extraction.social.ogType,
              og_url: extraction.social.ogUrl,
              twitter_card: extraction.social.twitterCard,
              twitter_title: extraction.social.twitterTitle,
              twitter_description: extraction.social.twitterDescription,
              twitter_image: extraction.social.twitterImage,
            },
            spa_markers: extraction.spaMarkers,
            script_count: extraction.scriptCount,
            noscript_chars: extraction.noscriptChars,
            headings: extraction.headings,
            images: {
              total: extraction.images.length,
              alt_missing: extraction.images.filter((image) => image.alt === null).length,
              alt_empty: extraction.images.filter((image) => image.altEmpty).length,
              without_dimensions: extraction.images.filter(
                (image) => !image.hasWidth || !image.hasHeight,
              ).length,
              lazy: extraction.images.filter((image) => image.loading === 'lazy').length,
              external: 0,
              data_uri: extraction.images.filter((image) => image.dataUri).length,
              samples: [],
              truncated: extraction.imagesTruncated,
            },
          };
          page.render = {
            state: 'rendered',
            reason_code: target.reasonCode,
            diff_codes: diffCodes,
            error_code: null,
            duration_ms: result.durationMs,
          };

          const evidenceId = ulid();
          evidence.push({
            id: evidenceId,
            type: 'raw_vs_rendered',
            source: 'rendered',
            url: page.final_url,
            observed_at: result.completedAt,
            value: {
              reason_code: target.reasonCode,
              raw: rawFacts,
              rendered: renderedFacts,
              diff_codes: diffCodes,
            },
            ...(artifactRef === undefined ? {} : { artifact_ref: artifactRef }),
          });
          evidenceByUrl.set(page.normalized_url, [evidenceId]);

          comparisons.push({
            url: page.normalized_url,
            reason_code: target.reasonCode,
            status: 'rendered',
            error_code: null,
            duration_ms: result.durationMs,
            raw: rawFacts,
            rendered: renderedFacts,
            diff_codes: diffCodes,
          });
          rendered += 1;
        } catch (error) {
          const appError = AppError.from(error);
          failed += 1;
          page.render = {
            state: 'failed',
            reason_code: target.reasonCode,
            diff_codes: [],
            error_code: appError.code,
            duration_ms: null,
          };
          comparisons.push({
            url: page.normalized_url,
            reason_code: target.reasonCode,
            status: 'failed',
            error_code: appError.code,
            duration_ms: null,
            raw: rawFacts,
            rendered: null,
            diff_codes: [],
          });
          ctx.logger.warn('render failed', { code: appError.code });
          if (appError.code === 'BROWSER_UNAVAILABLE') {
            fatalError = appError.code;
            break;
          }
        }
      }

      ctx.reportProgress({
        current: selection.length,
        total: selection.length,
        labelCode: 'stage.render_sample.done',
      });

      const report: TechnicalData['render'] = {
        available: rendered > 0,
        budget,
        selected: selection.length,
        rendered,
        failed,
        error_code: fatalError,
        comparisons,
      };

      if (rendered === 0 && failed > 0) {
        return {
          status: 'failed',
          errors: [
            new AppError(
              fatalError === 'BROWSER_UNAVAILABLE' ? 'BROWSER_UNAVAILABLE' : 'RENDER_FAILED',
              'No page could be rendered',
            ).toJSON(),
          ],
          warnings: [],
        };
      }

      return { status: 'completed', data: { report, evidence, evidenceByUrl, extractions } };
    },
  };
}

export { emptyReport as emptyRenderReport };
