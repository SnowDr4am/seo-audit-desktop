import { z } from 'zod';
import type { ScoreAxis } from './finding.js';
import type { SectionId } from './primitives.js';

export const findingCategory = z.enum([
  'INDEXABILITY',
  'HTTP',
  'CANONICAL',
  'META',
  'HEADINGS',
  'ROBOTS',
  'SITEMAP',
  'LINKS',
  'STRUCTURED_DATA',
  'RAW_RENDER',
  'ARCHITECTURE',
  'STRUCTURE',
  'VOLUME',
  'FORMAT',
  'QUESTIONS',
  'TOPICS',
  'TRUST',
  'CTA',
  'DUPLICATES',
  'HREFLANG',
  'SOCIAL',
  'IMAGES',
  'HOST',
  'TLS',
  'EXTERNAL_LINKS',
  'TEMPLATES',
  'ANSWERS',
  'FAQ',
  'ENTITY',
  'CITABILITY',
  'PERFORMANCE',
  'LANDING',
  'CTR',
  'QUERY',
  /** Tracking readiness. Never part of a ranking-facing score. */
  'ANALYTICS',
  'COMMERCIAL',
  'LEGAL',
  'CONTACTS',
  'SOCIAL_PROOF',
]);
export type FindingCategory = z.infer<typeof findingCategory>;

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type FindingDefinition = {
  category: FindingCategory;
  section: SectionId;
  severity: FindingSeverity;
  axis: ScoreAxis;
  impact: 'high' | 'medium' | 'low';
  effort: { size: 'S' | 'M' | 'L'; who: 'dev' | 'content' | 'marketing' | 'owner' };
  /** Analyzer that owns the rule, recorded in `Finding.provenance.produced_by`. */
  producedBy: string;
};

const technical = (
  category: FindingCategory,
  severity: FindingSeverity,
  impact: 'high' | 'medium' | 'low',
  effort: FindingDefinition['effort'],
  producedBy: string,
): FindingDefinition => ({
  category,
  section: 'technical',
  severity,
  axis: 'technical',
  impact,
  effort,
  producedBy,
});

/**
 * R6 content findings. A separate constructor rather than a flag on `technical`: the section,
 * the scoring axis and the person who fixes it are all different, and a content code that
 * landed on the technical axis would move a score nobody measured.
 */
const content = (
  category: FindingCategory,
  severity: FindingSeverity,
  impact: 'high' | 'medium' | 'low',
  effort: FindingDefinition['effort'],
  producedBy: string,
): FindingDefinition => ({
  category,
  section: 'content',
  severity,
  axis: 'content',
  impact,
  effort,
  producedBy,
});

/**
 * R8 GEO/AEO findings. Their own section and axis: a GEO finding says something about how
 * readable a page is to a machine, and letting it move Technical Health or Search Coverage
 * would change headline numbers nobody calibrated for it.
 */
const geo = (
  category: FindingCategory,
  severity: FindingSeverity,
  impact: 'high' | 'medium' | 'low',
  effort: FindingDefinition['effort'],
  producedBy: string,
): FindingDefinition => ({
  category,
  section: 'geo_aeo',
  severity,
  axis: 'geo_aeo',
  impact,
  effort,
  producedBy,
});

/** R9. Their own section and axis, for the same reason as GEO: no uncalibrated headline move. */
const performance = (
  severity: FindingSeverity,
  impact: 'high' | 'medium' | 'low',
  effort: FindingDefinition['effort'],
): FindingDefinition => ({
  category: 'PERFORMANCE',
  section: 'performance',
  severity,
  axis: 'performance',
  impact,
  effort,
  producedBy: 'analyzer:performance@1',
});

/**
 * R4. Findings about the *demand*, not about a page: what the search engine's own result pages
 * say about whether two clusters need two landings. They sit in `search_demand` on the
 * `search_coverage` axis because that is the question they answer; letting them move Technical
 * Health would blend a conclusion about search structure into a score built from markup.
 */
const searchDemand = (
  category: FindingCategory,
  severity: FindingSeverity,
  impact: 'high' | 'medium' | 'low',
  effort: FindingDefinition['effort'],
  producedBy: string,
): FindingDefinition => ({
  category,
  section: 'search_demand',
  severity,
  axis: 'search_coverage',
  impact,
  effort,
  producedBy,
});

/**
 * Site signals (`site_signals@1`): tracking readiness, the visibility of a price and the
 * identity of the operator. They sit in `commercial_factors` on the `commercial` axis — a site
 * that hides its operator is a trust problem, not a technical defect — so none of them can move
 * Technical Health.
 */
const siteSignal = (
  category: FindingCategory,
  severity: FindingSeverity,
  impact: 'high' | 'medium' | 'low',
  effort: FindingDefinition['effort'],
  producedBy: string,
): FindingDefinition => ({
  category,
  section: 'commercial_factors',
  severity,
  axis: 'commercial',
  impact,
  effort,
  producedBy,
});

const DEV_S = { size: 'S', who: 'dev' } as const;
const DEV_M = { size: 'M', who: 'dev' } as const;
const DEV_L = { size: 'L', who: 'dev' } as const;
const CONTENT_S = { size: 'S', who: 'content' } as const;
const CONTENT_M = { size: 'M', who: 'content' } as const;
const CONTENT_L = { size: 'L', who: 'content' } as const;

/**
 * The stable vocabulary of CP1 findings. A code is an i18n key and an analytics key at the
 * same time, so it never carries locale text and never changes once shipped (DATA_MODEL.md § 3).
 */
