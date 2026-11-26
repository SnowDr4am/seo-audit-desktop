import {
  ANALYST_INPUT_VERSION,
  analystInputLimits,
  coverageSufficiencyPolicy,
} from '@scanner/config';
import {
  ABSENCE_GAP_SUBJECTS,
  gapAbsenceSupported,
  intentPartnersOf,
  isValidLabRun,
  labCoverageOf,
  labRunValidityOf,
  newLandingBlockersOf,
  reportFactsOf,
  searchCoverageScopeOf,
  type ReportFacts,
} from '@scanner/report-schema';
import type { AuditResult, CompetitorPageProfile, Finding } from '@scanner/report-schema';

/**
 * The compact evidence bundle CP5 sends. It is built from `AuditResult` alone, by pure
 * arithmetic and selection: nothing here is generated text, nothing is re-measured, and
 * nothing that reaches it has ever been HTML. The model sees aggregates, representatives and
 * the ids it is allowed to point at — a keyword export or a page inventory would teach it
 * nothing a count does not, and would be what makes one call expensive (CP5 § 1).
 */
export type AnalystInputBundle = Record<string, unknown>;

/**
 * Everything the model may legitimately refer back to. The validator resolves each answer
 * against this set, so a reference the model never actually saw cannot survive — which is
 * what makes "evidence_refs exist" a checkable property rather than a hope (CP5 § 9).
 */
export type AnalystRefIndex = {
  evidenceIds: Set<string>;
  findingIds: Set<string>;
  clusterIds: Set<string>;
  opportunityIds: Set<string>;
  gapIds: Set<string>;
  urls: Set<string>;
  competitors: Set<string>;
  /** Every numeric token the bundle states. Anything else in the answer is invented. */
  numbers: Set<string>;
  /** What the audit is entitled to say about overlap and about positions.  */
  claims: AnalystClaimContext;
};

/**
 * The two audit facts a narrative most often overstates, in the only form that can be
 * checked: whether the site was ever *seen* ranking, and whether two of its pages were ever
 * seen ranking for the same query. Both are derived from stored SERP windows, so a claim
 * that contradicts them is contradicting a measurement rather than an opinion (polish § 4).
 */
export type AnalystClaimContext = {
  /** Clusters where two of the site's own URLs appeared in the same checked window. */
  observedCannibalization: number;
  /** Clusters where several internal pages merely look like the same answer. */
  landingOverlapRisks: number;
  /** SERP windows the audit actually opened. Zero means nothing about positions is known. */
  serpQueriesChecked: number;
  clustersChecked: number;
  clustersUnchecked: number;
  /** Deepest window the audit looked through, stated so "Top-N" is never guessed. */
  serpDepthChecked: number;
  /** Site URLs seen at a position inside a checked window. */
  rankingUrls: Set<string>;
  /** Site URLs the audit looked for in a checked window and did not find. */
  notFoundUrls: Set<string>;
  /** True when at least one position was actually observed anywhere in the audit. */
  rankingObserved: boolean;
  /**
   * How much of the site the crawl actually opened. A Search Coverage number built on a
   * sample describes the sample, and a sentence that turns it into a statement about the
   * whole site is an overclaim the audit cannot support.
   */
  coverageSampled: boolean;
  crawlObserved: number;
  crawlDiscovered: number | null;
  /** What this audit's measurements allow a narrative to conclude at all. */
  policy: RecommendationPolicy;
  /**
   * Clusters a new page would contradict — an existing candidate, an overlap, a shared intent —
   * by id and by the wording a sentence would name them with.
   */
  newLandingBlocked?: { clusterIds: Set<string>; phrases: string[] };
  /** Clusters the SERP answers as one intent with another, by id and by their wording. */
  sharedIntent?: { clusterIds: Set<string>; phrases: string[] };
  /** Images the crawl found without width/height; `null` when no page's images were read. */
  imagesWithoutDimensions?: number | null;
  /** The only counts a narrative may state, per noun. Anything else is a count it made up. */
  counts: {
    clusters: Set<string>;
    pages: Set<string>;
    queries: Set<string>;
    findings: Set<string>;
  };
};

/**
 * Conclusions decided by code before the model is asked anything. The prompt states them, and
 * the guard enforces them: a model told "do not propose a new page" that proposes one anyway
 * loses the sentence, whatever its wording.
 */
export type RecommendationPolicy = {
  /** SERP measured, coverage measured and the known landings read: "no page" is the site's gap. */
  allow_create_landing: boolean;
  allow_ranking_claim: boolean;
  allow_coverage_number: boolean;
  /** Never: an autonomous audit sees result pages, not the index. */
  allow_indexation_claim: false;
  forbidden_conclusions: string[];
};

