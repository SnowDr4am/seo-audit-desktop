import type { AuditProfile } from '@scanner/config';
import { emptyActionPlan, type ActionPlan } from '@scanner/report-schema';
import { openRouterConfig, reportConfig } from '@scanner/config';
import type {
  AuditResult,
  AuditStatus,
  CompetitorIntelligenceData,
  CompetitorIntelligenceSection,
  ContentData,
  ContentSection,
  GeoAeoData,
  GeoAeoSection,
  PerformanceData,
  PerformanceSection,
  CrawlExclusionSummary,
  CrawlKeyPages,
  CrawlLimit,
  CrawlPlan,
  Evidence,
  Finding,
  IncompleteSection,
  PageRecord,
  ProviderUsageRecord,
  LlmUsageRecord,
  SearchCoverageScore,
  SearchIntelligenceData,
  SearchIntelligenceSection,
  SearchOpportunity,
  ScreenshotArtifact,
  SectionStatus,
  SiteIntelligenceData,
  SiteIntelligenceSection,
  SiteSignalsData,
  CommercialFactorsSection,
  StrategicAnalysisData,
  StrategicAnalysisSection,
  TechnicalData,
  TechnicalSection,
  TemplateCluster,
  Warning,
} from '@scanner/report-schema';
import type { TechnicalScore } from '@scanner/analyzers';
import { SCHEMA_VERSION } from '@scanner/report-schema';
import { RULESET_VERSION } from './stages/technical.js';

export type BuildAuditResultInput = {
  auditId: string;
  status: AuditStatus;
  profile: AuditProfile;
  appVersion: string;
  createdAt: string;
  startedAt: string;
  finishedAt: string | null;
  inputUrl: string;
  normalizedUrl: string;
  host: string;
  pages: PageRecord[];
  seedPage: PageRecord | null;
  technical: {
    status: SectionStatus;
    reasonCode?: string;
    data: TechnicalData | null;
    completedAt: string | null;
  };
  siteIntelligence: {
    status: SectionStatus;
    reasonCode?: string;
    data: SiteIntelligenceData | null;
    completedAt: string | null;
  };
  /**
   * CP3 search intelligence. `data: null` with an honest status is the normal state for an
   * audit whose provider was unavailable — it is not an error (CP3 § 34).
   */
  searchIntelligence: {
    status: SectionStatus;
    reasonCode?: string;
    data: SearchIntelligenceData | null;
    completedAt: string | null;
  };
  /**
   * R6 content. `data: null` with `not_analyzed` is an audit whose crawl produced no page
   * worth reading; `partial` is one that read pages and had no Top to compare them with.
   */
  content: {
    status: SectionStatus;
    reasonCode?: string;
    data: ContentData | null;
    completedAt: string | null;
  };
  /**
   * R8 GEO/AEO. `data: null` with `not_analyzed` whenever the content stage had no page to
   * give it; `partial` when pages were measured but no Top could be compared against.
   */
  geoAeo: {
    status: SectionStatus;
    reasonCode?: string;
    data: GeoAeoData | null;
    completedAt: string | null;
  };
  /**
   * R9. `data: null` when the stage never ran; data with a `partial` status when one of the two
   * sources — lab or field — was not available, which the data itself names.
   */
  performance: {
    status: SectionStatus;
    reasonCode?: string;
    data: PerformanceData | null;
    completedAt: string | null;
  };
  /**
   * CP4 competitor intelligence. Like the search section, `data: null` with an honest status
   * is the normal state for an audit that could not qualify a competitor (CP4 § 12).
   */
  competitorIntelligence: {
    status: SectionStatus;
    reasonCode?: string;
    data: CompetitorIntelligenceData | null;
    completedAt: string | null;
  };
  /**
   * CP5 strategic analysis. `data: null` with `not_analyzed` is what an audit that never
   * asked a model looks like; an audit that asked and got nothing carries data whose
   * `analysis_status` says so (CP5 § 16).
   */
  strategicAnalysis: {
    status: SectionStatus;
    reasonCode?: string;
    data: StrategicAnalysisData | null;
    completedAt: string | null;
  };
  templates: TemplateCluster[];
  screenshots: ScreenshotArtifact[];
  score: TechnicalScore | null;
  /** Speed as its own axis, over its own sample. `null` when the lab measured nothing. */
  performanceScore?: TechnicalScore | null;
  searchCoverageScore: SearchCoverageScore | null;
  opportunities: SearchOpportunity[];
  providerUsage: ProviderUsageRecord[];
  llmUsage: LlmUsageRecord[];
  findings: Finding[];
  evidence: Evidence[];
  warnings: Warning[];
  incompleteSections: IncompleteSection[];
  crawlStartedAt: string | null;
  crawlFinishedAt: string | null;
  crawlLimitedBy: CrawlLimit;
  /** `null` when the run predates the planner or never reached the crawl. */
  crawlPlan: CrawlPlan | null;
  crawlKeyPages?: CrawlKeyPages | null;
  /** Same-site URLs the crawl knew about. `null` when nothing recorded it. */
  crawlUrlsDiscovered?: number | null;
  /** URLs the trap rules refused, by rule. */
  crawlExcluded?: CrawlExclusionSummary[];
  crawlSafetyCapTriggered?: boolean;
  /** R13. Deterministic grouping; absent while the draft the analyst reads is being built. */
  actionPlan?: ActionPlan;
  /** R12. The completed audit of the same host this one is compared against, if any. */
  previousAuditId?: string | null;
  /** Public analytics, commercial and trust signals, read in the CONTENT stage. */
  commercialFactors?: {
    status: SectionStatus;
    reasonCode?: string;
    data: SiteSignalsData | null;
    completedAt: string | null;
  };
  /** The model behind the model-derived parts of the audit; `null` when none was configured. */
  llm?: {
    provider: string;
    model: string;
    reasoningEffort: string | null;
    promptVersion: string | null;
  } | null;
  pagesRendered: number;
};

