import type { DiscoveredCompetitor, SerpQueryRecord } from '@scanner/report-schema';

export type CompetitorOptions = {
  /** The audited site's own hosts, so it never appears in its own competitor list. */
  ownDomains: Set<string>;
  maxDomains: number;
};

export function discoverCompetitors(
  queries: SerpQueryRecord[],
  options: CompetitorOptions,
): DiscoveredCompetitor[] {
  type Working = {
    domain: string;
    appearances: number;
    queries: Set<string>;
    clusters: Set<string>;
    bestRank: number;
    rankSum: number;
    visibility: number;
  };

  const byDomain = new Map<string, Working>();

  for (const query of queries) {
    for (const result of query.results) {
      const domain = result.domain
        .trim()
        .toLowerCase()
        .replace(/^www\./, '')
        .replace(/:\d+$/, '');
      if (domain === '' || options.ownDomains.has(domain)) continue;

      const entry = byDomain.get(domain) ?? {
        domain,
        appearances: 0,
        queries: new Set<string>(),
        clusters: new Set<string>(),
        bestRank: result.rank,
        rankSum: 0,
        visibility: 0,
      };
      entry.appearances += 1;
      entry.queries.add(query.query);
      if (query.cluster_id !== null) entry.clusters.add(query.cluster_id);
      entry.bestRank = Math.min(entry.bestRank, result.rank);
      entry.rankSum += result.rank;
      // Sum of 1/rank across checked queries: a proxy for how often a searcher would see
      // the domain in the windows we looked at. Not clicks, not traffic.
      entry.visibility += 1 / result.rank;
      byDomain.set(domain, entry);
    }
  }

  return [...byDomain.values()]
    .map((entry) => ({
      domain: entry.domain,
      appearances: entry.appearances,
      queries: [...entry.queries].sort().slice(0, 10),
      cluster_ids: [...entry.clusters].sort(),
      best_rank: entry.bestRank,
      avg_rank: Number((entry.rankSum / entry.appearances).toFixed(2)),
      visibility_proxy: Number(entry.visibility.toFixed(4)),
    }))
    .sort(
      (a, b) =>
        b.visibility_proxy - a.visibility_proxy ||
        b.appearances - a.appearances ||
        (a.domain < b.domain ? -1 : 1),
    )
    .slice(0, options.maxDomains);
}
