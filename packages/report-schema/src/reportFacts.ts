import type { AuditResult } from './auditResult.js';
import type { LabCoverage } from './performance.js';
import { labCoverageOf } from './performanceValidity.js';
import {
  collectionStatesOf,
  llmAccountingOf,
  type CollectionSection,
  type CollectionStatus,
  type LlmAccounting,
} from './reportConsistency.js';
import { serpMeasurementOf } from './searchMeasurement.js';
import { scoreVisibility, visibilityInputOf, type VisibilityScore } from './visibilityScore.js';

export const REPORT_FACTS_VERSION = 'report_facts@1';

export type MeasurementState = 'measured' | 'partial' | 'not_measured';

const technicalConfidenceOf = (coverage: LabCoverage): 'high' | 'medium' | 'low' =>
  coverage.confidence === 'high' ? 'high' : coverage.confidence === 'medium' ? 'medium' : 'low';

/**
 * Every total the report, the desktop screen, the executive summary, the action plan and the
 * model input quote, computed once from the stored audit. A number that exists here is never
 * recounted elsewhere: "8 / 9 / 10 overlap risks" on three pages of one report was three places
 * counting the same thing three ways. `null` is "not measured", never zero.
 */
export type ReportFacts = {
  version: string;
  crawl: {
    pages_requested: number;
    pages_fetched: number;
    pages_failed: number;
    urls_discovered: number | null;
    crawl_ratio: number | null;
    limited_by: string;
    cut_short: boolean;
    /** True only when the runaway guard, not a page budget, ended the crawl. */
    safety_cap_triggered: boolean;
    /** URLs the trap rules refused, all reasons together. */
    excluded_total: number;
    /** Attempted pages that never answered. Separate from `excluded_total`: a different fact. */
    failed_total: number;
    key_pages_known: number | null;
    key_pages_crawled: number | null;
    seo_landings_known: number | null;
    seo_landings_crawled: number | null;
    render_budget: number | null;
    render_selected: number | null;
    rendered: number;
  };
  findings: {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
    /** critical + high */
    errors: number;
    /** medium + low */
    warnings: number;
    systemic: number;
  };
  technical_health: {
    value: number | null;
    includes_performance: boolean;
    performance_state: MeasurementState;
    /** `null` on a score stored before it was recorded and never measured again. */
    confidence: 'high' | 'medium' | 'low' | null;
    /** Valid lab samples out of the selected ones; missing and invalid pages are not good pages. */
    performance_coverage: LabCoverage | null;
    /**
     * What the number is made of. A composite called «Техническое состояние» whose penalty is
     * almost entirely lab speed on three pages reads to a site owner as «36% моего технического
     * SEO сломано», and that is not what it measured. The two halves are counted separately so
     * the report can say which one moved the score.
     */
    penalty: {
      total: number;
      from_performance: number;
      from_other: number;
      /** 0..1; `null` when nothing lowered the score at all. */
      performance_share: number | null;
      /** Signal codes behind the non-performance half. */
      other_signal_codes: string[];
    };
  };
  search: {
    available: boolean;
    clusters_total: number | null;
    confirmed: number | null;
    confirmed_without_landing: number | null;
    recommendation_eligible: number | null;
    overlap_risks: number | null;
    overlap_risks_confirmed: number | null;
    observed_cannibalization: number | null;
    serp: {
      state: MeasurementState;
      reason: string | null;
      checked_queries: number;
      /** Confirmed clusters whose result page was bought — the only clusters positions speak of. */
      checked_clusters: number;
      /** Confirmed clusters: every sentence about the checked share uses this denominator. */
      eligible_clusters: number | null;
      unchecked_clusters: number | null;
      in_top_10: number | null;
      not_found: number | null;
      depth: number | null;
    };
    presence: {
      state: 'observed_in_serp' | 'not_observed_in_checked_top_n' | 'not_measured';
      queries_with_site: number | null;
      checked_queries: number;
      depth: number | null;
    };
    coverage: {
      state: 'measured' | 'low_confidence' | 'insufficient_evidence' | 'not_measured';
      value: number | null;
      reasons: string[];
    };
  };
  links: {
    pages_without_observed_inlinks: number | null;
    pages_reached_only_via_sitemap: number | null;
  };
  content: {
    pages_analyzed: number | null;
    benchmark_state: MeasurementState;
    pages_benchmarked: number | null;
  };
  action_plan: { groups: number; groups_without_findings: number };
  /**
   * The two numbers the cover leads with. `build` is technical health without the lab speed
   * penalty — how the pages are made; `visibility` is whether search can find and prefer them.
   * They are kept apart because a site built to every rule can still be absent from search,
   * and one blended number hides which of the two is the problem.
   */
  scores: { build: number | null; visibility: VisibilityScore };
  /** Every model request of the audit, not only the analyst's. */
  llm: LlmAccounting;
  collection: Record<CollectionSection, CollectionStatus>;
};

