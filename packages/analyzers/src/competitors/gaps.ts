import {
  COMMERCIAL_FACTORS,
  CONTENT_TOPICS,
  contentPolicy,
  gapThresholds,
  TRUST_FACTORS,
  type CommercialFactor,
  type ContentTopic,
  type GapDimension,
  type GapSeverity,
} from '@scanner/config';
import {
  evidenceFamiliesOf,
  familyOfDomain,
  isApplicationScreen,
  type CompetitiveGap,
  type CompetitorCandidate,
  type CompetitorPageProfile,
  type FactorStateValue,
  type PageType,
} from '@scanner/report-schema';
import { isReadableProfile } from './profile.js';

/**
 * v2 changes what the denominator means, which is exactly the kind of change that has to be
 * versioned rather than slipped in. A gap is now measured only over competitors whose page
 * the audit actually read and confirmed, and a domain that refused the request or answered
 * with an empty shell is no longer counted as one that "does not have" the factor. Commercial
 * and trust factors are further restricted to business competitors, because reading a price
 * off a dictionary that happens to host an image tool says nothing about this market
 * (CP4 calibration § 1, § 2, § 5).
 *
 * v3 narrows the denominator once more, to pages of the same *kind* (R5). "8 of 10 pages we
 * read state a price" mixes a card, a category and a pricing page into one number; comparing
 * a card against cards is the claim the report actually wants to make. The narrowing only
 * applies where it is supported: when the audited page's own type is unknown, or when too few
 * competitor pages of that type were read, the comparison stays across types and the gap says
 * so (`page_type: null`) rather than quoting a denominator of two.
 */
export const CONTENT_GAP_VERSION = 'content_gap@3';
export const COMMERCIAL_GAP_VERSION = 'commercial_gap@2';
export const TRUST_GAP_VERSION = 'trust_gap@2';

/**
 * Trust is a *view* over the same observations, not a second measurement: the eight factors
 * below are reported on the trust axis and the remaining three on the commercial one, so no
 * page fact is ever counted twice (CP4 § 9).
 */
const TRUST_SET = new Set<CommercialFactor>(TRUST_FACTORS);
const COMMERCIAL_ONLY = COMMERCIAL_FACTORS.filter((factor) => !TRUST_SET.has(factor));

/** Kinds whose *business* may be compared, as opposed to only their ranking page. */
const BUSINESS_KINDS = new Set<CompetitorCandidate['kind']>([
  'direct_product_competitor',
  'adjacent_product_competitor',
]);

export type GapCluster = {
  clusterId: string;
  label: string;
  targetUrl: string | null;
  queries: string[];
  /** True when CP3 could not name a page of the site for this cluster at all. */
  landingMissing: boolean;
};

export type GapInput = {
  clusters: GapCluster[];
  /** Profiles of the audited site's own pages. */
  targetProfiles: CompetitorPageProfile[];
  competitorProfiles: CompetitorPageProfile[];
  /** Qualified and actually crawled competitors. */
  competitors: CompetitorCandidate[];
};

type Tally = {
  present: number;
  compared: number;
  evidenceUrls: string[];
  domains: string[];
};

const severityOf = (prevalence: number, compared: number): GapSeverity => {
  const base: GapSeverity =
    prevalence >= gapThresholds.highPrevalence
      ? 'high'
      : prevalence >= gapThresholds.mediumPrevalence
        ? 'medium'
        : 'low';
  // Three pages is the smallest sample this report calls a pattern; below it the same
  // prevalence says less, and the severity says so instead of pretending otherwise.
  if (compared >= 3) return base;
  return base === 'high' ? 'medium' : base === 'medium' ? 'low' : 'info';
};

const confidenceOf = (prevalence: number, compared: number): number =>
  Number((prevalence * (compared / (compared + 1))).toFixed(3));

/**
 * Present on any page of the domain, absent only when a page we genuinely read stayed
 * silent. A page that answered 401 or came back as an empty JavaScript shell is skipped
 * entirely: its silence is ours, not the site's (CP4 calibration § 5).
 */
const domainState = (
  profiles: CompetitorPageProfile[],
  read: (profile: CompetitorPageProfile) => FactorStateValue | undefined,
): { state: FactorStateValue; url: string | null } => {
  let readable = false;
  for (const profile of profiles) {
    if (!isReadableProfile(profile)) continue;
    const state = read(profile);
    if (state === 'present') return { state: 'present', url: profile.url };
    if (state === 'absent') readable = true;
  }
  return { state: readable ? 'absent' : 'unknown', url: null };
};

const emptyTally = (): Tally => ({ present: 0, compared: 0, evidenceUrls: [], domains: [] });

