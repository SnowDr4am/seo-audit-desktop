/**
 * URL patterns are derived from the *set* of URLs in a cluster, not from a hardcoded list of
 * paths: a segment position becomes `*` when the cluster fills it with many different values.
 * That is what keeps `/preset/<slug>` from being a rule someone typed in (CP2 § 2).
 */
const segmentsOf = (url: string): string[] => {
  try {
    return new URL(url).pathname.split('/').filter((part) => part !== '');
  } catch {
    return [];
  }
};

const VARIABLE_MIN_DISTINCT = 3;
const VARIABLE_MIN_GROUP = 4;
const VARIABLE_DISTINCT_SHARE = 0.6;

export function urlPatternsOf(urls: string[]): string[] {
  const byDepth = new Map<number, string[][]>();
  for (const url of urls) {
    const parts = segmentsOf(url);
    const bucket = byDepth.get(parts.length);
    if (bucket === undefined) byDepth.set(parts.length, [parts]);
    else bucket.push(parts);
  }

  const patterns = new Set<string>();
  for (const [depth, group] of [...byDepth.entries()].sort((a, b) => a[0] - b[0])) {
    if (depth === 0) {
      patterns.add('/');
      continue;
    }

    const variable = Array.from({ length: depth }, (_, index) => {
      const values = new Set(group.map((parts) => parts[index] ?? ''));
      // Two URLs are not enough evidence that a position is a slot: `/terms` and `/offer`
      // are two legal pages, not `/anything`. Generalising them would claim the template
      // owns every first-level URL on the site.
      return (
        values.size >= VARIABLE_MIN_DISTINCT ||
        (group.length >= VARIABLE_MIN_GROUP &&
          values.size / group.length >= VARIABLE_DISTINCT_SHARE)
      );
    });

    // One pattern per row, then deduplicated: a group whose positions stay literal keeps
    // its own paths instead of collapsing into a wildcard that matches half the site.
    for (const parts of group) {
      patterns.add(
        `/${parts.map((part, index) => (variable[index] === true ? '*' : part)).join('/')}`,
      );
    }
  }
  return [...patterns].sort();
}

/** Whether a URL the crawler never fetched still belongs to a template's population. */
export function matchesPattern(url: string, pattern: string): boolean {
  const parts = segmentsOf(url);
  const expected = pattern.split('/').filter((part) => part !== '');
  if (pattern === '/') return parts.length === 0;
  if (parts.length !== expected.length) return false;
  return expected.every((segment, index) => segment === '*' || segment === parts[index]);
}

/**
 * Short, human-readable name for a template — its own URL pattern, never a model's invention
 * and never a hardcoded site-specific word.
 *
 * Named after what the template is actually made of. Picking the shortest pattern gave a
 * template whose eleven URLs were nine `/ru/*` and two `/en/*` the name `/en/*`, and a
 * developer handed «шаблон /en/*» went looking in the English pages (review § 4.5). The name
 * is now the family most of its URLs belong to, and a template genuinely split between two
 * families says both.
 */
export function labelForTemplate(patterns: string[], urls: readonly string[] = []): string {
  const families = new Map<string, number>();
  for (const url of urls) {
    const family = patterns.find((pattern) => matchesPattern(url, pattern));
    if (family === undefined) continue;
    families.set(family, (families.get(family) ?? 0) + 1);
  }

  const total = [...families.values()].reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    const shortest = [...patterns].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];
    return shortest ?? '/';
  }

  const ranked = [...families.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1),
  );
  const [leader, leaderCount] = ranked[0]!;
  if (leaderCount / total >= DOMINANT_FAMILY_SHARE) return leader;

  /**
   * Genuinely mixed: the two largest families, named together rather than one of them chosen.
   * Only when they are families — patterns with a slot in them. Two literal addresses joined
   * with ` + ` is not a template name, it is a list of two URLs, and the shortest of them
   * (with the generic numbering the report falls back to) reads better than either.
   */
  const wildcards = ranked.filter(([pattern]) => pattern.includes('*'));
  if (wildcards.length < MIXED_FAMILIES_NAMED) {
    return [...patterns].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0] ?? '/';
  }
  return wildcards
    .slice(0, MIXED_FAMILIES_NAMED)
    .map(([pattern]) => pattern)
    .join(' + ');
}

/** Share of a template's URLs one pattern must hold before the template is named after it. */
const DOMINANT_FAMILY_SHARE = 0.7;
const MIXED_FAMILIES_NAMED = 2;