export const FINDING_DEFINITIONS = {
  'TECH.HTTP.CLIENT_ERROR': technical('HTTP', 'high', 'high', DEV_M, 'analyzer:http@1'),
  'TECH.HTTP.SERVER_ERROR': technical('HTTP', 'critical', 'high', DEV_M, 'analyzer:http@1'),
  'TECH.HTTP.FETCH_FAILED': technical('HTTP', 'high', 'medium', DEV_M, 'analyzer:http@1'),
  'TECH.HTTP.REDIRECT_CHAIN': technical('HTTP', 'medium', 'medium', DEV_S, 'analyzer:http@1'),
  'TECH.HTTP.EXCESSIVE_REDIRECTS': technical('HTTP', 'high', 'medium', DEV_M, 'analyzer:http@1'),

  'TECH.INDEXABILITY.NOINDEX': technical(
    'INDEXABILITY',
    'high',
    'high',
    DEV_S,
    'analyzer:indexability@1',
  ),
  // Medium, not high: only disallowed URLs nothing classifies — not a service route, not a
  // page the site marks as wanted (sitemap, canonical, hreflang, content page type). Those go
  // to TECH.ROBOTS.IMPORTANT_URL_BLOCKED, and service routes produce no finding at all.
  'TECH.INDEXABILITY.ROBOTS_BLOCKED': technical(
    'INDEXABILITY',
    'medium',
    'medium',
    DEV_S,
    'analyzer:indexability@1',
  ),
  'TECH.INDEXABILITY.CONFLICTING_SIGNALS': technical(
    'INDEXABILITY',
    'high',
    'medium',
    DEV_M,
    'analyzer:indexability@1',
  ),
  'TECH.INDEXABILITY.NOFOLLOW_PAGE': technical(
    'INDEXABILITY',
    'medium',
    'medium',
    DEV_S,
    'analyzer:indexability@1',
  ),

  'TECH.CANONICAL.MISSING': technical(
    'CANONICAL',
    'medium',
    'medium',
    DEV_S,
    'analyzer:canonical@1',
  ),
  'TECH.CANONICAL.POINTS_TO_OTHER': technical(
    'CANONICAL',
    'high',
    'high',
    DEV_M,
    'analyzer:canonical@1',
  ),
  /**
   * One template handing every page's canonical to one address, usually the homepage: a single
   * template edit that takes a whole section out of the index at once.
   */
  'TECH.CANONICAL.TEMPLATE_COLLAPSED': technical(
    'CANONICAL',
    'high',
    'high',
    DEV_S,
    'analyzer:canonical@1',
  ),
  'TECH.CANONICAL.NON_200_TARGET': technical(
    'CANONICAL',
    'high',
    'high',
    DEV_M,
    'analyzer:canonical@1',
  ),
  'TECH.CANONICAL.INVALID': technical(
    'CANONICAL',
    'medium',
    'medium',
    DEV_S,
    'analyzer:canonical@1',
  ),

  'TECH.META.TITLE_MISSING': technical('META', 'high', 'high', CONTENT_S, 'analyzer:meta@1'),
  'TECH.META.TITLE_EMPTY': technical('META', 'high', 'high', CONTENT_S, 'analyzer:meta@1'),
  'TECH.META.TITLE_DUPLICATE': technical('META', 'medium', 'medium', CONTENT_M, 'analyzer:meta@1'),
  'TECH.META.TITLE_TOO_LONG': technical('META', 'low', 'low', CONTENT_S, 'analyzer:meta@1'),
  'TECH.META.TITLE_TOO_SHORT': technical('META', 'low', 'low', CONTENT_S, 'analyzer:meta@1'),
  'TECH.META.DESCRIPTION_MISSING': technical(
    'META',
    'medium',
    'medium',
    CONTENT_S,
    'analyzer:meta@1',
  ),
  'TECH.META.DESCRIPTION_DUPLICATE': technical('META', 'low', 'low', CONTENT_M, 'analyzer:meta@1'),

  'TECH.HEADINGS.H1_MISSING': technical(
    'HEADINGS',
    'medium',
    'medium',
    CONTENT_S,
    'analyzer:headings@1',
  ),
  'TECH.HEADINGS.H1_MULTIPLE': technical(
    'HEADINGS',
    'low',
    'low',
    CONTENT_S,
    'analyzer:headings@1',
  ),

  'TECH.ROBOTS.UNAVAILABLE': technical('ROBOTS', 'info', 'low', DEV_S, 'analyzer:robots@1'),
  'TECH.ROBOTS.NO_SITEMAP_DECLARATION': technical(
    'ROBOTS',
    'low',
    'low',
    DEV_S,
    'analyzer:robots@1',
  ),
  'TECH.ROBOTS.SITEMAP_DECLARATION_UNREACHABLE': technical(
    'ROBOTS',
    'medium',
    'medium',
    DEV_S,
    'analyzer:robots@1',
  ),
  'TECH.ROBOTS.IMPORTANT_URL_BLOCKED': technical(
    'ROBOTS',
    'high',
    'high',
    DEV_M,
    'analyzer:robots@1',
  ),

  'TECH.SITEMAP.MISSING': technical('SITEMAP', 'medium', 'medium', DEV_M, 'analyzer:sitemap@1'),
  'TECH.SITEMAP.FETCH_FAILED': technical(
    'SITEMAP',
    'medium',
    'medium',
    DEV_S,
    'analyzer:sitemap@1',
  ),
  'TECH.SITEMAP.INVALID_XML': technical('SITEMAP', 'medium', 'medium', DEV_S, 'analyzer:sitemap@1'),
  'TECH.SITEMAP.URL_NOT_OK': technical('SITEMAP', 'high', 'medium', DEV_M, 'analyzer:sitemap@1'),
  'TECH.SITEMAP.URL_NOT_INDEXABLE': technical(
    'SITEMAP',
    'medium',
    'medium',
    DEV_M,
    'analyzer:sitemap@1',
  ),
  'TECH.SITEMAP.PAGE_NOT_LISTED': technical('SITEMAP', 'low', 'low', DEV_M, 'analyzer:sitemap@1'),
  'TECH.SITEMAP.LASTMOD_UNIFORM': technical('SITEMAP', 'low', 'low', DEV_S, 'analyzer:sitemap@1'),
  'TECH.SITEMAP.TRUNCATED': technical('SITEMAP', 'info', 'low', DEV_S, 'analyzer:sitemap@1'),

  'TECH.LINKS.BROKEN_INTERNAL': technical('LINKS', 'high', 'high', DEV_M, 'analyzer:links@1'),
  'TECH.LINKS.REDIRECTING_INTERNAL': technical('LINKS', 'low', 'low', DEV_M, 'analyzer:links@1'),
  'TECH.LINKS.NOFOLLOW_INTERNAL': technical('LINKS', 'low', 'low', DEV_S, 'analyzer:links@1'),

  'TECH.ARCHITECTURE.DEEP_PAGES': technical(
    'ARCHITECTURE',
    'medium',
    'medium',
    DEV_L,
    'analyzer:architecture@1',
  ),
  'TECH.ARCHITECTURE.NO_INTERNAL_INLINKS': technical(
    'ARCHITECTURE',
    'medium',
    'medium',
    DEV_M,
    'analyzer:architecture@1',
  ),

  'TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE': technical(
    'DUPLICATES',
    'medium',
    'medium',
    DEV_S,
    'analyzer:duplicates@1',
  ),
  'TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS': technical(
    'ARCHITECTURE',
    'low',
    'low',
    DEV_M,
    'analyzer:architecture@1',
  ),
  'TECH.DUPLICATES.URL_VARIANTS': technical(
    'DUPLICATES',
    'medium',
    'medium',
    DEV_M,
    'analyzer:duplicates@1',
  ),

  'TECH.STRUCTURED_DATA.MALFORMED_JSON_LD': technical(
    'STRUCTURED_DATA',
    'medium',
    'medium',
    DEV_S,
    'analyzer:structured_data@1',
  ),

  'TECH.RENDER.CONTENT_ONLY_IN_DOM': technical(
    'RAW_RENDER',
    'high',
    'high',
    DEV_L,
    'analyzer:render@1',
  ),
  'TECH.RENDER.TITLE_ONLY_IN_DOM': technical(
    'RAW_RENDER',
    'high',
    'high',
    DEV_L,
    'analyzer:render@1',
  ),
  'TECH.RENDER.H1_ONLY_IN_DOM': technical(
    'RAW_RENDER',
    'medium',
    'medium',
    DEV_L,
    'analyzer:render@1',
  ),
  'TECH.RENDER.LINKS_ONLY_IN_DOM': technical(
    'RAW_RENDER',
    'high',
    'high',
    DEV_L,
    'analyzer:render@1',
  ),
  'TECH.RENDER.CANONICAL_DIFFERS': technical(
    'RAW_RENDER',
    'high',
    'high',
    DEV_M,
    'analyzer:render@1',
  ),
  'TECH.RENDER.METADATA_DIFFERS': technical(
    'RAW_RENDER',
    'medium',
    'medium',
    DEV_M,
    'analyzer:render@1',
  ),
  'TECH.RENDER.CONTENT_LOST_IN_DOM': technical(
    'RAW_RENDER',
    'medium',
    'medium',
    DEV_M,
    'analyzer:render@1',
  ),
  'TECH.RENDER.H1_LOST_IN_DOM': technical(
    'RAW_RENDER',
    'medium',
    'medium',
    DEV_M,
    'analyzer:render@1',
  ),
  'TECH.RENDER.HEADINGS_LOST_IN_DOM': technical(
    'RAW_RENDER',
    'low',
    'low',
    DEV_M,
    'analyzer:render@1',
  ),
  'TECH.RENDER.LINKS_LOST_IN_DOM': technical(
    'RAW_RENDER',
    'low',
    'medium',
    DEV_M,
    'analyzer:render@1',
  ),
  'TECH.RENDER.STRUCTURED_DATA_ONLY_IN_DOM': technical(
    'RAW_RENDER',
    'medium',
    'medium',
    DEV_M,
    'analyzer:render@1',
  ),

  // ── CP2 ───────────────────────────────────────────────────────────────────
  'TECH.HTTP.REDIRECT_LOOP': technical('HTTP', 'high', 'high', DEV_M, 'analyzer:http@2'),

  'TECH.HREFLANG.INVALID_VALUE': technical(
    'HREFLANG',
    'medium',
    'medium',
    DEV_S,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.DUPLICATE_VALUE': technical(
    'HREFLANG',
    'low',
    'low',
    DEV_S,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.MISSING_SELF': technical(
    'HREFLANG',
    'medium',
    'medium',
    DEV_S,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.MISSING_RECIPROCAL': technical(
    'HREFLANG',
    'medium',
    'medium',
    DEV_M,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.TARGET_NOT_OK': technical(
    'HREFLANG',
    'high',
    'medium',
    DEV_M,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.TARGET_NOT_INDEXABLE': technical(
    'HREFLANG',
    'medium',
    'medium',
    DEV_M,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.CANONICAL_CONFLICT': technical(
    'HREFLANG',
    'medium',
    'medium',
    DEV_M,
    'analyzer:hreflang@1',
  ),
  'TECH.HREFLANG.NO_X_DEFAULT': technical('HREFLANG', 'info', 'low', DEV_S, 'analyzer:hreflang@1'),

  'TECH.SOCIAL.OG_TITLE_MISSING': technical('SOCIAL', 'low', 'low', CONTENT_S, 'analyzer:social@1'),
  'TECH.SOCIAL.OG_DESCRIPTION_MISSING': technical(
    'SOCIAL',
    'low',
    'low',
    CONTENT_S,
    'analyzer:social@1',
  ),
  'TECH.SOCIAL.OG_IMAGE_MISSING': technical('SOCIAL', 'low', 'low', CONTENT_M, 'analyzer:social@1'),
  'TECH.SOCIAL.OG_URL_MISSING': technical('SOCIAL', 'info', 'low', DEV_S, 'analyzer:social@1'),
  'TECH.SOCIAL.OG_URL_MISMATCH': technical('SOCIAL', 'low', 'low', DEV_S, 'analyzer:social@1'),
  'TECH.SOCIAL.TWITTER_CARD_MISSING': technical(
    'SOCIAL',
    'info',
    'low',
    CONTENT_S,
    'analyzer:social@1',
  ),
  'TECH.SOCIAL.SHARED_OG_IMAGE': technical('SOCIAL', 'info', 'low', CONTENT_M, 'analyzer:social@1'),

  'TECH.IMAGES.ALT_MISSING': technical(
    'IMAGES',
    'medium',
    'medium',
    CONTENT_M,
    'analyzer:images@1',
  ),
  'TECH.IMAGES.NO_DIMENSIONS': technical('IMAGES', 'low', 'low', DEV_M, 'analyzer:images@1'),
  'TECH.IMAGES.DUPLICATE_ALT': technical('IMAGES', 'info', 'low', CONTENT_M, 'analyzer:images@1'),
  'TECH.IMAGES.EXCESSIVE_COUNT': technical('IMAGES', 'info', 'low', DEV_M, 'analyzer:images@1'),

  'TECH.HEADINGS.SKIPPED_LEVEL': technical(
    'HEADINGS',
    'low',
    'low',
    CONTENT_S,
    'analyzer:headings@2',
  ),
  'TECH.HEADINGS.EMPTY_HEADING': technical(
    'HEADINGS',
    'low',
    'low',
    CONTENT_S,
    'analyzer:headings@2',
  ),
  'TECH.HEADINGS.STARTS_BELOW_H1': technical(
    'HEADINGS',
    'info',
    'low',
    CONTENT_S,
    'analyzer:headings@2',
  ),
  'TECH.HEADINGS.REPEATED_HEADING': technical(
    'HEADINGS',
    'info',
    'low',
    CONTENT_M,
    'analyzer:headings@2',
  ),

  'TECH.HOST.HTTPS_UNAVAILABLE': technical('HOST', 'critical', 'high', DEV_M, 'analyzer:host@2'),
  'TECH.HOST.NO_HTTPS_REDIRECT': technical('HOST', 'medium', 'medium', DEV_S, 'analyzer:host@2'),
  'TECH.HOST.MULTIPLE_LIVE_VARIANTS': technical('HOST', 'high', 'high', DEV_M, 'analyzer:host@2'),

  'TECH.TLS.INVALID_CERTIFICATE': technical('TLS', 'critical', 'high', DEV_M, 'analyzer:tls@1'),
  'TECH.TLS.HOSTNAME_MISMATCH': technical('TLS', 'high', 'high', DEV_M, 'analyzer:tls@1'),
  'TECH.TLS.EXPIRING_SOON': technical('TLS', 'medium', 'medium', DEV_S, 'analyzer:tls@1'),

  'TECH.EXTERNAL_LINKS.BROKEN': technical(
    'EXTERNAL_LINKS',
    'medium',
    'medium',
    CONTENT_M,
    'analyzer:external_links@1',
  ),
  'TECH.EXTERNAL_LINKS.REDIRECT': technical(
    'EXTERNAL_LINKS',
    'info',
    'low',
    CONTENT_M,
    'analyzer:external_links@1',
  ),

  /**
   * R6. Every code below states something the page's own markup shows; the ones that compare
   * against the Top are only ever emitted when the Top of the same page type was actually
   * read, and the finding carries that denominator (`CONTENT_GAP_*`).
   */
  'CONTENT.STRUCTURE.NO_SUBHEADINGS': content(
    'STRUCTURE',
    'medium',
    'medium',
    CONTENT_M,
    'analyzer:content_structure@1',
  ),
  'CONTENT.STRUCTURE.OUTLINE_BROKEN': content(
    'STRUCTURE',
    'low',
    'low',
    CONTENT_S,
    'analyzer:content_structure@1',
  ),
  'CONTENT.VOLUME.BELOW_TOP': content(
    'VOLUME',
    'medium',
    'medium',
    CONTENT_L,
    'analyzer:content_volume@1',
  ),
  'CONTENT.FORMAT.PLAIN_TEXT_ONLY': content(
    'FORMAT',
    'low',
    'medium',
    CONTENT_M,
    'analyzer:content_format@1',
  ),
  'CONTENT.QUESTIONS.NOT_ANSWERED': content(
    'QUESTIONS',
    'medium',
    'medium',
    CONTENT_M,
    'analyzer:content_questions@1',
  ),
  'CONTENT.TOPICS.UNCOVERED_SUBTOPICS': content(
    'TOPICS',
    'high',
    'high',
    CONTENT_L,
    'analyzer:content_topics@1',
  ),
  'CONTENT.TOPICS.QUERY_TERMS_MISSING': content(
    'TOPICS',
    'medium',
    'medium',
    CONTENT_M,
    'analyzer:content_topics@1',
  ),
  'CONTENT.TRUST.UNATTRIBUTED': content(
    'TRUST',
    'low',
    'low',
    CONTENT_S,
    'analyzer:content_trust@1',
  ),
  'CONTENT.CTA.MISSING': content('CTA', 'medium', 'medium', CONTENT_S, 'analyzer:content_cta@1'),

  /**
   * R8. Each code states something the markup shows — a question with nothing under it, a
   * JSON-LD entity with no name, FAQ markup whose questions are not on the page. None of them
   * states how an AI search treats the page; the readings under them say "may", and the ones
   * drawn against the Top carry its denominator.
   */
  'GEO.ANSWERS.NO_DIRECT_ANSWER': geo('ANSWERS', 'low', 'low', CONTENT_S, 'analyzer:geo_answers@1'),
  'GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED': geo(
    'ANSWERS',
    'low',
    'medium',
    CONTENT_M,
    'analyzer:geo_answers@1',
  ),
  'GEO.FAQ.SCHEMA_NOT_VISIBLE': geo('FAQ', 'medium', 'medium', DEV_S, 'analyzer:geo_faq@1'),
  'GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING': geo(
    'STRUCTURED_DATA',
    'low',
    'medium',
    DEV_M,
    'analyzer:geo_schema@1',
  ),
  'GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY': geo(
    'STRUCTURED_DATA',
    'medium',
    'medium',
    DEV_S,
    'analyzer:geo_schema@1',
  ),
  'GEO.ENTITY.CONFLICTING_NAMES': geo('ENTITY', 'medium', 'medium', DEV_S, 'analyzer:geo_entity@1'),
  'GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE': geo('ENTITY', 'low', 'low', DEV_S, 'analyzer:geo_entity@1'),
  'GEO.CITABILITY.FEWER_FACTS_THAN_TOP': geo(
    'CITABILITY',
    'low',
    'medium',
    CONTENT_M,
    'analyzer:geo_citability@1',
  ),
  'GEO.TRUST.NO_ORGANIZATION_IDENTITY': geo('TRUST', 'low', 'low', DEV_S, 'analyzer:geo_trust@1'),
  /**
   * A commercial site whose markup never says what it sells at what price: no Product,
   * SoftwareApplication or Service carries an Offer on any page read. Held back where the
   * priced pages already raised `COMMERCIAL.OFFER_SCHEMA.MISSING` — one edit, one task.
   */
  'GEO.PRODUCT_SCHEMA.MISSING': geo(
    'STRUCTURED_DATA',
    'medium',
    'medium',
    DEV_S,
    'analyzer:geo_product@1',
  ),
  'GEO.LLMS_TXT.MISSING': geo('STRUCTURED_DATA', 'low', 'low', DEV_S, 'analyzer:geo_llms_txt@1'),

  /**
   * R9. Raised only past the policy's `poor` line, on a measured value — lab or field, each
   * named in the facts. The severity is the analyzer's to raise when real users (field) are
   * behind the number; the definition holds the lab default.
   */
  'PERFORMANCE.LCP.SLOW': performance('medium', 'high', DEV_L),
  'PERFORMANCE.INP.SLOW': performance('medium', 'high', DEV_L),
  'PERFORMANCE.CLS.HIGH': performance('medium', 'medium', DEV_M),
  'PERFORMANCE.TTFB.SLOW': performance('medium', 'medium', DEV_M),
  'PERFORMANCE.JS.HEAVY': performance('low', 'medium', DEV_L),
  'PERFORMANCE.IMAGE.HEAVY': performance('low', 'medium', DEV_M),

  /**
   * R4. Three different states of one question — "does this demand need two pages" — and they
   * are three codes rather than one with a parameter because they are three different edits
   * done by three different decisions. None of them is stated without a `serp_intent@1`
   * relation under it, and none is stated on a pair whose result pages were not both measured.
   */
  'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS': searchDemand(
    'LANDING',
    'medium',
    'medium',
    CONTENT_M,
    'analyzer:serp_intent@1',
  ),
  'SEARCH.INTENT.SEPARATE_ON_ONE_LANDING': searchDemand(
    'LANDING',
    'low',
    'medium',
    CONTENT_L,
    'analyzer:serp_intent@1',
  ),
  // A decision about what each page is for, not an edit: it belongs to whoever owns the semantics.
  'SEARCH.INTENT.TARGETING_UNCLEAR': searchDemand(
    'LANDING',
    'low',
    'low',
    { size: 'S', who: 'marketing' },
    'analyzer:serp_intent@1',
  ),
  /**
   * The site was checked in the result pages of its own confirmed demand and found in none of
   * them. It proves nothing about indexing — Top-50 is a window, not the index — and that is
   * exactly why it is a diagnostic task and not a conclusion: every content fix below it assumes
   * the pages can be found at all.
   */
  'SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP': searchDemand(
    'QUERY',
    'high',
    'high',
    { size: 'S', who: 'marketing' },
    'analyzer:search_visibility@1',
  ),

  /**
   * The index check found the key pages indexed, and the result pages of the site's own demand
   * still show none of them. Indexing is settled, so what is left is how well the pages answer
   * the queries — the level of wording, completeness and trust, not of the index.
   */
  'SEARCH.VISIBILITY.INDEXED_NOT_RANKING': searchDemand(
    'QUERY',
    'high',
    'high',
    { size: 'M', who: 'marketing' },
    'analyzer:search_visibility@1',
  ),

  /**
   * Asked of the engine directly with `site:`, `host:` and `url:`, with a control query that
   * answered — the one place the audit may say "not in the index" rather than "not in the Top".
   */
  'SEARCH.INDEX.NOT_INDEXED': searchDemand(
    'INDEXABILITY',
    'critical',
    'high',
    { size: 'S', who: 'marketing' },
    'analyzer:search_index@1',
  ),
  'SEARCH.INDEX.PARTIAL': searchDemand(
    'INDEXABILITY',
    'high',
    'high',
    { size: 'S', who: 'marketing' },
    'analyzer:search_index@1',
  ),
  /**
   * The head query spells a word in one alphabet and the landing's Title and H1 in the other
   * («ии» / «AI»). Stated only when the query's spelling carries more demand than the page's.
   */
  'SEARCH.WORDING.SCRIPT_MISMATCH': searchDemand(
    'LANDING',
    'medium',
    'medium',
    CONTENT_S,
    'analyzer:search_wording@1',
  ),
  /**
   * A landing no confirmed demand lands on. The fix is to re-aim it at live demand next to it,
   * never to delete it: the page is indexed, linked and cheap to repurpose.
   */
  'SEARCH.LANDING.NO_DEMAND': searchDemand(
    'LANDING',
    'medium',
    'medium',
    { size: 'M', who: 'marketing' },
    'analyzer:landing_demand@1',
  ),
  /**
   * A reader who typed the site's name is shown other sites going by the same name first. Only
   * stated with a namesake in the results: a new site below directories and reviews of itself
   * has an indexing or authority problem, not a brand one.
   */
  'SEARCH.BRAND.NOT_IN_TOP': searchDemand(
    'QUERY',
    'medium',
    'medium',
    { size: 'M', who: 'marketing' },
    'analyzer:search_brand@1',
  ),

  'TECH.TEMPLATES.UNCLASSIFIED_PAGES': technical(
    'TEMPLATES',
    'info',
    'low',
    DEV_S,
    'analyzer:templates@1',
  ),

  /**
   * Site signals. Each is stated only where the site profile expects the signal, only over
   * pages the audit actually read, and never as a ranking cause.
   */
  'TECH.ANALYTICS.NOT_DETECTED': siteSignal(
    'ANALYTICS',
    'low',
    'low',
    { size: 'S', who: 'marketing' },
    'analyzer:site_signals_analytics@1',
  ),
  'COMMERCIAL.PRICE.NOT_VISIBLE': siteSignal(
    'COMMERCIAL',
    'medium',
    'medium',
    { size: 'S', who: 'owner' },
    'analyzer:site_signals_commercial@1',
  ),
  'COMMERCIAL.PRICE.ONLY_AFTER_RENDER': siteSignal(
    'COMMERCIAL',
    'medium',
    'medium',
    DEV_M,
    'analyzer:site_signals_commercial@1',
  ),
  'COMMERCIAL.OFFER_SCHEMA.MISSING': siteSignal(
    'COMMERCIAL',
    'low',
    'low',
    DEV_S,
    'analyzer:site_signals_commercial@1',
  ),
  'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED': siteSignal(
    'LEGAL',
    'medium',
    'medium',
    { size: 'S', who: 'owner' },
    'analyzer:site_signals_trust@1',
  ),
  'TRUST.LEGAL.TERMS_NOT_FOUND': siteSignal(
    'LEGAL',
    'low',
    'medium',
    { size: 'M', who: 'owner' },
    'analyzer:site_signals_trust@1',
  ),
  'TRUST.LEGAL.PRIVACY_NOT_FOUND': siteSignal(
    'LEGAL',
    'low',
    'medium',
    { size: 'M', who: 'owner' },
    'analyzer:site_signals_trust@1',
  ),
  'TRUST.CONTACTS.NOT_FOUND': siteSignal(
    'CONTACTS',
    'low',
    'medium',
    { size: 'S', who: 'owner' },
    'analyzer:site_signals_trust@1',
  ),
  /** A support form or section is there; a phone, an address or a messenger is not. */
  'TRUST.CONTACTS.NO_DIRECT_CHANNEL': siteSignal(
    'CONTACTS',
    'low',
    'low',
    { size: 'S', who: 'owner' },
    'analyzer:site_signals_trust@1',
  ),
  'TRUST.SOCIAL_PROOF.NOT_FOUND': siteSignal(
    'SOCIAL_PROOF',
    'low',
    'low',
    CONTENT_M,
    'analyzer:site_signals_trust@1',
  ),
} as const satisfies Record<string, FindingDefinition>;