export function recommendationPolicyOf(facts: ReportFacts): RecommendationPolicy {
  const serpMeasured = facts.search.serp.state !== 'not_measured';
  const landingsRead =
    facts.crawl.seo_landings_known === null || facts.crawl.seo_landings_known === 0
      ? !facts.crawl.cut_short
      : (facts.crawl.seo_landings_crawled ?? 0) / facts.crawl.seo_landings_known >=
        coverageSufficiencyPolicy.measuredLandingShare;
  const allowCreate = serpMeasured && facts.search.coverage.state === 'measured' && landingsRead;
  const forbidden = ['indexation_status', 'ranking_factor_causality'];
  if (!allowCreate) forbidden.push('create_new_landing');
  if (!serpMeasured) forbidden.push('ranking_or_visibility', 'competitor_top_comparison');
  if (facts.search.coverage.value === null) forbidden.push('search_coverage_number');
  return {
    allow_create_landing: allowCreate,
    allow_ranking_claim: serpMeasured,
    allow_coverage_number: facts.search.coverage.value !== null,
    allow_indexation_claim: false,
    forbidden_conclusions: forbidden,
  };
}

const countsOf = (facts: ReportFacts, result: AuditResult): AnalystClaimContext['counts'] => {
  const set = (values: (number | null)[]): Set<string> =>
    new Set(values.filter((value): value is number => value !== null).map(String));
  // Page counts the audit measured outside the crawl totals: every finding's affected/total
  // ("40 из 40") and the lab sample with its poor pages per metric ("CLS на 3 из 3").
  const allRuns = result.performance.data?.lab.runs ?? [];
  const runs = allRuns.filter((run) => isValidLabRun(run, allRuns));
  const poorPerMetric = ['lcp', 'cls', 'ttfb', 'fcp'].map(
    (code) =>
      runs.filter((run) =>
        run.metrics.some((metric) => metric.code === code && metric.rating === 'poor'),
      ).length,
  );
  const measuredPages = [
    runs.length,
    ...poorPerMetric,
    ...result.findings.flatMap((finding) => [
      finding.scope.affected.count,
      finding.scope.affected.total,
    ]),
  ];
  return {
    clusters: set([
      facts.search.clusters_total,
      facts.search.confirmed,
      facts.search.confirmed_without_landing,
      facts.search.recommendation_eligible,
      facts.search.overlap_risks,
      facts.search.overlap_risks_confirmed,
      facts.search.observed_cannibalization,
      facts.search.serp.checked_clusters,
      facts.search.serp.eligible_clusters,
    ]),
    pages: set([
      facts.crawl.pages_fetched,
      facts.crawl.pages_requested,
      facts.crawl.pages_failed,
      facts.crawl.urls_discovered,
      facts.crawl.key_pages_known,
      facts.crawl.key_pages_crawled,
      facts.crawl.seo_landings_known,
      facts.crawl.seo_landings_crawled,
      facts.crawl.rendered,
      facts.links.pages_without_observed_inlinks,
      facts.content.pages_analyzed,
      ...measuredPages,
    ]),
    queries: set([
      facts.search.serp.checked_queries,
      facts.search.serp.in_top_10,
      facts.search.serp.not_found,
      facts.search.presence.queries_with_site,
    ]),
    findings: set([
      facts.findings.total,
      facts.findings.errors,
      facts.findings.warnings,
      facts.findings.systemic,
      facts.findings.critical,
      facts.findings.high,
      facts.findings.medium,
      facts.findings.low,
    ]),
  };
};

const L = analystInputLimits;

const clip = (value: string | null | undefined, limit = L.maxTextChars): string | null =>
  value === null || value === undefined || value === '' ? null : value.slice(0, limit);

const counted = <T>(items: T[], key: (item: T) => string): { value: string; count: number }[] => {
  const tally = new Map<string, number>();
  for (const item of items) tally.set(key(item), (tally.get(key(item)) ?? 0) + 1);
  return [...tally.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1));
};

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'];

const findingWeight = (finding: Finding): number => {
  const severity = SEVERITY_ORDER.indexOf(finding.severity);
  return (severity === -1 ? SEVERITY_ORDER.length : severity) - (finding.systemic ? 0.5 : 0);
};

/** `present` factor codes only. An `absent` list of forty codes is noise, its count is not. */
const presentCodes = (record: Record<string, { state: string }>): string[] =>
  Object.entries(record)
    .filter(([, observation]) => observation.state === 'present')
    .map(([code]) => code)
    .sort();

const absentCodes = (record: Record<string, { state: string }>): string[] =>
  Object.entries(record)
    .filter(([, observation]) => observation.state === 'absent')
    .map(([code]) => code)
    .sort();

const profileDigest = (
  profile: CompetitorPageProfile,
  unconfirmedAbsences: ReadonlySet<string> = new Set(),
): Record<string, unknown> => ({
  url: profile.url,
  domain: profile.domain,
  is_target: profile.is_target,
  role: profile.role,
  cluster_id: profile.cluster_id,
  rank: profile.rank,
  word_count: profile.word_count,
  section_count: profile.section_count,
  form_count: profile.form_count,
  schema_types: profile.schema_types.slice(0, 5),
  content_present: presentCodes(profile.content),
  commercial_present: presentCodes(profile.commercial),
  commercial_absent: absentCodes(profile.commercial).filter(
    (code) => !unconfirmedAbsences.has(code),
  ),
});

