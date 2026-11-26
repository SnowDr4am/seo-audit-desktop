import { coverageScopePolicy, type CoverageScope } from '@scanner/config';
import type { AuditResult } from './auditResult.js';

/**
 * How much of the site the Search Coverage number is entitled to describe, derived from crawl
 * evidence the audit already stored. Nothing here changes the score — its denominator is
 * still the confirmed clusters — and nothing here is persisted: an audit reopened tomorrow
 * gets the scope its own crawl earns, and a run that stored no discovery counts says so.
 *
 * The problem it answers: on a site the crawl sampled at 40 of 2 178 pages, "7 / 100" reads
 * as a measurement of the whole site. It is not. It is a measurement of the pages the audit
 * opened, and most of what pushed it down was "no page found for this cluster" — which on a
 * sample can mean "no page we looked at".
 */
export type SearchCoverageScope = {
  version: string;
  scope: CoverageScope;
  /** Pages fetched, and pages discovered, so the wording can quote both. */
  observed: number;
  discovered: number | null;
  ratio: number | null;
  /** True when the crawl stopped because it hit its own page ceiling. */
  pageLimitReached: boolean;
  /** Share of the scored clusters the crawl found no page for. */
  unmappedShare: number | null;
  reasons: string[];
};

const UNMAPPED = new Set(['no_dedicated_landing', 'wrong_landing']);

export function searchCoverageScopeOf(result: AuditResult): SearchCoverageScope {
  const coverage = result.site_intelligence.data?.coverage ?? null;
  const search = result.search_intelligence.data;
  const observed = coverage?.observed ?? result.crawl_summary.pages_fetched;
  const discovered = coverage?.discovered ?? null;
  const ratio = coverage?.ratio ?? null;
  const pageLimitReached = result.crawl_summary.limited_by !== null;

  const scored =
    search === null
      ? []
      : search.clusters.filter((cluster) => cluster.relevance.status === 'confirmed');
  const unmappedShare =
    scored.length === 0
      ? null
      : Number(
          (
            scored.filter((cluster) => UNMAPPED.has(cluster.coverage)).length / scored.length
          ).toFixed(3),
        );

  const reasons: string[] = [];
  if (discovered === null || ratio === null) {
    return {
      version: coverageScopePolicy.version,
      scope: 'unknown_scope',
      observed,
      discovered,
      ratio,
      pageLimitReached,
      unmappedShare,
      reasons: ['discovery_counts_missing'],
    };
  }

  if (pageLimitReached) reasons.push('page_limit_reached');
  if (discovered >= coverageScopePolicy.minDiscovered) reasons.push('large_discovered_population');
  if (ratio < coverageScopePolicy.broadCrawlRatio) reasons.push('low_crawl_coverage');
  if (unmappedShare !== null && unmappedShare >= coverageScopePolicy.unmappedClusterShare) {
    reasons.push('coverage_driven_by_unmapped_clusters');
  }

  /**
   * All three conditions, not any of them. A small sample of a large site only distorts the
   * coverage reading when the reading is largely made of clusters with no page — and a site
   * whose crawl was cut short but whose landings were all found is measured, not sampled.
   */
  const sampled =
    pageLimitReached &&
    discovered >= coverageScopePolicy.minDiscovered &&
    ratio < coverageScopePolicy.broadCrawlRatio &&
    unmappedShare !== null &&
    unmappedShare >= coverageScopePolicy.unmappedClusterShare;

  return {
    version: coverageScopePolicy.version,
    scope: sampled ? 'sampled_site_observation' : 'broad_site_observation',
    observed,
    discovered,
    ratio,
    pageLimitReached,
    unmappedShare,
    reasons,
  };
}