/**
 * Cost, split by provider. Everything Yandex charges is our own arithmetic over a published
 * price list, so the basis is `estimated` unless a provider actually reported a charge —
 * mixing the two without saying which is which would be a fabricated bill (CP3 § 31).
 */
function costOf(
  providerUsage: ProviderUsageRecord[],
  llmUsage: LlmUsageRecord[],
): AuditResult['cost'] {
  const byProvider: Record<string, number> = {};
  for (const entry of providerUsage) {
    byProvider[entry.provider] = (byProvider[entry.provider] ?? 0) + entry.cost_usd;
  }
  for (const entry of llmUsage) {
    byProvider[entry.provider] = (byProvider[entry.provider] ?? 0) + entry.cost_usd;
  }

  const total = Object.values(byProvider).reduce((sum, value) => sum + value, 0);
  const bases = new Set([
    ...providerUsage.map((entry) => entry.cost_basis),
    ...llmUsage.map((entry) => entry.cost_basis),
  ]);

  return {
    total_usd: Number(total.toFixed(6)),
    by_provider: Object.fromEntries(
      Object.entries(byProvider).map(([key, value]) => [key, Number(value.toFixed(6))]),
    ),
    basis:
      bases.size === 0
        ? 'none'
        : bases.size > 1
          ? 'mixed'
          : bases.has('provider_reported')
            ? 'provider_reported'
            : 'estimated',
  };
}

/**
 * The single place an `AuditResult` comes into existence. UI, PDF and the snapshot on disk
 * all read this one object — ADR-0006.
 */