function technicalBlock(result: AuditResult): Record<string, unknown> {
  const technical = result.technical.data;
  const findings = [...result.findings].sort((a, b) => findingWeight(a) - findingWeight(b));
  const carried = findings.slice(0, L.maxFindings);

  return {
    section_status: result.technical.status,
    health_score: result.scores.axes.technical?.value ?? null,
    pages_fetched: result.crawl_summary.pages_fetched,
    pages_failed: result.crawl_summary.pages_failed,
    pages_rendered: result.crawl_summary.pages_rendered,
    crawl_limited_by: result.crawl_summary.limited_by,
    // How the sample was built, so the model reads "40 pages across 9 URL patterns" rather
    // than "40 pages" and generalises from a branch the crawl happened to open.
    crawl_plan:
      result.crawl_summary.plan === null
        ? null
        : {
            patterns_found: result.crawl_summary.plan.patterns_found,
            patterns_sampled: result.crawl_summary.plan.patterns_sampled,
            selected_by_reason: result.crawl_summary.plan.selected_by_reason,
          },
    indexability: technical?.indexability ?? null,
    canonical:
      technical === null
        ? null
        : {
            self: technical.canonical.self,
            other: technical.canonical.other,
            missing: technical.canonical.missing,
            invalid: technical.canonical.invalid,
          },
    on_page: technical?.on_page ?? null,
    render:
      technical === null
        ? null
        : {
            available: technical.render.available,
            selected: technical.render.selected,
            rendered: technical.render.rendered,
            failed: technical.render.failed,
            differing: technical.render.comparisons.length,
          },
    findings_total: result.findings.length,
    findings_by_severity: counted(result.findings, (finding) => finding.severity),
    // Every finding the model is allowed to reason about, with its own denominator attached:
    // "19 of 20 checked pages", never "19 pages of the site" (CP2 § 17).
    findings: carried.map((finding) => ({
      id: finding.id,
      code: finding.code,
      severity: finding.severity,
      confidence: finding.confidence,
      systemic: finding.systemic,
      scope: finding.scope.type,
      affected: finding.scope.affected.count,
      observed: finding.scope.affected.total,
      sample_urls: finding.scope.affected.sample_urls.slice(0, L.maxFindingSampleUrls),
      templates: finding.template_breakdown.slice(0, 3).map((row) => ({
        template_id: row.template_id,
        affected: row.affected,
        observed: row.observed,
        kind: row.kind,
      })),
      facts: finding.facts.slice(0, L.maxFindingFacts).map((fact) => ({
        code: fact.code,
        value: typeof fact.value === 'object' ? null : fact.value,
      })),
      evidence_ids: finding.evidence_ids.slice(0, L.maxFindingEvidenceIds),
      recommendation_code: finding.recommendation?.code ?? null,
    })),
    findings_omitted: Math.max(0, result.findings.length - carried.length),
    templates: (result.site_intelligence.data?.templates ?? [])
      .slice(0, L.maxTemplates)
      .map((template) => ({
        id: template.template_id,
        label: clip(template.label),
        page_type: template.page_type,
        observed: template.coverage.observed,
        discovered: template.coverage.discovered,
      })),
    page_types: (result.site_intelligence.data?.page_types ?? []).map((row) => ({
      page_type: row.page_type,
      observed: row.observed,
      discovered: row.discovered,
      indexable: row.indexable,
    })),
  };
}

