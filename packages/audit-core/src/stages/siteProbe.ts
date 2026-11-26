import { probeBudgets } from '@scanner/config';
import {
  defaultLlmsTxtFetcher,
  defaultRdapFetcher,
  probeDomainAge,
  probeLlmsTxt,
  probeHostVariants,
  probeTls,
  probeTrailingSlash,
  verifyExternalLinks,
  type FetchPageOptions,
  type LlmsTxtFetcher,
  type RdapFetcher,
} from '@scanner/crawler';
import {
  emptyDomainReport,
  emptyExternalLinksReport,
  emptyHostReport,
  emptyLlmsTxtReport,
  emptyTlsReport,
  emptyTrailingSlashReport,
  type DomainReport,
  type Evidence,
  type ExternalLinksReport,
  type HostCanonicalizationReport,
  type LlmsTxtReport,
  type TlsReport,
  type TrailingSlashReport,
} from '@scanner/report-schema';
import type { ScriptBundleEvidence } from '@scanner/analyzers';
import { AppError, nowIso, ulid } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { DiscoveryOutput } from './discovery.js';
import { defaultScriptFetcher, probeScriptBundles, type ScriptFetcher } from './scriptBundles.js';

export type SiteProbeInput = { discovery: DiscoveryOutput; crawl: CrawlRawOutput };

export type SiteProbeOutput = {
  host: HostCanonicalizationReport;
  tls: TlsReport;
  externalLinks: ExternalLinksReport;
  domain: DomainReport;
  trailingSlash: TrailingSlashReport;
  llmsTxt: LlmsTxtReport;
  /** The site's own script files, read for counters and wording an SPA only draws at runtime. */
  scripts: ScriptBundleEvidence;
  evidence: Evidence[];
};

export type SiteProbeDeps = {
  fetchOptions?: FetchPageOptions;
  allowPrivateTargets?: boolean;
  fetchScript?: ScriptFetcher;
  fetchRdap?: RdapFetcher;
  fetchLlmsTxt?: LlmsTxtFetcher;
};

/**
 * SITE_PROBE (CP2 § 11, 12, 14). The only CP2 stage that leaves the crawl scope, and it does
 * so under explicit budgets: a handful of host variants, one TLS handshake and a capped
 * number of external link statuses. Nothing here can fail the audit — every probe degrades
 * to "unknown" and the deterministic crawl keeps its value (CP2 § 32).
 */
export function createSiteProbeStage(deps: SiteProbeDeps): Stage<SiteProbeInput, SiteProbeOutput> {
  return {
    id: 'SITE_PROBE',
    required: false,
    labelCode: 'stage.site_probe',
    async run(ctx: StageContext, input: SiteProbeInput) {
      const evidence: Evidence[] = [];
      const warnings: { code: string; stage: 'SITE_PROBE'; message: string }[] = [];

      ctx.reportProgress({ current: 0, total: 5, labelCode: 'stage.site_probe.host' });
      let host = emptyHostReport;
      try {
        host = await probeHostVariants(input.discovery.normalizedUrl, deps.fetchOptions ?? {});
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'Host variants could not be checked',
        });
      }

      ctx.reportProgress({ current: 1, total: 5, labelCode: 'stage.site_probe.tls' });
      let tls = emptyTlsReport;
      try {
        tls = await probeTls(input.discovery.host, {
          ...(deps.allowPrivateTargets === undefined
            ? {}
            : { allowPrivateTargets: deps.allowPrivateTargets }),
        });
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'TLS certificate could not be inspected',
        });
      }

      ctx.reportProgress({ current: 2, total: 5, labelCode: 'stage.site_probe.external_links' });
      let externalLinks = {
        ...emptyExternalLinksReport,
        budget: probeBudgets.externalLinks.maxRequests,
      };
      try {
        externalLinks = await verifyExternalLinks(
          input.crawl.externalLinks,
          deps.fetchOptions ?? {},
        );
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'External links could not be verified',
        });
      }

      ctx.reportProgress({ current: 3, total: 5, labelCode: 'stage.site_probe.trailing_slash' });
      let trailingSlash = emptyTrailingSlashReport;
      // Pages the crawl already read as healthy self-canonical documents: a duplicate of one of
      // them is unambiguous, while a variant of a redirecting or canonicalized page is not.
      const slashTargets = input.crawl.pages
        .filter(
          (page) =>
            page.error_code === null &&
            page.http_status >= 200 &&
            page.http_status < 300 &&
            page.raw !== null &&
            page.canonical.state === 'self' &&
            page.normalized_url !== input.discovery.normalizedUrl,
        )
        .sort(
          (a, b) =>
            (a.depth ?? Number.MAX_SAFE_INTEGER) - (b.depth ?? Number.MAX_SAFE_INTEGER) ||
            (a.normalized_url < b.normalized_url ? -1 : 1),
        )
        .map((page) => page.normalized_url);
      try {
        trailingSlash = await probeTrailingSlash(slashTargets, deps.fetchOptions ?? {});
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'Trailing slash variants could not be checked',
        });
      }

      ctx.reportProgress({ current: 4, total: 5, labelCode: 'stage.site_probe.scripts' });
      let scripts: ScriptBundleEvidence = {
        state: 'not_checked',
        scriptsReferenced: 0,
        records: [],
      };
      try {
        scripts = await probeScriptBundles(
          {
            seedUrl: input.discovery.normalizedUrl,
            extractions: input.crawl.extractions,
            pageUrls: input.crawl.pages
              .filter((page) => page.error_code === null && page.raw !== null)
              .map((page) => page.normalized_url),
          },
          deps.fetchScript ?? defaultScriptFetcher(deps.fetchOptions ?? {}),
        );
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'Site scripts could not be read',
        });
      }

      let domain: DomainReport = emptyDomainReport;
      try {
        domain = await probeDomainAge(
          input.discovery.host,
          deps.fetchRdap ?? defaultRdapFetcher(deps.fetchOptions ?? {}),
        );
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'Domain registration date could not be read',
        });
      }

      let llmsTxt: LlmsTxtReport = emptyLlmsTxtReport;
      try {
        llmsTxt = await probeLlmsTxt(
          input.discovery.normalizedUrl,
          deps.fetchLlmsTxt ?? defaultLlmsTxtFetcher(deps.fetchOptions ?? {}),
        );
      } catch (error) {
        warnings.push({
          code: AppError.from(error).code,
          stage: 'SITE_PROBE',
          message: 'llms.txt could not be checked',
        });
      }

      const probeEvidenceId = ulid();
      evidence.push({
        id: probeEvidenceId,
        type: 'http_observation',
        source: 'raw',
        url: input.discovery.normalizedUrl,
        observed_at: nowIso(),
        value: {
          budgets: probeBudgets,
          host,
          tls,
          external_links: { checked: externalLinks.checked, budget: externalLinks.budget },
          trailing_slash: trailingSlash,
          domain,
          llms_txt: llmsTxt,
          scripts: {
            state: scripts.state,
            referenced: scripts.scriptsReferenced,
            files: scripts.records.map((record) => ({
              url: record.url,
              status: record.status,
              bytes: record.bytes,
              error_code: record.errorCode,
            })),
          },
        },
      });

      ctx.reportProgress({ current: 5, total: 5, labelCode: 'stage.site_probe.done' });
      return {
        status: 'completed',
        data: {
          host,
          tls,
          externalLinks,
          domain,
          trailingSlash,
          llmsTxt,
          scripts,
          evidence,
        },
        warnings,
      };
    },
  };
}