const gapFrom = (input: {
  cluster: GapCluster;
  dimension: GapDimension;
  factor: string;
  version: string;
  targetState: FactorStateValue;
  tally: Tally;
  scope: 'ranking_page' | 'domain';
  pageType?: PageType | null;
}): CompetitiveGap | null => {
  const { tally } = input;
  if (tally.compared < gapThresholds.minCompetitorsCompared) return null;
  if (tally.present < gapThresholds.minCompetitorsPresent) return null;
  const prevalence = tally.present / tally.compared;
  if (prevalence < gapThresholds.minPrevalence) return null;
  // A factor the audit could not read on the site's own page is not a gap. Reporting it
  // would be a penalty for our own blind spot (CP4 § 8).
  if (input.targetState !== 'absent') return null;

  return {
    id: `${input.cluster.clusterId}:${input.dimension}:${input.factor}`,
    code: `COMPETITIVE_GAP_${input.dimension.toUpperCase()}_${input.factor.toUpperCase()}`,
    version: input.version,
    cluster_id: input.cluster.clusterId,
    cluster_label: input.cluster.label,
    cluster_ids: [input.cluster.clusterId],
    cluster_labels: [input.cluster.label],
    target_url: input.cluster.targetUrl,
    page_type: input.pageType ?? null,
    dimension: input.dimension,
    factor: input.factor,
    target_state: input.targetState,
    competitor_present: tally.present,
    competitor_count: tally.compared,
    competitor_prevalence: Number(prevalence.toFixed(3)),
    evidence_urls: tally.evidenceUrls.slice(0, 8),
    competitor_domains: [...new Set(tally.domains)].sort(),
    confidence: confidenceOf(prevalence, tally.compared),
    severity: severityOf(prevalence, tally.compared),
    explanation_code: `gap.explanation.${input.dimension}`,
    recommendation_code: `gap.recommendation.${input.factor}`,
    provenance: {
      model_version: input.version,
      queries: input.cluster.queries.slice(0, 5),
      scope: input.scope,
      merged_observations: 1,
      page_type_scope: (input.pageType ?? null) === null ? 'mixed' : 'page_type',
    },
  };
};

const SEVERITY_ORDER: Record<GapSeverity, number> = { high: 0, medium: 1, low: 2, info: 3 };

/**
 * One observation, stated once. The same missing contacts page was previously reported for
 * every cluster it was measured on, which turns one fact about the site into eleven and
 * teaches anything reading the structured result that the site has eleven problems. Gaps are
 * merged when they say the same thing about the same page — same axis, same factor, same
 * target state, same target URL — and the clusters they were measured on are kept as
 * provenance rather than dropped. Two content gaps on two different landings stay two gaps:
 * their context genuinely differs (CP4 calibration § 6).
 */
export function dedupeCompetitiveGaps(gaps: CompetitiveGap[]): CompetitiveGap[] {
  const merged = new Map<string, CompetitiveGap>();

  for (const gap of gaps) {
    // A domain-level factor is a fact about the site, not about the landing that happened to
    // be mapped to the cluster it was measured on, so the landing is not part of its identity.
    const scopedTarget = gap.provenance.scope === 'domain' ? '' : (gap.target_url ?? '');
    // The page type is part of the identity: "8 of 10 cards" and "5 of 12 pages of any kind"
    // are two different measurements of the same factor, and merging them would print one
    // denominator over the other's sample.
    const key = `${gap.dimension}|${gap.factor}|${gap.target_state}|${scopedTarget}|${gap.page_type ?? ''}`;
    const current = merged.get(key);
    if (current === undefined) {
      merged.set(key, { ...gap });
      continue;
    }

    // The widest sample is the strongest true statement, so the counts come from it whole —
    // never a sum across overlapping competitor sets, which would invent competitors.
    const widest = gap.competitor_count > current.competitor_count ? gap : current;
    merged.set(key, {
      ...widest,
      id: current.id,
      cluster_id: current.cluster_id,
      cluster_label: current.cluster_label,
      // A site-wide fact names no single landing; a page-level one keeps the page it is about.
      target_url: gap.provenance.scope === 'domain' ? null : widest.target_url,
      cluster_ids: [...new Set([...current.cluster_ids, ...gap.cluster_ids])],
      cluster_labels: [...new Set([...current.cluster_labels, ...gap.cluster_labels])],
      evidence_urls: [...new Set([...current.evidence_urls, ...gap.evidence_urls])].slice(0, 8),
      competitor_domains: [
        ...new Set([...current.competitor_domains, ...gap.competitor_domains]),
      ].sort(),
      severity:
        SEVERITY_ORDER[gap.severity] < SEVERITY_ORDER[current.severity]
          ? gap.severity
          : current.severity,
      confidence: Math.max(current.confidence, gap.confidence),
      provenance: {
        ...widest.provenance,
        queries: [...new Set([...current.provenance.queries, ...gap.provenance.queries])].slice(
          0,
          8,
        ),
        merged_observations:
          current.provenance.merged_observations + gap.provenance.merged_observations,
      },
    });
  }

  return [...merged.values()];
}

