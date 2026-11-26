import {
  clusterRelevancePolicy,
  type ClusterRelevanceStatus,
  type SearchIntent,
} from '@scanner/config';
import {
  excludedVerticalOf,
  foreignBrandsIn,
  urlFragmentIn,
  type ClusterRelevanceRecord,
  type SiteTopic,
} from '@scanner/report-schema';
import { contentTokens, subjectTokens } from './normalize.js';
import {
  isActionableQueryClass,
  isBlockingQueryClass,
  type QueryQualityResult,
  type SerpContentResult,
} from './queryQuality.js';
import { matchVocabulary, negatedSiteProperties, type SiteVocabulary } from './relevance.js';
import { subjectTermsOf } from './seedValidation.js';

/**
 * Cluster confirmation, the layer CP3 was missing. Keyword relevance answers a weak question
 * ("could this phrase be about this site"); this answers the one the report acts on ("is
 * this cluster demonstrably about the product this site sells"), and only a cluster that
 * passes it may reach Search Coverage, an opportunity or the executive summary.
 *
 * Four states, and the distance between them is the point:
 *   discovered            — the provider returned it;
 *   potentially relevant  — it shares the site's vocabulary (`query_relevance@2`);
 *   confirmed             — independent signals tie it to the site's actual product;
 *   recommendation-eligible — confirmed twice over: two independent strong signals and a
 *                             higher confidence, because an action costs a quarter and a
 *                             market-evidence row costs a line in a table.
 *
 * Wordstat association and lexical overlap are inputs of the *second* step only. Neither is
 * evidence of business relevance on its own, which is why neither can confirm a cluster
 * here. Demand is not an input at all: a query asked 800 000 times a month is not thereby
 * more likely to be about this site, and the moment frequency raises confidence the whole
 * ladder collapses back into "big number ⇒ recommendation" (polish § 2).
 */
export const CLUSTER_RELEVANCE_VERSION = clusterRelevancePolicy.version;

export type ClusterRelevanceInput = {
  /** Normalized head query of the cluster. */
  headNormalized: string;
  /** Verdict `query_relevance@2` reached for the head query. */
  headRelevance: 'relevant' | 'ambiguous' | 'irrelevant';
  /** Who reached that verdict. Only a model-checked verdict may confirm a weak head. */
  headRelevanceSource?: 'rule' | 'ai';
  /** The head's frequency is a statistical outlier of the collected demand. */
  headDemandOutlier?: boolean;
  /** Brands of competitor domains seen in checked result pages. */
  foreignBrands?: ReadonlySet<string>;
  /**
   * A token of the head the result pages show to be another site's product, as
   * `token@domain`. Computed by the caller from the SERP it holds; `null` when none is shown.
   */
  headForeignBrand?: string | null;
  /** True when the provider returned the head as a semantic association, not a substring. */
  headAssociation: boolean;
  /** Source of the seed the head query came from: `topic`, `landing`, `homepage`, … */
  seedSource: string | null;
  intent: SearchIntent;
  vocabulary: SiteVocabulary;
  topics: SiteTopic[];
  /** Share of the cluster's keywords that passed keyword relevance on their own. */
  memberRelevanceShare: number;
  /** Landing mapping already computed for this cluster, when there is one. */
  landing: {
    status: string;
    score: number;
    confidence: number;
    hasSubjectConflict: boolean;
  } | null;
  /** True when the audited site itself was found in the cluster's checked result page. */
  serpSitePresent: boolean;
  /**
   * Share of Top-N domains this cluster's result page shares with the result pages of
   * clusters already confirmed. The engine answering two queries with the same sites is
   * independent evidence that they belong to the same market.
   */
  serpNeighbourOverlap: number | null;
  /** `query_quality@1` verdict on the head query, result page included when one was checked. */
  headQuality?: Pick<QueryQualityResult, 'class' | 'reasons'> | null;
  /** What kind of pages answered the head query; `null` when no result page was checked. */
  serpContent?: SerpContentResult | null;
};