function searchBlock(result: AuditResult): Record<string, unknown> {
  const data = result.search_intelligence.data;
  if (data === null) {
    return { available: false, reason_code: result.search_intelligence.reason_code ?? null };
  }

  // Confirmed semantics first: an unconfirmed cluster is not this site's demand, and telling
  // a model otherwise would invite a recommendation the audit cannot support (polish § 2).
  const clusters = [...data.clusters]
    .filter((cluster) => cluster.relevance.status !== 'rejected')
    // The model is never shown demand the semantic layer refused to act on: a film title it is
    // handed as "a cluster" is a film title it may call a growth point.
    .filter((cluster) => {
      const queryClass = cluster.relevance.query_class ?? null;
      return (
        queryClass === null ||
        queryClass === 'product_relevant' ||
        queryClass === 'informational_relevant'
      );
    })
    .sort(
      (a, b) =>
        (a.relevance.status === 'confirmed' ? 0 : 1) -
          (b.relevance.status === 'confirmed' ? 0 : 1) ||
        b.demand.primary_query_frequency - a.demand.primary_query_frequency,
    )
    .slice(0, L.maxClusters);

  const overlaps = data.cannibalization.slice(0, L.maxOverlapClusters);
  // R4. Pairs that reached a verdict, strongest first. A pair the SERP could not settle is
  // deliberately not sent: it would read as a weak "different", which is the one reading the
  // layer exists to prevent.
  const relations = data.intent_relations
    .filter((relation) => relation.status !== 'insufficient_serp_evidence')
    .slice(0, L.maxIntentRelations);

  return {
    available: true,
    settings: {
      engine: data.settings.engine,
      market: data.settings.market,
      language: data.settings.language,
      region: data.settings.region.label,
    },
    coverage_score: data.coverage_score,
    /**
     * What the coverage number is entitled to describe. Sent next to the number itself so
     * the answer cannot separate them (`coverage_scope@1`).
     */
    coverage_scope: (() => {
      const scope = searchCoverageScopeOf(result);
      return {
        scope: scope.scope,
        pages_observed: scope.observed,
        pages_discovered: scope.discovered,
        page_limit_reached: scope.pageLimitReached,
        clusters_without_page_share: scope.unmappedShare,
        reasons: scope.reasons,
      };
    })(),
    summary: data.summary,
    limits: {
      serp_depth: data.limits.serp_depth,
      serp_queries_allowed: data.limits.serp_queries_allowed,
      budget_limit_reached: data.limits.budget_limit_reached,
      stopped_by: data.limits.stopped_by,
    },
    topics: data.topics.slice(0, L.maxTopics).map((topic) => clip(topic.label)),
    clusters: clusters.map((cluster) => ({
      id: cluster.cluster_id,
      label: clip(cluster.label),
      primary_keyword: clip(cluster.primary_keyword),
      keyword_count: cluster.demand.keyword_count,
      primary_query_frequency: cluster.demand.primary_query_frequency,
      demand_level: cluster.demand.level,
      frequency_metric: cluster.demand.frequency_metric,
      intent: cluster.intent,
      relevance: cluster.relevance.status,
      recommendation_eligible: cluster.relevance.recommendation_eligible,
      coverage: cluster.coverage,
      best_rank: cluster.best_rank,
      not_found_within_top: cluster.not_found_within_top,
      landing:
        cluster.landing === null
          ? null
          : {
              status: cluster.landing.status,
              url: cluster.landing.primary_url,
              confidence: Number(cluster.landing.confidence.toFixed(2)),
              indexability_block: cluster.landing.indexability_block,
              subject_conflict: cluster.landing.subject_conflict,
            },
      opportunity_id: cluster.opportunity_id,
    })),
    clusters_omitted: Math.max(0, data.clusters.length - clusters.length),
    // Checked result pages, stated as what they are: a bounded window, never "the SERP".
    checked_queries: data.serp.slice(0, L.maxCheckedQueries).map((query) => ({
      query: clip(query.query),
      cluster_id: query.cluster_id,
      depth_checked: query.depth_checked,
      best_rank: query.best_rank,
      not_found_within_top: query.not_found_within_top,
      evidence_ref: query.evidence_ref,
    })),
    opportunities: result.opportunities.slice(0, L.maxOpportunities).map((opportunity) => ({
      id: opportunity.id,
      cluster_id: opportunity.cluster_id,
      cluster_label: clip(opportunity.cluster_label),
      type: opportunity.type,
      level: opportunity.level,
      score: opportunity.score,
      effort: opportunity.effort,
      inputs: opportunity.inputs,
      level_caps: opportunity.level_caps,
      primary_query_frequency: opportunity.primary_query_frequency,
      landing_url: opportunity.landing_url,
      best_rank: opportunity.best_rank,
    })),
    opportunities_omitted: Math.max(0, result.opportunities.length - L.maxOpportunities),
    /**
     * The two are deliberately separate. `landing_overlap_risk` is several plausible internal
     * candidates read off the crawl; `observed_cannibalization` is two of the site's URLs
     * actually seen ranking. Only the second is evidence that pages compete (polish § 4).
     */
    overlap: {
      landing_overlap_risks: data.summary.landing_overlap_risks,
      observed_cannibalization: data.summary.observed_cannibalization,
      items: overlaps.map((risk) => ({
        cluster_id: risk.cluster_id,
        kind: risk.kind,
        reason_codes: risk.reason_codes,
        urls: risk.urls.slice(0, 3),
        ranking_urls: risk.ranking_urls.slice(0, 3),
      })),
    },
    /**
     * R4, and a third thing again. The two above are about the site's own pages; this is about
     * the demand: two clusters the engine answers with the same result set do not need two
     * landing pages, however differently their queries are worded. It is sent so the narrative
     * cannot recommend building a page the SERP has already said is unnecessary.
     *
     * `measured: false` means no pair was ever compared — not that the demand does not overlap.
     */
    intent: {
      measured: data.versions.serp_intent !== '',
      shared_intent_pairs: data.summary.shared_intent_pairs,
      separate_intent_pairs: data.summary.separate_intent_pairs,
      insufficient_pairs: data.summary.insufficient_intent_pairs,
      items: relations.map((relation) => ({
        cluster_a_id: relation.cluster_a_id,
        cluster_b_id: relation.cluster_b_id,
        status: relation.status,
        confidence: relation.confidence,
        shared_urls: relation.evidence.shared_urls.length,
        compared_results: relation.evidence.compared_results,
        recommendation: relation.recommendation.action,
        landing_urls: relation.recommendation.landing_urls.slice(0, 2),
      })),
    },
  };
}

