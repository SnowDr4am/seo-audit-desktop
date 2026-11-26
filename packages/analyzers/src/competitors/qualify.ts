import {
  competitiveCeiling,
  qualificationThresholds,
  type CompetitiveCeiling,
  type CompetitorKind,
  type SerpResultKind,
} from '@scanner/config';
import type {
  CompetitorCandidate,
  CompetitorSignal,
  SerpResultClassification,
} from '@scanner/report-schema';
import { containmentFolded, contentTokens } from '../search/normalize.js';
import type { SiteVocabulary } from '../search/relevance.js';
import type { TargetArchetype } from './archetype.js';

/**
 * v2: the verdict this layer produces is now explicitly about *the SERP evidence*. Whether
 * the domain is a business competitor, a competing section of an unrelated site, or a domain
 * we never managed to read is decided once its pages have been fetched — this function marks
 * every candidate `not_attempted` and leaves those fields to the crawl stage
 * (CP4 calibration § 1, § 2).
 *
 * v3 makes the form judgement relative to the audited site. Two rules were absolute and are
 * not: "an aggregator is never a product competitor" and "a content domain is never a product
 * competitor" both assumed the audited site sells its own product. Audit a job board and its
 * closest peer — another job board that also publishes a magazine — was filed as content,
 * while a legal database whose one readable page carried a search form was filed as a direct
 * competitor. The ceiling below is a gate on the existing signals, never a substitute for
 * them: repeated presence, subject overlap and a readable page still decide.
 *
 * v4 takes `direct_product_competitor` out of this layer entirely. Result pages can show
 * that a domain keeps turning up on the audited site's own questions; they cannot show that
 * the business behind it sells the same thing, and @3 let a matching pair of coarse forms
 * stand in for that proof. The strongest verdict SERP evidence alone can reach is now
 * `adjacent_product_competitor`, and `direct` is decided once the domain's own pages have
 * been read (`resolveDomainVerdict`).
 */
export const COMPETITOR_QUALIFICATION_VERSION = 'competitor_qualification@4';

export type QualificationCluster = {
  clusterId: string;
  label: string;
  intent: string;
  /** Only clusters CP3 confirmed reach here; the field is kept so the reason is auditable. */
  recommendationEligible: boolean;
};

export type QualificationInput = {
  /** Classified results, own domains already removed. */
  classifications: SerpResultClassification[];
  /**
   * Result URL → the title and snippet the engine showed for it. Kept out of the persisted
   * classification (it is the provider's text, not our verdict) and needed here, because
   * "does this domain talk about the same thing" is a question about words, not about ranks.
   */
  serpText: Map<string, string>;
  clusters: QualificationCluster[];
  vocabulary: SiteVocabulary;
  /** What the audited site itself turned out to be. `kind: null` restores v2's behaviour. */
  targetArchetype: TargetArchetype;
  maxCandidates: number;
  maxQualified: number;
};

const COMMERCIAL_INTENTS = new Set(['commercial', 'transactional', 'tool_action']);

/** A URL slug is written by the site about itself, so its words count as the site's own. */
const slugTokens = (url: string): string => {
  try {
    return new URL(url).pathname.replace(/[/_.-]+/g, ' ');
  } catch {
    return '';
  }
};

type Working = {
  domain: string;
  results: SerpResultClassification[];
  queries: Set<string>;
  clusters: Set<string>;
  rankingUrls: Map<string, number>;
  bestRank: number;
  rankSum: number;
  visibility: number;
};

type DominantForm = {
  kind: SerpResultKind;
  /** Share of the domain's results the winning form accounts for, `unknown` included. */
  support: number;
  /**
   * False when the domain showed several forms and the winner is a summary of its pages
   * rather than a statement about the domain.
   */
  settled: boolean;
};

/**
 * The dominant kind for a domain, and how much of the domain it actually describes.
 * Classifications read off the page outweigh those read off a snippet, because a page that
 * turned out to be an article is an article whatever the engine's summary of it suggested
 * (CP4 § 3).
 *
 * The share is what @3 adds. A domain that ranks with a listing at #2 and with eleven
 * articles further down is not settled as "content": the argmax is true about its pages and
 * says nothing about its business, and treating it as settled is what stopped the audit from
 * ever reading the front page that would have answered the question.
 */
