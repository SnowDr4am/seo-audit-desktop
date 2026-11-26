/**
 * Which URLs of a site carry its search demand or its commercial and legal weight, read off
 * the URL alone. It has to work before a single page is fetched: the crawl spends its budget
 * on these pages first, and the render sample chooses among them before CLASSIFY has run.
 */
export const KEY_PAGES_VERSION = 'key_pages@1';

export const KEY_PAGE_KINDS = [
  'seo_landing',
  'language_root',
  'pricing',
  'legal',
  'contact',
  'about',
] as const;
export type KeyPageKind = (typeof KEY_PAGE_KINDS)[number];

export type KeyPagePolicy = {
  version: string;
  /**
   * Share of the crawl budget reserved for key pages ahead of pattern rotation. The rest still
   * buys a representative of every template, which is what the systemic findings are built on:
   * sixty percent of a 40-page quick crawl is 24 pages — a bilingual site's own-language
   * landings plus one of each commercial and legal page — with 16 left for template breadth.
   */
  crawlLaneShare: number;
  /**
   * Most lane slots a non-landing kind may take. A site with ten legal documents must not push
   * its landings out of the lane; one or two of each is what the trust and pricing checks read.
   */
  laneKindCaps: Partial<Record<KeyPageKind, number>>;
  /** Order in which kinds take the reserved lane and the render budget. */
  kindRank: Record<KeyPageKind, number>;
  localeSegment: RegExp;
  pricingSegment: RegExp;
  legalSegment: RegExp;
  contactSegment: RegExp;
  aboutSegment: RegExp;
  /** Sections whose children are listings, posts, accounts or app screens — never landings. */
  nonLandingSegment: RegExp;
  /**
   * A single-word slug at the root (`/examples`, `/studio`) is as often a listing or an app
   * screen as a landing, so a root landing needs a multi-word slug. Under a language prefix
   * (`/ru/ai-avatar`) the prefix itself says the page is a localized entry point.
   */
  minRootSlugWords: number;
};

export const keyPagePolicy: KeyPagePolicy = {
  version: KEY_PAGES_VERSION,
  crawlLaneShare: 0.6,
  laneKindCaps: { language_root: 2, pricing: 2, legal: 3, contact: 1, about: 1 },
  kindRank: {
    seo_landing: 0,
    pricing: 1,
    language_root: 2,
    legal: 3,
    contact: 4,
    about: 5,
  },
  localeSegment: /^[a-z]{2}(?:-[a-z]{2})?$/i,
  pricingSegment: /^(pricing|prices?|tariffs?|plans?|subscription|billing|tarify|ceny)$/i,
  legalSegment:
    /^(privacy|privacy-policy|terms|terms-of-service|terms-of-use|offer|oferta|public-offer|legal|policy|cookies?|agreement|disclaimer|requisites|rekvizity|licen[cs]e)$/i,
  contactSegment: /^(contacts?|contact-us|kontakty)$/i,
  aboutSegment: /^(about|about-us|company|o-nas|o-kompanii)$/i,
  nonLandingSegment:
    /^(blog|news|articles?|journal|posts?|insights|category|categories|tags?|page|authors?|login|signin|sign-in|signup|sign-up|register|auth|logout|account|profile|password|reset|cart|checkout|basket|search|api|admin|feed|rss|amp|static|assets|cdn|dashboard|app|studio|presets?|examples?|gallery|catalog|catalogue|shop|products?|items?|faq|help|support|sitemap)$/i,
  minRootSlugWords: 2,
};
