import type { AuditProfile, SearchBudget, SearchSettings } from '@scanner/config';
import type { Evidence, SiteTopic } from '@scanner/report-schema';
import type { Logger, ProviderCachePort, SearchProviderSession } from '@scanner/shared';
import type { SiteVocabulary } from '@scanner/analyzers';

/**
 * What the search stages share. Everything external arrives through `session`, so the stages
 * themselves stay a pipeline over data rather than a client of Yandex (CP3 § 2).
 */
export type SearchContext = {
  settings: SearchSettings;
  budget: SearchBudget;
  profile: AuditProfile;
  session: SearchProviderSession;
  logger: Logger;
  host: string;
  /** Every host spelling that counts as "the audited site" when reading a result page. */
  ownDomains: Set<string>;
  seedUrl: string;
  now: () => string;
  /** Model verdicts on single queries, so an identical input gets an identical answer. */
  verdictCache?: ProviderCachePort;
};

export type SearchWarning = { code: string; message: string; details?: Record<string, unknown> };

export type TopicsOutput = {
  topics: SiteTopic[];
  seeds: {
    query: string;
    normalized: string;
    source: string;
    topicId: string | null;
    confidence: number;
  }[];
  vocabulary: SiteVocabulary;
  evidence: Evidence[];
};

/**
 * Normalized host set for "is this result us?". A trailing port is stripped alongside the
 * `www.` prefix: a host that reads differently from the same site would make the audit report
 * that the site does not rank for its own page.
 */
export const normalizeDomain = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/:\d+$/, '');

export function ownDomainsOf(host: string, extra: string[] = []): Set<string> {
  const domains = new Set<string>();
  const add = (value: string): void => {
    const clean = normalizeDomain(value);
    if (clean !== '') domains.add(clean);
  };
  add(host);
  for (const value of extra) {
    try {
      add(new URL(value).hostname);
    } catch {
      add(value);
    }
  }
  return domains;
}
