import { serpIntentPolicy, type SearchIntent } from '@scanner/config';
import type {
  PageArchitectureRecommendation,
  SerpIntentEvidence,
  SerpIntentRelation,
} from '@scanner/report-schema';
import { contentTokens, expandedIndex, jaccard, normalizeQuery } from './normalize.js';
import { subjectTermsOf } from './seedValidation.js';

/**
 * R4. The fourth state, and the one the audit could not say before: *the demand behind these
 * two clusters is one demand*.
 *
 * The three the audit already had are all about the site's own pages — two candidates in the
 * crawl (`landing_overlap_risk`), two of our URLs seen in one result page
 * (`observed_cannibalization`), one mapped landing per cluster. This is about the search
 * engine: if the same result URLs answer both head queries, a second landing page is unlikely
 * to earn its place, and that holds whether the site has two pages for them, one, or none.
 *
 * Deterministic throughout — no model is asked. The primary signal is shared *ranking URLs*.
 * Domains are corroboration and nothing more: in any one market a handful of marketplaces,
 * aggregators and a wiki rank for almost everything, so a domain overlap says the queries are
 * in the same market, not that they are the same question.
 */
export const SERP_INTENT_VERSION = serpIntentPolicy.version;

export type IntentSerpResult = { rank: number; url: string; domain: string };

export type IntentCluster = {
  clusterId: string;
  label: string;
  headQuery: string;
  intent: SearchIntent;
  /** Head-query frequency. Orders the pairs, and decides which landing survives a merge. */
  demand: number;
  /** The checked queries this comparison was taken over. Empty when nothing was checked. */
  queries: string[];
  /** False when the SERP wave never bought this cluster a result page. */
  serpChecked: boolean;
  /** Organic results, deduplicated by URL, best rank first. */
  results: IntentSerpResult[];
  collectedAt: string | null;
  landingUrl: string | null;
  /** Document type of *our* landing, as `classify@1` read it. `null` when unclassified. */
  landingPageType: string | null;
  /** True when two of the site's URLs were actually seen ranking for this cluster. */
  observedCannibalization: boolean;
  /** Title and H1 of our landing: what the page itself says it does. */
  landingLead?: string | null;
};