export type FindingCode = keyof typeof FINDING_DEFINITIONS;

export const FINDING_CODES = Object.keys(FINDING_DEFINITIONS) as FindingCode[];

export const isFindingCode = (value: string): value is FindingCode =>
  Object.prototype.hasOwnProperty.call(FINDING_DEFINITIONS, value);

export const findingDefinition = (code: FindingCode): FindingDefinition =>
  FINDING_DEFINITIONS[code];

export const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

/**
 * Where a problem sits in the order an SEO specialist works a site. Each level only pays off
 * once the ones below it are closed: nothing on a page matters while the page is out of the
 * index, and neither content nor markup matters while the robot is served an empty shell.
 * Severity says how bad a problem is on its own level; the tier says which level has to be
 * fixed first, and the client-facing order sorts by it before anything else.
 *
 * 0 measurability · 1 indexing · 2 what the robot is served · 3 structure and crawl ·
 * 4 match to demand · 5 completeness · 6 commercial and trust · 7 machine-readable markup ·
 * 8 brand · 9 hygiene · 10 speed.
 */
export type SeoTier = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export const SEO_TIERS = {
  'TECH.HTTP.CLIENT_ERROR': 1,
  'TECH.HTTP.SERVER_ERROR': 1,
  'TECH.HTTP.FETCH_FAILED': 1,
  'TECH.HTTP.REDIRECT_CHAIN': 3,
  'TECH.HTTP.EXCESSIVE_REDIRECTS': 1,
  'TECH.INDEXABILITY.NOINDEX': 1,
  'TECH.INDEXABILITY.ROBOTS_BLOCKED': 1,
  'TECH.INDEXABILITY.CONFLICTING_SIGNALS': 1,
  'TECH.INDEXABILITY.NOFOLLOW_PAGE': 9,
  'TECH.CANONICAL.MISSING': 2,
  'TECH.CANONICAL.POINTS_TO_OTHER': 2,
  'TECH.CANONICAL.TEMPLATE_COLLAPSED': 2,
  'TECH.CANONICAL.NON_200_TARGET': 2,
  'TECH.CANONICAL.INVALID': 2,
  'TECH.META.TITLE_MISSING': 2,
  'TECH.META.TITLE_EMPTY': 2,
  'TECH.META.TITLE_DUPLICATE': 4,
  'TECH.META.TITLE_TOO_LONG': 9,
  'TECH.META.TITLE_TOO_SHORT': 9,
  'TECH.META.DESCRIPTION_MISSING': 9,
  'TECH.META.DESCRIPTION_DUPLICATE': 9,
  'TECH.HEADINGS.H1_MISSING': 2,
  'TECH.HEADINGS.H1_MULTIPLE': 9,
  'TECH.ROBOTS.UNAVAILABLE': 3,
  'TECH.ROBOTS.NO_SITEMAP_DECLARATION': 3,
  'TECH.ROBOTS.SITEMAP_DECLARATION_UNREACHABLE': 3,
  'TECH.ROBOTS.IMPORTANT_URL_BLOCKED': 1,
  'TECH.SITEMAP.MISSING': 3,
  'TECH.SITEMAP.FETCH_FAILED': 3,
  'TECH.SITEMAP.INVALID_XML': 3,
  'TECH.SITEMAP.URL_NOT_OK': 3,
  'TECH.SITEMAP.URL_NOT_INDEXABLE': 3,
  'TECH.SITEMAP.PAGE_NOT_LISTED': 3,
  'TECH.SITEMAP.LASTMOD_UNIFORM': 3,
  'TECH.SITEMAP.TRUNCATED': 3,
  'TECH.LINKS.BROKEN_INTERNAL': 3,
  'TECH.LINKS.REDIRECTING_INTERNAL': 9,
  'TECH.LINKS.NOFOLLOW_INTERNAL': 9,
  'TECH.ARCHITECTURE.DEEP_PAGES': 3,
  'TECH.ARCHITECTURE.NO_INTERNAL_INLINKS': 3,
  'TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE': 9,
  'TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS': 3,
  'TECH.DUPLICATES.URL_VARIANTS': 3,
  'TECH.STRUCTURED_DATA.MALFORMED_JSON_LD': 7,
  'TECH.RENDER.CONTENT_ONLY_IN_DOM': 2,
  'TECH.RENDER.TITLE_ONLY_IN_DOM': 2,
  'TECH.RENDER.H1_ONLY_IN_DOM': 2,
  'TECH.RENDER.LINKS_ONLY_IN_DOM': 2,
  'TECH.RENDER.CANONICAL_DIFFERS': 2,
  'TECH.RENDER.METADATA_DIFFERS': 2,
  'TECH.RENDER.CONTENT_LOST_IN_DOM': 2,
  'TECH.RENDER.H1_LOST_IN_DOM': 2,
  'TECH.RENDER.HEADINGS_LOST_IN_DOM': 2,
  'TECH.RENDER.LINKS_LOST_IN_DOM': 2,
  'TECH.RENDER.STRUCTURED_DATA_ONLY_IN_DOM': 2,
  'TECH.HTTP.REDIRECT_LOOP': 1,
  'TECH.HREFLANG.INVALID_VALUE': 3,
  'TECH.HREFLANG.DUPLICATE_VALUE': 3,
  'TECH.HREFLANG.MISSING_SELF': 3,
  'TECH.HREFLANG.MISSING_RECIPROCAL': 3,
  'TECH.HREFLANG.TARGET_NOT_OK': 3,
  'TECH.HREFLANG.TARGET_NOT_INDEXABLE': 3,
  'TECH.HREFLANG.CANONICAL_CONFLICT': 3,
  'TECH.HREFLANG.NO_X_DEFAULT': 3,
  'TECH.SOCIAL.OG_TITLE_MISSING': 9,
  'TECH.SOCIAL.OG_DESCRIPTION_MISSING': 9,
  'TECH.SOCIAL.OG_IMAGE_MISSING': 9,
  'TECH.SOCIAL.OG_URL_MISSING': 9,
  'TECH.SOCIAL.OG_URL_MISMATCH': 9,
  'TECH.SOCIAL.TWITTER_CARD_MISSING': 9,
  'TECH.SOCIAL.SHARED_OG_IMAGE': 9,
  'TECH.IMAGES.ALT_MISSING': 9,
  'TECH.IMAGES.NO_DIMENSIONS': 9,
  'TECH.IMAGES.DUPLICATE_ALT': 9,
  'TECH.IMAGES.EXCESSIVE_COUNT': 9,
  'TECH.HEADINGS.SKIPPED_LEVEL': 9,
  'TECH.HEADINGS.EMPTY_HEADING': 9,
  'TECH.HEADINGS.STARTS_BELOW_H1': 9,
  'TECH.HEADINGS.REPEATED_HEADING': 9,
  'TECH.HOST.HTTPS_UNAVAILABLE': 1,
  'TECH.HOST.NO_HTTPS_REDIRECT': 3,
  'TECH.HOST.MULTIPLE_LIVE_VARIANTS': 3,
  'TECH.TLS.INVALID_CERTIFICATE': 1,
  'TECH.TLS.HOSTNAME_MISMATCH': 1,
  'TECH.TLS.EXPIRING_SOON': 9,
  'TECH.EXTERNAL_LINKS.BROKEN': 9,
  'TECH.EXTERNAL_LINKS.REDIRECT': 9,
  'CONTENT.STRUCTURE.NO_SUBHEADINGS': 5,
  'CONTENT.STRUCTURE.OUTLINE_BROKEN': 5,
  'CONTENT.VOLUME.BELOW_TOP': 5,
  'CONTENT.FORMAT.PLAIN_TEXT_ONLY': 5,
  'CONTENT.QUESTIONS.NOT_ANSWERED': 5,
  'CONTENT.TOPICS.UNCOVERED_SUBTOPICS': 5,
  'CONTENT.TOPICS.QUERY_TERMS_MISSING': 4,
  'CONTENT.TRUST.UNATTRIBUTED': 6,
  'CONTENT.CTA.MISSING': 5,
  'GEO.ANSWERS.NO_DIRECT_ANSWER': 7,
  'GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED': 7,
  'GEO.FAQ.SCHEMA_NOT_VISIBLE': 7,
  'GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING': 7,
  'GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY': 7,
  'GEO.ENTITY.CONFLICTING_NAMES': 7,
  'GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE': 7,
  'GEO.CITABILITY.FEWER_FACTS_THAN_TOP': 5,
  'GEO.TRUST.NO_ORGANIZATION_IDENTITY': 7,
  'GEO.PRODUCT_SCHEMA.MISSING': 7,
  'GEO.LLMS_TXT.MISSING': 7,
  'PERFORMANCE.LCP.SLOW': 10,
  'PERFORMANCE.INP.SLOW': 10,
  'PERFORMANCE.CLS.HIGH': 10,
  'PERFORMANCE.TTFB.SLOW': 10,
  'PERFORMANCE.JS.HEAVY': 10,
  'PERFORMANCE.IMAGE.HEAVY': 10,
  'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS': 4,
  'SEARCH.INTENT.SEPARATE_ON_ONE_LANDING': 4,
  'SEARCH.INTENT.TARGETING_UNCLEAR': 4,
  'SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP': 1,
  'SEARCH.VISIBILITY.INDEXED_NOT_RANKING': 4,
  'SEARCH.INDEX.NOT_INDEXED': 1,
  'SEARCH.INDEX.PARTIAL': 1,
  'SEARCH.BRAND.NOT_IN_TOP': 8,
  'SEARCH.WORDING.SCRIPT_MISMATCH': 4,
  'SEARCH.LANDING.NO_DEMAND': 4,
  'TECH.TEMPLATES.UNCLASSIFIED_PAGES': 9,
  'TECH.ANALYTICS.NOT_DETECTED': 0,
  'COMMERCIAL.PRICE.NOT_VISIBLE': 6,
  'COMMERCIAL.PRICE.ONLY_AFTER_RENDER': 2,
  'COMMERCIAL.OFFER_SCHEMA.MISSING': 7,
  'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED': 6,
  'TRUST.LEGAL.TERMS_NOT_FOUND': 6,
  'TRUST.LEGAL.PRIVACY_NOT_FOUND': 6,
  'TRUST.CONTACTS.NOT_FOUND': 6,
  'TRUST.CONTACTS.NO_DIRECT_CHANNEL': 6,
  'TRUST.SOCIAL_PROOF.NOT_FOUND': 6,
} as const satisfies Record<FindingCode, SeoTier>;

