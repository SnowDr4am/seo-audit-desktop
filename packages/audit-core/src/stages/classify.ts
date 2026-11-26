import { clusterPages, type StructuralSignature } from '@scanner/analyzers';
import { fingerprintPolicy, templatePolicy, type AuditProfile } from '@scanner/config';
import type { Evidence, ScreenshotArtifact, TemplateCluster } from '@scanner/report-schema';
import { AppError, nowIso, ulid, type PageRendererPort } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { DiscoveryOutput } from './discovery.js';

export type ClassifyInput = { discovery: DiscoveryOutput; crawl: CrawlRawOutput };

export type ClassifyOutput = {
  clusters: TemplateCluster[];
  signatures: Map<string, StructuralSignature>;
  unclustered: string[];
  screenshots: ScreenshotArtifact[];
  evidence: Evidence[];
};

export type ClassifyDeps = {
  /** `null` when Chromium is unavailable: screenshots are skipped, templates are not. */
  renderer: PageRendererPort | null;
  writeBinaryArtifact?: (relativePath: string, content: Uint8Array) => string;
};

const safeSegment = (url: string): string => encodeURIComponent(url).replace(/%/g, '_').slice(-96);

/**
 * CLASSIFY (CP2 § 1–4). Deterministic and offline apart from the optional screenshots:
 * pages are fingerprinted by structure, grouped into templates, classified into page types
 * and given representative pages. No model is involved anywhere in this stage.
 */
export function createClassifyStage(
  profile: AuditProfile,
  deps: ClassifyDeps,
): Stage<ClassifyInput, ClassifyOutput> {
  return {
    id: 'CLASSIFY',
    required: false,
    labelCode: 'stage.classify',
    async run(ctx: StageContext, input: ClassifyInput) {
      ctx.reportProgress({ current: 0, total: 2, labelCode: 'stage.classify.fingerprinting' });

      let clusters: TemplateCluster[];
      let signatures: Map<string, StructuralSignature>;
      let unclustered: string[];
      try {
        const result = clusterPages({
          pages: input.crawl.pages,
          extractions: input.crawl.extractions,
          discoveredUrls: [
            ...new Set([
              ...input.discovery.sitemaps.urls.map((entry) => entry.loc),
              ...input.crawl.links.map((edge) => edge.to),
            ]),
          ],
          seedUrl: input.discovery.normalizedUrl,
        });
        clusters = result.clusters;
        signatures = result.signatures;
        unclustered = result.unclustered;
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }

      const evidence: Evidence[] = clusters.map((cluster) => {
        const id = ulid();
        cluster.evidence_ids = [id];
        return {
          id,
          type: 'extracted_field',
          source: 'raw',
          url: cluster.representatives[0]?.url ?? cluster.urls[0]!,
          observed_at: nowIso(),
          value: {
            template_id: cluster.template_id,
            algorithm_version: fingerprintPolicy.version,
            signature: signatures.get(cluster.fingerprint) ?? null,
            url_patterns: cluster.url_patterns,
            observed_urls: cluster.urls.slice(0, 20),
          },
        };
      });

      ctx.reportProgress({ current: 1, total: 2, labelCode: 'stage.classify.screenshots' });

      const screenshots: ScreenshotArtifact[] = [];
      const capture = deps.renderer?.capture;
      if (
        capture !== undefined &&
        deps.writeBinaryArtifact !== undefined &&
        profile.maxRenderPages > 0
      ) {
        // Largest templates first, one page each: a preview of what the audit looked at,
        // never a crawl of the whole site with a camera (CP2 § 18).
        const targets = clusters
          .slice(0, templatePolicy.maxScreenshotTemplates)
          .flatMap((cluster) =>
            cluster.representatives
              .slice(0, templatePolicy.maxScreenshotsPerTemplate)
              .map((representative) => ({ cluster, representative })),
          );

        for (const { cluster, representative } of targets) {
          try {
            const shot = await capture.call(deps.renderer, representative.url);
            const ref = deps.writeBinaryArtifact(
              `screenshots/${cluster.template_id}/${safeSegment(representative.url)}.jpg`,
              shot.data,
            );
            representative.screenshot_ref = ref;
            cluster.coverage.screenshots += 1;
            const page = input.crawl.pages.find(
              (candidate) => candidate.normalized_url === representative.url,
            );
            if (page !== undefined) page.screenshot_ref = ref;
            screenshots.push({
              ref,
              url: representative.url,
              template_id: cluster.template_id,
              page_type: cluster.page_type,
              captured_at: shot.capturedAt,
              viewport: shot.viewport,
              format: shot.format,
              bytes: shot.data.byteLength,
              render_state: page?.render.state ?? 'not_selected',
            });
          } catch (error) {
            // A missing screenshot is a missing artifact, never a failed audit (CP2 § 32).
            ctx.logger.warn('screenshot failed', { code: AppError.from(error).code });
          }
        }
      }

      ctx.reportProgress({ current: 2, total: 2, labelCode: 'stage.classify.done' });
      return {
        status: 'completed',
        data: { clusters, signatures, unclustered, screenshots, evidence },
      };
    },
  };
}
