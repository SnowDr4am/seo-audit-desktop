import type { PageTypeId } from '../site/classification.js';

/**
 * R8 GEO/AEO. What the analysis may count as a signal of machine readability, and when it
 * may say anything at all. Every number here decides whether a line of the report is a
 * measurement or silence; none of them is a claim about what an AI search will show.
 */
export const GEO_POLICY_VERSION = 'geo_aeo@1';
/**
 * `@2` holds a direct answer to a real bar: a question detected by its opener, and under it a
 * block of prose or a list with substance. `@1` accepted three words, so every card heading
 * of a blog listing with a one-line teaser under it read as a question answered directly.
 */
export const GEO_SIGNALS_VERSION = 'geo_signals@2';

export type GeoPolicy = {
  version: string;
  /** Words the whole section under a question needs before anything there counts at all. */
  directAnswerMinWords: number;
  /** Words the first prose block needs to be a stated answer rather than a teaser or label. */
  directAnswerMinProseWords: number;
  /** Words a list or table answer needs across the section. */
  directAnswerMinListWords: number;
  /** An accordion states its question explicitly, so a shorter answer under it still counts. */
  accordionAnswerMinWords: number;
  /** Share of the first block's words inside links past which it is navigation, not an answer. */
  answerMaxLinkShare: number;
  /** Words past which the answer is buried in a paragraph rather than stated. */
  directAnswerMaxWords: number;
  /** A first body paragraph at most this long summarises the page. */
  leadSummaryMaxWords: number;
  /** Share of a cluster question's subject words a page question must carry to be the same question. */
  questionMatch: number;
  /** Numbers with a unit, prices or sizes before a page counts as stating facts. */
  minNumericFacts: number;
  maxQuestionsPerPage: number;
  maxClusterQuestions: number;
  maxEntitiesPerPage: number;
  /** Share of compared Top domains that must show a signal before its absence here is stated. */
  prevalence: number;
};

export const geoPolicy: GeoPolicy = {
  version: GEO_POLICY_VERSION,
  directAnswerMinWords: 3,
  directAnswerMinProseWords: 12,
  directAnswerMinListWords: 6,
  accordionAnswerMinWords: 5,
  answerMaxLinkShare: 0.5,
  directAnswerMaxWords: 80,
  leadSummaryMaxWords: 60,
  questionMatch: 0.6,
  minNumericFacts: 3,
  maxQuestionsPerPage: 12,
  maxClusterQuestions: 8,
  maxEntitiesPerPage: 10,
  prevalence: 0.5,
};

/** Words that make a phrase a question and say nothing about its subject. */
export const QUESTION_WORDS: readonly string[] = [
  'почему',
  'зачем',
  'когда',
  'где',
  'можно',
  'нужно',
  'чем',
  'кому',
  'куда',
  'какие',
  'каких',
  'how',
  'what',
  'why',
  'when',
  'where',
  'which',
  'can',
  'does',
];

export const ARTICLE_TYPES: readonly string[] = [
  'Article',
  'BlogPosting',
  'NewsArticle',
  'TechArticle',
  'ScholarlyArticle',
  'Report',
];

export const PRODUCT_TYPES: readonly string[] = ['Product', 'ProductGroup', 'IndividualProduct'];

export const ORGANIZATION_TYPES: readonly string[] = [
  'Organization',
  'Corporation',
  'LocalBusiness',
  'OnlineStore',
  'Store',
  'NewsMediaOrganization',
  'EducationalOrganization',
];

/**
 * The only page types whose missing markup is stated. An article with no `Article`, a product
 * card with no `Product`: the document type says what the entity is, and the markup that names
 * it is absent. A landing page, a category or a home page may carry any of several types or
 * none, and "add schema" there would be schema for the sake of a count.
 */
export const EXPECTED_SCHEMA_BY_PAGE_TYPE: Partial<Record<PageTypeId, readonly string[]>> = {
  article: ARTICLE_TYPES,
  product: PRODUCT_TYPES,
};

/**
 * Properties without which an entity has no identity to be cited by: each inner list is
 * "one of these". Recommended-but-optional fields are deliberately absent — their absence is
 * not a defect this audit can prove.
 */
export const CRITICAL_SCHEMA_FIELDS: Record<string, readonly (readonly string[])[]> = {
  Product: [['name']],
  ProductGroup: [['name']],
  SoftwareApplication: [['name']],
  WebApplication: [['name']],
  Service: [['name']],
  Organization: [['name']],
  Corporation: [['name']],
  LocalBusiness: [['name']],
  Person: [['name']],
  Article: [['headline', 'name']],
  BlogPosting: [['headline', 'name']],
  NewsArticle: [['headline', 'name']],
  TechArticle: [['headline', 'name']],
};

/** An offer the page declares must state what it costs and in what currency. */
export const OFFER_CRITICAL_FIELDS: readonly (readonly string[])[] = [
  ['price', 'lowPrice'],
  ['priceCurrency'],
];

/**
 * A number with a unit, a price or a size: the kind of statement a reader — or an answer
 * engine — can quote. `\b` never matches after a Cyrillic letter, so the boundary is written out.
 */
export const NUMERIC_FACT_PATTERN =
  /\d[\d.,]*\s?(?:%|₽|\$|€|руб\.?|р\.|мб|гб|кб|mb|gb|kb|px|пикс|сек|мин|час(?:а|ов)?|дн(?:я|ей)?|шт|кг|мм|см|fps|dpi|мп)(?=[\s.,;:!?)]|$)/giu;

export const FILE_FORMAT_PATTERN =
  /(?:^|[\s(,./])(jpe?g|png|webp|gif|svg|heic|tiff?|bmp|pdf|docx?|xlsx?|pptx?|csv|mp4|mov|avi|mkv|webm|mp3|wav|zip)(?=[\s.,;:!?)/]|$)/giu;
