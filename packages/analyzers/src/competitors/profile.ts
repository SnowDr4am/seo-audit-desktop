import {
  commercialFactorSpecs,
  contentTopicSpecs,
  pageRoleSpecs,
  PRICE_PATTERN,
  TOOL_ACTION_ANCHOR,
  type CommercialFactor,
  type CompetitorPageRole,
  type ContentTopic,
} from '@scanner/config';
import type { CompetitorPageProfile, FactorObservation } from '@scanner/report-schema';
import type { HtmlExtraction } from '../html/extract.js';
import { measureGeo } from '../content/geoMeasure.js';
import { bodySignalsOf, classifyPage } from '../site/classify.js';
import type { PageEvidence } from './classify.js';

/**
 * @3 adds the document type, decided by the same `classify@1` the audited site's own pages
 * go through. It is what makes "8 of 10 cards state a price" sayable instead of "8 of 10
 * pages, whatever they were" (R5).
 *
 * @4 adds the body counts. A page's word count includes its menu and its footer, which are
 * the same on every page of that domain; comparing two sites on it compares their navigation
 * as much as their content (R6).
 *
 * @5 adds the GEO/AEO signals, measured by `measureGeo` — the function that reads the audited
 * pages — so the R8 benchmark compares two measurements made the same way.
 */
export const COMPETITOR_PROFILE_VERSION = 'competitor_profile@5';

export type ProfileInput = {
  url: string;
  domain: string;
  isTarget: boolean;
  role: CompetitorPageRole;
  clusterId: string | null;
  query: string | null;
  rank: number | null;
  fetchedAt: string | null;
  httpStatus: number | null;
  fromRendered: boolean;
  extraction: HtmlExtraction;
};

const MAX_HEADINGS = 40;
const MAX_PRICE_SAMPLES = 5;
const MAX_RELATED_LINKS = 24;
/** Enough visible text for silence to be meaningful; below it every factor stays `unknown`. */
export const MIN_TEXT_CHARS_FOR_ABSENCE = 200;

/**
 * Whether the page said enough for its silence to be evidence at all. A page below this is
 * not a page without a price — it is a page we did not manage to read (CP4 calibration § 4).
 */
export const isReadableProfile = (profile: CompetitorPageProfile): boolean =>
  profile.error_code === null && profile.text_chars >= MIN_TEXT_CHARS_FOR_ABSENCE;

const VIDEO_HOST = /(youtube\.com|youtu\.be|vimeo\.com|rutube\.ru|vk\.com\/video)/i;

const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