function competitorBlock(result: AuditResult): Record<string, unknown> {
  const data = result.competitor_intelligence.data;
  if (data === null) {
    return { available: false, reason_code: result.competitor_intelligence.reason_code ?? null };
  }

  // Only comparable domains reach the business comparison. A domain that refused the request
  // must never be counted as one that "does not have" a price (CP4 calibration § 2).
  const comparable = data.candidates
    .filter((candidate) => candidate.comparable)
    .sort((a, b) => b.visibility_proxy - a.visibility_proxy)
    .slice(0, L.maxCompetitors);
  const comparableDomains = new Set(comparable.map((candidate) => candidate.domain));

  const readable = data.competitor_profiles
    .filter((profile) => profile.error_code === null && comparableDomains.has(profile.domain))
    .slice(0, L.maxCompetitorPages);

  /**
   * A gap says the site lacks something. Where the site's own detector could not confirm that —
   * free access named only in a script, a support section instead of a phone — the model is not
   * handed the gap, or the page-level absence, to build a headline reason on.
   */
  const gaps = data.gaps.filter(
    (gap) => gap.target_state !== 'absent' || gapAbsenceSupported(result, gap.factor),
  );
  const unconfirmedAbsences = new Set(
    Object.keys(ABSENCE_GAP_SUBJECTS).filter((factor) => !gapAbsenceSupported(result, factor)),
  );

  return {
    available: true,
    denominators: {
      candidates: data.summary.candidates,
      qualified: data.summary.qualified,
      comparable: data.summary.comparable,
      inaccessible: data.summary.inaccessible,
      clusters_compared: data.summary.clusters_compared,
      pages_fetched: data.summary.competitor_pages_fetched,
      pages_failed: data.summary.competitor_pages_failed,
      /** Readable competitor pages per document type — the denominator of a same-type gap. */
      pages_by_type: data.summary.pages_by_type,
    },
    competitors: comparable.map((candidate) => ({
      domain: candidate.domain,
      kind: candidate.kind,
      appearances: candidate.appearances,
      best_rank: candidate.best_rank,
      evidence_state: candidate.evidence_state,
      business_evidence: candidate.business_evidence,
    })),
    target_pages: data.target_profiles
      .slice(0, L.maxCompetitorPages)
      .map((profile) => profileDigest(profile, unconfirmedAbsences)),
    competitor_pages: readable.map((profile) => profileDigest(profile)),
    /**
     * Each gap carries its own denominator on purpose: the claim the audit supports is
     * "4 of the 5 pages we read state a price and this one does not", never "a price improves
     * rankings" (CP4 § 10).
     */
    gaps: gaps.slice(0, L.maxGaps).map((gap) => ({
      id: gap.id,
      factor: gap.factor,
      dimension: gap.dimension,
      target_url: gap.target_url,
      target_state: gap.target_state,
      competitor_present: gap.competitor_present,
      competitor_count: gap.competitor_count,
      prevalence: Number(gap.competitor_prevalence.toFixed(2)),
      severity: gap.severity,
      confidence: Number(gap.confidence.toFixed(2)),
      scope: gap.provenance.scope,
      // `null` means the comparison crossed page types; the model must not word such a gap
      // as a statement about one kind of page (R5).
      page_type: gap.page_type,
      cluster_labels: gap.cluster_labels.slice(0, 2).map((label) => clip(label)),
      evidence_urls: gap.evidence_urls.slice(0, L.maxGapEvidenceUrls),
    })),
    gaps_omitted: Math.max(0, gaps.length - L.maxGaps),
    /**
     * How much page the Top puts behind one kind of document. A spread over a named sample,
     * never a target: the model may say the audited page is below the range these pages
     * occupy, and may not say what number it should reach (R5).
     */
    content_benchmarks: data.content_benchmarks.map((benchmark) => ({
      page_type: benchmark.page_type,
      pages_measured: benchmark.pages_measured,
      domains: benchmark.domains.length,
      target_url: benchmark.target_url,
      metrics: benchmark.metrics.map((metric) => ({
        code: metric.code,
        median: metric.median,
        p25: metric.p25,
        p75: metric.p75,
        target_value: metric.target_value,
      })),
    })),
  };
}

/**
 * What the audit did not establish. Sent explicitly, because a model shown only positives
 * will fill the silence: an unchecked query is not a lost ranking, and an unreachable
 * competitor is not a competitor without a price (CP5 § 1).
 */
