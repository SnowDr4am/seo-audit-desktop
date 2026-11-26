import { probeBudgets } from '@scanner/config';
import { AppError } from '@scanner/shared';
import type { HostCanonicalizationReport, HostVariantRecord } from '@scanner/report-schema';
import { fetchRawPage, type FetchPageOptions } from './fetchPage.js';

const stripWww = (host: string): string => host.replace(/^www\./i, '');

/**
 * The four addresses a site is normally reachable at. Nothing is guessed beyond `www.` and
 * the scheme: this is a canonicalization check, not a host scan (CP2 § 11), and every request
 * still goes through `safeFetch`, so the SSRF pipeline applies unchanged.
 */
export function hostVariantsOf(seedUrl: string): string[] {
  const url = new URL(seedUrl);
  const bare = stripWww(url.hostname);
  const hosts = [bare, `www.${bare}`];
  return [...new Set(hosts.flatMap((host) => [`https://${host}/`, `http://${host}/`]))];
}

export async function probeHostVariants(
  seedUrl: string,
  options: FetchPageOptions = {},
): Promise<HostCanonicalizationReport> {
  const budget = probeBudgets.hostVariants;
  const deadline = Date.now() + budget.wallClockMs;
  const targets = hostVariantsOf(seedUrl).slice(0, budget.maxRequests);

  const variants: HostVariantRecord[] = [];
  for (const target of targets) {
    if (Date.now() >= deadline) {
      variants.push({
        url: target,
        status: null,
        final_url: null,
        redirects: 0,
        state: 'unverified',
        error_code: 'PROBE_BUDGET_EXHAUSTED',
        redirect_chain: [],
      });
      continue;
    }
    try {
      const response = await fetchRawPage(target, {
        ...options,
        limits: { ...(options.limits ?? {}), requestTimeoutMs: budget.timeoutMs } as never,
        retry: null,
      });
      variants.push({
        url: target,
        status: response.status,
        final_url: response.finalUrl,
        redirects: response.redirectChain.length,
        state:
          response.redirectChain.length > 0
            ? 'redirect'
            : response.status >= 200 && response.status < 400
              ? 'ok'
              : 'error',
        error_code: null,
        // `safeFetch` already carries the status of every hop; dropping it left the report
        // unable to distinguish a 301 from a 200 on the HTTP address itself.
        redirect_chain: response.redirectChain.map((hop) => ({
          url: hop.url,
          status: hop.status,
        })),
      });
    } catch (error) {
      const appError = AppError.from(error);
      variants.push({
        url: target,
        status: null,
        final_url: null,
        redirects: 0,
        state: 'unverified',
        error_code: appError.code,
        redirect_chain: [],
      });
    }
  }

  const reachable = variants.filter((variant) => variant.final_url !== null);
  const finalHosts = new Set(
    reachable.map((variant) => {
      try {
        return new URL(variant.final_url!).host;
      } catch {
        return '';
      }
    }),
  );
  finalHosts.delete('');

  const httpsVariants = variants.filter((variant) => variant.url.startsWith('https://'));
  const httpVariants = variants.filter((variant) => variant.url.startsWith('http://'));
  const httpChecked = httpVariants.filter((variant) => variant.final_url !== null);

  /**
   * Three answers, because the probe can reach three different conclusions and only one of
   * them is about the site. An HTTPS address that answered — with any status — is an HTTPS
   * endpoint that exists. An address that refused the connection is one that does not. An
   * address that timed out, or whose name would not resolve, tells us about our request, not
   * about the site, and must not come back as `false`: a single slow response used to be
   * reported as a critical "HTTPS unavailable" over a site the crawl had read over HTTPS.
   */
  const answered = httpsVariants.filter((variant) => variant.status !== null);
  const refused = httpsVariants.filter((variant) => variant.error_code === 'NETWORK_ERROR');
  const httpsAvailable =
    answered.length > 0 ? true : refused.length === httpsVariants.length ? false : null;

  // "Two live variants" means two *different* hosts that answered 200 without redirecting to
  // one another — the ambiguity that splits a site's signals in two.
  const liveHosts = new Set(
    variants
      .filter((variant) => variant.state === 'ok' && variant.url.startsWith('https://'))
      .map((variant) => {
        try {
          return new URL(variant.final_url ?? variant.url).host;
        } catch {
          return '';
        }
      })
      .filter((host) => host !== ''),
  );

  return {
    checked: true,
    canonical_host: finalHosts.size === 1 ? [...finalHosts][0]! : null,
    canonical_scheme:
      reachable.length === 0
        ? null
        : reachable.every((variant) => variant.final_url!.startsWith('https://'))
          ? 'https'
          : reachable.every((variant) => variant.final_url!.startsWith('http://'))
            ? 'http'
            : null,
    https_available: httpsAvailable,
    http_redirects_to_https:
      httpChecked.length === 0
        ? null
        : httpChecked.every((variant) => (variant.final_url ?? '').startsWith('https://')),
    multiple_live_variants: liveHosts.size > 1,
    variants,
  };
}