export type SerpIntentInput = {
  clusters: IntentCluster[];
  /** SERP provider, recorded on the evidence so a stale conclusion can be dated. */
  provider: string | null;
  /**
   * Document type of a result URL, where the audit actually classified it — competitor pages
   * CP4 downloaded, and the site's own pages. Returns `null` for everything else, and `null`
   * is what keeps `page_type_agreement` at `unknown` rather than at a guess.
   */
  pageTypeOf?: (url: string) => string | null;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const round2 = (value: number): number => Number(value.toFixed(2));

const headTokens = (query: string): string[] => contentTokens(normalizeQuery(query));

/** `unknown` and `mixed` are the absence of a decision, so they never disagree with anything. */
const agreementOf = (a: SearchIntent, b: SearchIntent): 'agree' | 'conflict' | 'unknown' => {
  const soft = new Set<SearchIntent>(['unknown', 'mixed']);
  if (soft.has(a) || soft.has(b)) return 'unknown';
  return a === b ? 'agree' : 'conflict';
};

type TypeVerdict = { dominant: string | null; mixed: boolean };

/**
 * What kind of page the engine is answering this query with — but only where the audit read
 * enough of those pages to say. Below the coverage floor the answer is "we did not look",
 * which is not the same as "the results are varied", and the two must not share a code.
 */
function dominantTypeOf(
  results: IntentSerpResult[],
  pageTypeOf: ((url: string) => string | null) | undefined,
): TypeVerdict {
  if (pageTypeOf === undefined || results.length === 0) return { dominant: null, mixed: false };
  const known: string[] = [];
  for (const result of results) {
    const type = pageTypeOf(result.url);
    if (type !== null && type !== 'unknown') known.push(type);
  }
  if (known.length / results.length < serpIntentPolicy.minPageTypeCoverage) {
    return { dominant: null, mixed: false };
  }
  const counts = new Map<string, number>();
  for (const type of known) counts.set(type, (counts.get(type) ?? 0) + 1);
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (top === undefined) return { dominant: null, mixed: false };
  const share = top[1] / known.length;
  return share < serpIntentPolicy.minDominantResultShare
    ? { dominant: null, mixed: true }
    : { dominant: top[0], mixed: false };
}

/**
 * Whether a pair is worth measuring at all. Every pair of clusters is O(n²) and almost all of
 * them are about unrelated subjects; a relation stating that "аренда офиса" and "купить
 * кофемашину" are separate intents is true, useless, and crowds out the pairs a reader could
 * actually confuse. Two gates, because each catches what the other misses: similar wording,
 * and — for differently-worded queries the engine answers alike — overlapping result domains.
 */
function isCandidate(a: IntentCluster, b: IntentCluster): boolean {
  const lexical = jaccard(headTokens(a.headQuery), headTokens(b.headQuery));
  if (lexical >= serpIntentPolicy.pairCandidateSimilarity) return true;
  if (!a.serpChecked || !b.serpChecked) return false;
  const domains = jaccard(
    a.results.map((result) => result.domain),
    b.results.map((result) => result.domain),
  );
  return domains >= serpIntentPolicy.pairCandidateDomainJaccard;
}

function evidenceFor(
  a: IntentCluster,
  b: IntentCluster,
  input: SerpIntentInput,
): { evidence: SerpIntentEvidence; depthFactor: number } {
  const urlsA = a.results.map((result) => result.url);
  const urlsB = b.results.map((result) => result.url);
  const domainsA = a.results.map((result) => result.domain);
  const domainsB = b.results.map((result) => result.domain);

  const setB = new Set(urlsB);
  const sharedUrls = [...new Set(urlsA.filter((url) => setB.has(url)))].sort();
  const domainSetB = new Set(domainsB);
  const sharedDomains = [...new Set(domainsA.filter((domain) => domainSetB.has(domain)))].sort();

  const compared = Math.min(a.results.length, b.results.length);
  const deepest = Math.max(a.results.length, b.results.length);
  const depthRatio = deepest === 0 ? 0 : compared / deepest;

  const typeA = dominantTypeOf(a.results, input.pageTypeOf);
  const typeB = dominantTypeOf(b.results, input.pageTypeOf);
  const pageTypeAgreement =
    typeA.dominant === null || typeB.dominant === null
      ? ('unknown' as const)
      : typeA.dominant === typeB.dominant
        ? ('agree' as const)
        : ('conflict' as const);

  const intentAgreement = agreementOf(a.intent, b.intent);

  const blockers: string[] = [];
  if (!a.serpChecked) blockers.push('serp_not_checked_a');
  if (!b.serpChecked) blockers.push('serp_not_checked_b');
  if (a.serpChecked && b.serpChecked) {
    if (
      a.results.length < serpIntentPolicy.minResultsPerSide ||
      b.results.length < serpIntentPolicy.minResultsPerSide ||
      compared < serpIntentPolicy.minComparedResults
    ) {
      blockers.push('too_few_results');
    } else if (depthRatio < serpIntentPolicy.minDepthRatio) {
      // Jaccard's denominator is the union, so a shallow side against a deep one scores low
      // however completely it is contained in the deeper. That is our sample, not the demand.
      blockers.push('result_depth_mismatch');
    }
    if (typeA.mixed || typeB.mixed) blockers.push('mixed_result_types');
    if (intentAgreement === 'conflict') blockers.push('intent_conflict');
  }

  const collectedAt = [a.collectedAt, b.collectedAt]
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1);

  return {
    depthFactor: clamp01(compared / (2 * serpIntentPolicy.minComparedResults)),
    evidence: {
      queries_a: [...a.queries].sort(),
      queries_b: [...b.queries].sort(),
      serp_checked_a: a.serpChecked,
      serp_checked_b: b.serpChecked,
      results_a: a.results.length,
      results_b: b.results.length,
      compared_results: compared,
      shared_urls: sharedUrls,
      shared_domains: sharedDomains,
      url_jaccard: round2(jaccard(urlsA, urlsB)),
      domain_jaccard: round2(jaccard(domainsA, domainsB)),
      page_type_agreement: pageTypeAgreement,
      intent_a: a.intent,
      intent_b: b.intent,
      intent_agreement: intentAgreement,
      provider: input.provider,
      collected_at: collectedAt ?? null,
      blockers: [...new Set(blockers)].sort(),
    },
  };
}