export function buildAuditResult(input: BuildAuditResultInput): AuditResult {
  const commercial = input.commercialFactors ?? {
    status: 'not_analyzed' as SectionStatus,
    reasonCode: 'no_readable_content',
    data: null,
    completedAt: null,
  };
  const incompleteSections: IncompleteSection[] = [
    ...input.incompleteSections,
    ...(commercial.data === null
      ? [
          {
            section: 'commercial_factors' as const,
            status: commercial.status,
            reason_code: (commercial.reasonCode ?? 'no_readable_content') as never,
            stage: 'CONTENT' as const,
          },
        ]
      : []),
  ];

  const commercialFactors: CommercialFactorsSection = {
    status: commercial.status,
    ...(commercial.reasonCode === undefined ? {} : { reason_code: commercial.reasonCode as never }),
    data: commercial.data,
    stage: 'CONTENT',
    completed_at: commercial.completedAt,
  };

  const technical: TechnicalSection = {
    status: input.technical.status,
    ...(input.technical.reasonCode === undefined
      ? {}
      : { reason_code: input.technical.reasonCode as never }),
    data: input.technical.data,
    stage: 'TECHNICAL',
    completed_at: input.technical.completedAt,
  };

  const siteIntelligence: SiteIntelligenceSection = {
    status: input.siteIntelligence.status,
    ...(input.siteIntelligence.reasonCode === undefined
      ? {}
      : { reason_code: input.siteIntelligence.reasonCode as never }),
    data: input.siteIntelligence.data,
    stage: 'CLASSIFY',
    completed_at: input.siteIntelligence.completedAt,
  };

  const searchIntelligence: SearchIntelligenceSection = {
    status: input.searchIntelligence.status,
    ...(input.searchIntelligence.reasonCode === undefined
      ? {}
      : { reason_code: input.searchIntelligence.reasonCode as never }),
    data: input.searchIntelligence.data,
    stage: 'WORDSTAT_EXPANSION',
    completed_at: input.searchIntelligence.completedAt,
  };

  const competitorIntelligence: CompetitorIntelligenceSection = {
    status: input.competitorIntelligence.status,
    ...(input.competitorIntelligence.reasonCode === undefined
      ? {}
      : { reason_code: input.competitorIntelligence.reasonCode as never }),
    data: input.competitorIntelligence.data,
    stage: 'COMPETITOR_QUALIFICATION',
    completed_at: input.competitorIntelligence.completedAt,
  };

  const contentSection: ContentSection = {
    status: input.content.status,
    ...(input.content.reasonCode === undefined
      ? {}
      : { reason_code: input.content.reasonCode as never }),
    data: input.content.data,
    stage: 'CONTENT',
    completed_at: input.content.completedAt,
  };

  const geoAeoSection: GeoAeoSection = {
    status: input.geoAeo.status,
    ...(input.geoAeo.reasonCode === undefined
      ? {}
      : { reason_code: input.geoAeo.reasonCode as never }),
    data: input.geoAeo.data,
    stage: 'GEO_AEO',
    completed_at: input.geoAeo.completedAt,
  };

  const performanceSection: PerformanceSection = {
    status: input.performance.status,
    ...(input.performance.reasonCode === undefined
      ? {}
      : { reason_code: input.performance.reasonCode as never }),
    data: input.performance.data,
    stage: 'PERFORMANCE',
    completed_at: input.performance.completedAt,
  };

  const strategicAnalysis: StrategicAnalysisSection = {
    status: input.strategicAnalysis.status,
    ...(input.strategicAnalysis.reasonCode === undefined
      ? {}
      : { reason_code: input.strategicAnalysis.reasonCode as never }),
    data: input.strategicAnalysis.data,
    stage: 'AI_ANALYST',
    completed_at: input.strategicAnalysis.completedAt,
  };

  const searchSectionStatus: SectionStatus =
    input.searchIntelligence.data === null ? input.searchIntelligence.status : 'ok';

  const failedPages = input.pages.filter(
    (page) => page.error_code !== null && page.error_code !== 'ROBOTS_DISALLOWED',
  ).length;

  return {
    schema_version: SCHEMA_VERSION,
    audit_id: input.auditId,
    metadata: {
      previous_audit_id: input.previousAuditId ?? null,
      llm_provider: input.llm?.provider ?? null,
      llm_model: input.llm?.model ?? null,
      llm_reasoning_effort: input.llm?.reasoningEffort ?? null,
      llm_prompt_version: input.llm?.promptVersion ?? null,
      created_at: input.createdAt,
      started_at: input.startedAt,
      finished_at: input.finishedAt,
      status: input.status,
      profile: input.profile.id,
      app_version: input.appVersion,
      versions: {
        schema: SCHEMA_VERSION,
        analyzer_ruleset: RULESET_VERSION,
        scoring: input.score?.version ?? 'scoring@0',
        prompts: Object.fromEntries(
          input.llmUsage.map((entry) => [entry.skill, entry.prompt_version]),
        ),
        knowledge_snapshot: 'none',
        llm_routing: input.llmUsage.length === 0 ? 'none' : openRouterConfig.routingVersion,
        pricing_snapshot:
          input.providerUsage[0]?.pricing_snapshot_version ??
          (input.llmUsage.length === 0 ? 'none' : openRouterConfig.pricingSnapshotVersion),
        report_format: reportConfig.version,
      },
    },
    target: {
      input_url: input.inputUrl,
      normalized_url: input.normalizedUrl,
      final_url: input.seedPage?.final_url ?? null,
      host: input.host,
      http_status: input.seedPage?.http_status ?? null,
      redirect_chain: input.seedPage?.redirect_chain ?? [],
    },
    crawl_summary: {
      started_at: input.crawlStartedAt,
      finished_at: input.crawlFinishedAt,
      pages_requested: input.pages.length,
      pages_fetched: input.pages.length - failedPages,
      pages_failed: failedPages,
      pages_rendered: input.pagesRendered,
      limited_by: input.crawlLimitedBy,
      urls_discovered: input.crawlUrlsDiscovered ?? null,
      excluded: input.crawlExcluded ?? [],
      safety_cap_triggered: input.crawlSafetyCapTriggered ?? false,
      plan: input.crawlPlan,
      key_pages: input.crawlKeyPages ?? null,
    },
    page_inventory: { pages: input.pages },
    action_plan: input.actionPlan ?? emptyActionPlan,
    templates: { templates: input.templates },
    site_intelligence: siteIntelligence,
    search_intelligence: searchIntelligence,
    competitor_intelligence: competitorIntelligence,
    strategic_analysis: strategicAnalysis,
    artifacts: { screenshots: input.screenshots },

    technical,
    content: contentSection,
    // The two sections stay payload-free markers of what the search stages achieved; the
    // data itself lives once, in `search_intelligence` (DATA_MODEL.md § 2).
    search_demand: {
      status: searchSectionStatus,
      ...(input.searchIntelligence.reasonCode === undefined
        ? {}
        : { reason_code: input.searchIntelligence.reasonCode as never }),
      data: null,
      stage: 'WORDSTAT_EXPANSION',
      completed_at: input.searchIntelligence.completedAt,
    },
    serp: {
      status:
        input.searchIntelligence.data === null
          ? searchSectionStatus
          : input.searchIntelligence.data.serp.length > 0
            ? 'ok'
            : 'not_analyzed',
      data: null,
      stage: 'SEARCH_SERP',
      completed_at: input.searchIntelligence.completedAt,
    },
    // A payload-free marker of what the competitor stages achieved; the data itself lives
    // once, in `competitor_intelligence` (DATA_MODEL.md § 2).
    competitors: {
      // The marker repeats the section's own verdict: "ok" beside a budget reason is the
      // contradiction the report used to print as «Проверено · бюджет исчерпан».
      status: input.competitorIntelligence.status,
      ...(input.competitorIntelligence.reasonCode === undefined ||
      input.competitorIntelligence.status === 'ok'
        ? {}
        : { reason_code: input.competitorIntelligence.reasonCode as never }),
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: input.competitorIntelligence.completedAt,
    },
    commercial_factors: commercialFactors,
    performance: performanceSection,
    geo_aeo: geoAeoSection,

    evidence: input.evidence,
    findings: input.findings,
    opportunities: input.opportunities,
    scores: {
      version: input.score?.version ?? 'scoring@0',
      axes: {
        ...(input.score === null
          ? {}
          : {
              technical: {
                value: input.score.value,
                status: input.technical.status,
                contributions: input.score.contributions,
                confidence: input.score.confidence,
                measurement_coverage: { performance: input.score.performanceCoverage },
              },
            }),
        /**
         * Speed stands beside Technical Health, not inside it. The composite used to be ~93%
         * lab speed of three pages and was printed on the cover as «Техническое состояние
         * сайта»; the two numbers are measured over different populations, so the report
         * carries both and says what each covers (review § 5.1).
         */
        ...(input.performanceScore === null || input.performanceScore === undefined
          ? {}
          : {
              performance: {
                value: input.performanceScore.value,
                status: input.performance.status,
                contributions: input.performanceScore.contributions,
                confidence: input.performanceScore.confidence,
                measurement_coverage: {
                  performance: input.performanceScore.performanceCoverage,
                },
              },
            }),
        // A second axis, not a second opinion on the first: Technical Health and Search
        // Coverage measure different things and are never blended into one number
        // (CP3 § 29).
        // No axis at all when the evidence did not earn a number: an absent axis reads as "not
        // measured", a zero axis as a verdict.
        ...(input.searchCoverageScore === null || input.searchCoverageScore.value === null
          ? {}
          : {
              search_coverage: {
                value: input.searchCoverageScore.value,
                status:
                  input.searchCoverageScore.sufficiency?.state === 'low_confidence'
                    ? 'partial'
                    : searchSectionStatus,
                contributions: input.searchCoverageScore.contributions.map((entry) => ({
                  signal_code: entry.code,
                  raw: entry.clusters,
                  normalized: entry.weight === 0 ? 0 : entry.credit / entry.weight,
                  weight: entry.weight,
                  delta: entry.credit,
                  evidence_ids: [],
                })),
              },
            }),
      },
      // A combined headline needs the axes that arrive with content analysis; inventing one
      // now would be a measurement nobody made.
      headline: { page_formal: null, content_visibility: null },
      peer_baseline: null,
      disclaimer_code: 'SCORES_ARE_NOT_RANKING_PREDICTION',
    },
    executive_summary: null,

    provider_usage: input.providerUsage,
    llm_usage: input.llmUsage,
    cost: costOf(input.providerUsage, input.llmUsage),

    warnings: input.warnings,
    incomplete_sections: incompleteSections,
    // Filled by the pipeline's consistency gates once the whole result exists.
    report_quality: null,
  };
}
