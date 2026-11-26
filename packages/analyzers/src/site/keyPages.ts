import { keyPagePolicy, type KeyPageKind } from '@scanner/config';

export type KeyPageMatch = { kind: KeyPageKind; reason: string };

export type KeyPageCandidate = KeyPageMatch & { url: string };

const segmentsOf = (url: string): string[] | null => {
  try {
    return new URL(url).pathname
      .split('/')
      .map((part) => decodeURIComponent(part).trim())
      .filter((part) => part !== '');
  } catch {
    return null;
  }
};

const FILE_EXTENSION = /\.[a-z0-9]{2,5}$/i;
const SLUG_WORD = /^[\p{L}\p{N}]+$/u;
const NUMERIC_OR_ID = /^(?:\d+|[0-9a-f]{8,}|[0-9a-f-]{20,})$/i;

/**
 * The kind of key page a URL is, or `null`. Deterministic and URL-only, so the crawl planner
 * and the render sample ask one question and get one answer before any HTML exists.
 */
export function keyPageKindOf(url: string): KeyPageMatch | null {
  const segments = segmentsOf(url);
  if (segments === null || segments.length === 0) return null;
  if (segments.some((segment) => FILE_EXTENSION.test(segment))) return null;

  const policy = keyPagePolicy;
  const localized = policy.localeSegment.test(segments[0]!);
  const rest = localized ? segments.slice(1) : segments;

  if (localized && rest.length === 0) return { kind: 'language_root', reason: 'url.language_root' };

  for (const segment of rest) {
    if (policy.pricingSegment.test(segment)) return { kind: 'pricing', reason: 'url.pricing' };
    if (policy.legalSegment.test(segment)) return { kind: 'legal', reason: 'url.legal' };
    if (policy.contactSegment.test(segment)) return { kind: 'contact', reason: 'url.contact' };
    if (policy.aboutSegment.test(segment)) return { kind: 'about', reason: 'url.about' };
  }

  if (rest.length !== 1) return null;
  const slug = rest[0]!;
  if (policy.nonLandingSegment.test(slug) || NUMERIC_OR_ID.test(slug)) return null;
  const words = slug.split(/[-_]+/).filter((word) => word !== '');
  if (words.length === 0 || !words.every((word) => SLUG_WORD.test(word))) return null;
  if (localized) return { kind: 'seo_landing', reason: 'url.localized_slug' };
  return words.length >= policy.minRootSlugWords
    ? { kind: 'seo_landing', reason: 'url.multi_word_slug' }
    : null;
}

const localeOf = (url: string): string | null => {
  const first = segmentsOf(url)?.[0];
  return first !== undefined && keyPagePolicy.localeSegment.test(first)
    ? first.toLowerCase()
    : null;
};

/**
 * The key pages the crawl reads before anything else, within `budget`. Landings in the audit's
 * own language come first — a Russian-market audit that spends its lane on `/en/*` has read the
 * wrong half of a bilingual site — and every other kind is held to its cap so it cannot crowd
 * the landings out.
 */
export function planKeyPageLane(
  candidates: readonly KeyPageCandidate[],
  options: { budget: number; preferredLanguage: string | null },
): KeyPageCandidate[] {
  if (options.budget <= 0) return [];
  const preferred = options.preferredLanguage?.toLowerCase() ?? null;
  const localRank = (candidate: KeyPageCandidate): number => {
    const locale = localeOf(candidate.url);
    return locale === null || locale === preferred || locale.startsWith(`${preferred}-`) ? 0 : 1;
  };

  const capped: KeyPageCandidate[] = [];
  const taken = new Map<string, number>();
  for (const candidate of candidates) {
    if (candidate.kind === 'seo_landing') continue;
    const cap = keyPagePolicy.laneKindCaps[candidate.kind] ?? 1;
    const count = taken.get(candidate.kind) ?? 0;
    if (count >= cap) continue;
    taken.set(candidate.kind, count + 1);
    capped.push(candidate);
  }
  const landings = candidates
    .filter((candidate) => candidate.kind === 'seo_landing')
    .sort(
      (a, b) =>
        localRank(a) - localRank(b) ||
        a.url.length - b.url.length ||
        (a.url < b.url ? -1 : a.url > b.url ? 1 : 0),
    );

  // Landings first inside the lane; the capped commercial and legal pages fill what remains,
  // and when the budget cannot hold both, one of each capped kind still gets in.
  const reservedForOthers = Math.min(capped.length, Math.floor(options.budget / 3));
  const landingRoom = Math.max(0, options.budget - reservedForOthers);
  const lane = [...landings.slice(0, landingRoom)];
  for (const candidate of capped) {
    if (lane.length >= options.budget) break;
    lane.push(candidate);
  }
  for (const candidate of landings.slice(landingRoom)) {
    if (lane.length >= options.budget) break;
    lane.push(candidate);
  }
  return lane;
}

/**
 * Every key page among the URLs discovery produced, in the order the budget should be spent
 * on them: by kind, then by the shorter path, then alphabetically. The entry URL is never a
 * candidate — it is crawled first regardless.
 */
export function selectKeyPages(urls: readonly string[], seedUrl: string): KeyPageCandidate[] {
  const seen = new Set<string>([seedUrl]);
  const candidates: KeyPageCandidate[] = [];
  for (const url of urls) {
    if (seen.has(url)) continue;
    seen.add(url);
    const match = keyPageKindOf(url);
    if (match !== null) candidates.push({ url, ...match });
  }
  return candidates.sort(
    (a, b) =>
      keyPagePolicy.kindRank[a.kind] - keyPagePolicy.kindRank[b.kind] ||
      a.url.length - b.url.length ||
      (a.url < b.url ? -1 : a.url > b.url ? 1 : 0),
  );
}
