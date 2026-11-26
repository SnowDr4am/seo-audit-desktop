import {
  competitiveCeiling,
  qualificationThresholds,
  type CompetitiveCeiling,
  type CompetitorBusinessEvidence,
  type CompetitorKind,
  type SerpResultKind,
} from '@scanner/config';
import type { CompetitorPageProfile, CompetitorSignal } from '@scanner/report-schema';
import { containmentFolded, contentTokens, normalizeQuery } from '../search/normalize.js';

/**
 * Whether the *domain* is about the same thing the audited site is about, as opposed to
 * whether one of its pages answered the same question. A result page can answer a question
 * about hiring without the business behind it being in hiring: an app directory hosting a
 * job-search app, a magazine publishing an article about shift schedules. Both rank, neither
 * is a peer, and only the domain's own front door can tell them apart.
 */
export type DomainSubjectState =
  /** The domain's own pages describe the audited site's subject. */
  | 'confirmed'
  /** They touch it, and not enough of it to call the business a peer. */
  | 'weak'
  /** They are about something else. */
  | 'mismatch'
  /** Nothing readable to measure against — never an argument either way. */
  | 'unread';

export type DomainSubjectEvidence = {
  state: DomainSubjectState;
  /** Overlap measured on the domain's front page; `null` when it was never read. */
  root: number | null;
  /** Other pages of the domain whose own words reach the same threshold. */
  pages: number;
};

/** Title, H1 and URL slug — what a page says it is, without its body copy. */
export const profileSubjectText = (profile: CompetitorPageProfile): string => {
  let slug = '';
  try {
    slug = new URL(profile.url).pathname.replace(/[/_.-]+/g, ' ');
  } catch {
    slug = '';
  }
  return `${profile.title ?? ''} ${profile.h1 ?? ''} ${slug}`.toLowerCase();
};

/**
 * Normalized the same way the site's own vocabulary was, so a capitalised title and a `ё`
 * are the same words a topic term is. Skipping it made a front page look off-subject
 * whenever it wrote its market in title case.
 */
const overlapOf = (coreTokens: readonly string[], text: string): number =>
  containmentFolded(coreTokens, contentTokens(normalizeQuery(text)));

export type DomainSubjectInput = {
  /** The audited site's own topic vocabulary. Empty means the question cannot be asked. */
  coreTokens: readonly string[];
  /** The domain's front page, `null` when it could not be read. */
  rootText: string | null;
  /** Every other page of the domain already read, in whatever order they were fetched. */
  pageTexts: readonly string[];
};

/**
 * The front page answers first, because it is the one page a business writes about itself.
 * When it could not be read the question falls back to the domain's other pages, and needs
 * several of them: one page that matches is the very thing this check exists to reject.
 */
export function domainSubjectCompatibility(input: DomainSubjectInput): DomainSubjectEvidence {
  const core = [...new Set(input.coreTokens)];
  const pages = input.pageTexts.filter(
    (text) => overlapOf(core, text) >= qualificationThresholds.directDomainSubjectOverlap,
  ).length;

  if (core.length === 0) return { state: 'unread', root: null, pages };

  if (input.rootText === null) {
    return {
      state: pages >= qualificationThresholds.minDomainSubjectPages ? 'confirmed' : 'unread',
      root: null,
      pages,
    };
  }

  const root = Number(overlapOf(core, input.rootText).toFixed(3));
  const state: DomainSubjectState =
    root >= qualificationThresholds.directDomainSubjectOverlap
      ? 'confirmed'
      : root >= qualificationThresholds.weakDomainSubjectOverlap
        ? 'weak'
        : 'mismatch';
  return { state, root, pages };
}

/**
 * Where the domain's *form* came from. A form read off a single probed page may never claim
 * the domain sells the same thing — one product subpage of an unrelated site looks exactly
 * like a product business from one page away (CP4 calibration § 1).
 */
export type ResultFormSupport =
  /** The domain's own results in the checked SERPs were predominantly this form. */
  | 'serp_dominant'
  /** The results showed several forms and the front page settled which the domain is. */
  | 'root_resolved'
  /** Only the one page this audit probed. */
  | 'single_page';

export type DomainVerdictInput = {
  targetArchetype: SerpResultKind | null;
  /** The ceiling the SERP evidence alone allowed, before any page was read. */
  serpCeiling: CompetitiveCeiling;
  rootKind: SerpResultKind | null;
  rootReadable: boolean;
  subject: DomainSubjectEvidence;
  /** Group A: how the domain showed up across the checked result pages. */
  presence: { appearances: number; clusters: number; bestRank: number | null };
  /** Group B: the domain's result text matched the audited site's own subject. */
  serpSubjectOverlap: boolean;
  /** Group D. */
  formSupport: ResultFormSupport;
  /** True once the ranking page was read and confirmed to be a product-form page. */
  rankingPageConfirmed: boolean;
};

