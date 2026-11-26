import { classificationPolicy, TOOL_ACTION_ANCHOR, type PageTypeId } from '@scanner/config';
import type { HtmlExtraction } from '../html/extract.js';

export type ClassificationInput = {
  url: string;
  depth: number | null;
  isSeed: boolean;
  schemaTypes: string[];
  wordCount: number;
  headingCount: number;
  internalLinks: number;
  hasRaw: boolean;
  /** `<form>` elements in the page body, chrome excluded (`bodySignalsOf`). */
  bodyForms?: number;
  /** An anchor that starts using the product rather than reading about it. */
  toolAction?: boolean;
};

/**
 * The body half of the input, read the same way for the audited site's pages and for a
 * competitor's: one classifier has to see one kind of evidence on both sides.
 */
export const bodySignalsOf = (
  extraction: HtmlExtraction,
): Pick<ClassificationInput, 'bodyForms' | 'toolAction'> => ({
  bodyForms: extraction.contentBody.forms,
  toolAction: extraction.links.some((link) => TOOL_ACTION_ANCHOR.test(link.anchor)),
});

export type Classification = {
  pageType: PageTypeId;
  confidence: number;
  /** Stable codes, translated in the UI — never free text and never model output. */
  reasons: string[];
  scores: Partial<Record<PageTypeId, number>>;
};

type Signal = { type: PageTypeId; weight: number; reason: string };

const LANGUAGE_ROOT = /^\/[a-z]{2}(-[a-z]{2})?$/i;

const SEGMENT_RULES: { pattern: RegExp; type: PageTypeId; weight: number; reason: string }[] = [
  {
    pattern:
      /^(login|signin|sign-in|signup|sign-up|register|auth|logout|account|profile|password|reset)$/i,
    type: 'auth',
    weight: 2.5,
    reason: 'url.auth_segment',
  },
  {
    pattern:
      /^(privacy|terms|offer|oferta|legal|policy|cookies?|agreement|disclaimer|licen[cs]e)$/i,
    type: 'legal',
    weight: 2.5,
    reason: 'url.legal_segment',
  },
  {
    pattern: /^(pricing|price|prices|tariffs?|plans?|subscription|billing)$/i,
    type: 'pricing',
    weight: 3,
    reason: 'url.pricing_segment',
  },
  {
    pattern: /^(category|categories|tag|tags|rubric|topics?|section)$/i,
    type: 'category',
    weight: 1.5,
    reason: 'url.category_segment',
  },
  {
    pattern: /^(products?|item|items|catalog|catalogue|shop|goods)$/i,
    type: 'product',
    weight: 1.2,
    reason: 'url.product_segment',
  },
  {
    pattern:
      /^(search|cart|checkout|basket|404|error|sitemap|contacts?|about|faq|help|support|thanks|thank-you)$/i,
    type: 'utility',
    weight: 1.5,
    reason: 'url.utility_segment',
  },
  { pattern: /^page$/i, type: 'pagination', weight: 2, reason: 'url.pagination_segment' },
];

const BLOG_ROOTS = /^(blog|news|articles?|journal|posts?|insights)$/i;
const LISTING_SUBSECTIONS = /^(category|categories|tag|tags|page|topics?)$/i;

const SCHEMA_RULES: { pattern: RegExp; type: PageTypeId; weight: number; reason: string }[] = [
  {
    pattern: /^(Article|BlogPosting|NewsArticle|TechArticle|Report|ScholarlyArticle)$/,
    type: 'article',
    weight: 2.5,
    reason: 'schema.article',
  },
  {
    pattern: /^(Product|IndividualProduct|Offer|ProductGroup)$/,
    type: 'product',
    weight: 2,
    reason: 'schema.product',
  },
  {
    pattern: /^(CollectionPage|ItemList)$/,
    type: 'category',
    weight: 1,
    reason: 'schema.collection',
  },
  {
    pattern: /^(CollectionPage|Blog)$/,
    type: 'blog_listing',
    weight: 0.5,
    reason: 'schema.collection',
  },
  { pattern: /^(FAQPage|HowTo|Service)$/, type: 'landing', weight: 0.5, reason: 'schema.landing' },
  { pattern: /^AboutPage$/, type: 'utility', weight: 1.5, reason: 'schema.about' },
  { pattern: /^ContactPage$/, type: 'utility', weight: 2, reason: 'schema.contact' },
  {
    pattern: /^(SoftwareApplication|WebApplication)$/,
    type: 'landing',
    weight: 0.3,
    reason: 'schema.software',
  },
];

/** A listing looks like many headings and many links wrapped around little prose. */
const LISTING_MAX_WORDS = 600;
const LISTING_MIN_LINKS = 30;
const LISTING_MIN_HEADINGS = 3;
const LONG_FORM_WORDS = 800;

