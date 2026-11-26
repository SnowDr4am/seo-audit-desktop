import {
  buildContentBenchmarks,
  COMMERCIAL_GAP_VERSION,
  COMPETITOR_PROFILE_VERSION,
  COMPETITOR_QUALIFICATION_VERSION,
  CONTENT_BENCHMARK_VERSION,
  CONTENT_GAP_VERSION,
  isReadableProfile,
  SERP_CLASSIFICATION_VERSION,
  TRUST_GAP_VERSION,
} from '@scanner/analyzers';
import {
  COMPETITIVE_COMPATIBILITY_VERSION,
  COMPETITOR_BUDGET_VERSION,
  SERP_RESULT_KINDS,
  TARGET_ARCHETYPE_VERSION,
  type SerpResultKind,
} from '@scanner/config';
import type {
  CompetitiveGap,
  CompetitorCandidate,
  CompetitorIntelligenceData,
  CompetitorPageProfile,
  PageType,
  RepresentativeQuery,
  SerpResultClassification,
} from '@scanner/report-schema';
import type { CompetitorContext } from './context.js';

export type CompetitorAssembleInput = {
  competitors: CompetitorContext;
  representativeQueries: RepresentativeQuery[];
  classifications: SerpResultClassification[];
  candidates: CompetitorCandidate[];
  targetProfiles: CompetitorPageProfile[];
  competitorProfiles: CompetitorPageProfile[];
  gaps: CompetitiveGap[];
  clustersCompared: number;
  extraSerpUsed: number;
  pagesFetched: number;
  pagesFailed: number;
  renderedProbes: number;
  stoppedBy: string[];
  collectedAt: string | null;
};

const countKinds = (
  classifications: SerpResultClassification[],
): Partial<Record<SerpResultKind, number>> => {
  const counts: Partial<Record<SerpResultKind, number>> = {};
  for (const kind of SERP_RESULT_KINDS) {
    const value = classifications.filter((entry) => entry.kind === kind).length;
    if (value > 0) counts[kind] = value;
  }
  return counts;
};

/** One place where CP4's measurements become the section the UI and the PDF read (CP4 § 12). */
export function assembleCompetitorIntelligence(
  input: CompetitorAssembleInput,
): CompetitorIntelligenceData {
  const budget = input.competitors.budget;
  const qualified = input.candidates.filter((candidate) => candidate.qualified);
  /**
   * The ceiling counts competitors actually compared. A domain that qualified and then
   * refused the request is still a qualified candidate; it simply never entered any
   * denominator, and the report has to be able to say so (CP4 calibration § 2).
   */
  const compared = input.candidates.filter((candidate) => candidate.comparable);
  // Any candidate we tried and could not read, whether or not the SERP evidence had already
  // qualified it. The report has to be able to say "we looked and could not see".
  const inaccessible = input.candidates.filter(
    (candidate) =>
      candidate.evidence_state === 'inaccessible' || candidate.evidence_state === 'render_required',
  );
  const countKind = (kind: CompetitorCandidate['kind']): number =>
    input.candidates.filter((candidate) => candidate.kind === kind).length;

  /**
   * Readable competitor pages by document type — the denominator every same-type gap and
   * every distribution is measured against (R5). A page that could not be read is absent
   * from it: counting it would put our blind spot into the Top's denominator.
   */
  const pagesByType: Partial<Record<PageType, number>> = {};
  for (const profile of input.competitorProfiles) {
    if (!isReadableProfile(profile)) continue;
    pagesByType[profile.page_type] = (pagesByType[profile.page_type] ?? 0) + 1;
  }

  const contentBenchmarks = buildContentBenchmarks({
    competitorProfiles: input.competitorProfiles,
    targetProfiles: input.targetProfiles,
  });

  return {
    versions: {
      classification: SERP_CLASSIFICATION_VERSION,
      qualification: COMPETITOR_QUALIFICATION_VERSION,
      profile: COMPETITOR_PROFILE_VERSION,
      content_gap: CONTENT_GAP_VERSION,
      commercial_gap: COMMERCIAL_GAP_VERSION,
      trust_gap: TRUST_GAP_VERSION,
      budget: COMPETITOR_BUDGET_VERSION,
      target_archetype: TARGET_ARCHETYPE_VERSION,
      compatibility: COMPETITIVE_COMPATIBILITY_VERSION,
      content_benchmark: CONTENT_BENCHMARK_VERSION,
    },
    target_archetype: input.competitors.targetArchetype,
    representative_queries: input.representativeQueries,
    classifications: input.classifications,
    candidates: input.candidates,
    target_profiles: input.targetProfiles,
    competitor_profiles: input.competitorProfiles,
    gaps: input.gaps,
    content_benchmarks: contentBenchmarks,
    budget: {
      version: COMPETITOR_BUDGET_VERSION,
      representative_serps_allowed: budget.maxRepresentativeSerps,
      representative_serps_used: input.representativeQueries.length,
      extra_serp_queries_allowed: budget.maxExtraSerpQueries,
      extra_serp_queries_used: input.extraSerpUsed,
      candidate_domains_allowed: budget.maxCandidateDomains,
      candidate_domains_considered: input.candidates.length,
      qualified_allowed: budget.maxQualifiedCompetitors,
      qualified_used: compared.length,
      pages_per_domain_allowed: budget.maxPagesPerDomain,
      total_pages_allowed: budget.maxTotalPages,
      total_pages_fetched: input.pagesFetched,
      total_pages_failed: input.pagesFailed,
      rendered_probes_allowed: budget.maxRenderedCompetitorProbes,
      rendered_probes_used: input.renderedProbes,
      limit_reached: input.stoppedBy.length > 0,
      stopped_by: [...new Set(input.stoppedBy)].sort(),
    },
    freshness: {
      collected_at: input.collectedAt,
      from_cache: false,
    },
    summary: {
      representative_queries: input.representativeQueries.length,
      serp_results_classified: input.classifications.length,
      kind_counts: countKinds(input.classifications),
      candidates: input.candidates.length,
      qualified: qualified.length,
      comparable: compared.length,
      inaccessible: inaccessible.length,
      section_competitors: countKind('competing_tool_or_section'),
      direct_competitors: countKind('direct_product_competitor'),
      adjacent_competitors: countKind('adjacent_product_competitor'),
      content_competitors: countKind('content_competitor'),
      non_product_presence: countKind('non_product_serp_presence'),
      competitor_pages_fetched: input.pagesFetched,
      competitor_pages_failed: input.pagesFailed,
      pages_by_type: pagesByType,
      gaps_total: input.gaps.length,
      gaps_high: input.gaps.filter((gap) => gap.severity === 'high').length,
      clusters_compared: input.clustersCompared,
    },
  };
}
