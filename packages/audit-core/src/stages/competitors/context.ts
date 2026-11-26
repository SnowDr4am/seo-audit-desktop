import type { SiteVocabulary, TargetArchetype } from '@scanner/analyzers';
import type { AuditProfile, CompetitorBudget, SearchSettings } from '@scanner/config';
import type { FetchPageOptions } from '@scanner/crawler';
import type { Logger, SearchProviderSession } from '@scanner/shared';

/**
 * What the CP4 stages share. The provider session is optional on purpose: competitor
 * intelligence is built out of result pages CP3 already paid for, so a session that is gone
 * only costs CP4 the ability to buy an extra result page (CP4 § 1, § 11).
 */
export type CompetitorContext = {
  budget: CompetitorBudget;
  profile: AuditProfile;
  settings: SearchSettings;
  session: SearchProviderSession | null;
  logger: Logger;
  host: string;
  /** Every host spelling that counts as the audited site, so it never competes with itself. */
  ownDomains: Set<string>;
  /**
   * What the audited site itself turned out to be. Every compatibility question — may this
   * result kind be a peer, is this front page a comparable business — is asked against it,
   * and `kind: null` means the pre-archetype rules apply (`target_archetype@1`).
   */
  targetArchetype: TargetArchetype;
  /**
   * The audited site's own topic vocabulary. Competitor qualification asks two different
   * subject questions with it — does this *result* talk about our subject, and does the
   * *domain behind it* — and only the second separates a peer business from a directory
   * that happens to host one (`competitor_qualification@4`).
   */
  vocabulary: SiteVocabulary;
  fetchOptions: FetchPageOptions;
  now: () => string;
};

export const normalizeDomain = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/:\d+$/, '');