function uncertaintyBlock(result: AuditResult): Record<string, unknown> {
  const search = result.search_intelligence.data;
  const competitors = result.competitor_intelligence.data;

  const notChecked: string[] = [];
  const unknown: string[] = [];
  const inaccessible: string[] = [];
  const insufficient: string[] = [];
  const limitations: string[] = [];

  for (const section of result.incomplete_sections) {
    notChecked.push(`${section.section}:${section.status}:${section.reason_code}`);
  }
  if (search === null) notChecked.push('search_intelligence:not_analyzed');
  if (competitors === null) notChecked.push('competitor_intelligence:not_analyzed');

  if (search !== null) {
    const unchecked = search.clusters.filter((cluster) => cluster.serp_queries.length === 0).length;
    if (unchecked > 0) unknown.push(`clusters_without_serp_check:${unchecked}`);
    if (search.summary.observed_cannibalization === 0 && search.summary.landing_overlap_risks > 0) {
      insufficient.push('cannibalization_not_observed_only_overlap_risk');
    }
    // R4. Without the comparison, "do these two demands need two pages" has no answer in this
    // audit — and an unanswered question must not be filled in by the narrative.
    if (search.versions.serp_intent === '') unknown.push('serp_intent_not_measured');
    if (search.limits.budget_limit_reached) {
      limitations.push(`search_budget_stopped_by:${search.limits.stopped_by.join('|')}`);
    }
    limitations.push(`serp_window_depth:${search.limits.serp_depth}`);

    const scope = searchCoverageScopeOf(result);
    if (scope.scope === 'sampled_site_observation') {
      // Stated as a limitation, not as a caveat inside the number: the coverage figure
      // describes the pages the crawl opened, and nothing is known about the rest.
      limitations.push(
        `search_coverage_scope:sampled:${scope.observed}_of_${scope.discovered ?? 'unknown'}`,
      );
    }
  }
  if (competitors !== null) {
    if (competitors.summary.inaccessible > 0) {
      inaccessible.push(`competitor_domains_unreadable:${competitors.summary.inaccessible}`);
    }
    const unread = competitors.candidates.filter(
      (candidate) => candidate.business_evidence === 'unread',
    ).length;
    if (unread > 0) unknown.push(`competitor_business_unread:${unread}`);
    if (competitors.budget.limit_reached) {
      limitations.push(`competitor_budget_stopped_by:${competitors.budget.stopped_by.join('|')}`);
    }
  }
  if (result.scores.axes.search_coverage === undefined) {
    unknown.push('search_coverage_not_scored');
  }
  if (search !== null) {
    const notActionable =
      search.summary.clusters_confirmed - search.summary.clusters_recommendation_eligible;
    if (notActionable > 0) {
      // Confirmed is market evidence; recommendation-eligible is what an action may be built
      // on. A model shown only the first number will happily recommend on the second's behalf.
      insufficient.push(`clusters_confirmed_not_recommendation_eligible:${notActionable}`);
    }
  }

  return {
    not_checked: notChecked,
    unknown,
    inaccessible,
    insufficient_evidence: insufficient,
    excluded_semantics:
      search?.coverage_score === null || search === null
        ? null
        : {
            clusters_excluded: search.coverage_score.clusters_excluded,
            clusters_total: search.coverage_score.clusters_total,
            exclusions: search.coverage_score.exclusions,
          },
    limitations,
    /** Sections the audit never implements at all; the model must not fill them in. */
    never_measured: [
      ...performanceNeverMeasured(result),
      // The autonomous boundary, stated to the model rather than left to be inferred from an
      // absence. Scanner reads what anyone can fetch; it holds no account of the site's owner
      // and buys no third party's index. A model told only "traffic: not measured" will write
      // "your traffic fell" from a position it saw; told this, it cannot.
      'first_party_search_analytics',
      'search_console_clicks_impressions_ctr',
      'webmaster_index_status',
      'backlinks',
      'conversions',
      'ranking_factor_weights',
      // R8 measures markup signals; whether any assistant shows or cites the site is not
      // something this audit can observe.
      'ai_search_visibility',
    ],
  };
}

const CWV_CODES = ['lcp', 'inp', 'cls', 'ttfb'] as const;

/**
 * Which performance metrics this audit has, per source. The blanket `core_web_vitals` entry
 * is kept only for an audit that measured none; otherwise the model is told exactly what it
 * has — "lab LCP on 3 pages" — and exactly what it lacks — "field data: not configured",
 * "INP: in no source" — so it neither ignores a lab number nor invents a field one.
 */
function performanceCoverage(result: AuditResult): {
  measured: { metric: string; source: 'lab' | 'field'; pages: number }[];
  missing: { metric: string; source: 'lab' | 'field'; reason: string }[];
} {
  const data = result.performance.data;
  const measured: { metric: string; source: 'lab' | 'field'; pages: number }[] = [];
  const missing: { metric: string; source: 'lab' | 'field'; reason: string }[] = [];
  if (data === null) return { measured, missing };

  const validRuns = data.lab.runs.filter((run) => isValidLabRun(run, data.lab.runs));
  for (const code of CWV_CODES) {
    const labRows = validRuns.flatMap((run) =>
      run.metrics.filter((metric) => metric.code === code),
    );
    const labMeasured = labRows.filter((metric) => metric.status === 'measured').length;
    if (labMeasured > 0) measured.push({ metric: code, source: 'lab', pages: labMeasured });
    else {
      missing.push({
        metric: code,
        source: 'lab',
        reason:
          code === 'inp'
            ? 'lab_has_no_interaction'
            : (data.lab.reason_code ?? labRows[0]?.reason_code ?? data.lab.status),
      });
    }

    const fieldMeasured = data.field.records.filter((record) =>
      record.metrics.some((metric) => metric.code === code && metric.status === 'measured'),
    ).length;
    if (fieldMeasured > 0) measured.push({ metric: code, source: 'field', pages: fieldMeasured });
    else
      missing.push({
        metric: code,
        source: 'field',
        reason: data.field.reason_code ?? data.field.status,
      });
  }
  return { measured, missing };
}

function performanceNeverMeasured(result: AuditResult): string[] {
  const { measured } = performanceCoverage(result);
  if (measured.length === 0) return ['core_web_vitals'];
  const entries: string[] = [];
  if (!measured.some((row) => row.source === 'field')) entries.push('core_web_vitals_field_data');
  for (const code of CWV_CODES) {
    if (!measured.some((row) => row.metric === code)) entries.push(`performance_metric:${code}`);
  }
  return entries;
}

/**
 * R9, as the model may use it: every measured value with its source, the lab conditions, and
 * the list of what was not measured. Field and lab stay in separate rows; the model is never
 * handed one number standing for both.
 */
