/**
 * The vocabularies CP4 reasons in. They live in `config` rather than next to the analyzer
 * because the schema, the analyzers, the report and the UI all have to agree on them: a
 * category that exists in one of the four and not in the others is how a report ends up
 * showing an empty column nobody can explain.
 */

/**
 * What a single result on a checked SERP is. It answers "what kind of page is this", never
 * "how good is it" — a media article that outranks the audited site is still a media article.
 */
export const SERP_RESULT_KINDS = [
  'product_business',
  'content',
  'aggregator_marketplace',
  'platform_tool',
  'media',
  'forum_ugc',
  'dictionary_reference',
  'search_engine_owned',
  'irrelevant',
  'unknown',
] as const;
export type SerpResultKind = (typeof SERP_RESULT_KINDS)[number];

/**
 * What a *domain* is to the audited site, aggregated over every result it produced.
 *
 * `competing_tool_or_section` is the answer to a question CP4's first version got wrong: a
 * dictionary that bolted an image generator onto one section outranks the audited product on
 * that intent without being its business competitor. The page competes and is compared on
 * intent and content; the business behind it is not compared on price, reviews or legal
 * details, because those would be read off a site that sells something else entirely.
 */
export const COMPETITOR_KINDS = [
  'direct_product_competitor',
  'adjacent_product_competitor',
  'competing_tool_or_section',
  'content_competitor',
  'non_product_serp_presence',
  'unknown',
] as const;
export type CompetitorKind = (typeof COMPETITOR_KINDS)[number];

/** Why a fetched page was worth spending a page of the budget on. */
export const COMPETITOR_PAGE_ROLES = [
  'ranking',
  /** The domain's front door — what the business itself says it is (CP4 calibration § 1). */
  'home',
  'pricing',
  'product',
  'reviews',
  'about',
  'legal',
  'contacts',
  'examples',
  'faq',
  'other',
] as const;
export type CompetitorPageRole = (typeof COMPETITOR_PAGE_ROLES)[number];

/**
 * Three states, never two. "We did not manage to read this page" is a different fact from
 * "this page does not have a price", and collapsing them is what turns a comparison into a
 * fabricated deficiency (CP4 § 8).
 */
export const FACTOR_STATES = ['present', 'absent', 'unknown', 'not_applicable'] as const;
export type FactorState = (typeof FACTOR_STATES)[number];

/** Commercial elements CP4 can observe on a page without guessing. */
export const COMMERCIAL_FACTORS = [
  'public_pricing',
  'reviews',
  'aggregate_rating',
  'company_identity',
  'legal_details',
  'contacts_support',
  'demo_or_trial',
  'examples_results',
  'refund_terms',
  'payment_terms',
  'clear_primary_cta',
] as const;
export type CommercialFactor = (typeof COMMERCIAL_FACTORS)[number];

/**
 * The trust comparison is a *view* over commercial observations, not a second measurement:
 * every code here is also a commercial factor, so nothing is counted twice and no new signal
 * is invented for it (CP4 § 9).
 */
export const TRUST_FACTORS = [
  'company_identity',
  'legal_details',
  'contacts_support',
  'reviews',
  'aggregate_rating',
  'examples_results',
  'refund_terms',
  'payment_terms',
] as const satisfies readonly CommercialFactor[];
export type TrustFactor = (typeof TRUST_FACTORS)[number];

/**
 * Content blocks a page either answers or does not. They are deliberately about the reader's
 * question ("what do I need to bring", "what will it not do") rather than about SEO: a block
 * count is evidence about coverage, and word count alone is not (CP4 § 7).
 */
export const CONTENT_TOPICS = [
  'how_it_works',
  'pricing_info',
  'requirements',
  'limitations',
  'examples',
  'faq',
  'use_cases',
  'formats_supported',
  'privacy_security',
  'support',
  'comparison',
  'guarantees',
] as const;
export type ContentTopic = (typeof CONTENT_TOPICS)[number];

/**
 * The axes a gap can live on. Kept separate on purpose: CP4 does not collapse them into one
 * "competitor score", because a single number cannot be argued with or acted on (CP4 § 10).
 */
export const GAP_DIMENSIONS = ['intent', 'content', 'commercial', 'trust', 'structure'] as const;
export type GapDimension = (typeof GAP_DIMENSIONS)[number];

export const GAP_SEVERITIES = ['high', 'medium', 'low', 'info'] as const;
export type GapSeverity = (typeof GAP_SEVERITIES)[number];

/**
 * How much the audit actually managed to read about a candidate. It is deliberately separate
 * from the qualification verdict: a domain that ranks repeatedly for confirmed intents is a
 * qualified candidate whether or not it lets us read a page, and only a candidate whose page
 * we did read may contribute to — or lower — a comparison (CP4 calibration § 2).
 */
