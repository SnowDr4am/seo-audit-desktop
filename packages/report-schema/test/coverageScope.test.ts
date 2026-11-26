import { describe, expect, it } from 'vitest';
import { searchCoverageScopeOf, type AuditResult } from '../src/index.js';
import { cp4AuditResult } from './cp4Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * `coverage_scope@1`. Search Coverage is unchanged — same denominator, same arithmetic — and
 * what changes is what the number is allowed to be called. On a crawl that opened 40 pages of
 * a 2 178-page site, and whose score is mostly made of clusters with no page found, "7 / 100"
 * read as a measurement of the whole site. It is a measurement of the sample.
 */
const scoped = (
  mutate: (result: AuditResult) => void,
): ReturnType<typeof searchCoverageScopeOf> => {
  const result = clone(cp4AuditResult());
  mutate(result);
  return searchCoverageScopeOf(result);
};

/** A crawl that stopped at its ceiling having seen a sliver of a large site. */
const sampledCrawl = (result: AuditResult): void => {
  result.crawl_summary.limited_by = 'profile_max_pages';
  result.site_intelligence.data!.coverage = {
    discovered: 2178,
    observed: 40,
    rendered: 5,
    ratio: 0.018,
    sampled: true,
  };
};

/** The reading is mostly "we found no page for this cluster". */
const unmappedClusters = (result: AuditResult): void => {
  for (const cluster of result.search_intelligence.data!.clusters) {
    cluster.relevance.status = 'confirmed';
    cluster.coverage = 'no_dedicated_landing';
  }
};

describe('search coverage scope', () => {
  it('calls a small sample of a large site whose clusters have no pages a sample', () => {
    const scope = scoped((result) => {
      sampledCrawl(result);
      unmappedClusters(result);
    });

    expect(scope.scope).toBe('sampled_site_observation');
    expect(scope.observed).toBe(40);
    expect(scope.discovered).toBe(2178);
    expect(scope.reasons).toContain('page_limit_reached');
    expect(scope.reasons).toContain('low_crawl_coverage');
    expect(scope.reasons).toContain('coverage_driven_by_unmapped_clusters');
  });

  it('leaves a broad crawl without a caveat it does not need', () => {
    const scope = scoped((result) => {
      result.crawl_summary.limited_by = 'profile_max_pages';
      result.site_intelligence.data!.coverage = {
        discovered: 577,
        observed: 40,
        rendered: 5,
        ratio: 0.069,
        sampled: true,
      };
      unmappedClusters(result);
    });

    expect(scope.scope).toBe('broad_site_observation');
  });

  /**
   * The second half of the rule earns its place here: a crawl can be a thin sample and still
   * measure coverage honestly, because the pages the clusters map to were all opened. Nothing
   * about the score is then in doubt, so nothing is added to it.
   */
  it('leaves a thin sample alone when the clusters did find their pages', () => {
    const scope = scoped((result) => {
      sampledCrawl(result);
      for (const cluster of result.search_intelligence.data!.clusters) {
        cluster.relevance.status = 'confirmed';
        cluster.coverage = 'covered_strong';
      }
    });

    expect(scope.scope).toBe('broad_site_observation');
    expect(scope.unmappedShare).toBe(0);
  });

  it('says the scope is unknown rather than guessing when discovery was never counted', () => {
    const scope = scoped((result) => {
      result.site_intelligence = {
        status: 'not_analyzed',
        reason_code: 'not_in_profile',
        data: null,
        stage: 'CLASSIFY',
        completed_at: null,
      };
    });

    expect(scope.scope).toBe('unknown_scope');
    expect(scope.reasons).toEqual(['discovery_counts_missing']);
  });

  it('does not change the coverage score itself', () => {
    const before = cp4AuditResult().search_intelligence.data!.coverage_score;
    const result = clone(cp4AuditResult());
    sampledCrawl(result);
    unmappedClusters(result);

    // The scope is a reading of the number, never an input to it.
    expect(result.search_intelligence.data!.coverage_score).toEqual(before);
  });
});