type Verdict = {
  status: SerpIntentRelation['status'];
  confidence: number;
  /** Recorded on the evidence when the refusal is the band itself, not a missing input. */
  blocker: string | null;
};

/**
 * The verdict, and the number behind it. Both are reproducible from the evidence printed next
 * to them and the weights in `serp_intent@1` — a reader who disagrees can check the
 * arithmetic instead of taking the word.
 *
 * The band between `separateUrlJaccard` and `sharedUrlJaccard` is deliberately not rounded to
 * the nearer verdict: a pair that overlaps by a fifth is a pair the engine has not answered
 * clearly enough for us to move a page over, and saying so is more useful than a coin flip.
 */
function verdictFor(evidence: SerpIntentEvidence, depthFactor: number): Verdict {
  if (evidence.blockers.length > 0) {
    return { status: 'insufficient_serp_evidence', confidence: 0, blocker: null };
  }

  const weights = serpIntentPolicy.confidence;
  const sharedEnough =
    evidence.shared_urls.length >= serpIntentPolicy.minSharedUrls &&
    evidence.url_jaccard >= serpIntentPolicy.sharedUrlJaccard;

  if (sharedEnough) {
    const base =
      weights.urlJaccardWeight * clamp01(evidence.url_jaccard / serpIntentPolicy.sharedUrlJaccard) +
      weights.sharedUrlWeight *
        clamp01(evidence.shared_urls.length / (2 * serpIntentPolicy.minSharedUrls)) +
      weights.domainJaccardWeight * evidence.domain_jaccard +
      weights.intentAgreementWeight * (evidence.intent_agreement === 'agree' ? 1 : 0) +
      weights.pageTypeAgreementWeight * (evidence.page_type_agreement === 'agree' ? 1 : 0);
    return {
      status: 'shared_intent',
      confidence: round2(clamp01(base * depthFactor)),
      blocker: null,
    };
  }

  if (evidence.url_jaccard <= serpIntentPolicy.separateUrlJaccard) {
    const base =
      weights.urlJaccardWeight *
        (1 - clamp01(evidence.url_jaccard / serpIntentPolicy.sharedUrlJaccard)) +
      weights.sharedUrlWeight * (evidence.shared_urls.length === 0 ? 1 : 0) +
      weights.domainJaccardWeight * (1 - evidence.domain_jaccard) +
      weights.intentAgreementWeight * (evidence.intent_agreement === 'conflict' ? 1 : 0.5) +
      weights.pageTypeAgreementWeight * (evidence.page_type_agreement === 'conflict' ? 1 : 0);
    const confidence = clamp01(base * depthFactor);
    // Same sites, different pages. A weaker reading of "the engine answers them differently"
    // than two disjoint result sets, and capped so it cannot alone justify splitting a page.
    const capped =
      evidence.domain_jaccard >= serpIntentPolicy.supportingDomainJaccard
        ? Math.min(confidence, serpIntentPolicy.domainOnlyMaxConfidence)
        : confidence;
    return { status: 'separate_intent', confidence: round2(capped), blocker: null };
  }

  // The band between the two thresholds. A pair that overlaps by a fifth is one the engine has
  // not answered clearly enough to move a page over, and rounding it to the nearer verdict
  // would turn a genuine "we cannot tell" into a conclusion. The reason is recorded, because
  // a refusal with no reason under it reads as an unexplained silence.
  return {
    status: 'insufficient_serp_evidence',
    confidence: 0,
    blocker: 'overlap_between_thresholds',
  };
}

export type ArchitectureInput = {
  status: SerpIntentRelation['status'];
  confidence: number;
  a: Pick<IntentCluster, 'clusterId' | 'demand' | 'landingUrl' | 'landingPageType' | 'landingLead'>;
  b: Pick<IntentCluster, 'clusterId' | 'demand' | 'landingUrl' | 'landingPageType' | 'landingLead'>;
  observedCannibalization: boolean;
};