function performanceBlock(result: AuditResult): Record<string, unknown> {
  const data = result.performance.data;
  if (data === null) {
    return { available: false, reason_code: result.performance.reason_code ?? null };
  }
  const coverage = performanceCoverage(result);
  return {
    available: true,
    note_code: data.disclaimer_code,
    lab: {
      status: data.lab.status,
      conditions: data.lab.conditions,
      runs: data.lab.runs
        .filter((run) => isValidLabRun(run, data.lab.runs))
        .map((run) => ({
          url: run.url,
          selection_reason: run.selection_reason,
          metrics: run.metrics
            .filter((metric) => metric.status === 'measured')
            .map((metric) => ({ code: metric.code, value: metric.value, rating: metric.rating })),
          script_bytes: run.resources.find((row) => row.type === 'script')?.bytes ?? 0,
          image_bytes: run.resources.find((row) => row.type === 'image')?.bytes ?? 0,
        })),
    },
    field: {
      status: data.field.status,
      records: data.field.records.map((record) => ({
        scope: record.scope,
        key: record.key,
        period: record.collection_period,
        p75: record.metrics
          .filter((metric) => metric.status === 'measured')
          .map((metric) => ({ code: metric.code, value: metric.value, rating: metric.rating })),
      })),
    },
    sampling: data.sampling,
    // Pages whose load was not a measurement: named so the model treats them as unmeasured,
    // never as fast pages or as a fix.
    lab_coverage: labCoverageOf(data),
    invalid_samples: data.lab.runs
      .filter((run) => run.status !== 'failed' && !isValidLabRun(run, data.lab.runs))
      .map((run) => ({
        url: run.url,
        reason_codes: labRunValidityOf(run, data.lab.runs).reason_codes,
      })),
    measured: coverage.measured,
    not_measured: coverage.missing,
  };
}

/**
 * R8, as counts. The findings themselves travel with the technical block; this says how much
 * was measured and whether a Top stood behind it, so "no FAQ" is never read as "worse than
 * competitors" when no competitor was measured.
 */
function geoBlock(result: AuditResult): Record<string, unknown> {
  const data = result.geo_aeo.data;
  if (data === null) {
    return { available: false, reason_code: result.geo_aeo.reason_code ?? null };
  }
  return {
    available: true,
    summary: data.summary,
    benchmark_reason_code: data.benchmark_reason_code,
    organization_names: data.site.organization_names,
    note_code: data.disclaimer_code,
  };
}

export function buildAnalystInput(result: AuditResult): AnalystInputBundle {
  const facts = reportFactsOf(result);
  return {
    version: ANALYST_INPUT_VERSION,
    /**
     * Every count the narrative may state, computed by code. The model is never handed rows to
     * count: "55 confirmed clusters without a landing" came from a model counting a list the
     * report counted as 11.
     */
    facts,
    recommendation_policy: recommendationPolicyOf(facts),
    site: {
      domain: result.target.host,
      final_url: result.target.final_url,
      audit_status: result.metadata.status,
      profile: result.metadata.profile,
      page_types: (result.site_intelligence.data?.page_types ?? []).map((row) => row.page_type),
      market: result.search_intelligence.data?.settings.market ?? null,
      engine: result.search_intelligence.data?.settings.engine ?? null,
      language: result.search_intelligence.data?.settings.language ?? null,
      region: result.search_intelligence.data?.settings.region.label ?? null,
    },
    technical: technicalBlock(result),
    search: searchBlock(result),
    competitors: competitorBlock(result),
    geo: geoBlock(result),
    performance: performanceBlock(result),
    uncertainty: uncertaintyBlock(result),
  };
}

const NUMBER_PATTERN = /-?\d+(?:[.,]\d+)?/g;

const collectNumbers = (value: unknown, into: Set<string>): void => {
  if (typeof value === 'number') {
    into.add(String(value));
    into.add(String(Math.trunc(value)));
    return;
  }
  if (typeof value === 'string') {
    for (const match of value.match(NUMBER_PATTERN) ?? []) into.add(match.replace(',', '.'));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNumbers(item, into);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collectNumbers(item, into);
  }
};

const collectUrls = (value: unknown, into: Set<string>): void => {
  if (typeof value === 'string') {
    if (value.startsWith('http://') || value.startsWith('https://')) into.add(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, into);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collectUrls(item, into);
  }
};

/**
 * `not checked` is a third state, not a soft form of `not found`. A cluster nobody looked at
 * says nothing about visibility, a cluster looked at and missing says the site was absent
 * from that window, and only a stored position says the site ranks — so the guard is given
 * all three rather than a boolean (polish § 2, § 3).
 */
