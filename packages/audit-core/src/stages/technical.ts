import {
  analyzeTechnical,
  scoreTechnicalHealth,
  summarizeArchitecture,
  summarizeCoverage,
  summarizePageTypes,
  type TechnicalScore,
} from '@scanner/analyzers';
import {
  classificationPolicy,
  crawlerLimits,
  crawlPolicy,
  fingerprintPolicy,
  templatePolicy,
  type AuditProfile,
} from '@scanner/config';
import { crawlDelayMs, normalizeUrl } from '@scanner/crawler';
import type {
  Finding,
  SiteIntelligenceData,
  TechnicalData,
  TemplateCluster,
} from '@scanner/report-schema';
import { AppError, ulid } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import type { ClassifyOutput } from './classify.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { DiscoveryOutput } from './discovery.js';
import type { RenderSampleOutput } from './renderSample.js';
import { emptyRenderReport } from './renderSample.js';
import type { SiteProbeOutput } from './siteProbe.js';

export const RULESET_VERSION = 'ruleset@1';
export const USER_AGENT_TOKEN = 'seoauditbot';

export type TechnicalInput = {
  discovery: DiscoveryOutput;
  crawl: CrawlRawOutput;
  render: RenderSampleOutput | null;
  classify: ClassifyOutput | null;
  probe: SiteProbeOutput | null;
};

export type TechnicalOutput = {
  data: TechnicalData;
  findings: Finding[];
  templates: TemplateCluster[];
  siteIntelligence: SiteIntelligenceData;
  score: TechnicalScore;
};

/**
 * TECHNICAL turns crawl observations into `TechnicalData` and the CP1 finding set. The stage
 * itself performs no I/O: it hands a snapshot to pure analyzers (ARCHITECTURE.md § 3).
 */