export const seoTierOf = (code: FindingCode): SeoTier => SEO_TIERS[code];

/**
 * R13 hardening. The edit a finding asks for, named. The action plan groups by this rather
 * than by `template_id + who` alone, because that key folded unrelated work into one task:
 * an hreflang set, a `robots.txt` rule and 38 images without dimensions are three different
 * changes to three different files, and a plan that calls them one task is a plan nobody can
 * hand to anybody.
 *
 * Two codes share a family only when one edit genuinely closes both — `MISSING_SELF` and
 * `MISSING_RECIPROCAL` are two symptoms of one broken hreflang set. The map is exhaustive by
 * construction: a new finding code has to declare which edit fixes it before it compiles.
 */
export const REMEDIATION_FAMILIES = {
  'TECH.HTTP.CLIENT_ERROR': 'http_status',
  'TECH.HTTP.SERVER_ERROR': 'http_status',
  'TECH.HTTP.FETCH_FAILED': 'http_status',
  'TECH.HTTP.REDIRECT_CHAIN': 'redirect_chains',
  'TECH.HTTP.EXCESSIVE_REDIRECTS': 'redirect_chains',
  'TECH.HTTP.REDIRECT_LOOP': 'redirect_chains',

  'TECH.INDEXABILITY.NOINDEX': 'indexability_directives',
  'TECH.INDEXABILITY.NOFOLLOW_PAGE': 'indexability_directives',
  'TECH.INDEXABILITY.CONFLICTING_SIGNALS': 'indexability_directives',
  'TECH.INDEXABILITY.ROBOTS_BLOCKED': 'robots_txt_rules',
  'TECH.ROBOTS.IMPORTANT_URL_BLOCKED': 'robots_txt_rules',
  'TECH.ROBOTS.UNAVAILABLE': 'robots_txt_availability',
  'TECH.ROBOTS.NO_SITEMAP_DECLARATION': 'robots_txt_sitemap_line',
  'TECH.ROBOTS.SITEMAP_DECLARATION_UNREACHABLE': 'robots_txt_sitemap_line',

  'TECH.CANONICAL.MISSING': 'canonical_tag',
  'TECH.CANONICAL.INVALID': 'canonical_tag',
  'TECH.CANONICAL.POINTS_TO_OTHER': 'canonical_tag',
  'TECH.CANONICAL.TEMPLATE_COLLAPSED': 'canonical_tag',
  'TECH.CANONICAL.NON_200_TARGET': 'canonical_tag',
  'TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE': 'url_variants',
  'TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS': 'internal_linking_structure',
  'TECH.DUPLICATES.URL_VARIANTS': 'url_variants',

  'TECH.META.TITLE_MISSING': 'title_tag',
  'TECH.META.TITLE_EMPTY': 'title_tag',
  'TECH.META.TITLE_TOO_LONG': 'title_tag',
  'TECH.META.TITLE_TOO_SHORT': 'title_tag',
  'TECH.META.TITLE_DUPLICATE': 'title_tag',
  'TECH.META.DESCRIPTION_MISSING': 'meta_description',
  'TECH.META.DESCRIPTION_DUPLICATE': 'meta_description',

  'TECH.HEADINGS.H1_MISSING': 'h1_tag',
  'TECH.HEADINGS.H1_MULTIPLE': 'h1_tag',
  'TECH.HEADINGS.SKIPPED_LEVEL': 'heading_outline',
  'TECH.HEADINGS.EMPTY_HEADING': 'heading_outline',
  'TECH.HEADINGS.STARTS_BELOW_H1': 'heading_outline',
  'TECH.HEADINGS.REPEATED_HEADING': 'heading_outline',

  'TECH.SITEMAP.MISSING': 'sitemap_file',
  'TECH.SITEMAP.FETCH_FAILED': 'sitemap_file',
  'TECH.SITEMAP.INVALID_XML': 'sitemap_file',
  'TECH.SITEMAP.LASTMOD_UNIFORM': 'sitemap_contents',
  'TECH.SITEMAP.TRUNCATED': 'sitemap_file',
  'TECH.SITEMAP.PAGE_NOT_LISTED': 'sitemap_contents',
  'TECH.SITEMAP.URL_NOT_OK': 'sitemap_contents',
  'TECH.SITEMAP.URL_NOT_INDEXABLE': 'sitemap_contents',

  'TECH.LINKS.BROKEN_INTERNAL': 'internal_link_targets',
  'TECH.LINKS.REDIRECTING_INTERNAL': 'internal_link_targets',
  'TECH.LINKS.NOFOLLOW_INTERNAL': 'internal_link_attributes',
  'TECH.ARCHITECTURE.DEEP_PAGES': 'internal_linking_structure',
  'TECH.ARCHITECTURE.NO_INTERNAL_INLINKS': 'internal_linking_structure',

  'TECH.STRUCTURED_DATA.MALFORMED_JSON_LD': 'structured_data_markup',

  'TECH.RENDER.TITLE_ONLY_IN_DOM': 'server_side_rendering',
  'TECH.RENDER.H1_ONLY_IN_DOM': 'server_side_rendering',
  'TECH.RENDER.CONTENT_ONLY_IN_DOM': 'server_side_rendering',
  'TECH.RENDER.LINKS_ONLY_IN_DOM': 'server_side_rendering',
  // Content the server sends and the client then removes: a hydration or routing defect, not
  // missing SSR, and fixed in a different place than the *_ONLY_IN_DOM family.
  'TECH.RENDER.CONTENT_LOST_IN_DOM': 'render_content_parity',
  'TECH.RENDER.H1_LOST_IN_DOM': 'render_content_parity',
  'TECH.RENDER.HEADINGS_LOST_IN_DOM': 'render_content_parity',
  'TECH.RENDER.LINKS_LOST_IN_DOM': 'render_content_parity',
  'TECH.RENDER.STRUCTURED_DATA_ONLY_IN_DOM': 'server_side_rendering',
  'TECH.RENDER.METADATA_DIFFERS': 'render_metadata_parity',
  'TECH.RENDER.CANONICAL_DIFFERS': 'render_metadata_parity',

  'TECH.HREFLANG.MISSING_SELF': 'hreflang_set',
  'TECH.HREFLANG.MISSING_RECIPROCAL': 'hreflang_set',
  'TECH.HREFLANG.INVALID_VALUE': 'hreflang_set',
  'TECH.HREFLANG.DUPLICATE_VALUE': 'hreflang_set',
  'TECH.HREFLANG.NO_X_DEFAULT': 'hreflang_set',
  'TECH.HREFLANG.TARGET_NOT_OK': 'hreflang_targets',
  'TECH.HREFLANG.TARGET_NOT_INDEXABLE': 'hreflang_targets',
  'TECH.HREFLANG.CANONICAL_CONFLICT': 'hreflang_targets',

  'TECH.SOCIAL.OG_TITLE_MISSING': 'open_graph_tags',
  'TECH.SOCIAL.OG_DESCRIPTION_MISSING': 'open_graph_tags',
  'TECH.SOCIAL.OG_URL_MISSING': 'open_graph_tags',
  'TECH.SOCIAL.OG_URL_MISMATCH': 'open_graph_tags',
  'TECH.SOCIAL.TWITTER_CARD_MISSING': 'open_graph_tags',
  'TECH.SOCIAL.OG_IMAGE_MISSING': 'open_graph_image',
  'TECH.SOCIAL.SHARED_OG_IMAGE': 'open_graph_image',

  'TECH.IMAGES.ALT_MISSING': 'image_alt_text',
  'TECH.IMAGES.DUPLICATE_ALT': 'image_alt_text',
  'TECH.IMAGES.NO_DIMENSIONS': 'image_dimensions',
  'TECH.IMAGES.EXCESSIVE_COUNT': 'image_payload',

  'TECH.HOST.HTTPS_UNAVAILABLE': 'host_scheme',
  'TECH.HOST.NO_HTTPS_REDIRECT': 'host_scheme',
  'TECH.HOST.MULTIPLE_LIVE_VARIANTS': 'host_variants',

  'TECH.TLS.INVALID_CERTIFICATE': 'tls_certificate',
  'TECH.TLS.HOSTNAME_MISMATCH': 'tls_certificate',
  'TECH.TLS.EXPIRING_SOON': 'tls_certificate',

  'TECH.EXTERNAL_LINKS.BROKEN': 'external_link_targets',
  'TECH.EXTERNAL_LINKS.REDIRECT': 'external_link_targets',

  'TECH.TEMPLATES.UNCLASSIFIED_PAGES': 'template_classification',

  'CONTENT.STRUCTURE.NO_SUBHEADINGS': 'content_structure',
  'CONTENT.STRUCTURE.OUTLINE_BROKEN': 'content_structure',
  'CONTENT.VOLUME.BELOW_TOP': 'content_depth',
  'CONTENT.FORMAT.PLAIN_TEXT_ONLY': 'content_formatting',
  'CONTENT.QUESTIONS.NOT_ANSWERED': 'content_questions',
  'CONTENT.TOPICS.UNCOVERED_SUBTOPICS': 'content_topic_coverage',
  'CONTENT.TOPICS.QUERY_TERMS_MISSING': 'content_query_wording',
  'CONTENT.TRUST.UNATTRIBUTED': 'content_attribution',
  'CONTENT.CTA.MISSING': 'content_cta',

  'GEO.ANSWERS.NO_DIRECT_ANSWER': 'answer_blocks',
  // The same question block closes both: the Top's questions and the cluster's own.
  'GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED': 'content_questions',
  'GEO.FAQ.SCHEMA_NOT_VISIBLE': 'faq_markup',
  'GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING': 'structured_data_entities',
  'GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY': 'structured_data_entities',
  'GEO.ENTITY.CONFLICTING_NAMES': 'structured_data_entities',
  'GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE': 'structured_data_entities',
  'GEO.CITABILITY.FEWER_FACTS_THAN_TOP': 'factual_blocks',
  'GEO.TRUST.NO_ORGANIZATION_IDENTITY': 'organization_identity',
  'GEO.PRODUCT_SCHEMA.MISSING': 'product_offer_markup',
  'GEO.LLMS_TXT.MISSING': 'llms_txt',

  'PERFORMANCE.LCP.SLOW': 'largest_paint_path',
  'PERFORMANCE.INP.SLOW': 'interaction_latency',
  'PERFORMANCE.CLS.HIGH': 'layout_stability',
  'PERFORMANCE.TTFB.SLOW': 'server_response',
  'PERFORMANCE.JS.HEAVY': 'javascript_payload',
  // The same edit as too many images on a page: fewer and lighter image bytes.
  'PERFORMANCE.IMAGE.HEAVY': 'image_payload',

  // R4. Three families, deliberately not one. Merging two landings, splitting one in two and
  // deciding what each is for are three different pieces of work with three different
  // "done"s; collapsing them because a content editor holds all three would hand that editor
  // one checkbox covering decisions that contradict each other.
  'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS': 'landing_intent_merge',
  'SEARCH.INTENT.SEPARATE_ON_ONE_LANDING': 'landing_intent_separation',
  'SEARCH.INTENT.TARGETING_UNCLEAR': 'landing_targeting_clarification',
  'SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP': 'search_visibility_check',
  'SEARCH.VISIBILITY.INDEXED_NOT_RANKING': 'search_ranking_gap',
  // Getting pages into the index is one piece of work however many of them are missing.
  'SEARCH.INDEX.NOT_INDEXED': 'search_indexing',
  'SEARCH.INDEX.PARTIAL': 'search_indexing',
  'SEARCH.BRAND.NOT_IN_TOP': 'brand_search',
  'SEARCH.WORDING.SCRIPT_MISMATCH': 'metadata_query_script',
  'SEARCH.LANDING.NO_DEMAND': 'landing_repurpose',

  'TECH.ANALYTICS.NOT_DETECTED': 'analytics_tags',
  'COMMERCIAL.PRICE.NOT_VISIBLE': 'pricing_visibility',
  'COMMERCIAL.PRICE.ONLY_AFTER_RENDER': 'pricing_server_render',
  'COMMERCIAL.OFFER_SCHEMA.MISSING': 'offer_markup',
  'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED': 'operator_identity',
  // One legal-documents pass publishes both: the offer and the privacy policy are drafted and
  // linked from the footer together.
  'TRUST.LEGAL.TERMS_NOT_FOUND': 'legal_documents',
  'TRUST.LEGAL.PRIVACY_NOT_FOUND': 'legal_documents',
  'TRUST.CONTACTS.NOT_FOUND': 'contact_details',
  'TRUST.CONTACTS.NO_DIRECT_CHANNEL': 'contact_details',
  'TRUST.SOCIAL_PROOF.NOT_FOUND': 'social_proof',
} as const satisfies Record<FindingCode, string>;

