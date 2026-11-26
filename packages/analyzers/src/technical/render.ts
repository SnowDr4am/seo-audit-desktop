import { crawlPolicy, keyPagePolicy } from '@scanner/config';
import { keyPageKindOf } from '../site/keyPages.js';

export type RenderSelectionCandidate = {
  url: string;
  isHome: boolean;
  depth: number | null;
  textChars: number;
  h1Count: number;
  title: string | null;
  spaMarkers: string[];
  noscriptChars: number;
  indexable: boolean;
  /** Why the crawl planner fetched the page; `anomaly` marks a pattern that answered oddly. */
  crawlSelectionReason?: string | null;
};

export type RenderSelection = { url: string; reasonCode: string };

export type RenderSelectionOptions = {
  budget: number;
  minRawTextChars: number;
  homeTitle: string | null;
};

type Tiered = { candidate: RenderSelectionCandidate; reasonCode: string; rank: number };

const byDepthThenUrl = (a: RenderSelectionCandidate, b: RenderSelectionCandidate): number =>
  (a.depth ?? Number.MAX_SAFE_INTEGER) - (b.depth ?? Number.MAX_SAFE_INTEGER) ||
  (a.url < b.url ? -1 : a.url > b.url ? 1 : 0);

const REPRESENTATIVE_TIER = 5;

const pathSegmentsOf = (url: string): string[] => {
  try {
    return new URL(url).pathname.split('/').filter((part) => part !== '');
  } catch {
    return [];
  }
};

/**
 * The template a URL most likely belongs to, read from the address alone: the first segment
 * and the depth (`/preset/128` → `/preset/*`). Render targets are chosen before pages are
 * clustered, so the structural template is not known yet. A top-level page has no pattern —
 * `/pricing` and `/offer` are two pages, not one template.
 */
export function renderPatternOf(url: string): string | null {
  const parts = pathSegmentsOf(url);
  if (parts.length < 2) return null;
  return `/${parts[0]}${'/*'.repeat(parts.length - 1)}`;
}

function tierOf(
  candidate: RenderSelectionCandidate,
  options: RenderSelectionOptions,
): { tier: number; reasonCode: string; rank: number } {
  if (candidate.isHome) return { tier: 0, reasonCode: 'homepage', rank: -1 };
  const key = keyPageKindOf(candidate.url);
  if (key !== null) {
    const rank = keyPagePolicy.kindRank[key.kind];
    if (key.kind === 'seo_landing' || key.kind === 'language_root') {
      return { tier: 0, reasonCode: 'seo_landing', rank };
    }
    if (key.kind === 'pricing') return { tier: 1, reasonCode: 'commercial_page', rank };
    return { tier: 2, reasonCode: 'trust_legal_page', rank };
  }
  if (candidate.textChars < options.minRawTextChars) {
    return { tier: 3, reasonCode: 'low_raw_text', rank: 0 };
  }
  if (candidate.h1Count === 0 && (candidate.spaMarkers.length > 0 || candidate.noscriptChars > 0)) {
    return { tier: 3, reasonCode: 'spa_markers_without_h1', rank: 1 };
  }
  if (options.homeTitle !== null && candidate.title === options.homeTitle) {
    return { tier: 3, reasonCode: 'title_matches_homepage', rank: 2 };
  }
  if (candidate.noscriptChars >= crawlPolicy.render.noscriptHeavyChars) {
    return { tier: 3, reasonCode: 'noscript_heavy', rank: 3 };
  }
  if (candidate.crawlSelectionReason === 'anomaly') {
    return { tier: 4, reasonCode: 'anomalous_page', rank: 0 };
  }
  return { tier: REPRESENTATIVE_TIER, reasonCode: 'representative_sample', rank: 0 };
}

/**
 * Deterministic render policy (ADR-0013). The budget is a handful of pages, so it goes to the
 * pages whose runtime view matters most — landings, pricing, legal pages, then pages that
 * already look client-rendered — before any safe representative. The first pass takes one
 * page per tier (the home page does not use up the landing tier's slot), so a budget of five
 * never ends up as the home page plus four blog listings.
 */