export function buildClaimContext(result: AuditResult): AnalystClaimContext {
  const data = result.search_intelligence.data;
  const rankingUrls = new Set<string>();
  const notFoundUrls = new Set<string>();
  const scope = searchCoverageScopeOf(result);
  const facts = reportFactsOf(result);
  const policy = recommendationPolicyOf(facts);
  const counts = countsOf(facts, result);
  const images = result.technical.data?.images ?? null;
  const imagesWithoutDimensions =
    images === null || images.pages_checked === 0 ? null : images.without_dimensions;

  if (data === null) {
    return {
      policy,
      counts,
      imagesWithoutDimensions,
      observedCannibalization: 0,
      landingOverlapRisks: 0,
      serpQueriesChecked: 0,
      clustersChecked: 0,
      clustersUnchecked: 0,
      serpDepthChecked: 0,
      rankingUrls,
      notFoundUrls,
      rankingObserved: false,
      coverageSampled: scope.scope === 'sampled_site_observation',
      crawlObserved: scope.observed,
      crawlDiscovered: scope.discovered,
    };
  }

  for (const query of data.serp) {
    for (const position of query.site_positions) rankingUrls.add(position.url);
  }

  let checked = 0;
  for (const cluster of data.clusters) {
    if (cluster.serp_queries.length === 0) continue;
    checked += 1;
    for (const url of cluster.ranking_urls) rankingUrls.add(url);
    if (cluster.best_rank !== null || cluster.landing === null) continue;
    // The cluster was looked for and not seen. Its candidate landings are the pages a
    // narrative would otherwise describe as "already ranking".
    if (cluster.landing.primary_url !== null) notFoundUrls.add(cluster.landing.primary_url);
    for (const url of cluster.landing.secondary_urls) notFoundUrls.add(url);
  }
  // Seen once is seen: a page that ranks for one query is not "not found" because another
  // query missed it.
  for (const url of rankingUrls) notFoundUrls.delete(url);

  const clustersById = new Map(
    data.clusters.map((cluster) => [cluster.cluster_id, cluster] as const),
  );
  const blocked = data.clusters.filter(
    (cluster) => newLandingBlockersOf(cluster, data.intent_relations, clustersById).length > 0,
  );
  const partners = intentPartnersOf(data.intent_relations);
  const shared = data.clusters.filter(
    (cluster) => (partners.get(cluster.cluster_id)?.shared.size ?? 0) > 0,
  );
  const phrasesOf = (clusters: typeof data.clusters): string[] => [
    ...new Set(
      clusters
        .flatMap((cluster) => [cluster.label, cluster.primary_keyword])
        .map((phrase) => phrase.toLowerCase().replace(/ё/g, 'е').trim())
        .filter((phrase) => phrase.length >= 4),
    ),
  ];

  return {
    policy,
    counts,
    imagesWithoutDimensions,
    sharedIntent: {
      clusterIds: new Set(shared.map((cluster) => cluster.cluster_id)),
      phrases: phrasesOf(shared),
    },
    newLandingBlocked: {
      clusterIds: new Set(blocked.map((cluster) => cluster.cluster_id)),
      phrases: [
        ...new Set(
          blocked
            .flatMap((cluster) => [cluster.label, cluster.primary_keyword])
            .map((phrase) => phrase.toLowerCase().replace(/ё/g, 'е').trim())
            .filter((phrase) => phrase.length >= 4),
        ),
      ],
    },
    observedCannibalization: data.summary.observed_cannibalization,
    landingOverlapRisks: data.summary.landing_overlap_risks,
    serpQueriesChecked: data.serp.length,
    clustersChecked: checked,
    clustersUnchecked: Math.max(0, data.clusters.length - checked),
    serpDepthChecked: data.limits.serp_depth,
    rankingUrls,
    notFoundUrls,
    rankingObserved: rankingUrls.size > 0,
    coverageSampled: scope.scope === 'sampled_site_observation',
    crawlObserved: scope.observed,
    crawlDiscovered: scope.discovered,
  };
}

/**
 * The allow-lists the guard checks an answer against. Ids come from the bundle — the model
 * cannot legitimately cite what it was never shown — while URLs additionally admit stored
 * competitor evidence, which is the one place the audit holds addresses it did read but did
 * not carry into the compact input (CP5 § 9).
 */
export function buildRefIndex(result: AuditResult, bundle: AnalystInputBundle): AnalystRefIndex {
  const technical = bundle['technical'] as Record<string, unknown>;
  const search = bundle['search'] as Record<string, unknown>;
  const competitors = bundle['competitors'] as Record<string, unknown>;

  const listed = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
  const idsOf = (rows: unknown, key = 'id'): string[] =>
    listed<Record<string, unknown>>(rows)
      .map((row) => row[key])
      .filter((id): id is string => typeof id === 'string');

  const evidenceIds = new Set<string>();
  for (const finding of listed<Record<string, unknown>>(technical['findings'])) {
    for (const id of listed<string>(finding['evidence_ids'])) evidenceIds.add(id);
  }
  for (const query of listed<Record<string, unknown>>(search['checked_queries'])) {
    if (typeof query['evidence_ref'] === 'string') evidenceIds.add(query['evidence_ref']);
  }

  const urls = new Set<string>();
  collectUrls(bundle, urls);
  for (const gap of result.competitor_intelligence.data?.gaps ?? []) {
    for (const url of gap.evidence_urls) urls.add(url);
  }
  for (const profile of result.competitor_intelligence.data?.competitor_profiles ?? []) {
    urls.add(profile.url);
  }

  const numbers = new Set<string>();
  collectNumbers(bundle, numbers);

  return {
    claims: buildClaimContext(result),
    evidenceIds,
    findingIds: new Set(idsOf(technical['findings'])),
    clusterIds: new Set(idsOf(search['clusters'])),
    opportunityIds: new Set(idsOf(search['opportunities'])),
    gapIds: new Set(idsOf(competitors['gaps'])),
    urls,
    competitors: new Set(idsOf(competitors['competitors'], 'domain')),
    numbers,
  };
}