export type RemediationFamily = (typeof REMEDIATION_FAMILIES)[FindingCode];

export const remediationFamilyOf = (code: FindingCode): string => REMEDIATION_FAMILIES[code];

/**
 * Edits that decide whether a URL is served, indexed or rendered as the page at all. Only work
 * of this kind can make another edit on the same pages premature, so an analyst's "do X after
 * Y" is carried into the plan when Y is one of these and the two touch the same pages — and
 * not when Y is image dimensions and X is a Title, which share a template and nothing else.
 */
export const PREREQUISITE_FAMILIES: ReadonlySet<string> = new Set<RemediationFamily>([
  'http_status',
  'redirect_chains',
  'indexability_directives',
  'robots_txt_rules',
  'canonical_tag',
  'url_variants',
  'host_scheme',
  'host_variants',
  'server_side_rendering',
]);

/**
 * Codes that make a page unavailable to the index at all. Only these justify the structural
 * "content work waits for the indexing work" dependency: a missing canonical or a broken
 * hreflang target changes which URL is preferred, not whether the page exists, and treating
 * it as a blocker invented an order nobody could check.
 */
export const INDEX_BLOCKING_CODES: ReadonlySet<string> = new Set<FindingCode>([
  'TECH.INDEXABILITY.NOINDEX',
  'TECH.INDEXABILITY.ROBOTS_BLOCKED',
  'TECH.INDEXABILITY.CONFLICTING_SIGNALS',
  'TECH.ROBOTS.IMPORTANT_URL_BLOCKED',
  'TECH.HTTP.CLIENT_ERROR',
  'TECH.HTTP.SERVER_ERROR',
  'TECH.HTTP.FETCH_FAILED',
  'TECH.HTTP.REDIRECT_LOOP',
]);