function collectSignals(input: ClassificationInput): Signal[] {
  const signals: Signal[] = [];
  let path = '/';
  let query = '';
  try {
    const parsed = new URL(input.url);
    path = parsed.pathname.replace(/\/+$/, '');
    query = parsed.search;
  } catch {
    /* an unparseable URL simply contributes no URL signal */
  }
  const segments = path.split('/').filter((part) => part !== '');

  if (segments.length === 0) signals.push({ type: 'home', weight: 2.5, reason: 'url.root' });
  else if (segments.length === 1 && LANGUAGE_ROOT.test(`/${segments[0]}`)) {
    signals.push({ type: 'home', weight: 2.5, reason: 'url.language_root' });
  }
  if (input.isSeed) signals.push({ type: 'home', weight: 1, reason: 'crawl.entry_url' });
  if (input.depth === 0 && segments.length === 0) {
    signals.push({ type: 'home', weight: 1, reason: 'crawl.depth_zero' });
  }

  for (const segment of segments) {
    for (const rule of SEGMENT_RULES) {
      if (rule.pattern.test(segment)) {
        signals.push({ type: rule.type, weight: rule.weight, reason: rule.reason });
      }
    }
  }

  const blogIndex = segments.findIndex((segment) => BLOG_ROOTS.test(segment));
  if (blogIndex !== -1) {
    const rest = segments.slice(blogIndex + 1);
    if (rest.length === 0) {
      signals.push({ type: 'blog_listing', weight: 2.5, reason: 'url.blog_root' });
    } else if (rest.every((segment) => !LISTING_SUBSECTIONS.test(segment)) && rest.length === 1) {
      signals.push({ type: 'article', weight: 1.5, reason: 'url.blog_entry' });
    } else {
      signals.push({ type: 'blog_listing', weight: 0.5, reason: 'url.blog_section' });
    }
  }

  if (/(^|[?&])page=\d+/.test(query) || /^\d+$/.test(segments[segments.length - 1] ?? '')) {
    signals.push({ type: 'pagination', weight: 1.5, reason: 'url.pagination_value' });
  }

  for (const type of input.schemaTypes) {
    for (const rule of SCHEMA_RULES) {
      if (rule.pattern.test(type)) {
        signals.push({ type: rule.type, weight: rule.weight, reason: rule.reason });
      }
    }
  }

  const listingShape =
    input.hasRaw &&
    input.wordCount < LISTING_MAX_WORDS &&
    input.internalLinks >= LISTING_MIN_LINKS &&
    input.headingCount >= LISTING_MIN_HEADINGS;
  if (listingShape) {
    // A blog index *is* a listing, so the shape must not vote for a competing type: when
    // the URL already says which kind of listing this is, the shape agrees with it.
    const blogRoot = signals.some((signal) => signal.reason === 'url.blog_root');
    signals.push({
      type: blogRoot ? 'blog_listing' : 'category',
      weight: 0.8,
      reason: 'content.listing_shape',
    });
  }
  // A tool page: something to fill in and a button that starts it. Neither alone reaches the
  // bar — a newsletter form in an article, a "try" link in a footer — and a listing's filter
  // form is not a tool.
  if (input.hasRaw && !listingShape && (input.bodyForms ?? 0) > 0) {
    signals.push({ type: 'landing', weight: 1, reason: 'content.body_form' });
  }
  if (input.hasRaw && input.toolAction === true) {
    signals.push({ type: 'landing', weight: 0.5, reason: 'content.tool_action' });
  }
  if (input.hasRaw && input.wordCount >= LONG_FORM_WORDS) {
    const marketing = input.schemaTypes.some((type) => /^(FAQPage|HowTo|Service)$/.test(type));
    signals.push(
      marketing
        ? { type: 'landing', weight: 1, reason: 'content.long_form_with_faq' }
        : { type: 'article', weight: 0.5, reason: 'content.long_form' },
    );
  }

  return signals;
}

/**
 * Deterministic page-type classification (CP2 § 3). No model is involved: signals are added
 * up, and when they do not agree strongly enough the answer is `unknown` with the reasons
 * attached, which is a better report line than a confident guess.
 */
export function classifyPage(input: ClassificationInput): Classification {
  const signals = collectSignals(input);
  const scores = new Map<PageTypeId, number>();
  const reasonsByType = new Map<PageTypeId, Set<string>>();

  for (const signal of signals) {
    scores.set(signal.type, (scores.get(signal.type) ?? 0) + signal.weight);
    const bucket = reasonsByType.get(signal.type) ?? new Set<string>();
    bucket.add(signal.reason);
    reasonsByType.set(signal.type, bucket);
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const total = ranked.reduce((sum, [, value]) => sum + value, 0);
  const asRecord = Object.fromEntries(ranked) as Partial<Record<PageTypeId, number>>;

  const top = ranked[0];
  if (top === undefined || total === 0) {
    return {
      pageType: 'unknown',
      confidence: 0,
      reasons: ['classify.no_signal'],
      scores: asRecord,
    };
  }

  const runnerUp = ranked[1]?.[1] ?? 0;
  // Two independent questions: is the winner clearly ahead of its closest rival, and does it
  // hold enough of the total signal that the answer is not just the loudest of many voices.
  const dominance = top[1] / (top[1] + runnerUp);
  const share = top[1] / total;
  const confidence = Number(((dominance + share) / 2).toFixed(3));

  if (
    top[1] < classificationPolicy.minScore ||
    dominance < classificationPolicy.minDominance ||
    share < classificationPolicy.minShare ||
    confidence < classificationPolicy.minConfidence
  ) {
    return {
      pageType: 'unknown',
      confidence,
      reasons: ['classify.signals_disagree', ...[...(reasonsByType.get(top[0]) ?? [])].sort()],
      scores: asRecord,
    };
  }

  return {
    pageType: top[0],
    confidence,
    reasons: [...(reasonsByType.get(top[0]) ?? [])].sort(),
    scores: asRecord,
  };
}