const resolve = (href: string, base: string): string | null => {
  try {
    const url = new URL(href, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
};

/** Roles a link's href or anchor promises. First match wins; `other` means "not worth a call". */
export const roleOfLink = (href: string, anchor: string): CompetitorPageRole => {
  const path = (() => {
    try {
      return new URL(href).pathname.toLowerCase();
    } catch {
      return href.toLowerCase();
    }
  })();
  const label = anchor.toLowerCase();
  for (const spec of pageRoleSpecs) {
    if (spec.href.test(path) || spec.anchor.test(label)) return spec.role;
  }
  return 'other';
};

const observe = (present: boolean, evidence: string[], readable: boolean): FactorObservation =>
  present
    ? { state: 'present', evidence }
    : readable
      ? { state: 'absent', evidence: [] }
      : { state: 'unknown', evidence: [] };

/**
 * `competitor_profile@1`. Reduces one downloaded document to the handful of facts a
 * comparison can be built from. It is deliberately small: the full HTML never leaves the
 * crawler, is never persisted and is never sent to a model (CP4 § 6, § 11).
 */
export function buildPageProfile(input: ProfileInput): CompetitorPageProfile {
  const extraction = input.extraction;
  const headings = extraction.headings
    .filter((heading) => !heading.empty)
    .slice(0, MAX_HEADINGS)
    .map((heading) => ({ level: heading.level, text: heading.text }));

  const headingText = headings
    .map((heading) => heading.text)
    .join(' \n ')
    .toLowerCase();
  const visibleText = extraction.visibleText.toLowerCase();
  const readable = extraction.textChars >= MIN_TEXT_CHARS_FOR_ABSENCE;

  const links = extraction.links
    .map((link) => ({ ...link, resolved: resolve(link.href, input.url) }))
    .filter((link): link is typeof link & { resolved: string } => link.resolved !== null);

  const pageHost = hostOf(input.url);
  const internal = links.filter((link) => hostOf(link.resolved) === pageHost);
  const externalDomains = new Set(
    links.map((link) => hostOf(link.resolved)).filter((host) => host !== '' && host !== pageHost),
  );

  const anchorText = links
    .map((link) => link.anchor)
    .join(' ')
    .toLowerCase();
  const hrefText = internal.map((link) => link.resolved.toLowerCase()).join(' ');
  const schemaTypes = new Set(extraction.structuredData.types);

  const commercial: Partial<Record<CommercialFactor, FactorObservation>> = {};
  for (const spec of commercialFactorSpecs) {
    const evidence: string[] = [];
    for (const rule of spec.rules) {
      if (rule.text !== undefined) {
        // A fresh regex per test: the shared price pattern is global and would otherwise
        // carry `lastIndex` from one page into the next.
        const pattern = new RegExp(rule.text.source, rule.text.flags.replace('g', ''));
        if (pattern.test(`${headingText} ${anchorText} ${visibleText}`)) evidence.push(rule.code);
      }
      if (rule.href !== undefined && rule.href.test(hrefText)) evidence.push(rule.code);
      if (rule.schema !== undefined && rule.schema.some((type) => schemaTypes.has(type))) {
        evidence.push(rule.code);
      }
    }
    commercial[spec.factor] = observe(
      evidence.length > 0,
      [...new Set(evidence)],
      readable || !spec.requiresText,
    );
  }

  const content: Partial<Record<ContentTopic, FactorObservation>> = {};
  for (const spec of contentTopicSpecs) {
    const inHeading = spec.pattern.test(headingText);
    const inBody = spec.pattern.test(visibleText);
    content[spec.topic] = observe(
      inHeading || inBody,
      inHeading ? ['heading'] : inBody ? ['body_text'] : [],
      readable,
    );
  }

  const priceSamples = [
    ...new Set(
      (extraction.visibleText.match(new RegExp(PRICE_PATTERN.source, 'gi')) ?? [])
        .map((value) => value.replace(/\s+/g, ' ').trim())
        .filter((value) => value !== ''),
    ),
  ].slice(0, MAX_PRICE_SAMPLES);

  const ctaLink = links.find((link) => TOOL_ACTION_ANCHOR.test(link.anchor));

  const ratingMatch = /(\d[.,]\d)\s*(?:из|\/)\s*5/.exec(visibleText);
  const ratingValue =
    ratingMatch === null ? null : Number.parseFloat(ratingMatch[1]!.replace(',', '.'));

  const relatedLinks = (() => {
    const seen = new Set<string>();
    const out: { url: string; anchor: string; role: CompetitorPageRole }[] = [];
    for (const link of internal) {
      const role = roleOfLink(link.resolved, link.anchor);
      if (role === 'other' || seen.has(link.resolved)) continue;
      seen.add(link.resolved);
      out.push({ url: link.resolved, anchor: link.anchor.slice(0, 120), role });
      if (out.length >= MAX_RELATED_LINKS) break;
    }
    return out;
  })();

  /**
   * The same deterministic taxonomy the audited site's own pages get. Depth is unknown here
   * — CP4 never walks a competitor's site — so the classifier works from the URL shape, the
   * schema types, the body and the page's own weight, exactly as it does for an unlinked page.
   */
  const classification = classifyPage({
    url: input.url,
    depth: null,
    isSeed: pathOf(input.url) === '/',
    schemaTypes: extraction.structuredData.types,
    wordCount: extraction.wordCount,
    headingCount: extraction.headings.length,
    internalLinks: internal.length,
    hasRaw: true,
    ...bodySignalsOf(extraction),
  });

  return {
    version: COMPETITOR_PROFILE_VERSION,
    url: input.url,
    domain: input.domain,
    is_target: input.isTarget,
    role: input.role,
    cluster_id: input.clusterId,
    query: input.query,
    rank: input.rank,
    fetched_at: input.fetchedAt,
    http_status: input.httpStatus,
    from_rendered: input.fromRendered,

    title: extraction.title,
    h1: extraction.h1,
    headings,
    canonical: extraction.canonical,
    schema_types: extraction.structuredData.types,
    page_type: classification.pageType,
    page_type_confidence: classification.confidence,
    breadcrumbs:
      schemaTypes.has('BreadcrumbList') ||
      extraction.structure.classTokens.some((token) => /breadcrumb|hlebn/.test(token.token)),

    word_count: extraction.wordCount,
    text_chars: extraction.textChars,
    section_count:
      (extraction.structure.blockCounts['section'] ?? 0) + (extraction.headingCounts.h2 ?? 0),
    content_word_count: extraction.contentBody.wordCount,
    content_lists: extraction.contentBody.lists,
    content_tables: extraction.contentBody.tables,
    geo: measureGeo(extraction).signals,
    content,
    commercial,
    price_samples: priceSamples,
    primary_cta: ctaLink === undefined ? null : ctaLink.anchor.slice(0, 120),
    rating_value: ratingValue === null || Number.isNaN(ratingValue) ? null : ratingValue,

    form_count: extraction.structure.blockCounts['form'] ?? 0,
    image_count: extraction.images.length,
    has_video:
      (extraction.structure.blockCounts['video'] ?? 0) > 0 ||
      schemaTypes.has('VideoObject') ||
      links.some((link) => VIDEO_HOST.test(link.resolved)),
    internal_link_count: internal.length,
    external_domain_count: externalDomains.size,
    related_links: relatedLinks,
    error_code: null,
  };
}

/** A page that could not be read at all. Every factor stays `unknown`, which is the truth. */
export function unreadableProfile(
  input: Omit<ProfileInput, 'extraction'> & { errorCode: string },
): CompetitorPageProfile {
  return {
    version: COMPETITOR_PROFILE_VERSION,
    url: input.url,
    domain: input.domain,
    is_target: input.isTarget,
    role: input.role,
    cluster_id: input.clusterId,
    query: input.query,
    rank: input.rank,
    fetched_at: input.fetchedAt,
    http_status: input.httpStatus,
    from_rendered: false,
    title: null,
    h1: null,
    headings: [],
    canonical: null,
    schema_types: [],
    page_type: 'unknown',
    page_type_confidence: 0,
    breadcrumbs: false,
    word_count: 0,
    text_chars: 0,
    section_count: 0,
    content_word_count: 0,
    content_lists: 0,
    content_tables: 0,
    geo: null,
    content: {},
    commercial: {},
    price_samples: [],
    primary_cta: null,
    rating_value: null,
    form_count: 0,
    image_count: 0,
    has_video: false,
    internal_link_count: 0,
    external_domain_count: 0,
    related_links: [],
    error_code: input.errorCode,
  };
}

/** The page-level evidence `classifySerpResult` needs to revisit its own SERP-only verdict. */
export function pageEvidenceOf(profile: CompetitorPageProfile): PageEvidence {
  return {
    schemaTypes: profile.schema_types,
    hasPricing: profile.commercial['public_pricing']?.state === 'present',
    hasCta: profile.commercial['clear_primary_cta']?.state === 'present',
    hasArticleByline: profile.schema_types.some((type) =>
      ['Article', 'NewsArticle', 'BlogPosting', 'TechArticle'].includes(type),
    ),
    externalDomainCount: profile.external_domain_count,
    wordCount: profile.word_count,
    formCount: profile.form_count,
    fromRendered: profile.from_rendered,
  };
}