const STRONG = new Set(clusterRelevancePolicy.strongSignals);

type Signal = { code: string; weight: number; detail: string | null };

/**
 * Containment of the query in a stated site topic, subject to the same rule relevance uses:
 * a single shared generic word is not a topic match. Without that guard "фотография это"
 * reproduces the topic "создать фото" at 100% and confirms itself.
 */
function topicMatch(
  headTokens: string[],
  topics: SiteTopic[],
  vocabulary: SiteVocabulary,
): { matched: boolean; label: string | null; containment: number } {
  let best: { label: string; containment: number } | null = null;
  const subjects = headTokens.filter((token) => !isNoise(token));
  if (subjects.length === 0) return { matched: false, label: null, containment: 0 };

  for (const topic of topics) {
    const terms = new Set(topic.terms);
    const shared = subjects.filter((token) => [...terms].some((term) => sharesRoot(token, term)));
    const containment = shared.length / subjects.length;
    if (containment < clusterRelevancePolicy.topicContainment) continue;

    const match = matchVocabulary(shared, vocabulary);
    // Same bar as relevance: one generic word in common is a coincidence, two are a subject.
    const meaningful = match.distinctive.length > 0 || shared.length >= 2;
    if (!meaningful) continue;
    if (best === null || containment > best.containment) {
      best = { label: topic.label, containment };
    }
  }

  return best === null
    ? { matched: false, label: null, containment: 0 }
    : { matched: true, label: best.label, containment: best.containment };
}

const isNoise = (token: string): boolean => token.length < 2;

/** The same five-character inflection fold relevance uses; short words must match exactly. */
const sharesRoot = (a: string, b: string): boolean => {
  if (a === b) return true;
  const length = Math.min(5, a.length, b.length);
  return length >= 5 && a.slice(0, length) === b.slice(0, length);
};