/**
 * Whether two landings say they do the same thing. A shared result page means the engine serves
 * both queries from one market; it does not mean «фото по описанию» and «обработка фото» are one
 * product function, and merging them would delete the page for one of the two. Every subject the
 * one page leads with has to be named by the other, in either direction — any word left over is a
 * function only one of them offers. Unknown wording is not the same job.
 */
export function sameProductFunction(
  leadA: string | null | undefined,
  leadB: string | null | undefined,
): boolean {
  if (leadA === null || leadA === undefined || leadB === null || leadB === undefined) return false;
  const a = subjectTermsOf(leadA);
  const b = subjectTermsOf(leadB);
  if (a.length === 0 || b.length === 0) return false;
  const inA = expandedIndex(a);
  const inB = expandedIndex(b);
  return a.every((token) => inB(token)) && b.every((token) => inA(token));
}

/**
 * What to do about the site's pages. Deterministic, and conservative where it matters: the two
 * actions that move a page need the most evidence, and everything short of them asks a person
 * to decide.
 *
 * The rule the whole thing exists to enforce: `merge_landings` is never issued automatically
 * for two pages that do different product jobs. Two pages of different document types — a
 * category and an article, a product and a pricing page — can answer one search intent and
 * still both belong to the site, because they are not competing for the reader, only for the
 * query. Merging them on SERP evidence alone would delete a page for a reason the SERP never
 * gave. Where the types differ, or where we never classified them, the answer is
 * `clarify_targeting`: the overlap is real and what to do about it is a product decision.
 *
 * The mirror rule: a new page is never proposed because two queries are worded differently.
 * `separate_landings` is only reached where one page is actually stretched across two demands
 * the engine answers differently, and only above the confidence bar.
 */
export function decidePageArchitecture(input: ArchitectureInput): PageArchitectureRecommendation {
  const { a, b } = input;
  const landings = [a.landingUrl, b.landingUrl].filter((url): url is string => url !== null);
  const distinct = [...new Set(landings)];
  const primary = a.demand >= b.demand ? a : b;

  if (input.status === 'insufficient_serp_evidence') {
    return {
      action: 'insufficient_evidence',
      reason_codes: ['serp_evidence_insufficient'],
      landing_urls: distinct.sort(),
      primary_cluster_id: null,
    };
  }

  if (input.status === 'shared_intent') {
    if (input.confidence < serpIntentPolicy.actionableConfidence) {
      return {
        action: 'clarify_targeting',
        reason_codes: ['confidence_below_action_bar'],
        landing_urls: distinct.sort(),
        primary_cluster_id: null,
      };
    }
    if (distinct.length === 0) {
      return {
        action: 'keep_single_landing',
        reason_codes: ['no_landing_mapped'],
        landing_urls: [],
        primary_cluster_id: primary.clusterId,
      };
    }
    if (distinct.length === 1) {
      return {
        action: 'keep_single_landing',
        reason_codes: ['one_landing_serves_both'],
        landing_urls: distinct,
        primary_cluster_id: primary.clusterId,
      };
    }

    const sameJob =
      a.landingPageType !== null &&
      b.landingPageType !== null &&
      a.landingPageType === b.landingPageType;
    if (!sameJob) {
      return {
        action: 'clarify_targeting',
        reason_codes:
          a.landingPageType === null || b.landingPageType === null
            ? ['two_landings_page_type_unknown']
            : ['two_landings_differ_by_page_type'],
        landing_urls: distinct.sort(),
        primary_cluster_id: null,
      };
    }
    if (!sameProductFunction(a.landingLead, b.landingLead)) {
      return {
        action: 'clarify_targeting',
        reason_codes: ['two_landings_differ_by_product_function'],
        landing_urls: distinct.sort(),
        primary_cluster_id: null,
      };
    }
    return {
      action: 'merge_landings',
      reason_codes: input.observedCannibalization
        ? ['two_landings_same_page_type', 'observed_cannibalization']
        : ['two_landings_same_page_type'],
      landing_urls: distinct.sort(),
      primary_cluster_id: primary.clusterId,
    };
  }

  // separate_intent
  if (distinct.length === 1 && landings.length === 2) {
    return input.confidence >= serpIntentPolicy.separationConfidence
      ? {
          action: 'separate_landings',
          reason_codes: ['one_page_two_intents'],
          landing_urls: distinct,
          primary_cluster_id: primary.clusterId,
        }
      : {
          action: 'clarify_targeting',
          reason_codes: ['confidence_below_action_bar'],
          landing_urls: distinct,
          primary_cluster_id: null,
        };
  }
  if (distinct.length >= 2) {
    return {
      action: 'separate_landings',
      reason_codes: ['landings_already_separate'],
      landing_urls: distinct.sort(),
      primary_cluster_id: null,
    };
  }
  return {
    action: 'clarify_targeting',
    reason_codes: ['no_landing_mapped'],
    landing_urls: distinct,
    primary_cluster_id: null,
  };
}