export function createTechnicalStage(
  profile: AuditProfile,
): Stage<TechnicalInput, TechnicalOutput> {
  return {
    id: 'TECHNICAL',
    required: true,
    labelCode: 'stage.technical',
    async run(ctx: StageContext, input: TechnicalInput) {
      ctx.reportProgress({ current: 0, total: 1, labelCode: 'stage.technical.analyzing' });

      try {
        const { discovery, crawl } = input;
        const templates = input.classify?.clusters ?? [];
        const render = input.render?.report ?? emptyRenderReport(profile.maxRenderPages, null);

        const started = crawl.startedAt;
        const finished = crawl.finishedAt;
        const ruleCount = discovery.robots.groups.reduce(
          (sum, group) => sum + group.rules.length,
          0,
        );

        const analysis = analyzeTechnical({
          pages: crawl.pages,
          links: crawl.links,
          externalLinkTotal: crawl.externalLinkTotal,
          crawl: {
            seed_url: discovery.normalizedUrl,
            host: discovery.host,
            started_at: started,
            finished_at: finished,
            duration_ms: Math.max(0, Date.parse(finished) - Date.parse(started)),
            pages_requested: crawl.pages.length,
            pages_fetched: crawl.pages.filter((page) => page.error_code === null).length,
            pages_failed: crawl.pages.filter(
              (page) => page.error_code !== null && page.error_code !== 'ROBOTS_DISALLOWED',
            ).length,
            pages_blocked_by_robots: crawl.pages.filter(
              (page) => page.robots.state === 'disallowed',
            ).length,
            urls_discovered: crawl.urlsDiscovered,
            urls_not_visited: crawl.urlsNotVisited,
            max_depth_reached: crawl.pages.reduce(
              (max, page) => (page.depth === null ? max : Math.max(max, page.depth)),
              0,
            ),
            retries: crawl.retries,
            limited_by: crawl.limitedBy,
            limits: {
              policy_version: crawlPolicy.version,
              max_pages: profile.maxPages,
              safety_max_pages: profile.safetyMaxPages,
              max_depth: profile.maxDepth,
              max_render_pages: profile.maxRenderPages,
              concurrency: crawlPolicy.concurrency,
              request_timeout_ms: crawlerLimits.requestTimeoutMs,
              max_response_bytes: crawlerLimits.maxResponseBytes,
              max_redirects: crawlerLimits.maxRedirects,
              wall_clock_ms: profile.crawlWallClockMs,
              per_host_delay_ms: crawlPolicy.perHostDelayMs,
              retry_max_attempts: crawlPolicy.retry.maxAttempts,
            },
          },
          robots: {
            url: discovery.robots.url,
            status: discovery.robots.status,
            available: discovery.robots.available,
            fetched_at: discovery.robots.fetchedAt,
            user_agent_token: USER_AGENT_TOKEN,
            matched_user_agent:
              crawl.pages.find((page) => page.robots.matched_user_agent !== null)?.robots
                .matched_user_agent ?? null,
            crawl_delay_ms: crawlDelayMs(discovery.robots, USER_AGENT_TOKEN),
            group_count: discovery.robots.groups.length,
            rule_count: ruleCount,
            sitemap_declarations: discovery.robots.sitemaps,
            parse_notes: discovery.robots.parseNotes,
            error_code: discovery.robots.errorCode,
            states: { allowed: 0, disallowed: 0, unknown: 0 },
          },
          sitemaps: {
            documents: discovery.sitemaps.documents.map((document) => ({
              url: document.url,
              status: document.status,
              kind: document.kind,
              discovered_via: document.discoveredVia,
              available: document.available,
              fetched_at: document.fetchedAt,
              url_count: document.urlCount,
              child_count: document.childCount,
              bytes: document.bytes,
              gzip: document.gzip,
              parse_notes: document.parseNotes,
              error_code: document.errorCode,
            })),
            urls: discovery.sitemaps.urls.map((entry) => ({
              loc: entry.loc,
              sitemap: entry.sitemap,
              lastmod: entry.lastmod,
            })),
            limited: discovery.sitemaps.limited,
          },
          render,
          templates,
          normalize: (href, base) => normalizeUrl(href, base),
          redirectFailures: crawl.redirectFailures,
          maxRedirects: crawlerLimits.maxRedirects,
          ...(input.probe === null
            ? {}
            : {
                probe: {
                  host: input.probe.host,
                  tls: input.probe.tls,
                  externalLinks: input.probe.externalLinks,
                  domain: input.probe.domain,
                  trailingSlash: input.probe.trailingSlash,
                  llmsTxt: input.probe.llmsTxt,
                },
              }),
          rulesetVersion: RULESET_VERSION,
          generatedAt: finished,
          evidenceForPage: (url) => crawl.evidenceByUrl.get(url) ?? [],
          robotsEvidenceIds: discovery.robotsEvidenceIds,
          sitemapEvidenceIds: discovery.sitemapEvidenceIds,
          renderEvidenceFor: (url) => input.render?.evidenceByUrl.get(url) ?? [],
          nextFindingId: () => ulid(),
        });

        // The template layer is filled here rather than in CLASSIFY: it needs the findings,
        // and the findings need the templates to be scoped in the first place (CP2 § 5).
        const findingsByUrl = new Map<string, number>();
        for (const finding of analysis.findings) {
          for (const url of finding.scope.affected.sample_urls) {
            findingsByUrl.set(url, (findingsByUrl.get(url) ?? 0) + 1);
          }
        }
        for (const template of templates) {
          template.findings = analysis.findings
            .flatMap((finding) =>
              finding.template_breakdown.filter((row) => row.template_id === template.template_id),
            )
            .sort((a, b) => b.affected - a.affected || (a.code < b.code ? -1 : 1));
          for (const representative of template.representatives) {
            representative.findings = findingsByUrl.get(representative.url) ?? 0;
          }
        }

        const inlinks = new Map<string, number>();
        for (const edge of crawl.links) inlinks.set(edge.to, (inlinks.get(edge.to) ?? 0) + 1);
        const sitemapUrls = new Set(discovery.sitemaps.urls.map((entry) => entry.loc));

        const coverage = summarizeCoverage({
          discovered: crawl.urlsDiscovered,
          observed: crawl.pages.length,
          rendered: render.rendered,
        });

        const siteIntelligence: SiteIntelligenceData = {
          fingerprint_version: fingerprintPolicy.version,
          classification_version: classificationPolicy.version,
          template_policy_version: templatePolicy.version,
          templates,
          page_types: summarizePageTypes(crawl.pages, templates),
          coverage,
          architecture: summarizeArchitecture({
            pages: crawl.pages,
            sitemapUrls,
            inlinks,
            seedUrl: discovery.normalizedUrl,
          }),
          unclassified_urls: input.classify?.unclustered ?? [],
        };

        const score = scoreTechnicalHealth({
          findings: analysis.findings,
          coverage,
          indexablePages: analysis.data.indexability.indexable,
          observedPages:
            crawl.pages.length - (analysis.data.robots.intentional_blocks?.length ?? 0),
        });

        ctx.reportProgress({ current: 1, total: 1, labelCode: 'stage.technical.done' });
        return { status: 'completed', data: { ...analysis, templates, siteIntelligence, score } };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
