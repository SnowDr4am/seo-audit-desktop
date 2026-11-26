import { seedPolicy } from '@scanner/config';
import type {
  PageRecord,
  SeedQuery,
  SeedRejection,
  SiteTopic,
  TemplateCluster,
} from '@scanner/report-schema';
import { keyPageKindOf } from '../site/keyPages.js';
import { contentTokens, normalizeQuery } from './normalize.js';
import { validateSeedPhrase } from './seedValidation.js';
import { stableSnapshotOf } from './snapshot.js';

/**
 * Seeds are the phrases the expansion provider is actually asked about, and every one of
 * them costs a call. They come from what the site already says about itself, capped and
 * deduplicated before a single request goes out (CP3 § 6).
 */
export const SEEDS_VERSION = seedPolicy.version;

export type SeedInput = {
  topics: SiteTopic[];
  pages: PageRecord[];
  /** Kept for callers; template labels are URL patterns and are never seeds. */
  templates: TemplateCluster[];
  seedUrl: string;
  host: string;
  maxSeeds: number;
};

export type SeedPlan = { seeds: SeedQuery[]; rejections: SeedRejection[] };

const usable = (phrase: string): boolean => {
  const normalized = normalizeQuery(phrase);
  if (normalized.length < seedPolicy.minSeedChars) return false;
  if (normalized.length > seedPolicy.maxSeedChars) return false;
  const tokens = contentTokens(normalized);
  return tokens.length >= seedPolicy.minSeedTokens && tokens.length <= seedPolicy.maxSeedTokens;
};

/** A page whose H1 names demand: a landing by URL or by classification, never a card or a listing. */
const isLandingPage = (page: PageRecord): boolean =>
  keyPageKindOf(page.normalized_url)?.kind === 'seo_landing' || page.page_type === 'landing';

export function generateSeedPlan(input: SeedInput): SeedPlan {
  const brand = (input.host.replace(/^www\./, '').split('.')[0] ?? '').toLowerCase();
  const brandTokens = new Set(brand === '' ? [] : [brand]);
  const seen = new Set<string>();
  const seeds: SeedQuery[] = [];
  const rejections: SeedRejection[] = [];
  let brandSeeds = 0;

  // The site's own vocabulary: words that appear on more than one page. A phrase built only
  // from words seen once is the name of a preset, a scene or a person — a label, not a
  // question anyone types into a search box.
  const pagesPerTerm = new Map<string, Set<string>>();
  const landingTerms = new Set<string>();
  for (const page of input.pages) {
    const snapshot = stableSnapshotOf(page);
    if (snapshot === null) continue;
    const text = [snapshot.title ?? '', snapshot.h1 ?? '', ...snapshot.h1s].join(' ');
    const tokens = new Set(contentTokens(normalizeQuery(text)));
    const ranking = page.normalized_url === input.seedUrl || isLandingPage(page);
    for (const token of tokens) {
      const pages = pagesPerTerm.get(token) ?? new Set<string>();
      pages.add(page.normalized_url);
      pagesPerTerm.set(token, pages);
      if (ranking) landingTerms.add(token);
    }
  }
  const recurringTerms = seedPolicy.requireRecurringTerm
    ? new Set(
        [...pagesPerTerm.entries()]
          .filter(([, pages]) => pages.size >= seedPolicy.recurringTermMinPages)
          .map(([token]) => token),
      )
    : new Set(pagesPerTerm.keys());

  const push = (
    query: string,
    source: string,
    topicId: string | null,
    confidence: number,
  ): void => {
    if (!usable(query)) return;
    const normalized = normalizeQuery(query);
    if (seen.has(normalized)) return;
    seen.add(normalized);

    const tokens = contentTokens(normalized);
    const isBrand = tokens.length > 0 && tokens.every((token) => token === brand);
    if (isBrand) {
      // A couple of brand queries tell us whether the site owns its own name; a page of
      // them tells us nothing about demand.
      if (brandSeeds >= seedPolicy.maxBrandSeeds) return;
      brandSeeds += 1;
      seeds.push({
        query: query.trim(),
        normalized,
        source,
        topic_id: topicId,
        confidence: Number(Math.min(1, confidence).toFixed(3)),
        reason_codes: ['brand_query'],
      });
      return;
    }

    const verdict = validateSeedPhrase(query, { recurringTerms, landingTerms, brandTokens });
    if (!verdict.accepted) {
      rejections.push({ query: query.trim(), source, reason_codes: verdict.reasonCodes });
      return;
    }
    seeds.push({
      query: query.trim(),
      normalized,
      source,
      topic_id: topicId,
      confidence: Number(Math.min(1, confidence).toFixed(3)),
      reason_codes: verdict.reasonCodes,
    });
  };

  for (const topic of input.topics) {
    push(topic.label, 'topic', topic.id, topic.confidence);
  }

  const seedPage = input.pages.find((page) => page.normalized_url === input.seedUrl);
  const homepage = seedPage === undefined ? null : stableSnapshotOf(seedPage);
  if (homepage !== null) {
    for (const heading of homepage.h1s) push(heading, 'homepage', null, 0.7);
  }

  for (const page of input.pages) {
    if (page.normalized_url === input.seedUrl || !isLandingPage(page)) continue;
    const snapshot = stableSnapshotOf(page);
    if (snapshot === null) continue;
    if (snapshot.h1 !== null) push(snapshot.h1, 'landing', null, 0.6);
  }

  const ranked = seeds
    .sort((a, b) => b.confidence - a.confidence || (a.normalized < b.normalized ? -1 : 1))
    .slice(0, Math.min(seedPolicy.maxSeeds, input.maxSeeds));
  return { seeds: ranked, rejections: rejections.slice(0, seedPolicy.maxSeeds * 2) };
}

export function generateSeedQueries(input: SeedInput): SeedQuery[] {
  return generateSeedPlan(input).seeds;
}
