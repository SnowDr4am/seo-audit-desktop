import {
  collectSitemaps,
  fetchRobots,
  normalizeSeedUrl,
  type FetchPageOptions,
  type RobotsDocument,
  type SitemapCollection,
} from '@scanner/crawler';
import type { Evidence } from '@scanner/report-schema';
import {
  AppError,
  nowIso,
  parseTargetUrl,
  resolveAllowedAddress,
  ulid,
  type UrlGuardOptions,
} from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';

export type DiscoveryOutput = {
  normalizedUrl: string;
  host: string;
  origin: string;
  robots: RobotsDocument;
  robotsEvidenceIds: string[];
  sitemaps: SitemapCollection;
  sitemapEvidenceIds: string[];
  evidence: Evidence[];
};

export type DiscoveryDeps = {
  guard?: UrlGuardOptions;
  fetchOptions?: FetchPageOptions;
};

/**
 * CP1 DISCOVERY: URL validation and the SSRF address check, then the two documents a site
 * publishes about itself — robots.txt and its sitemaps. Neither is allowed to fail the stage:
 * a site without them is a finding, not a broken audit.
 */
export function createDiscoveryStage(deps: DiscoveryDeps = {}): Stage<string, DiscoveryOutput> {
  return {
    id: 'DISCOVERY',
    required: true,
    labelCode: 'stage.discovery',
    async run(ctx: StageContext, inputUrl: string) {
      ctx.reportProgress({ current: 0, total: 4, labelCode: 'stage.discovery.validating_url' });

      const url = parseTargetUrl(inputUrl);

      ctx.reportProgress({ current: 1, total: 4, labelCode: 'stage.discovery.resolving_host' });
      try {
        await resolveAllowedAddress(url.hostname, deps.guard ?? {});
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }

      const normalizedUrl = normalizeSeedUrl(url.toString());
      const origin = url.origin;

      ctx.reportProgress({ current: 2, total: 4, labelCode: 'stage.discovery.robots' });
      const robots = await fetchRobots(origin, deps.fetchOptions ?? {});

      const evidence: Evidence[] = [];
      const robotsEvidenceId = ulid();
      evidence.push({
        id: robotsEvidenceId,
        type: 'robots',
        source: 'raw',
        url: robots.url,
        observed_at: robots.fetchedAt ?? nowIso(),
        value: {
          status: robots.status,
          available: robots.available,
          groups: robots.groups,
          sitemaps: robots.sitemaps,
          parse_notes: robots.parseNotes,
          error_code: robots.errorCode,
          bytes: robots.bytes,
        },
      });

      ctx.reportProgress({ current: 3, total: 4, labelCode: 'stage.discovery.sitemap' });

      const seeds: { url: string; discoveredVia: 'robots' | 'convention' | 'index' }[] =
        robots.sitemaps.map((sitemapUrl) => ({ url: sitemapUrl, discoveredVia: 'robots' }));
      // `/sitemap.xml` is only guessed when robots declares nothing: a declared sitemap is
      // authoritative, and probing anyway would report a 404 the site never claimed to have.
      if (seeds.length === 0) {
        seeds.push({
          url: new URL('/sitemap.xml', origin).toString(),
          discoveredVia: 'convention',
        });
      }

      const sitemaps = await collectSitemaps(seeds, deps.fetchOptions ?? {});

      const sitemapEvidenceId = ulid();
      evidence.push({
        id: sitemapEvidenceId,
        type: 'sitemap',
        source: 'raw',
        url: sitemaps.documents[0]?.url ?? origin,
        observed_at: nowIso(),
        value: {
          documents: sitemaps.documents,
          url_count: sitemaps.urls.length,
          limited: sitemaps.limited,
          sample: sitemaps.urls.slice(0, 25).map((entry) => entry.loc),
        },
      });

      ctx.reportProgress({ current: 4, total: 4, labelCode: 'stage.discovery.done' });

      return {
        status: 'completed',
        data: {
          normalizedUrl,
          host: url.hostname,
          origin,
          robots,
          robotsEvidenceIds: [robotsEvidenceId],
          sitemaps,
          sitemapEvidenceIds: [sitemapEvidenceId],
          evidence,
        },
      };
    },
  };
}