const dominantForm = (results: SerpResultClassification[]): DominantForm => {
  const scores = new Map<SerpResultKind, number>();
  const pages = new Map<SerpResultKind, number>();
  for (const result of results) {
    if (result.kind === 'unknown') continue;
    const weight = (result.source === 'serp' ? 1 : 2) * Math.max(0.2, result.confidence);
    scores.set(result.kind, (scores.get(result.kind) ?? 0) + weight);
    pages.set(result.kind, (pages.get(result.kind) ?? 0) + 1);
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const kind = ranked[0]?.[0] ?? 'unknown';
  if (kind === 'unknown') return { kind, support: 0, settled: true };

  const support = (pages.get(kind) ?? 0) / results.length;
  // Below a handful of results a share is noise, and two articles are still two articles.
  const settled =
    results.length < qualificationThresholds.minResultsForDominantShare ||
    support >= qualificationThresholds.dominantFormShare;
  return { kind, support: Number(support.toFixed(3)), settled };
};

/**
 * The competitor kind a ceiling permits on SERP evidence alone. `direct` is deliberately
 * unreachable here: it is a claim about the domain's business, and nothing in a result page
 * is evidence about a business (`competitor_qualification@4`).
 */
const kindForCeiling = (
  ceiling: CompetitiveCeiling,
): Exclude<CompetitorKind, 'competing_tool_or_section' | 'unknown'> => {
  switch (ceiling) {
    case 'direct':
    case 'adjacent':
      return 'adjacent_product_competitor';
    case 'content':
      return 'content_competitor';
    default:
      return 'non_product_serp_presence';
  }
};

/**
 * `competitor_qualification@1`. The layer CP4 exists for: a domain in a result page is a
 * fact, and a *competitor* is a conclusion that has to be earned by several independent
 * signals. Everything that fails to earn it stays in the audit as SERP evidence with the
 * reason it was not qualified (CP4 § 3).
 */
export function qualifyCompetitors(input: QualificationInput): CompetitorCandidate[] {
  const clusterById = new Map(input.clusters.map((cluster) => [cluster.clusterId, cluster]));
  const byDomain = new Map<string, Working>();

  for (const result of input.classifications) {
    const entry = byDomain.get(result.domain) ?? {
      domain: result.domain,
      results: [],
      queries: new Set<string>(),
      clusters: new Set<string>(),
      rankingUrls: new Map<string, number>(),
      bestRank: result.rank,
      rankSum: 0,
      visibility: 0,
    };
    entry.results.push(result);
    entry.queries.add(result.query);
    if (result.cluster_id !== null) entry.clusters.add(result.cluster_id);
    const known = entry.rankingUrls.get(result.url);
    if (known === undefined || result.rank < known) entry.rankingUrls.set(result.url, result.rank);
    entry.bestRank = Math.min(entry.bestRank, result.rank);
    entry.rankSum += result.rank;
    entry.visibility += 1 / result.rank;
    byDomain.set(result.domain, entry);
  }

  const coreTokens = [...input.vocabulary.coreTokens];

  const candidates = [...byDomain.values()]
    .sort(
      (a, b) =>
        b.visibility - a.visibility ||
        b.results.length - a.results.length ||
        (a.domain < b.domain ? -1 : 1),
    )
    .slice(0, input.maxCandidates)
    .map((entry): CompetitorCandidate => {
      const signals: CompetitorSignal[] = [];
      const blockers: string[] = [];
      const form = dominantForm(entry.results);
      const kind = form.kind;
      const ceiling = competitiveCeiling(input.targetArchetype.kind, kind);

      const queryTokens = [
        ...new Set([...entry.queries].flatMap((query) => contentTokens(query.toLowerCase()))),
      ];
      const textTokens = [
        ...new Set(
          entry.results.flatMap((result) =>
            contentTokens(
              `${input.serpText.get(result.url) ?? ''} ${slugTokens(result.url)}`.toLowerCase(),
            ),
          ),
        ),
      ];

      /**
       * Does this domain talk about what *this site* is for? The question deliberately is
       * not "does it echo the query": a result page shows the query's own words back at you,
       * so measuring against the query marks every domain in every SERP as on-subject and
       * the signal stops separating anything. The site's own topic vocabulary does separate
       * them. It falls back to the query only for a site whose topics were never read.
       */
      const coreOverlap = coreTokens.length === 0 ? 0 : containmentFolded(coreTokens, textTokens);
      const productOverlap =
        coreTokens.length === 0 ? containmentFolded(queryTokens, textTokens) : coreOverlap;

      const clusterIntents = [...entry.clusters]
        .map((id) => clusterById.get(id)?.intent)
        .filter((intent): intent is string => intent !== undefined);
      const commercialPresence = clusterIntents.some((intent) => COMMERCIAL_INTENTS.has(intent));

      let score = 0;
      const note = (code: string, weight: number, detail: string | null): void => {
        signals.push({ code, weight, detail });
        score += weight;
      };

      if (entry.clusters.size >= 2) {
        note('multi_cluster_presence', 2, `${entry.clusters.size}`);
      }
      if (entry.results.length >= 3) note('repeated_in_serps', 2, `${entry.results.length}`);
      else if (entry.results.length >= qualificationThresholds.minAppearances) {
        note('repeated_in_serps', 1, `${entry.results.length}`);
      }
      if (commercialPresence) {
        note('commercial_intent_presence', 2, [...new Set(clusterIntents)].sort().join(', '));
      }
      if (entry.bestRank <= qualificationThresholds.prominentRank) {
        note('serp_prominence', 1, `#${entry.bestRank}`);
      }
      if (kind === 'product_business') note('product_page_shape', 3, null);
      if (kind === 'platform_tool') note('platform_page_shape', 1, null);
      if (productOverlap >= qualificationThresholds.directSubjectOverlap) {
        note('subject_overlap', 2, productOverlap.toFixed(2));
      }
      if (
        entry.results.some(
          (result) => result.source === 'page' && result.kind === 'product_business',
        )
      ) {
        note('page_confirmed_product', 3, null);
      }

      if (entry.results.length < qualificationThresholds.minAppearances) {
        blockers.push('single_appearance');
      }
      if (kind !== 'unknown' && ceiling === 'presence') {
        // A listing, an engine property or an off-topic result. The audited site's own form
        // already decided this above: a shop is not benchmarked against a marketplace, and
        // a marketplace is.
        blockers.push(`non_product_result_kind:${kind}`);
      }
      if (ceiling === 'content') {
        // Settled: the domain only ever ranked with articles, and that is what it is.
        // Unsettled: it also ranked with something else, so the question of what the domain
        // *is* is still open and its front page — not its argmax — has to answer it.
        blockers.push(form.settled ? `content_result_kind:${kind}` : `mixed_result_forms:${kind}`);
      }
      if (!commercialPresence) blockers.push('no_commercial_intent');
      if (productOverlap === 0) blockers.push('subject_mismatch');
      if (kind === 'unknown') blockers.push('kind_unknown');
      if (
        entry.results.some(
          (result) =>
            result.source === 'page' &&
            result.kind !== 'product_business' &&
            result.kind !== 'platform_tool',
        ) &&
        entry.results.some(
          (result) => result.source === 'serp' && result.kind === 'product_business',
        )
      ) {
        blockers.push('page_signals_contradict');
      }

      const confidence = Math.min(0.95, score / 8);

      const competitorKind: CompetitorKind =
        kind === 'unknown' ? 'unknown' : kindForCeiling(ceiling);
      if (ceiling === 'direct' && competitorKind === 'adjacent_product_competitor') {
        blockers.push('direct_requires_domain_evidence');
      }

      // Provenance, not weight: the archetype never adds to a score, it only says which
      // verdicts this pair of forms was allowed to reach.
      if (input.targetArchetype.kind !== null && kind !== 'unknown') {
        signals.push({
          code: 'target_form_ceiling',
          weight: 0,
          detail: `${input.targetArchetype.kind} × ${kind} → ${ceiling}`,
        });
      }

      const productKind =
        competitorKind === 'direct_product_competitor' ||
        competitorKind === 'adjacent_product_competitor';

      const qualified =
        productKind &&
        !blockers.includes('page_signals_contradict') &&
        entry.results.length >= qualificationThresholds.minAppearances &&
        score >= qualificationThresholds.minScore &&
        confidence >= qualificationThresholds.minConfidence;

      if (productKind && !qualified) blockers.push('below_qualification_threshold');

      return {
        version: COMPETITOR_QUALIFICATION_VERSION,
        domain: entry.domain,
        kind: competitorKind,
        result_kind: kind,
        qualified,
        confidence: Number(confidence.toFixed(3)),
        score,
        signals,
        blockers: [...new Set(blockers)].sort(),
        cluster_ids: [...entry.clusters].sort(),
        queries: [...entry.queries].sort(),
        ranking_urls: [...entry.rankingUrls.entries()]
          .sort((a, b) => a[1] - b[1])
          .map(([url]) => url),
        appearances: entry.results.length,
        best_rank: entry.bestRank,
        avg_rank: Number((entry.rankSum / entry.results.length).toFixed(2)),
        visibility_proxy: Number(entry.visibility.toFixed(4)),
        crawled: false,
        evidence_state: 'not_attempted',
        business_evidence: 'not_attempted',
        comparable: false,
        pages_fetched: 0,
        pages_failed: 0,
        skip_reason: null,
      };
    });

  // Only the strongest qualified domains are crawled; the rest keep `qualified: false` with
  // the budget as the stated reason, never with a made-up disqualification.
  const qualifiedOrdered = candidates
    .filter((candidate) => candidate.qualified)
    .sort((a, b) => b.score - a.score || b.visibility_proxy - a.visibility_proxy);

  const allowed = new Set(
    qualifiedOrdered.slice(0, input.maxQualified).map((candidate) => candidate.domain),
  );

  return candidates.map((candidate) =>
    candidate.qualified && !allowed.has(candidate.domain)
      ? {
          ...candidate,
          qualified: false,
          blockers: [...new Set([...candidate.blockers, 'qualified_budget'])].sort(),
          skip_reason: 'qualified_budget',
        }
      : candidate,
  );
}