/**
 * Every pair worth measuring, in canonical order (`cluster_a_id < cluster_b_id`) so A-B and
 * B-A can never both be stored and disagree. Ordering and caps are deterministic: two runs
 * over one audit produce the same list in the same order.
 */
export function analyzeSerpIntent(input: SerpIntentInput): SerpIntentRelation[] {
  const ordered = [...input.clusters].sort(
    (a, b) => b.demand - a.demand || (a.clusterId < b.clusterId ? -1 : 1),
  );

  const candidates: {
    a: IntentCluster;
    b: IntentCluster;
    weight: number;
    measured: boolean;
  }[] = [];
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = i + 1; j < ordered.length; j += 1) {
      const left = ordered[i]!;
      const right = ordered[j]!;
      if (!isCandidate(left, right)) continue;
      const [a, b] = left.clusterId < right.clusterId ? [left, right] : [right, left];
      candidates.push({
        a,
        b,
        weight: Math.min(left.demand, right.demand),
        measured: left.serpChecked && right.serpChecked,
      });
    }
  }
  // Pairs that can reach a verdict go first. A profile that buys a dozen result pages for a
  // hundred clusters produces far more unmeasured pairs than settled ones, and without this
  // the cap fills with rows that say only "we did not check".
  candidates.sort(
    (x, y) =>
      Number(y.measured) - Number(x.measured) ||
      y.weight - x.weight ||
      (x.a.clusterId < y.a.clusterId ? -1 : x.a.clusterId > y.a.clusterId ? 1 : 0) ||
      (x.b.clusterId < y.b.clusterId ? -1 : 1),
  );

  const perCluster = new Map<string, number>();
  const relations: SerpIntentRelation[] = [];
  let unmeasured = 0;
  for (const candidate of candidates) {
    if (relations.length >= serpIntentPolicy.maxRelations) break;
    if (!candidate.measured) {
      if (unmeasured >= serpIntentPolicy.maxUnmeasuredRelations) continue;
      unmeasured += 1;
    }
    const usedA = perCluster.get(candidate.a.clusterId) ?? 0;
    const usedB = perCluster.get(candidate.b.clusterId) ?? 0;
    if (
      usedA >= serpIntentPolicy.maxRelationsPerCluster ||
      usedB >= serpIntentPolicy.maxRelationsPerCluster
    ) {
      continue;
    }

    const { evidence: measured, depthFactor } = evidenceFor(candidate.a, candidate.b, input);
    const verdict = verdictFor(measured, depthFactor);
    const evidence =
      verdict.blocker === null
        ? measured
        : { ...measured, blockers: [...measured.blockers, verdict.blocker].sort() };
    const recommendation = decidePageArchitecture({
      status: verdict.status,
      confidence: verdict.confidence,
      a: candidate.a,
      b: candidate.b,
      observedCannibalization:
        candidate.a.observedCannibalization || candidate.b.observedCannibalization,
    });

    perCluster.set(candidate.a.clusterId, usedA + 1);
    perCluster.set(candidate.b.clusterId, usedB + 1);
    relations.push({
      cluster_a_id: candidate.a.clusterId,
      cluster_b_id: candidate.b.clusterId,
      status: verdict.status,
      confidence: verdict.confidence,
      evidence,
      recommendation,
    });
  }

  return relations.sort(
    (x, y) =>
      y.confidence - x.confidence ||
      (x.cluster_a_id < y.cluster_a_id ? -1 : x.cluster_a_id > y.cluster_a_id ? 1 : 0) ||
      (x.cluster_b_id < y.cluster_b_id ? -1 : 1),
  );
}