export const COMPETITOR_EVIDENCE_STATES = [
  /** The ranking page was read and confirmed the SERP-level verdict. */
  'confirmed',
  /** The page was read and said too little to confirm or contradict anything. */
  'insufficient',
  /** The page refused the request, or was not HTML. */
  'inaccessible',
  /** The page was empty without JavaScript and no render was available. */
  'render_required',
  /** Never attempted: the budget ran out first. */
  'not_attempted',
] as const;
export type CompetitorEvidenceState = (typeof COMPETITOR_EVIDENCE_STATES)[number];

/**
 * What the domain's own front page said about the business behind the ranking page. This is
 * what separates a business competitor from a competing section of an unrelated site.
 */
export const COMPETITOR_BUSINESS_EVIDENCE = [
  /** The front page is itself a product or a service of a comparable kind. */
  'confirmed',
  /** The front page is a dictionary, a magazine, a catalogue — the section competes alone. */
  'section_only',
  /** The front page could not be read, so no claim about the business is made. */
  'unread',
  'not_attempted',
] as const;
export type CompetitorBusinessEvidence = (typeof COMPETITOR_BUSINESS_EVIDENCE)[number];

/**
 * What the audited site itself is, in the same vocabulary a SERP result is judged in. It is
 * deliberately not a new business taxonomy: the archetype is the dominant `SerpResultKind`
 * of the site's own crawled pages, read by the same classifier, so "is this result the same
 * kind of thing as the site we are auditing" is one comparison rather than two vocabularies
 * that have to be kept in sync.
 */
export const TARGET_ARCHETYPE_VERSION = 'target_archetype@1';

/**
 * The families a kind belongs to. Competitive compatibility is decided between families, not
 * between kinds: a marketplace and a classifieds board are the same answer to a searcher,
 * and an article and a dictionary entry are too.
 */
export const COMPETITIVE_FAMILIES = ['product', 'listing', 'publisher', 'none'] as const;
export type CompetitiveFamily = (typeof COMPETITIVE_FAMILIES)[number];

export const familyOfResultKind = (kind: SerpResultKind): CompetitiveFamily => {
  switch (kind) {
    case 'product_business':
    case 'platform_tool':
      return 'product';
    case 'aggregator_marketplace':
      return 'listing';
    case 'content':
    case 'media':
    case 'forum_ugc':
    case 'dictionary_reference':
      return 'publisher';
    default:
      return 'none';
  }
};

/**
 * How far a candidate of a given form may go against a target of a given form. It is a
 * ceiling, never a verdict: repeated presence, subject overlap and a readable page are still
 * what earn the kind below it. The ceiling exists to stop one specific error — treating
 * "aggregator" and "content" as forms that can never be a business peer, however the audited
 * site itself is built. A marketplace audited against a marketplace is a peer; the same
 * marketplace audited against a shop is commercial presence, which is what the report has
 * always said.
 */
export const COMPETITIVE_CEILINGS = ['direct', 'adjacent', 'content', 'presence'] as const;
export type CompetitiveCeiling = (typeof COMPETITIVE_CEILINGS)[number];

/**
 * `unknown` is a real answer and must stay conservative: a site whose own form we could not
 * read gets exactly the rules that shipped before the archetype existed, so an unreadable
 * target never turns every domain in its result pages into a peer.
 */
export const COMPETITIVE_COMPATIBILITY_VERSION = 'competitive_compatibility@1';

export function competitiveCeiling(
  target: SerpResultKind | null,
  candidate: SerpResultKind,
): CompetitiveCeiling {
  // The engine's own properties and an off-topic result are presence whatever the target is.
  if (candidate === 'search_engine_owned' || candidate === 'irrelevant') return 'presence';

  const candidateFamily = familyOfResultKind(candidate);
  if (candidateFamily === 'none') return 'presence';

  const targetFamily = target === null ? 'none' : familyOfResultKind(target);
  if (targetFamily === 'none') {
    // Pre-archetype behaviour, kept verbatim.
    return candidateFamily === 'product'
      ? 'direct'
      : candidateFamily === 'publisher'
        ? 'content'
        : 'presence';
  }

  if (targetFamily === candidateFamily) return 'direct';

  if (targetFamily === 'product') {
    return candidateFamily === 'listing' ? 'presence' : 'content';
  }
  if (targetFamily === 'listing') {
    return candidateFamily === 'product' ? 'adjacent' : 'content';
  }
  // A publisher audited against a business: the business competes for the same readers
  // without being the same kind of thing.
  return 'adjacent';
}