const count = <T>(items: T[], predicate: (item: T) => boolean): number =>
  items.filter(predicate).length;

export function reportFactsOf(result: AuditResult): ReportFacts {
  const findings = result.findings;
  const technical = result.technical.data;
  const site = result.site_intelligence.data;
  const keyPages = result.crawl_summary.key_pages;
  const search = result.search_intelligence.data;
  const serpState = serpMeasurementOf(search);
  const serpMeasured = serpState !== 'not_measured';

  const clusters = search?.clusters ?? [];
  const confirmed = clusters.filter((cluster) => cluster.relevance.status === 'confirmed');
  // Not `serp[].cluster_id`: those ids are taken before the SERP refinement merges clusters, so
  // they name clusters that no longer exist and count one merged cluster several times.
  const checkedClusters = confirmed.filter((cluster) => cluster.serp_queries.length > 0);
  const queriesWithSite = (search?.serp ?? []).filter(
    (query) => query.site_positions.length > 0,
  ).length;

  const coverage = search?.coverage_score ?? null;
  const coverageState: ReportFacts['search']['coverage']['state'] =
    coverage === null
      ? 'not_measured'
      : (coverage.sufficiency?.state ?? (coverage.value === null ? 'not_measured' : 'measured'));

  const performance = result.performance.data;
  const performanceState: MeasurementState =
    performance === null
      ? 'not_measured'
      : performance.lab.status === 'measured'
        ? 'measured'
        : performance.lab.status === 'partial'
          ? 'partial'
          : 'not_measured';

  const performanceCoverage = labCoverageOf(performance);

  const contributions = result.scores.axes.technical?.contributions ?? [];
  const penaltyOf = (predicate: (code: string) => boolean): number =>
    Number(
      contributions
        .filter((row) => predicate(row.signal_code))
        .reduce((total, row) => total + Math.min(0, row.delta), 0)
        .toFixed(2),
    );
  const performancePenalty = Math.abs(penaltyOf((code) => code.startsWith('PERFORMANCE.')));
  const otherPenalty = Math.abs(penaltyOf((code) => !code.startsWith('PERFORMANCE.')));
  const totalPenalty = Number((performancePenalty + otherPenalty).toFixed(2));

  const content = result.content.data;
  const benchmarkMeasured = content !== null && content.benchmark_reason_code === null;

  return {
    version: REPORT_FACTS_VERSION,
    crawl: {
      pages_requested: result.crawl_summary.pages_requested,
      pages_fetched: result.crawl_summary.pages_fetched,
      pages_failed: result.crawl_summary.pages_failed,
      urls_discovered: site?.coverage.discovered ?? technical?.crawl.urls_discovered ?? null,
      crawl_ratio: site?.coverage.ratio ?? null,
      limited_by: result.crawl_summary.limited_by,
      cut_short: result.crawl_summary.limited_by !== 'not_limited',
      safety_cap_triggered: result.crawl_summary.safety_cap_triggered,
      excluded_total: result.crawl_summary.excluded.reduce((sum, row) => sum + row.count, 0),
      failed_total: result.crawl_summary.pages_failed,
      key_pages_known: keyPages?.known ?? null,
      key_pages_crawled: keyPages?.crawled ?? null,
      seo_landings_known: keyPages?.seo_landings_known ?? null,
      seo_landings_crawled: keyPages?.seo_landings_crawled ?? null,
      render_budget: technical?.render.budget ?? null,
      render_selected: technical?.render.selected ?? null,
      rendered: result.crawl_summary.pages_rendered,
    },
    findings: {
      total: findings.length,
      critical: count(findings, (finding) => finding.severity === 'critical'),
      high: count(findings, (finding) => finding.severity === 'high'),
      medium: count(findings, (finding) => finding.severity === 'medium'),
      low: count(findings, (finding) => finding.severity === 'low'),
      info: count(findings, (finding) => finding.severity === 'info'),
      errors: count(findings, (finding) => ['critical', 'high'].includes(finding.severity)),
      warnings: count(findings, (finding) => ['medium', 'low'].includes(finding.severity)),
      systemic: count(findings, (finding) => finding.systemic),
    },
    technical_health: {
      value: result.scores.axes.technical?.value ?? null,
      includes_performance:
        result.scores.version === 'technical-health@2' ||
        result.scores.version === 'technical-health@3',
      performance_state: performanceState,
      confidence:
        result.scores.axes.technical?.confidence ??
        (performanceCoverage === null ? null : technicalConfidenceOf(performanceCoverage)),
      performance_coverage: performanceCoverage,
      penalty: {
        total: totalPenalty,
        from_performance: performancePenalty,
        from_other: otherPenalty,
        performance_share:
          totalPenalty === 0 ? null : Number((performancePenalty / totalPenalty).toFixed(3)),
        other_signal_codes: contributions
          .filter((row) => !row.signal_code.startsWith('PERFORMANCE.') && row.delta < 0)
          .map((row) => row.signal_code),
      },
    },
    search: {
      available: search !== null,
      clusters_total: search === null ? null : clusters.length,
      confirmed: search === null ? null : confirmed.length,
      confirmed_without_landing:
        search === null
          ? null
          : count(confirmed, (cluster) => cluster.coverage === 'no_dedicated_landing'),
      recommendation_eligible:
        search === null
          ? null
          : count(clusters, (cluster) => cluster.relevance.recommendation_eligible),
      overlap_risks:
        search === null
          ? null
          : count(clusters, (cluster) => cluster.cannibalization?.kind === 'landing_overlap_risk'),
      overlap_risks_confirmed:
        search === null
          ? null
          : count(confirmed, (cluster) => cluster.cannibalization?.kind === 'landing_overlap_risk'),
      observed_cannibalization:
        search === null
          ? null
          : count(
              clusters,
              (cluster) => cluster.cannibalization?.kind === 'observed_cannibalization',
            ),
      serp: {
        state: serpState,
        reason: search?.serp_run.reason ?? (search === null ? 'provider_not_configured' : null),
        checked_queries: search?.serp.length ?? 0,
        checked_clusters: checkedClusters.length,
        eligible_clusters: search === null ? null : confirmed.length,
        unchecked_clusters: search === null ? null : confirmed.length - checkedClusters.length,
        in_top_10: serpMeasured ? (search?.summary.queries_in_top_10 ?? null) : null,
        not_found: serpMeasured ? (search?.summary.queries_not_found ?? null) : null,
        depth: search?.limits.serp_depth ?? null,
      },
      presence: {
        state: !serpMeasured
          ? 'not_measured'
          : queriesWithSite > 0
            ? 'observed_in_serp'
            : 'not_observed_in_checked_top_n',
        queries_with_site: serpMeasured ? queriesWithSite : null,
        checked_queries: search?.serp.length ?? 0,
        depth: search?.limits.serp_depth ?? null,
      },
      coverage: {
        state: coverageState,
        value: coverageState === 'insufficient_evidence' ? null : (coverage?.value ?? null),
        reasons: coverage?.sufficiency?.reasons ?? [],
      },
    },
    links: {
      pages_without_observed_inlinks:
        technical?.link_graph.pages_observed_no_inlinks_in_measured_graph ?? null,
      pages_reached_only_via_sitemap: technical?.link_graph.pages_reached_only_via_sitemap ?? null,
    },
    content: {
      pages_analyzed: content?.summary.pages_analyzed ?? null,
      benchmark_state: benchmarkMeasured ? 'measured' : 'not_measured',
      pages_benchmarked: benchmarkMeasured ? (content?.summary.pages_benchmarked ?? null) : null,
    },
    action_plan: {
      groups: result.action_plan.groups.length,
      groups_without_findings: count(
        result.action_plan.groups,
        (group) => group.finding_ids.length === 0,
      ),
    },
    scores: {
      build:
        result.scores.axes.technical === undefined
          ? null
          : Math.max(0, Math.min(100, Math.round(100 - otherPenalty))),
      visibility: scoreVisibility(visibilityInputOf(result)),
    },
    llm: llmAccountingOf(result),
    collection: collectionStatesOf(result),
  };
}