export function confirmClusterRelevance(input: ClusterRelevanceInput): ClusterRelevanceRecord {
  const weights = clusterRelevancePolicy.weights;
  const signals: Signal[] = [];
  const blockers: string[] = [];

  const add = (code: keyof typeof weights, detail: string | null): void => {
    signals.push({ code, weight: weights[code], detail });
  };

  const quality = input.headQuality ?? null;
  const serpContent = input.serpContent ?? null;
  const semantics = {
    ...(quality === null ? {} : { query_class: quality.class }),
    ...(serpContent === null ? {} : { serp_content: serpContent }),
  };
  const rejectedFor = (blocker: string): ClusterRelevanceRecord => ({
    version: CLUSTER_RELEVANCE_VERSION,
    status: 'rejected',
    confidence: 0,
    recommendation_eligible: false,
    signals: [],
    blockers: [blocker],
    recommendation_blockers: ['not_confirmed'],
    ...semantics,
  });

  if (input.headRelevance === 'irrelevant') return rejectedFor('head_query_irrelevant');

  /**
   * The phrase and the result page are checked before any weight is added up. A lyric line, a
   * film, an adult query or a cut-off interface string is not this site's demand, and no amount
   * of shared vocabulary or Wordstat volume may weigh against that.
   */
  if (quality !== null && isBlockingQueryClass(quality.class)) {
    return rejectedFor(`head_query_${quality.class}`);
  }
  if (serpContent?.class === 'adult_explicit' || serpContent?.class === 'entertainment_media') {
    return rejectedFor(`serp_${serpContent.class}`);
  }

  const headTokens = contentTokens(input.headNormalized);
  // A head the rules upstream should have dropped is rejected here too: this record is what
  // every recommendation reads, so it may not rest on the filter before it having worked.
  if (subjectTermsOf(input.headNormalized).length === 0) {
    return rejectedFor('head_query_without_subject');
  }
  if (urlFragmentIn(input.headNormalized)) return rejectedFor('head_query_is_an_address');
  if (excludedVerticalOf(input.headNormalized) !== null) {
    return rejectedFor('head_query_excluded_vertical');
  }
  if (
    (input.headForeignBrand ?? null) !== null ||
    foreignBrandsIn(input.headNormalized, { foreignBrands: input.foreignBrands ?? [] }).length > 0
  ) {
    return rejectedFor('head_query_names_a_competitor');
  }

  const match = matchVocabulary(headTokens, input.vocabulary);

  if (match.distinctive.length > 0) {
    add('distinctive_term_match', match.distinctive.join(', '));
  } else if (match.matched.length >= 2) {
    add('generic_term_match', match.matched.join(', '));
  }

  const topic = topicMatch(subjectTokens(input.headNormalized), input.topics, input.vocabulary);
  if (topic.matched) add('topic_match', topic.label);

  const landing = input.landing;
  if (
    landing !== null &&
    !landing.hasSubjectConflict &&
    (landing.status === 'primary' || landing.status === 'secondary_only') &&
    landing.confidence >= 0.4
  ) {
    add('landing_confident', `${landing.status} · ${landing.score.toFixed(2)}`);
  }

  if (input.serpSitePresent) add('serp_site_present', null);
  else if (
    input.serpNeighbourOverlap !== null &&
    input.serpNeighbourOverlap >= clusterRelevancePolicy.neighbourOverlap
  ) {
    add('serp_neighbour_overlap', input.serpNeighbourOverlap.toFixed(2));
  }

  // A phrase Wordstat returned as a literal expansion of a seed the site itself wrote is
  // weak evidence; the same phrase returned as an *association* is none at all, which is
  // exactly how "фотографии наса" arrived from "создать фото".
  if (!input.headAssociation && input.seedSource !== null) {
    add('seed_substring_expansion', input.seedSource);
  }

  const intentStated = input.intent !== 'unknown' && input.intent !== 'mixed';
  if (intentStated) add('stated_intent', input.intent);

  if (input.memberRelevanceShare >= clusterRelevancePolicy.memberRelevanceShare) {
    add('member_relevance', `${Math.round(input.memberRelevanceShare * 100)}%`);
  }

  if (input.headRelevanceSource === 'ai' && input.headRelevance === 'relevant') {
    add('model_confirmed_relevance', null);
  }

  const confidence = Number(
    Math.min(
      1,
      signals.reduce((sum, signal) => sum + signal.weight, 0),
    ).toFixed(2),
  );

  const strong = signals.filter((signal) => STRONG.has(signal.code));
  if (strong.length === 0) blockers.push('no_product_signal');
  if (!intentStated) {
    // The composite blocker below already states both halves; listing them separately made
    // the report repeat itself three times in one cell.
    if (strong.length > 0) blockers.push('intent_unknown');
    // An unstated intent on top of thin product evidence is the exact combination that
    // produced "create a landing page for «фотография это»": hold it to a higher bar rather
    // than letting the softer signals add up to a verdict.
    if (strong.length === 0) blockers.push('unknown_intent_without_product_signal');
  }

  const threshold = intentStated
    ? clusterRelevancePolicy.confirmAt
    : clusterRelevancePolicy.confirmAtUnknownIntent;

  let status: ClusterRelevanceStatus;
  if (confidence < clusterRelevancePolicy.rejectBelow) status = 'rejected';
  else if (confidence >= threshold && strong.length > 0) status = 'confirmed';
  else status = 'ambiguous';

  // Lexical overlap and a matching SERP cannot turn an explicitly opposite product intent into
  // confirmed demand. Keep it for review; do not silently discard the measured phrase.
  if (negatedSiteProperties(input.headNormalized, input.vocabulary).length > 0) {
    status = 'ambiguous';
    blockers.push('negates_site_property');
  }

  // One word, or demand orders of magnitude above everything else collected: exactly the two
  // shapes a lexical signal confirms by coincidence. Only a model that read the query may lift
  // them past `ambiguous` — the weights above cannot.
  const weakHead = headTokens.length === 1 || input.headDemandOutlier === true;
  if (weakHead && input.headRelevanceSource !== 'ai' && status === 'confirmed') {
    status = 'ambiguous';
    blockers.push('weak_head_requires_model_review');
  }

  // A word the site never says is a subject nobody has tied to the product yet. The cluster stays
  // in the research data; it is not confirmed demand until something other than its own
  // wording — the site ranking for it, a result page of tools — says it is.
  if (quality?.class === 'unrelated_entity' && status === 'confirmed' && !input.serpSitePresent) {
    status = 'ambiguous';
    blockers.push('head_subject_outside_site_vocabulary');
  }

  /**
   * The second gate. Confirmation answers "is this demand this site's own"; recommending answers
   * "is the evidence solid enough to spend somebody's quarter on this", so it asks for two
   * independent pieces of evidence on top of a higher confidence. Demand is absent from this
   * decision exactly as it is from confirmation (polish § 2).
   *
   * `cluster_relevance@3` counts evidence by family, not by signal. `@2` counted a distinctive
   * word and a stated topic as two — both are the query's wording read twice — so
   * "topaz photo ai" cleared the bar on its words alone while "ии фоторедактор", confirmed by
   * the wording *and* by a model that read it, sat out as "one strong signal". A head made only
   * of the site's own words that reproduces one of its topics is the one wording case that
   * stands on its own: the site is naming its own subject.
   */
  const families = Object.entries(clusterRelevancePolicy.evidenceFamilies)
    .filter(([, codes]) => signals.some((signal) => codes.includes(signal.code)))
    .map(([family]) => family);
  const subjects = subjectTermsOf(input.headNormalized);
  const ownWords = matchVocabulary(subjects, input.vocabulary).matched.length;
  const lexicalComplete =
    families.includes('lexical') &&
    topic.matched &&
    subjects.length > 0 &&
    ownWords === subjects.length;
  const evidenceWeight =
    families.length +
    (lexicalComplete ? clusterRelevancePolicy.completeLexicalFamilyWeight - 1 : 0);

  const recommendationBlockers: string[] = [];
  if (status !== 'confirmed') recommendationBlockers.push('not_confirmed');
  else {
    const bar = intentStated
      ? clusterRelevancePolicy.recommendationConfidence
      : clusterRelevancePolicy.recommendationConfidenceUnknownIntent;
    if (evidenceWeight < clusterRelevancePolicy.recommendationEvidenceFamilies) {
      recommendationBlockers.push('single_strong_signal');
    }
    if (confidence < bar) {
      recommendationBlockers.push(
        intentStated ? 'confidence_below_recommendation_bar' : 'unknown_intent_confidence_bar',
      );
    }
    if (
      subjects.length >= clusterRelevancePolicy.longHeadSubjectTerms &&
      ownWords / subjects.length < clusterRelevancePolicy.longHeadVocabularyShare
    ) {
      recommendationBlockers.push('head_query_outside_site_vocabulary');
    }
    // An action needs a positive reason to believe the phrase is the product's, not merely no
    // reason to doubt it.
    if (quality !== null && !isActionableQueryClass(quality.class)) {
      recommendationBlockers.push('head_query_not_actionable');
    }
    // A result page that is not mostly tools or reviews of tools has not shown the query to be
    // a product query; too few results to judge are `not_measured` and block nothing.
    if (serpContent !== null && serpContent.class === 'mixed') {
      recommendationBlockers.push('serp_intent_unclear');
    }
  }

  // Zero weight, recorded after the confidence: which evidence the verdict stood on.
  signals.push({
    code: 'evidence_families',
    weight: 0,
    detail: `${families.join('+') || 'none'}${lexicalComplete ? ' · lexical_complete' : ''}`,
  });

  return {
    version: CLUSTER_RELEVANCE_VERSION,
    status,
    confidence,
    recommendation_eligible: recommendationBlockers.length === 0,
    signals: signals.map((signal) => ({
      code: signal.code,
      weight: signal.weight,
      detail: signal.detail,
    })),
    blockers,
    recommendation_blockers: recommendationBlockers,
    ...semantics,
  };
}
