/**
 * Deterministic page-type taxonomy (ADR-0016). Kept intentionally generic: a site-specific
 * label such as "preset" is a *template*, not a page type — the template carries the URL
 * pattern that makes it recognisable, while the type says what kind of document it is.
 */
export const PAGE_TYPES = [
  'home',
  'landing',
  'category',
  'product',
  'blog_listing',
  'article',
  'pricing',
  'legal',
  'auth',
  'pagination',
  'utility',
  'unknown',
] as const;

export type PageTypeId = (typeof PAGE_TYPES)[number];

/**
 * @2 reads the page body as well as its URL and schema: a form and an anchor that starts the
 * product ("попробовать", "загрузить") vote for `landing`. A tool page at a flat slug with no
 * schema gave @1 nothing to go on, which is why so many ranking competitor pages came back
 * `unknown`.
 */
export const CLASSIFICATION_VERSION = 'classify@2';

/**
 * An anchor that starts using the product rather than reading about it. Shared by the page
 * classifier and the competitor profile's `primary_cta`, so "this page offers the tool" is one
 * test, not two drifting copies.
 */
export const TOOL_ACTION_ANCHOR =
  /(начать|попробовать|создать|сгенерировать|загрузить|оставить заявку|заказать|получить доступ|зарегистр|start|get started|try)/i;

export type ClassificationPolicy = {
  version: string;
  /**
   * Blended confidence: half "how far ahead of the runner-up" and half "how much of all the
   * signal the winner holds". Below it the honest answer is `unknown` (CP2 § 3).
   */
  minConfidence: number;
  /** How far the winner must be ahead of the single closest rival: top / (top + second). */
  minDominance: number;
  /** How much of the *total* signal weight the winner must hold, so noise cannot win. */
  minShare: number;
  /** Signal weight a page must gather before any type is claimed at all. */
  minScore: number;
  /** Share of a template's pages that must agree before the template adopts a type. */
  templateMajority: number;
};

export const classificationPolicy: ClassificationPolicy = {
  version: CLASSIFICATION_VERSION,
  minConfidence: 0.5,
  minDominance: 0.55,
  minShare: 0.4,
  minScore: 1.5,
  templateMajority: 0.5,
};
