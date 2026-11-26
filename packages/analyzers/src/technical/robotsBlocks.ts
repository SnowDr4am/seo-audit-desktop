import { TRACKING_QUERY_PARAMS, type PageTypeId } from '@scanner/config';
import type { PageRecord } from '@scanner/report-schema';

type RobotsBlockReason =
  | 'site_wide_rule'
  | 'sitemap_conflict'
  | 'canonical_target'
  | 'hreflang_target'
  | 'important_page_type'
  | 'private_route'
  | 'tracking_parameter'
  | 'parameter_variant'
  | 'service_page_type';

export type RobotsBlockVerdict =
  | { kind: 'important'; reason: RobotsBlockReason }
  | { kind: 'intentional'; reason: RobotsBlockReason }
  | { kind: 'unclassified'; reason: null };

export type RobotsBlockContext = {
  sitemapUrls: ReadonlySet<string>;
  /** URLs another crawled page names as its canonical or as an hreflang alternate. */
  canonicalTargets: ReadonlySet<string>;
  hreflangTargets: ReadonlySet<string>;
  /** Normalized URLs the crawl fetched and robots.txt allowed. */
  allowedUrls: ReadonlySet<string>;
};

/** Page types a site wants found; the URL-only classification is enough to name them. */
const IMPORTANT_PAGE_TYPES: ReadonlySet<PageTypeId> = new Set<PageTypeId>([
  'home',
  'landing',
  'category',
  'product',
  'blog_listing',
  'article',
  'pricing',
]);

/** Page types nobody searches for: keeping a crawler out of them is housekeeping. */
const SERVICE_PAGE_TYPES: ReadonlySet<PageTypeId> = new Set<PageTypeId>([
  'auth',
  'utility',
  'legal',
  'pagination',
]);

/**
 * Route segments of the private or transactional part of a site. Wider than the `auth` and
 * `utility` rules in `classify.ts` on purpose: those decide what a page *is*, this only decides
 * whether closing it in robots.txt can cost search traffic, and /admin or /api never can.
 */
const PRIVATE_SEGMENT =
  /^(admin|administrator|wp-admin|wp-login\.php|backend|dashboard|cabinet|lk|my|account|accounts|profile|profiles|settings|user|users|login|logout|signin|sign-in|signup|sign-up|register|registration|auth|oauth|password|reset|cart|basket|checkout|order|orders|payment|payments|billing|search|api|cgi-bin|tmp|private|internal|preview|draft|drafts)$/i;

const isTrackingParam = (key: string): boolean =>
  TRACKING_QUERY_PARAMS.some((pattern) => pattern.test(key)) || /^click_?id$/i.test(key);

const parse = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** `Disallow: /*?ref=` closes a campaign parameter, whatever page carries it. */
const ruleTargetsTrackingParam = (rule: string | null): boolean => {
  if (rule === null) return false;
  const query = rule.split('?')[1];
  if (query === undefined) return false;
  return query
    .split('&')
    .map((part) => part.split('=')[0]!.replace(/[*$]/g, ''))
    .some((key) => key !== '' && isTrackingParam(key));
};

const isSiteWideRule = (rule: string | null): boolean =>
  rule !== null && /^disallow:\s*\/\*?\$?$/i.test(rule.trim());

/**
 * Whether a robots.txt block can cost the site search traffic. Signals the site itself gives
 * (its sitemap, a canonical, an hreflang alternate, a rule closing everything) outrank the
 * page type, because they say the site *wants* the URL indexed; the page type is read from
 * the URL alone for blocked pages, so it decides only when nothing else does.
 */
export function classifyRobotsBlock(
  page: PageRecord,
  context: RobotsBlockContext,
): RobotsBlockVerdict {
  const url = page.normalized_url;
  if (isSiteWideRule(page.robots.rule)) return { kind: 'important', reason: 'site_wide_rule' };
  if (context.sitemapUrls.has(url) || context.sitemapUrls.has(page.url)) {
    return { kind: 'important', reason: 'sitemap_conflict' };
  }
  if (context.canonicalTargets.has(url)) return { kind: 'important', reason: 'canonical_target' };
  if (context.hreflangTargets.has(url)) return { kind: 'important', reason: 'hreflang_target' };

  if (ruleTargetsTrackingParam(page.robots.rule)) {
    return { kind: 'intentional', reason: 'tracking_parameter' };
  }
  const parsed = parse(page.url) ?? parse(url);
  if (parsed !== null) {
    const keys = [...parsed.searchParams.keys()];
    if (keys.length > 0 && keys.every(isTrackingParam)) {
      return { kind: 'intentional', reason: 'tracking_parameter' };
    }
    const segments = parsed.pathname.split('/').filter((segment) => segment !== '');
    if (segments.some((segment) => PRIVATE_SEGMENT.test(segment))) {
      return { kind: 'intentional', reason: 'private_route' };
    }
    if (keys.length > 0) {
      const bare = new URL(parsed.toString());
      bare.search = '';
      if (context.allowedUrls.has(bare.toString())) {
        return { kind: 'intentional', reason: 'parameter_variant' };
      }
    }
  }

  if (SERVICE_PAGE_TYPES.has(page.page_type)) {
    return { kind: 'intentional', reason: 'service_page_type' };
  }
  if (IMPORTANT_PAGE_TYPES.has(page.page_type)) {
    return { kind: 'important', reason: 'important_page_type' };
  }
  return { kind: 'unclassified', reason: null };
}
