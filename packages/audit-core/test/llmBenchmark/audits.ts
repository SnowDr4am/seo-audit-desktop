import type { AuditResult } from '@scanner/report-schema';

/**
 * The audit as it looks when the SERP stage checked no result page: no positions, no top-N
 * counts, no coverage number, no Search Coverage axis. This is the Lumee run's shape.
 */
export const withSerpNotMeasured = (audit: AuditResult): AuditResult => {
  const data = audit.search_intelligence.data!;
  const opportunities = audit.opportunities.map((opportunity) => ({
    ...opportunity,
    level: 'medium' as const,
    best_rank: null,
  }));
  const axes = { ...audit.scores.axes };
  delete axes.search_coverage;
  return {
    ...audit,
    search_intelligence: {
      ...audit.search_intelligence,
      data: {
        ...data,
        serp: [],
        clusters: data.clusters.map((cluster) => ({
          ...cluster,
          serp_queries: [],
          ranking_urls: [],
          best_rank: null,
        })),
        serp_run: {
          status: 'not_measured',
          reason: 'stage_deadline_exhausted',
          planned: data.clusters.length,
          executed: 0,
          with_results: 0,
          empty_results: 0,
          failed: 0,
          stage_deadline_ms: 180_000,
          elapsed_ms: 180_000,
        },
        summary: {
          ...data.summary,
          queries_in_top_3: null,
          queries_in_top_10: null,
          queries_in_top_20: null,
          queries_not_found: null,
        },
        opportunities,
        coverage_score:
          data.coverage_score === null
            ? null
            : {
                ...data.coverage_score,
                value: null,
                sufficiency: {
                  version: 'coverage_sufficiency@1',
                  state: 'insufficient_evidence',
                  reasons: ['serp_not_measured'],
                  clusters_scored: data.clusters.length,
                  serp_checked_clusters: 0,
                  serp_eligible_clusters: data.clusters.length,
                  landing_candidates_known: null,
                  landing_candidates_crawled: null,
                  mapping_uncertain_share: 0,
                },
              },
      },
    },
    opportunities,
    scores: { ...audit.scores, axes },
  };
};