export type DomainVerdict = {
  kind: CompetitorKind;
  businessEvidence: CompetitorBusinessEvidence;
  /** What the front page permitted; `null` when it was never read. */
  rootCeiling: CompetitiveCeiling | null;
  finalCeiling: CompetitiveCeiling;
  /** True when the business behind the ranking page was shown to be a comparable one. */
  peer: boolean;
  blockers: string[];
  /** Weightless provenance: what each evidence group said (CP4 § 10). */
  signals: CompetitorSignal[];
};

/**
 * Group A. "Repeatedly, across several questions, somewhere a searcher would see it." A
 * domain that only ever appears far down one result page is evidence that it exists, not
 * that it is the peer of the business being audited.
 */
const presenceEarnsDirect = (presence: DomainVerdictInput['presence']): boolean =>
  presence.appearances >= qualificationThresholds.directMinAppearances &&
  presence.clusters >= qualificationThresholds.directMinClusters &&
  presence.bestRank !== null &&
  presence.bestRank <= qualificationThresholds.prominentRank;

const nonPeerKind = (input: DomainVerdictInput): CompetitorKind =>
  input.rankingPageConfirmed
    ? 'competing_tool_or_section'
    : input.serpCeiling === 'content'
      ? 'content_competitor'
      : 'non_product_serp_presence';

/**
 * `competitor_qualification@4`. The one place that turns everything read about a domain into
 * the verdict the report prints.
 *
 * @3 let the compatibility ceiling do the work: same coarse family on both sides and a
 * subject overlap measured on result text was enough for `direct_product_competitor`. That
 * is how an app directory hosting a job-search app and a magazine publishing an article
 * about working hours both came out as direct competitors of a job board — the ceiling says
 * which verdicts a pair of forms is *allowed* to reach, and @3 read it as a verdict.
 *
 * @4 keeps the ceiling as a ceiling and requires the verdict to be earned by evidence from
 * groups that can fail independently: how the domain showed up in the result pages, whether
 * its result text is about this site's subject, whether the *domain* is about it, and where
 * its form came from. Any one of them short of `direct` leaves an adjacent competitor, a
 * competing section, or SERP presence — each of which the report already knows how to say.
 */
export function resolveDomainVerdict(input: DomainVerdictInput): DomainVerdict {
  const signals: CompetitorSignal[] = [];
  const blockers: string[] = [];

  const rootCeiling =
    !input.rootReadable || input.rootKind === null
      ? null
      : competitiveCeiling(input.targetArchetype, input.rootKind);

  signals.push({
    code: 'business_root_form',
    weight: 0,
    detail: rootCeiling === null ? 'unread' : `${input.rootKind} → ${rootCeiling}`,
  });
  signals.push({
    code: 'domain_subject_compatibility',
    weight: 0,
    detail: `${input.subject.root === null ? 'unread' : input.subject.root.toFixed(2)} → ${input.subject.state}`,
  });
  signals.push({ code: 'result_form_support', weight: 0, detail: input.formSupport });

  const settle = (kind: CompetitorKind, finalCeiling: CompetitiveCeiling): DomainVerdict => {
    signals.push({
      code: 'qualification_ceiling',
      weight: 0,
      detail: `serp:${input.serpCeiling}, root:${rootCeiling ?? 'unread'} → ${finalCeiling}`,
    });
    return {
      kind,
      businessEvidence:
        kind === 'direct_product_competitor' || kind === 'adjacent_product_competitor'
          ? 'confirmed'
          : input.rootReadable
            ? 'section_only'
            : 'unread',
      rootCeiling,
      finalCeiling,
      peer: kind === 'direct_product_competitor' || kind === 'adjacent_product_competitor',
      blockers: [...new Set(blockers)].sort(),
      signals,
    };
  };

  // Group C, first half: is the business behind the page even the same *kind* of business?
  if (rootCeiling !== 'direct' && rootCeiling !== 'adjacent') {
    blockers.push(input.rootReadable ? 'business_root_is_not_product' : 'business_root_not_read');
    return settle(nonPeerKind(input), rootCeiling ?? 'presence');
  }

  // Group C, second half: and is it about the same thing? A form match without a subject
  // match is a directory, a magazine or a shop that sells something else entirely.
  if (input.subject.state === 'mismatch') {
    blockers.push('domain_subject_mismatch');
    return settle(nonPeerKind(input), input.serpCeiling === 'content' ? 'content' : 'presence');
  }

  const reasons: string[] = [];
  if (rootCeiling !== 'direct') reasons.push('business_root_adjacent_only');
  if (input.subject.state !== 'confirmed') {
    reasons.push(input.subject.state === 'weak' ? 'domain_subject_weak' : 'domain_subject_unread');
  }
  if (!input.serpSubjectOverlap) reasons.push('serp_subject_below_direct');
  if (!presenceEarnsDirect(input.presence)) reasons.push('direct_presence_insufficient');
  if (input.formSupport === 'single_page') reasons.push('form_from_single_page');

  if (reasons.length > 0) {
    blockers.push(...reasons);
    return settle('adjacent_product_competitor', 'adjacent');
  }
  return settle('direct_product_competitor', 'direct');
}