/**
 * The measured target-vs-Top comparison. Every gap it returns carries its own denominator,
 * the URLs the count was read from and the scope it was measured at, because the only claim
 * CP4 is allowed to make is "N of the M pages we read state this and yours does not"
 * (CP4 § 7, § 8, § 10).
 */
export function buildCompetitiveGaps(input: GapInput): CompetitiveGap[] {
  const gaps: CompetitiveGap[] = [];

  const competitorsByDomain = new Map(
    input.competitors.map((competitor) => [competitor.domain, competitor] as const),
  );
  const profilesByDomain = new Map<string, CompetitorPageProfile[]>();
  for (const profile of input.competitorProfiles) {
    profilesByDomain.set(profile.domain, [
      ...(profilesByDomain.get(profile.domain) ?? []),
      profile,
    ]);
  }
  const families = evidenceFamiliesOf(input.competitorProfiles);

  for (const cluster of input.clusters) {
    /**
     * Everything whose ranking page we read and confirmed. A competing section of an
     * unrelated site belongs here: it really is one of the pages answering this intent
     * (CP4 calibration § 1).
     */
    const pageDomains = [...competitorsByDomain.values()]
      .filter((competitor) => competitor.comparable)
      .filter((competitor) => competitor.cluster_ids.includes(cluster.clusterId))
      .map((competitor) => competitor.domain);

    /** Only businesses may be compared on price, reviews or legal details. */
    const businessDomains = [...competitorsByDomain.values()]
      .filter((competitor) => competitor.comparable)
      .filter((competitor) => BUSINESS_KINDS.has(competitor.kind))
      .filter((competitor) => competitor.cluster_ids.includes(cluster.clusterId))
      .map((competitor) => competitor.domain);

    if (pageDomains.length === 0 && businessDomains.length === 0) continue;
    const domains = pageDomains;

    const targetLanding =
      cluster.targetUrl === null
        ? null
        : (input.targetProfiles.find((profile) => profile.url === cluster.targetUrl) ?? null);

    // Content is a property of the page that ranks, so it is compared page to page.
    const rankingPages = new Map<string, CompetitorPageProfile>();
    for (const domain of domains) {
      const pages = profilesByDomain.get(domain) ?? [];
      const forCluster = pages.find(
        (page) => page.role === 'ranking' && page.cluster_id === cluster.clusterId,
      );
      const anyRanking = pages.find((page) => page.role === 'ranking');
      const chosen = forCluster ?? anyRanking;
      // A ranking page that could not be read is not a page without a FAQ block.
      if (chosen !== undefined && isReadableProfile(chosen)) rankingPages.set(domain, chosen);
    }

    /**
     * The documents a content comparison may rest on: no application screens — a generator's
     * form says nothing about what a page should explain — and one page per evidence family, so
     * two products on one UI kit are one opinion rather than two.
     */
    const documentPages = new Map<string, CompetitorPageProfile>();
    for (const [domain, page] of rankingPages) {
      if (isApplicationScreen(page)) continue;
      const family = familyOfDomain(families, domain);
      if (!documentPages.has(family)) documentPages.set(family, page);
    }

    /**
     * Cards against cards (R5). The narrowing is only applied where it survives its own
     * threshold: below `minCompetitorsCompared` pages of the audited page's type the
     * same-type denominator would be the two-page arithmetic `gapThresholds` exists to
     * forbid, so the comparison falls back to every ranking page read and the gap records
     * that it was drawn across types.
     */
    const targetPageType =
      targetLanding !== null && isReadableProfile(targetLanding)
        ? targetLanding.page_type
        : 'unknown';
    const sameType = new Map(
      [...documentPages].filter(([, page]) => page.page_type === targetPageType),
    );
    const comparablePages =
      targetPageType !== 'unknown' && sameType.size >= gapThresholds.minCompetitorsCompared
        ? sameType
        : documentPages;
    const comparedPageType = comparablePages === sameType ? targetPageType : null;
    // A block is commissioned only on a document it belongs on: a blog listing compared with
    // tool pages is not missing their FAQ, it is a different kind of page. A page whose type the
    // classifier could not tell is not known to be the wrong one.
    const contentActionable =
      targetPageType === 'unknown' ||
      (contentPolicy.contentGapTargetTypes as readonly string[]).includes(targetPageType);

    if (targetLanding !== null) {
      for (const topic of contentActionable ? CONTENT_TOPICS : []) {
        const tally = emptyTally();
        for (const [domain, page] of comparablePages) {
          const state = page.content[topic as ContentTopic]?.state;
          if (state === undefined || state === 'unknown') continue;
          tally.compared += 1;
          if (state === 'present') {
            tally.present += 1;
            tally.evidenceUrls.push(page.url);
            tally.domains.push(domain);
          }
        }
        const gap = gapFrom({
          cluster,
          dimension: 'content',
          factor: topic,
          version: CONTENT_GAP_VERSION,
          targetState: targetLanding.content[topic as ContentTopic]?.state ?? 'unknown',
          tally,
          scope: 'ranking_page',
          pageType: comparedPageType,
        });
        if (gap !== null) gaps.push(gap);
      }

      // Structure is also a property of the ranking page: a breadcrumb trail on a pricing
      // page says nothing about the page that actually answers the query.
      const structureChecks: {
        factor: string;
        read: (profile: CompetitorPageProfile) => boolean;
      }[] = [
        { factor: 'structured_data', read: (profile) => profile.schema_types.length > 0 },
        { factor: 'breadcrumbs', read: (profile) => profile.breadcrumbs },
      ];
      for (const check of structureChecks) {
        const tally = emptyTally();
        for (const [domain, page] of comparablePages) {
          tally.compared += 1;
          if (check.read(page)) {
            tally.present += 1;
            tally.evidenceUrls.push(page.url);
            tally.domains.push(domain);
          }
        }
        const gap = gapFrom({
          cluster,
          dimension: 'structure',
          factor: check.factor,
          version: CONTENT_GAP_VERSION,
          targetState:
            targetLanding.error_code !== null
              ? 'unknown'
              : check.read(targetLanding)
                ? 'present'
                : 'absent',
          tally,
          scope: 'ranking_page',
          pageType: comparedPageType,
        });
        if (gap !== null) gaps.push(gap);
      }
    }

    // Commercial and trust are properties of the business, so they are compared domain to
    // domain: a price on /pricing is a public price whichever page ranked.
    const targetProfilesForCluster = input.targetProfiles;
    const commercialAxes: {
      dimension: GapDimension;
      factors: readonly CommercialFactor[];
      version: string;
    }[] = [
      { dimension: 'commercial', factors: COMMERCIAL_ONLY, version: COMMERCIAL_GAP_VERSION },
      { dimension: 'trust', factors: TRUST_FACTORS, version: TRUST_GAP_VERSION },
    ];

    // A business speaks once however many domains its template sits on.
    const businessFamilies = new Map<string, CompetitorPageProfile[]>();
    for (const domain of businessDomains) {
      const family = familyOfDomain(families, domain);
      businessFamilies.set(family, [
        ...(businessFamilies.get(family) ?? []),
        ...(profilesByDomain.get(domain) ?? []),
      ]);
    }

    for (const axis of commercialAxes) {
      for (const factor of axis.factors) {
        const tally = emptyTally();
        for (const [domain, profiles] of businessFamilies) {
          const observed = domainState(profiles, (profile) => profile.commercial[factor]?.state);
          if (observed.state === 'unknown') continue;
          tally.compared += 1;
          if (observed.state === 'present') {
            tally.present += 1;
            if (observed.url !== null) tally.evidenceUrls.push(observed.url);
            tally.domains.push(domain);
          }
        }
        const targetObserved = domainState(
          targetProfilesForCluster,
          (profile) => profile.commercial[factor]?.state,
        );
        const gap = gapFrom({
          cluster,
          dimension: axis.dimension,
          factor,
          version: axis.version,
          targetState: targetObserved.state,
          tally,
          scope: 'domain',
        });
        if (gap !== null) gaps.push(gap);
      }
    }

    // Intent: the site has no page for this question at all, while the Top answers it with
    // dedicated pages rather than with a homepage.
    {
      const tally = emptyTally();
      for (const [domain, page] of rankingPages) {
        tally.compared += 1;
        const dedicated = (() => {
          try {
            return new URL(page.url).pathname.replace(/\/+$/, '') !== '';
          } catch {
            return false;
          }
        })();
        if (dedicated) {
          tally.present += 1;
          tally.evidenceUrls.push(page.url);
          tally.domains.push(domain);
        }
      }
      const gap = gapFrom({
        cluster,
        dimension: 'intent',
        factor: 'dedicated_landing',
        version: CONTENT_GAP_VERSION,
        targetState: cluster.landingMissing ? 'absent' : 'present',
        tally,
        scope: 'ranking_page',
      });
      if (gap !== null) gaps.push(gap);
    }
  }

  return dedupeCompetitiveGaps(gaps).sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      b.competitor_prevalence - a.competitor_prevalence ||
      b.competitor_count - a.competitor_count ||
      (a.id < b.id ? -1 : 1),
  );
}