export function selectRenderTargets(
  candidates: RenderSelectionCandidate[],
  options: RenderSelectionOptions,
): RenderSelection[] {
  if (options.budget <= 0) return [];

  const tiers: Tiered[][] = Array.from({ length: REPRESENTATIVE_TIER + 1 }, () => []);
  for (const candidate of candidates) {
    if (!candidate.indexable) continue;
    const { tier, reasonCode, rank } = tierOf(candidate, options);
    tiers[tier]!.push({ candidate, reasonCode, rank });
  }
  for (const tier of tiers) {
    tier.sort((a, b) => a.rank - b.rank || byDepthThenUrl(a.candidate, b.candidate));
  }

  const chosen = new Map<string, string>();
  const take = (entry: Tiered | undefined): void => {
    if (entry === undefined || chosen.size >= options.budget) return;
    if (chosen.has(entry.candidate.url)) return;
    chosen.set(entry.candidate.url, entry.reasonCode);
  };
  const firstUnchosen = (tier: Tiered[]): Tiered | undefined =>
    tier.find((entry) => !chosen.has(entry.candidate.url));

  for (let tier = 0; tier < REPRESENTATIVE_TIER; tier += 1) {
    const list = tiers[tier]!;
    if (tier === 0) {
      const home = list.find((entry) => entry.candidate.isHome);
      take(home);
      take(list.find((entry) => !entry.candidate.isHome && !chosen.has(entry.candidate.url)));
      continue;
    }
    take(firstUnchosen(list));
  }
  // Then one page of every URL pattern big enough to be a template, the largest first: a
  // template the budget never opened is a template whose raw HTML nobody compared.
  const byPattern = new Map<string, Tiered[]>();
  for (const entry of tiers.flat()) {
    const pattern = renderPatternOf(entry.candidate.url);
    if (pattern === null) continue;
    byPattern.set(pattern, [...(byPattern.get(pattern) ?? []), entry]);
  }
  const patterns = [...byPattern.entries()]
    .filter(([, entries]) => entries.length >= crawlPolicy.render.minPatternPages)
    .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
  for (const [, entries] of patterns) {
    if (entries.some((entry) => chosen.has(entry.candidate.url))) continue;
    const first = [...entries].sort((a, b) => byDepthThenUrl(a.candidate, b.candidate))[0];
    if (first !== undefined) chosen.set(first.candidate.url, 'template_sample');
    if (chosen.size >= options.budget) break;
  }

  for (const list of tiers) {
    for (const entry of list) take(entry);
  }

  return [...chosen.entries()].map(([url, reasonCode]) => ({ url, reasonCode }));
}

export type RenderSnapshotFacts = {
  textChars: number;
  title: string | null;
  h1: string | null;
  h1Count: number;
  canonical: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  internalLinks: number;
  structuredDataTypes: string[];
  /** All headings H1–H6; `null` when the snapshot did not count them. */
  headingCount?: number | null;
};

/**
 * Facts only. Each code states what was observed — "absent from raw HTML, present after
 * client rendering", or the reverse — and never that a search engine failed to index the page
 * (CP1 § 7).
 */
export function compareRawRendered(
  raw: RenderSnapshotFacts,
  rendered: RenderSnapshotFacts,
): string[] {
  const policy = crawlPolicy.render.diff;
  const codes: string[] = [];

  if (
    rendered.textChars >= raw.textChars * policy.textGrowthFactor &&
    rendered.textChars - raw.textChars >= policy.textGrowthMinChars
  ) {
    codes.push('text_only_after_render');
  }
  if (
    rendered.textChars <= raw.textChars * (1 - policy.textLossShare) &&
    raw.textChars - rendered.textChars >= policy.textLossMinChars
  ) {
    codes.push('text_lost_after_render');
  }
  if (
    (raw.title === null || raw.title === '') &&
    rendered.title !== null &&
    rendered.title !== ''
  ) {
    codes.push('title_only_after_render');
  }
  if (raw.h1Count === 0 && rendered.h1Count > 0) {
    codes.push('h1_only_after_render');
  }
  if (raw.h1Count > 0 && rendered.h1Count === 0) {
    codes.push('h1_lost_after_render');
  }
  const rawHeadings = raw.headingCount ?? null;
  const renderedHeadings = rendered.headingCount ?? null;
  if (
    rawHeadings !== null &&
    renderedHeadings !== null &&
    rawHeadings - renderedHeadings >= policy.headingLossMin &&
    renderedHeadings <= rawHeadings * (1 - policy.headingLossShare)
  ) {
    codes.push('headings_lost_after_render');
  }
  if (
    rendered.internalLinks >= raw.internalLinks * policy.linkGrowthFactor &&
    rendered.internalLinks - raw.internalLinks >= policy.linkGrowthMin
  ) {
    codes.push('links_only_after_render');
  }
  if (
    rendered.internalLinks <= raw.internalLinks * (1 - policy.linkLossShare) &&
    raw.internalLinks - rendered.internalLinks >= policy.linkLossMin
  ) {
    codes.push('links_lost_after_render');
  }
  if (raw.canonical !== rendered.canonical) {
    codes.push('canonical_differs');
  }
  const titleLost = raw.title !== null && raw.title !== '' && (rendered.title ?? '') === '';
  if (
    titleLost ||
    (raw.title !== rendered.title && raw.title !== null && rendered.title !== null) ||
    (raw.metaDescription !== rendered.metaDescription &&
      raw.metaDescription !== null &&
      rendered.metaDescription !== null) ||
    raw.metaRobots !== rendered.metaRobots
  ) {
    codes.push('metadata_differs');
  }
  if (raw.structuredDataTypes.length === 0 && rendered.structuredDataTypes.length > 0) {
    codes.push('structured_data_only_after_render');
  }

  return codes;
}
