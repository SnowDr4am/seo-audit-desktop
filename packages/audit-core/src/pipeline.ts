import {
  COMPETITOR_STAGE_IDS,
  CURRENT_STAGE_IDS,
  SEARCH_STAGE_IDS,
  defaultSearchSettings,
  getCompetitorBudget,
  getProfile,
  getSearchBudget,
  isEnrichmentStage,
  crawlCoveragePolicy,
  type AuditProfile,
  type SearchSettings,
  type StageId,
} from '@scanner/config';
import type { AuditRepository, ArtifactStore, StageRepository } from '@scanner/persistence';
import type {
  AppErrorRecord,
  AuditResult,
  CompetitorIntelligenceData,
  CompetitorPageProfile,
  SerpQueryRecord,
  AuditStatus,
  CrawlLimit,
  Evidence,
  Finding,
  ContentData,
  GeoAeoData,
  PerformanceData,
  IncompleteSection,
  LlmUsageRecord,
  PageRecord,
  ProviderUsageRecord,
  SearchCoverageScore,
  SearchIntelligenceData,
  SerpRun,
  SearchOpportunity,
  StageRecord,
  StrategicAnalysisData,
  TechnicalData,
  Warning,
} from '@scanner/report-schema';
import {
  labCoverageOf,
  dropNewLandingContradictions,
  notRecordedSerpRun,
  parseAuditResult,
  reconcileIntentActions,
  runReportQualityGates,
  SCHEMA_VERSION,
  withholdUnsafeRecommendations,
  type SiteSignalsData,
} from '@scanner/report-schema';
import {
  AppError,
  hashUrl,
  nowIso,
  parseTargetUrl,
  ulid,
  type LlmProviderPort,
  type Logger,
  type PageRendererPort,
  type PerformanceProviders,
  type ProviderCachePort,
  type ReportRendererPort,
  type SearchProviderSession,
  type UrlGuardOptions,
} from '@scanner/shared';
import { type FetchPageOptions } from '@scanner/crawler';
import {
  buildPageProfile,
  inferTargetArchetype,
  roleOfLink,
  scorePerformanceHealth,
  scoreTechnicalHealth,
} from '@scanner/analyzers';
import type { SiteVocabulary } from '@scanner/analyzers';
import { buildAuditResult, type BuildAuditResultInput } from './buildAuditResult.js';
import { createCrawlRawStage, type CrawlRawOutput } from './stages/crawlRaw.js';
import { createDiscoveryStage, type DiscoveryOutput } from './stages/discovery.js';
import { createClassifyStage, type ClassifyOutput } from './stages/classify.js';
import { createRenderSampleStage, type RenderSampleOutput } from './stages/renderSample.js';
import { createSiteProbeStage, type SiteProbeOutput } from './stages/siteProbe.js';
import { createTechnicalStage, type TechnicalOutput } from './stages/technical.js';
import { createContentStage } from './stages/content.js';
import { createGeoStage } from './stages/geo.js';
import { createPerformanceStage } from './stages/performance.js';
import { buildActionPlan } from './actionPlan.js';
import {
  attachSerpIntent,
  finalizeSearchIntent,
  SEARCH_INTENT_RULESET_VERSION,
} from './searchIntent.js';
import {
  assembleSearchIntelligence,
  createKeywordClusteringStage,
  createKeywordProcessingStage,
  createLandingMappingStage,
  createPreliminaryOpportunitiesStage,
  createSearchIndexStage,
  createSearchOpportunitiesStage,
  createSearchSerpStage,
  createSearchTopicsStage,
  notCheckedIndex,
  createWordstatExpansionStage,
  ownDomainsOf,
  type SearchContext,
  type WorkingCluster,
} from './stages/search/index.js';
import {
  assembleCompetitorIntelligence,
  createCompetitiveGapsStage,
  createCompetitorCrawlStage,
  createCompetitorQualificationStage,
  normalizeDomain,
  type CompetitorContext,
} from './stages/competitors/index.js';
import { createStrategicAnalysisStage } from './stages/analyst/index.js';
import type { StageContext, StageOutcome } from './stage.js';

export type AuditProgressEvent = {
  auditId: string;
  status: AuditStatus;
  stage: StageId | null;
  labelCode: string;
  percent: number;
  stages: StageRecord[];
};

export type RunAuditOptions = {
  inputUrl: string;
  profileId?: 'quick' | 'deep';
  /** Market, language and region the search analysis is run for (CP3 § 4). */
  searchSettings?: SearchSettings;
  onProgress?: (event: AuditProgressEvent) => void;
};

export type RunAuditOutcome = {
  auditId: string;
  result: AuditResult;
  pdfPath: string | null;
};

export type AuditCoreDeps = {
  audits: AuditRepository;
  stages: StageRepository;
  artifacts: ArtifactStore;
  reportRenderer: ReportRendererPort;
  /** `null` when Chromium is unavailable: RENDER_SAMPLE then degrades instead of failing. */
  createPageRenderer?: () => PageRendererPort | null;
  logger: Logger;
  appVersion: string;
  guard?: UrlGuardOptions;
  fetchOptions?: FetchPageOptions;
  /**
   * Search providers, bound in the composition root. `null` means the audit runs without
   * Search Intelligence — the technical audit is unaffected (CP3 § 34).
   */
  createSearchSession?: (input: {
    profileId: 'quick' | 'deep';
    settings: SearchSettings;
  }) => SearchProviderSession | null;
  /**
   * The analyst's model, bound in the composition root. `null` — the normal state on a
   * machine with no key — means the audit finishes without an AI analysis and says so; it
   * never means the audit fails (CP5 § 8, § 12).
   */
  createLlmProvider?: () => LlmProviderPort | null;
  /** Run-local cache; the worker discards it when the audit finishes. */
  analystCache?: ProviderCachePort;
  /**
   * `ProviderRegistry.performance` (R9): a lab source built on the audit's Chromium and an
   * optional field source. Either half may be `null`; absent altogether, the stage is not run.
   */
  performance?: PerformanceProviders;
};

const emptyStageRecord = (auditId: string, stage: StageId, labelCode: string): StageRecord => ({
  audit_id: auditId,
  stage,
  status: 'pending',
  started_at: null,
  completed_at: null,
  progress: { current: 0, total: 1, label_code: labelCode },
  attempt: 0,
  errors: [],
  warnings: [],
  output_ref: null,
});

const stageLabels: Record<string, string> = {
  DISCOVERY: 'stage.discovery',
  SEARCH_TOPIC_DISCOVERY: 'stage.search_topics',
  WORDSTAT_EXPANSION: 'stage.wordstat_expansion',
  KEYWORD_PROCESSING: 'stage.keyword_processing',
  KEYWORD_CLUSTERING: 'stage.keyword_clustering',
  SEARCH_SERP: 'stage.search_serp',
  SEARCH_INDEX: 'stage.search_index',
  LANDING_MAPPING: 'stage.landing_mapping',
  LANDING_MAPPING_REFINE: 'stage.landing_mapping_refine',
  SEARCH_OPPORTUNITIES_PRELIMINARY: 'stage.search_opportunities_preliminary',
  SEARCH_OPPORTUNITIES: 'stage.search_opportunities',
  COMPETITOR_QUALIFICATION: 'stage.competitor_qualification',
  COMPETITOR_CRAWL: 'stage.competitor_crawl',
  COMPETITIVE_GAPS: 'stage.competitive_gaps',
  CONTENT: 'stage.content',
  GEO_AEO: 'stage.geo_aeo',
  PERFORMANCE: 'stage.performance',
  AI_ANALYST: 'stage.ai_analyst',
  CRAWL_RAW: 'stage.crawl_raw',
  RENDER_SAMPLE: 'stage.render_sample',
  CLASSIFY: 'stage.classify',
  SITE_PROBE: 'stage.site_probe',
  TECHNICAL: 'stage.technical',
  REPORT: 'stage.report',
};

export function createAuditCore(deps: AuditCoreDeps) {
  function weightedPercent(profile: AuditProfile, records: StageRecord[]): number {
    const total = CURRENT_STAGE_IDS.reduce((sum, id) => sum + (profile.stageWeights[id] ?? 1), 0);
    const done = records.reduce((sum, record) => {
      const weight = profile.stageWeights[record.stage] ?? 1;
      if (record.status === 'completed' || record.status === 'skipped') return sum + weight;
      if (record.status === 'running') {
        return sum + (weight * record.progress.current) / record.progress.total;
      }
      return sum;
    }, 0);
    return Math.min(100, Math.round((done / total) * 100));
  }

  async function runAudit(options: RunAuditOptions): Promise<RunAuditOutcome> {
    const profile = getProfile(options.profileId ?? 'quick');
    // Reject an unusable URL before allocating transient audit state.
    const parsed = parseTargetUrl(options.inputUrl);

    const auditId = ulid();
    const createdAt = nowIso();
    const logger = deps.logger.child({ audit_id: auditId, url_hash: hashUrl(parsed.toString()) });

    deps.audits.create({
      auditId,
      inputUrl: options.inputUrl,
      host: parsed.hostname,
      profile: profile.id,
      appVersion: deps.appVersion,
      schemaVersion: SCHEMA_VERSION,
      createdAt,
    });

    const records = new Map<StageId, StageRecord>();
    CURRENT_STAGE_IDS.forEach((id, index) => {
      const record = emptyStageRecord(auditId, id, stageLabels[id] ?? id);
      records.set(id, record);
      deps.stages.upsert(record, index);
    });

    let status: AuditStatus = 'RUNNING';
    deps.audits.setStatus(auditId, status);

    const positionOf = (id: StageId): number => CURRENT_STAGE_IDS.indexOf(id as never);

    const persist = (record: StageRecord): void => {
      records.set(record.stage, record);
      deps.stages.upsert(record, positionOf(record.stage));
    };

    let finished = false;
    const emit = (stage: StageId | null, labelCode: string): void => {
      options.onProgress?.({
        auditId,
        status,
        stage,
        labelCode,
        percent: finished ? 100 : weightedPercent(profile, [...records.values()]),
        stages: [...records.values()],
      });
    };

    emit(null, 'audit.started');

    const warnings: Warning[] = [];
    const errors: AppErrorRecord[] = [];
    const incompleteSections: IncompleteSection[] = [];
    let degraded = false;
    /**
     * `degraded` is about the audit; this is about the technical section alone. They were the
     * same flag once, so a competitor budget that ran out published "technical: partial —
     * RENDER_SAMPLE, not_in_profile" over a render sample that had finished every page it
     * selected. A section may only be called incomplete for something that happened inside it.
     */
    let technicalGap: { stage: StageId; reason: IncompleteSection['reason_code'] } | null = null;

    const runStage = async <I, O>(
      stage: {
        id: StageId;
        required: boolean;
        labelCode: string;
        run: (ctx: StageContext, input: I) => Promise<StageOutcome<O>>;
      },
      input: I,
    ): Promise<StageOutcome<O>> => {
      const started = nowIso();
      let record: StageRecord = {
        ...records.get(stage.id)!,
        status: 'running',
        started_at: started,
        attempt: (records.get(stage.id)?.attempt ?? 0) + 1,
      };
      persist(record);
      emit(stage.id, stage.labelCode);

      const ctx: StageContext = {
        auditId,
        profile,
        logger: logger.child({ stage: stage.id }),
        reportProgress: (progress) => {
          record = {
            ...record,
            progress: {
              current: progress.current,
              total: Math.max(1, progress.total),
              label_code: progress.labelCode,
            },
          };
          persist(record);
          emit(stage.id, progress.labelCode);
        },
      };

      let outcome: StageOutcome<O>;
      try {
        outcome = await stage.run(ctx, input);
      } catch (error) {
        outcome = { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
      const completed = nowIso();

      record = {
        ...record,
        status:
          outcome.status === 'completed'
            ? 'completed'
            : outcome.status === 'skipped'
              ? 'skipped'
              : 'failed',
        completed_at: completed,
        errors: outcome.status === 'failed' ? outcome.errors : [],
        warnings: outcome.warnings ?? [],
      };
      persist(record);

      warnings.push(...(outcome.warnings ?? []));

      /**
       * A stage that adds to the audit without being the audit leaves a named hole in its own
       * section and nothing more. `degraded` is the claim "part of what was promised is
       * missing", and a competitor crawl that spent its own clock has not taken anything from
       * the technical audit, the content analysis or the search measurement.
       */
      const enrichment = isEnrichmentStage(stage.id);
      if (outcome.status === 'failed') {
        if (stage.required) errors.push(...outcome.errors);
        else {
          if (!enrichment) degraded = true;
          for (const error of outcome.errors) {
            warnings.push({ code: error.code, stage: stage.id, message: error.message });
          }
        }
      }
      if (outcome.status === 'skipped' && !enrichment) degraded = true;

      emit(stage.id, stage.labelCode);
      logger.info('stage finished', { stage: stage.id, outcome: outcome.status });
      return outcome;
    };

    const markSkipped = (from: StageId, only?: readonly StageId[]): void => {
      for (const id of CURRENT_STAGE_IDS) {
        if (positionOf(id) <= positionOf(from)) continue;
        if (only !== undefined && !only.includes(id)) continue;
        const record = records.get(id)!;
        if (record.status !== 'pending') continue;
        persist({ ...record, status: 'skipped', completed_at: nowIso() });
      }
    };

    const storeOutput = (stage: StageId, output: unknown): void => {
      try {
        const ref = deps.artifacts.writeStageOutput(auditId, stage, output);
        persist({ ...records.get(stage)!, output_ref: ref });
      } catch (error) {
        logger.warn('stage output not persisted', { stage, code: AppError.from(error).code });
      }
    };

    type SearchRunInput = {
      session: SearchProviderSession;
      settings: SearchSettings;
      discovery: DiscoveryOutput;
      crawl: CrawlRawOutput;
      technical: TechnicalOutput;
    };

    type SearchRunOutcome = {
      data: SearchIntelligenceData | null;
      status: 'ok' | 'partial' | 'not_analyzed' | 'failed';
      reasonCode: string | undefined;
      coverageScore: SearchCoverageScore | null;
      opportunities: SearchOpportunity[];
      providerUsage: ProviderUsageRecord[];
      llmUsage: LlmUsageRecord[];
      evidence: Evidence[];
      incompleteSection: IncompleteSection | null;
      /**
       * What CP4 needs from CP3 and nothing more: the confirmed clusters, the result pages
       * already paid for and the site's own vocabulary. `null` whenever the search block did
       * not get far enough for competitor work to mean anything (CP4 § 1).
       */
      competitorInputs: {
        clusters: WorkingCluster[];
        serp: SerpQueryRecord[];
        vocabulary: SiteVocabulary;
      } | null;
    };

    /**
     * The CP3 block. Every stage in it is optional: a provider that is unreachable, a budget
     * that runs out or an ambiguity a model could not resolve degrades Search Intelligence
     * and leaves the technical audit exactly as it was (CP3 § 34).
     */
    const runSearchStages = async (input: SearchRunInput): Promise<SearchRunOutcome> => {
      const searchContext: SearchContext = {
        settings: input.settings,
        budget: getSearchBudget(profile.id),
        profile,
        session: input.session,
        logger: logger.child({ component: 'search' }),
        host: input.discovery.host,
        ownDomains: ownDomainsOf(input.discovery.host, [
          input.discovery.normalizedUrl,
          ...input.crawl.pages.slice(0, 1).map((page) => page.final_url),
        ]),
        seedUrl: input.discovery.normalizedUrl,
        now: nowIso,
        ...(deps.analystCache === undefined ? {} : { verdictCache: deps.analystCache }),
      };

      const usageOf = (): ProviderUsageRecord[] =>
        input.session.usage.totals().map((entry) => ({
          provider: entry.provider,
          operation: entry.operation,
          request_count: entry.requested,
          cost_usd: Number(entry.estimatedCostUsd.toFixed(6)),
          occurred_at: nowIso(),
          cache_hits: entry.cacheHits,
          failures: entry.failures,
          cost_rub: Number(entry.estimatedCostRub.toFixed(4)),
          cost_basis: 'estimated' as const,
          pricing_snapshot_version: input.session.usage.pricingSnapshotVersion,
          latency_ms_total: entry.latencyMsTotal,
          status: entry.failures === 0 ? ('ok' as const) : ('partial' as const),
        }));

      const unavailable = (reason: string, stage: StageId): SearchRunOutcome => ({
        data: null,
        status: 'not_analyzed',
        reasonCode: reason,
        coverageScore: null,
        opportunities: [],
        providerUsage: usageOf(),
        llmUsage: [],
        evidence: [],
        competitorInputs: null,
        incompleteSection: {
          section: 'search_demand',
          status: 'not_analyzed',
          reason_code: reason as IncompleteSection['reason_code'],
          stage,
        },
      });

      const topicsOutcome = await runStage(createSearchTopicsStage(searchContext), {
        pages: input.crawl.pages,
        templates: input.technical.templates,
        anchors: input.crawl.links.map((edge) => ({ to: edge.to, anchor: edge.anchor })),
      });
      if (topicsOutcome.status !== 'completed') {
        markSkipped('SEARCH_TOPIC_DISCOVERY', SEARCH_STAGE_IDS);
        return unavailable('internal_error', 'SEARCH_TOPIC_DISCOVERY');
      }
      const topics = topicsOutcome.data;
      storeOutput('SEARCH_TOPIC_DISCOVERY', { topics: topics.topics, seeds: topics.seeds });

      const expansionOutcome = await runStage(
        createWordstatExpansionStage(searchContext),
        topics.seeds,
      );
      if (expansionOutcome.status !== 'completed') {
        markSkipped('WORDSTAT_EXPANSION', SEARCH_STAGE_IDS);
        const reason =
          expansionOutcome.status === 'skipped'
            ? (expansionOutcome.reasonCode ?? 'provider_not_configured')
            : 'provider_error';
        return { ...unavailable(reason, 'WORDSTAT_EXPANSION'), providerUsage: usageOf() };
      }
      const expansion = expansionOutcome.data;
      storeOutput('WORDSTAT_EXPANSION', {
        keywords: expansion.keywords.length,
        failed_seeds: expansion.failedSeeds,
        from_cache: expansion.fromCache,
      });

      const providerId = input.session.demand?.meta.id ?? 'unknown';
      const processingOutcome = await runStage(createKeywordProcessingStage(searchContext), {
        keywords: expansion.keywords,
        topics: topics.topics,
        vocabulary: topics.vocabulary,
        frequencyMetric: expansion.frequencyMetric,
        providerId,
      });
      if (processingOutcome.status !== 'completed') {
        markSkipped('KEYWORD_PROCESSING', SEARCH_STAGE_IDS);
        return unavailable('internal_error', 'KEYWORD_PROCESSING');
      }
      const processing = processingOutcome.data;

      const clusteringOutcome = await runStage(createKeywordClusteringStage(searchContext), {
        keywords: processing.keywords,
        frequencyMetric: expansion.frequencyMetric,
      });
      if (clusteringOutcome.status !== 'completed') {
        markSkipped('KEYWORD_CLUSTERING', SEARCH_STAGE_IDS);
        return unavailable('internal_error', 'KEYWORD_CLUSTERING');
      }
      let clusters: WorkingCluster[] = clusteringOutcome.data.clusters;
      storeOutput('KEYWORD_CLUSTERING', {
        clusters: clusters.length,
        keywords: processing.keywords.length,
      });

      /**
       * Two waves around one SERP purchase (R2). The first mapping runs on the crawl alone,
       * the preliminary pass ranks the clusters it produced, and only then is the most
       * expensive call in the audit spent — on the clusters whose position can still change a
       * conclusion. The second mapping and the scored opportunities then run over the result
       * pages that came back.
       *
       * The order used to be SERP → mapping → opportunities, which meant the selection had to
       * be made before anything downstream knew what a cluster was worth (ROADMAP_V2 § 1.3).
       */
      const coreMappingInput = {
        pages: input.crawl.pages,
        topics: topics.topics,
        seeds: topics.seeds,
        vocabulary: topics.vocabulary,
      };

      const mappingOutcome = await runStage(createLandingMappingStage(searchContext, 'core'), {
        ...coreMappingInput,
        clusters,
        serp: [],
      });
      if (mappingOutcome.status !== 'completed') {
        markSkipped('LANDING_MAPPING', SEARCH_STAGE_IDS);
        return unavailable('internal_error', 'LANDING_MAPPING');
      }
      clusters = mappingOutcome.data.clusters;
      storeOutput('LANDING_MAPPING', {
        clusters: clusters.length,
        mapped: mappingOutcome.data.mappings.filter((mapping) => mapping.status === 'primary')
          .length,
        confirmed: clusters.filter((cluster) => cluster.relevance.status === 'confirmed').length,
      });

      const preliminaryOutcome = await runStage(createPreliminaryOpportunitiesStage(), {
        clusters,
        findings: input.technical.findings,
      });
      if (preliminaryOutcome.status !== 'completed') {
        markSkipped('SEARCH_OPPORTUNITIES_PRELIMINARY', SEARCH_STAGE_IDS);
        return unavailable('internal_error', 'SEARCH_OPPORTUNITIES_PRELIMINARY');
      }
      storeOutput('SEARCH_OPPORTUNITIES_PRELIMINARY', {
        clusters_ranked: preliminaryOutcome.data.priorities.size,
      });

      const serpOutcome = await runStage(
        createSearchSerpStage(searchContext, (relativePath, content) =>
          deps.artifacts.writeArtifact(auditId, relativePath, content),
        ),
        { clusters, priorities: preliminaryOutcome.data.priorities },
      );
      const serp =
        serpOutcome.status === 'completed'
          ? serpOutcome.data
          : {
              queries: [],
              competitors: [],
              clusters,
              evidence: [],
              oldestEvidenceAt: null,
              newestEvidenceAt: null,
              fromCache: false,
              mode: 'sync' as const,
              skipped: [],
              run: {
                ...notRecordedSerpRun,
                reason:
                  serpOutcome.status === 'skipped'
                    ? ('provider_not_configured' as const)
                    : ('provider_error' as const),
              } satisfies SerpRun,
            };
      clusters = serp.clusters;
      if (serpOutcome.status === 'completed') {
        storeOutput('SEARCH_SERP', {
          queries: serp.queries.length,
          mode: serp.mode,
          competitors: serp.competitors.length,
          clusters_checked: new Set(serp.queries.map((query) => query.cluster_id)).size,
          clusters_skipped: serp.skipped.length,
          run: serp.run,
        });
      }

      const indexOutcome = await runStage(
        createSearchIndexStage(searchContext, (relativePath, content) =>
          deps.artifacts.writeArtifact(auditId, relativePath, content),
        ),
        { pages: input.crawl.pages },
      );
      const indexCheck =
        indexOutcome.status === 'completed'
          ? indexOutcome.data
          : {
              index: notCheckedIndex(
                indexOutcome.status === 'skipped'
                  ? (indexOutcome.reasonCode ?? 'provider_not_configured')
                  : 'provider_error',
              ),
              brand: null,
              evidence: [],
              fromCache: false,
            };
      if (indexOutcome.status === 'completed') {
        storeOutput('SEARCH_INDEX', indexCheck.index);
      }

      const refineOutcome = await runStage(createLandingMappingStage(searchContext, 'refine'), {
        ...coreMappingInput,
        clusters,
        serp: serp.queries,
      });
      if (refineOutcome.status !== 'completed') {
        markSkipped('LANDING_MAPPING_REFINE', SEARCH_STAGE_IDS);
        return unavailable('internal_error', 'LANDING_MAPPING_REFINE');
      }
      clusters = refineOutcome.data.clusters;
      storeOutput('LANDING_MAPPING_REFINE', {
        clusters: clusters.length,
        mapped: refineOutcome.data.mappings.filter((mapping) => mapping.status === 'primary')
          .length,
        confirmed: clusters.filter((cluster) => cluster.relevance.status === 'confirmed').length,
        observed_cannibalization: refineOutcome.data.cannibalization.filter(
          (risk) => risk.kind === 'observed_cannibalization',
        ).length,
      });

      const opportunityOutcome = await runStage(createSearchOpportunitiesStage(), {
        clusters,
        findings: input.technical.findings,
        keyPages: input.crawl.keyPages,
        crawlCutShort: input.crawl.limitedBy !== 'not_limited',
      });
      if (opportunityOutcome.status !== 'completed') {
        return unavailable('internal_error', 'SEARCH_OPPORTUNITIES');
      }
      clusters = opportunityOutcome.data.clusters;
      storeOutput('SEARCH_OPPORTUNITIES', {
        opportunities: opportunityOutcome.data.opportunities.length,
        coverage_score: opportunityOutcome.data.coverageScore.value,
      });

      const budgetState = input.session.budget.state();
      const partial =
        serp.run.status !== 'measured' ||
        budgetState.limitReached ||
        expansion.failedSeeds.length > 0;

      const data = assembleSearchIntelligence({
        search: searchContext,
        topics: topics.topics,
        seeds: topics.seeds,
        seedRejections: topics.rejections,
        keywords: processing.keywords,
        clusters,
        serp: serp.queries,
        serpRun: serp.run,
        index: indexCheck.index,
        brand: indexCheck.brand,
        mappings: refineOutcome.data.mappings,
        cannibalization: refineOutcome.data.cannibalization,
        serpSkipped: serp.skipped,
        opportunities: opportunityOutcome.data.opportunities,
        competitors: serp.competitors,
        coverageScore: opportunityOutcome.data.coverageScore,
        usage: input.session.usage.totals(),
        pricingSnapshotVersion: input.session.usage.pricingSnapshotVersion,
        seedsRequested: topics.seeds.length,
        freshness: {
          collectedAt: expansion.newestEvidenceAt ?? serp.newestEvidenceAt,
          oldest: expansion.oldestEvidenceAt ?? serp.oldestEvidenceAt,
          newest: serp.newestEvidenceAt ?? expansion.newestEvidenceAt,
          fromCache: expansion.fromCache || serp.fromCache || indexCheck.fromCache,
        },
      });

      return {
        data,
        status: partial ? 'partial' : 'ok',
        reasonCode: partial ? 'budget_exhausted' : undefined,
        coverageScore: opportunityOutcome.data.coverageScore,
        opportunities: opportunityOutcome.data.opportunities,
        providerUsage: usageOf(),
        llmUsage: processing.llmUsage,
        evidence: [...expansion.evidence, ...serp.evidence, ...indexCheck.evidence],
        competitorInputs: {
          clusters,
          serp: serp.queries,
          vocabulary: topics.vocabulary,
        },
        incompleteSection: partial
          ? searchIncompleteSectionOf(serp.run, expansion.failedSeeds)
          : null,
      };
    };

    /**
     * Enough of the site for its form to be obvious, and few enough that the archetype never
     * becomes a second crawl. The site's own pages are already in memory either way.
     */
    const MAX_ARCHETYPE_PAGES = 40;

    /**
     * The audited site's own pages, in the shape the competitor side is judged in. Reusing
     * `buildPageProfile` here is the point: "is this domain the same kind of thing as the
     * site" has to be one comparison, not two vocabularies kept in sync by hand.
     */
    const targetFormProfiles = (crawl: CrawlRawOutput, host: string): CompetitorPageProfile[] => {
      const profiles: CompetitorPageProfile[] = [];
      for (const page of crawl.pages) {
        if (profiles.length >= MAX_ARCHETYPE_PAGES) break;
        const extraction = crawl.extractions.get(page.normalized_url);
        if (extraction === undefined) continue;
        profiles.push(
          buildPageProfile({
            url: page.normalized_url,
            domain: normalizeDomain(host),
            isTarget: true,
            role: roleOfLink(page.normalized_url, page.raw?.title ?? ''),
            clusterId: null,
            query: null,
            rank: null,
            fetchedAt: page.raw?.fetched_at ?? null,
            httpStatus: page.http_status,
            fromRendered: false,
            extraction,
          }),
        );
      }
      return profiles;
    };

    type CompetitorRunOutcome = {
      data: CompetitorIntelligenceData | null;
      status: 'ok' | 'partial' | 'not_analyzed' | 'failed';
      reasonCode: string | undefined;
      evidence: Evidence[];
      incompleteSection: IncompleteSection | null;
    };

    /**
     * The CP4 block. It reasons over what CP3 already established and downloads a bounded set
     * of competitor pages; every stage in it is optional, so a competitor that blocks us, a
     * page budget that runs out or a site with no confirmed semantics leaves the rest of the
     * audit exactly as it was (CP4 § 4, § 12).
     */
    const runCompetitorStages = async (input: {
      session: SearchProviderSession | null;
      settings: SearchSettings;
      discovery: DiscoveryOutput;
      crawl: CrawlRawOutput;
      search: SearchIntelligenceData;
      clusters: WorkingCluster[];
      serp: SerpQueryRecord[];
      vocabulary: SiteVocabulary;
      opportunities: SearchOpportunity[];
    }): Promise<CompetitorRunOutcome> => {
      const competitorContext: CompetitorContext = {
        budget: getCompetitorBudget(profile.id),
        profile,
        settings: input.settings,
        session: input.session,
        logger: logger.child({ component: 'competitors' }),
        host: input.discovery.host,
        ownDomains: ownDomainsOf(input.discovery.host, [
          input.discovery.normalizedUrl,
          ...input.crawl.pages.slice(0, 1).map((page) => page.final_url),
        ]),
        // The site's own pages are already on disk, so asking what this site *is* costs
        // nothing and is asked with the same classifier that judges everybody else.
        targetArchetype: inferTargetArchetype(
          targetFormProfiles(input.crawl, input.discovery.host),
        ),
        vocabulary: input.vocabulary,
        fetchOptions: deps.fetchOptions ?? {},
        now: nowIso,
      };

      const unavailable = (reason: string, stage: StageId): CompetitorRunOutcome => ({
        data: null,
        status: 'not_analyzed',
        reasonCode: reason,
        evidence: [],
        incompleteSection: {
          section: 'competitors',
          status: 'not_analyzed',
          reason_code: reason as IncompleteSection['reason_code'],
          stage,
        },
      });

      const qualificationOutcome = await runStage(
        createCompetitorQualificationStage(competitorContext),
        {
          clusters: input.clusters,
          serp: input.serp,
          opportunities: input.opportunities,
          vocabulary: input.vocabulary,
          targetArchetype: competitorContext.targetArchetype,
        },
      );
      if (qualificationOutcome.status !== 'completed') {
        markSkipped('COMPETITOR_QUALIFICATION', COMPETITOR_STAGE_IDS);
        // A stage that stopped because the site gave it nothing to work on reports *that*.
        // Filing it under `not_in_profile` told the reader the audit had declined to look.
        return unavailable(
          qualificationOutcome.status === 'skipped'
            ? (qualificationOutcome.reasonCode ?? 'not_in_profile')
            : 'internal_error',
          'COMPETITOR_QUALIFICATION',
        );
      }
      const qualification = qualificationOutcome.data;
      storeOutput('COMPETITOR_QUALIFICATION', {
        representative_queries: qualification.representativeQueries,
        classified: qualification.classifications.length,
        candidates: qualification.candidates.length,
      });

      const crawlOutcome = await runStage(
        createCompetitorCrawlStage(competitorContext, { renderer }),
        {
          candidates: qualification.candidates,
          classifications: qualification.classifications,
          serpText: qualification.serpText,
        },
      );
      const competitorCrawl =
        crawlOutcome.status === 'completed'
          ? crawlOutcome.data
          : {
              candidates: qualification.candidates,
              profiles: [],
              classifications: qualification.classifications,
              pagesFetched: 0,
              pagesFailed: 0,
              renderedProbes: 0,
              stoppedBy:
                crawlOutcome.status === 'skipped' ? [crawlOutcome.reasonCode] : ['crawl_failed'],
              collectedAt: null,
            };
      if (crawlOutcome.status === 'completed') {
        storeOutput('COMPETITOR_CRAWL', {
          pages_fetched: competitorCrawl.pagesFetched,
          pages_failed: competitorCrawl.pagesFailed,
          rendered_probes: competitorCrawl.renderedProbes,
          stopped_by: competitorCrawl.stoppedBy,
        });
      }

      const gapsOutcome = await runStage(createCompetitiveGapsStage(competitorContext), {
        clusters: input.clusters,
        pages: input.crawl.pages,
        extractions: input.crawl.extractions,
        candidates: competitorCrawl.candidates,
        competitorProfiles: competitorCrawl.profiles,
        seedUrl: input.discovery.normalizedUrl,
        ...(render === null ? {} : { renderedExtractions: render.extractions }),
        scripts: probe?.scripts ?? null,
      });
      const gaps =
        gapsOutcome.status === 'completed'
          ? gapsOutcome.data
          : { targetProfiles: [], gaps: [], clustersCompared: 0 };
      if (gapsOutcome.status === 'completed') {
        storeOutput('COMPETITIVE_GAPS', { gaps: gaps.gaps.length });
      }

      const data = assembleCompetitorIntelligence({
        competitors: competitorContext,
        representativeQueries: qualification.representativeQueries,
        classifications: competitorCrawl.classifications,
        candidates: competitorCrawl.candidates,
        targetProfiles: gaps.targetProfiles,
        competitorProfiles: competitorCrawl.profiles,
        gaps: gaps.gaps,
        clustersCompared: gaps.clustersCompared,
        extraSerpUsed: qualification.extraSerpUsed,
        pagesFetched: competitorCrawl.pagesFetched,
        pagesFailed: competitorCrawl.pagesFailed,
        renderedProbes: competitorCrawl.renderedProbes,
        stoppedBy: [...qualification.stoppedBy, ...competitorCrawl.stoppedBy],
        collectedAt: competitorCrawl.collectedAt,
      });

      /**
       * Three different things end this section early and they need three different answers
       * from the reader: a ceiling we set, a stage that broke, and a site whose result pages
       * simply held no competitor to read. Reporting all of them as `budget_exhausted` sent
       * an operator looking for a budget to raise when nothing had been cut short.
       */
      const stoppedAt: { reason: IncompleteSection['reason_code']; stage: StageId } | null =
        crawlOutcome.status === 'skipped'
          ? {
              reason: (crawlOutcome.reasonCode ??
                'budget_exhausted') as IncompleteSection['reason_code'],
              stage: 'COMPETITOR_CRAWL',
            }
          : crawlOutcome.status === 'failed'
            ? { reason: 'internal_error', stage: 'COMPETITOR_CRAWL' }
            : gapsOutcome.status === 'skipped'
              ? {
                  reason: (gapsOutcome.reasonCode ??
                    'budget_exhausted') as IncompleteSection['reason_code'],
                  stage: 'COMPETITIVE_GAPS',
                }
              : gapsOutcome.status === 'failed'
                ? { reason: 'internal_error', stage: 'COMPETITIVE_GAPS' }
                : data.budget.limit_reached
                  ? { reason: 'budget_exhausted', stage: 'COMPETITOR_CRAWL' }
                  : null;

      return {
        data,
        status: stoppedAt === null ? 'ok' : 'partial',
        reasonCode: stoppedAt?.reason,
        evidence: qualification.evidence,
        incompleteSection:
          stoppedAt === null
            ? null
            : {
                section: 'competitors',
                status: 'partial',
                reason_code: stoppedAt.reason,
                stage: stoppedAt.stage,
              },
      };
    };

    const usageSnapshot = (session: SearchProviderSession): ProviderUsageRecord[] =>
      session.usage.totals().map((entry) => ({
        provider: entry.provider,
        operation: entry.operation,
        request_count: entry.requested,
        cost_usd: Number(entry.estimatedCostUsd.toFixed(6)),
        occurred_at: nowIso(),
        cache_hits: entry.cacheHits,
        failures: entry.failures,
        cost_rub: Number(entry.estimatedCostRub.toFixed(4)),
        cost_basis: 'estimated' as const,
        pricing_snapshot_version: session.usage.pricingSnapshotVersion,
        latency_ms_total: entry.latencyMsTotal,
        status: entry.failures === 0 ? ('ok' as const) : ('partial' as const),
      }));

    let discovery: DiscoveryOutput | null = null;
    let crawl: CrawlRawOutput | null = null;
    let render: RenderSampleOutput | null = null;
    let classify: ClassifyOutput | null = null;
    let probe: SiteProbeOutput | null = null;
    let technical: TechnicalOutput | null = null;
    let searchData: SearchIntelligenceData | null = null;
    let searchStatus: 'ok' | 'partial' | 'not_analyzed' | 'failed' = 'not_analyzed';
    let searchReason: string | undefined = 'not_implemented_in_checkpoint';
    let searchCoverageScore: SearchCoverageScore | null = null;
    let competitorData: CompetitorIntelligenceData | null = null;
    let contentData: ContentData | null = null;
    let contentStatus: 'ok' | 'partial' | 'not_analyzed' | 'failed' = 'not_analyzed';
    let contentReason: IncompleteSection['reason_code'] | undefined;
    const contentFindings: Finding[] = [];
    let geoData: GeoAeoData | null = null;
    let geoStatus: 'ok' | 'partial' | 'not_analyzed' | 'failed' = 'not_analyzed';
    let geoReason: IncompleteSection['reason_code'] | undefined;
    const geoFindings: Finding[] = [];
    let performanceData: PerformanceData | null = null;
    let performanceStatus: 'ok' | 'partial' | 'not_analyzed' | 'failed' = 'not_analyzed';
    let performanceReason: IncompleteSection['reason_code'] | undefined;
    const performanceFindings: Finding[] = [];
    const performanceEvidence: Evidence[] = [];
    let performanceUsage: ProviderUsageRecord | null = null;
    let commercialData: SiteSignalsData | null = null;
    let commercialStatus: 'ok' | 'partial' | 'not_analyzed' | 'failed' = 'not_analyzed';
    const signalFindings: Finding[] = [];

    /** R4. Emitted once the SERP intent layer has both its inputs — see `searchIntent.ts`. */
    const searchIntentFindings: Finding[] = [];
    let competitorStatus: 'ok' | 'partial' | 'not_analyzed' | 'failed' = 'not_analyzed';
    let competitorReason: string | undefined = 'not_implemented_in_checkpoint';
    let searchOpportunities: SearchOpportunity[] = [];
    let providerUsage: ProviderUsageRecord[] = [];
    const llmUsage: LlmUsageRecord[] = [];
    const searchEvidence: Evidence[] = [];
    let renderer: PageRendererPort | null = null;
    let crawlStartedAt: string | null = null;
    let crawlFinishedAt: string | null = null;

    try {
      const discoveryOutcome = await runStage(createDiscoveryStage(deps), options.inputUrl);
      if (discoveryOutcome.status === 'completed') {
        discovery = discoveryOutcome.data;
        storeOutput('DISCOVERY', {
          normalized_url: discovery.normalizedUrl,
          robots: {
            url: discovery.robots.url,
            status: discovery.robots.status,
            available: discovery.robots.available,
            sitemaps: discovery.robots.sitemaps,
          },
          sitemaps: discovery.sitemaps.documents,
          sitemap_urls: discovery.sitemaps.urls.map((entry) => entry.loc),
        });

        crawlStartedAt = nowIso();
        const crawlOutcome = await runStage(
          createCrawlRawStage(profile, deps.fetchOptions ?? {}, {
            preferredLanguage: (options.searchSettings ?? defaultSearchSettings).language,
          }),
          discovery,
        );
        crawlFinishedAt = nowIso();

        if (crawlOutcome.status === 'completed') {
          crawl = crawlOutcome.data;
          storeOutput('CRAWL_RAW', {
            pages: crawl.pages,
            links: crawl.links,
            limited_by: crawl.limitedBy,
          });

          renderer = deps.createPageRenderer?.() ?? null;
          const renderOutcome = await runStage(
            createRenderSampleStage(profile, {
              renderer,
              writeArtifact: (relativePath, content) =>
                deps.artifacts.writeArtifact(auditId, relativePath, content),
            }),
            { discovery, crawl },
          );
          if (renderOutcome.status === 'completed') {
            render = renderOutcome.data;
            storeOutput('RENDER_SAMPLE', render.report);
            /**
             * A page of the site that would not render is the site's behaviour, not a bug in
             * the scanner, and it is a fact about the render sample's own coverage — which the
             * section states. One failed load out of five does not make the audit incomplete;
             * a sample where nothing rendered does, because the raw-vs-rendered comparison the
             * audit promises then has no answer at all (review § 1.1).
             */
            if (render.report.failed > 0) {
              technicalGap ??= { stage: 'RENDER_SAMPLE', reason: 'render_failed' };
              if (render.report.rendered === 0) degraded = true;
            }
          } else {
            technicalGap ??= {
              stage: 'RENDER_SAMPLE',
              reason:
                renderOutcome.status === 'skipped' && renderOutcome.reasonCode === 'not_in_profile'
                  ? 'not_in_profile'
                  : renderOutcome.status === 'skipped'
                    ? 'renderer_unavailable'
                    : 'internal_error',
            };
          }

          const classifyOutcome = await runStage(
            createClassifyStage(profile, {
              renderer,
              writeBinaryArtifact: (relativePath, content) =>
                deps.artifacts.writeBinaryArtifact(auditId, relativePath, content),
            }),
            { discovery, crawl },
          );
          if (classifyOutcome.status === 'completed') {
            classify = classifyOutcome.data;
            storeOutput('CLASSIFY', {
              templates: classify.clusters,
              signatures: Object.fromEntries(classify.signatures),
              unclustered: classify.unclustered,
              screenshots: classify.screenshots,
            });
          } else {
            technicalGap ??= { stage: 'CLASSIFY', reason: 'internal_error' };
          }

          const probeOutcome = await runStage(
            createSiteProbeStage({
              ...(deps.fetchOptions === undefined ? {} : { fetchOptions: deps.fetchOptions }),
              ...(deps.guard?.allowPrivateTargets === undefined
                ? {}
                : { allowPrivateTargets: deps.guard.allowPrivateTargets }),
            }),
            { discovery, crawl },
          );
          if (probeOutcome.status === 'completed') {
            probe = probeOutcome.data;
            storeOutput('SITE_PROBE', {
              host: probe.host,
              tls: probe.tls,
              external_links: probe.externalLinks,
              domain: probe.domain,
            });
          } else {
            technicalGap ??= { stage: 'SITE_PROBE', reason: 'internal_error' };
          }

          const technicalOutcome = await runStage(createTechnicalStage(profile), {
            discovery,
            crawl,
            render,
            classify,
            probe,
          });
          if (technicalOutcome.status === 'completed') {
            technical = technicalOutcome.data;
            storeOutput('TECHNICAL', technical.data);

            const session =
              deps.createSearchSession?.({
                profileId: profile.id,
                settings: options.searchSettings ?? defaultSearchSettings,
              }) ?? null;

            if (session === null) {
              markSkipped('TECHNICAL', SEARCH_STAGE_IDS);
              markSkipped('TECHNICAL', COMPETITOR_STAGE_IDS);
              competitorReason = 'provider_not_configured';
              searchStatus = 'not_analyzed';
              searchReason = 'provider_not_configured';
              incompleteSections.push({
                section: 'search_demand',
                status: 'not_analyzed',
                reason_code: 'provider_not_configured',
                stage: 'WORDSTAT_EXPANSION',
              });
              incompleteSections.push({
                section: 'competitors',
                status: 'not_analyzed',
                reason_code: 'provider_not_configured',
                stage: 'COMPETITOR_QUALIFICATION',
              });
            } else {
              const outcome = await runSearchStages({
                session,
                settings: options.searchSettings ?? defaultSearchSettings,
                discovery,
                crawl,
                technical,
              });
              searchData = outcome.data;
              searchStatus = outcome.status;
              searchReason = outcome.reasonCode;
              searchCoverageScore = outcome.coverageScore;
              searchOpportunities = outcome.opportunities;
              providerUsage = outcome.providerUsage;
              llmUsage.push(...outcome.llmUsage);
              searchEvidence.push(...outcome.evidence);
              if (outcome.status === 'partial') degraded = true;
              if (outcome.incompleteSection !== null) {
                incompleteSections.push(outcome.incompleteSection);
              }

              if (outcome.data !== null && outcome.competitorInputs !== null) {
                const competitorOutcome = await runCompetitorStages({
                  session,
                  settings: options.searchSettings ?? defaultSearchSettings,
                  discovery,
                  crawl,
                  search: outcome.data,
                  clusters: outcome.competitorInputs.clusters,
                  serp: outcome.competitorInputs.serp,
                  vocabulary: outcome.competitorInputs.vocabulary,
                  opportunities: outcome.opportunities,
                });
                competitorData = competitorOutcome.data;
                competitorStatus = competitorOutcome.status;
                competitorReason = competitorOutcome.reasonCode;
                providerUsage = usageSnapshot(session);
                searchEvidence.push(...competitorOutcome.evidence);
                // A competitor crawl cut short by its own budget is recorded as this
                // section's coverage — `competitorStatus` below, its `stopped_by` list and the
                // confidence every conclusion drawn from the Top carries. It says nothing
                // about the technical audit, the content analysis or the search measurement,
                // so it does not make the whole run incomplete (review § 1.1).
                if (competitorOutcome.incompleteSection !== null) {
                  incompleteSections.push(competitorOutcome.incompleteSection);
                }
              } else {
                markSkipped('SEARCH_OPPORTUNITIES', COMPETITOR_STAGE_IDS);
                competitorStatus = 'not_analyzed';
                /**
                 * The competitor block reads the result pages the search block collected, so
                 * when the search block produced none, its reason is this section's reason
                 * too. `not_in_profile` claimed the audit had declined to look — on a machine
                 * with no search provider it declined nothing, it had no verified SERP.
                 */
                competitorReason = outcome.reasonCode ?? 'no_serp_results';
                incompleteSections.push({
                  section: 'competitors',
                  status: 'not_analyzed',
                  reason_code: competitorReason as IncompleteSection['reason_code'],
                  stage: 'COMPETITOR_QUALIFICATION',
                });
              }
            }
            /**
             * R4. The SERP intent layer, between the competitor block and content: it needs
             * the document types CP4 measured, and content's page plan needs its answer —
             * a page whose demand the engine already serves must not be told to split in two.
             * It buys nothing and reads only what the result already holds.
             */
            if (searchData !== null) {
              searchData = attachSerpIntent({
                search: searchData,
                competitors: competitorData,
                pages: crawl.pages,
              });

              /**
               * "Build a new page" is only checkable once the intent layer has spoken: an existing
               * candidate, an overlap or a shared intent turns it into a contradiction. Removed
               * here, before content and the analyst read the gaps and the opportunities.
               */
              const guarded = dropNewLandingContradictions({
                search: searchData,
                competitors: competitorData,
                opportunities: searchOpportunities,
              });
              if (guarded.dropped.length > 0) {
                searchData = guarded.search;
                competitorData = guarded.competitors;
                searchOpportunities = guarded.opportunities;
                warnings.push({
                  code: 'NEW_LANDING_CONTRADICTS_AUDIT',
                  stage: 'SEARCH_OPPORTUNITIES',
                  message: 'A new-page recommendation contradicted the search data and was dropped',
                  details: {
                    dropped: guarded.dropped.map((entry) => `${entry.kind}:${entry.id}`),
                  },
                });
              }

              /**
               * An overlap's action is the intent layer's to choose: "split the pages" next to
               * "the engine answers both as one" is the report contradicting itself. Replaced
               * here, before content, the analyst and the plan read the opportunities.
               */
              const reconciled = reconcileIntentActions({
                search: searchData,
                opportunities: searchOpportunities,
              });
              if (reconciled.changes.length > 0 && reconciled.search !== null) {
                searchData = reconciled.search;
                searchOpportunities = reconciled.opportunities;
                warnings.push({
                  code: 'LANDING_ACTION_RECONCILED_WITH_INTENT',
                  stage: 'SEARCH_OPPORTUNITIES',
                  message: 'An overlap action was replaced by the one the SERP intent layer allows',
                  details: {
                    changed: reconciled.changes.map(
                      (change) => `${change.id}:${change.from}->${change.to}`,
                    ),
                  },
                });
              }
            }

            /**
             * R6. Content runs last of the measuring stages: it reads the crawl, the
             * templates, the mapped landings and the competitor pages, and adds no I/O of
             * its own. A site with no competitor pages still gets a measured section — it
             * simply gets no expectation drawn from a Top nobody read.
             */
            const contentOutcome = await runStage(createContentStage(), {
              crawl,
              technical,
              classify,
              search: searchData,
              competitors: competitorData,
              seedUrl: discovery.normalizedUrl,
              render,
              scripts: probe?.scripts ?? null,
              sitemapUrls: discovery.sitemaps.urls.map((entry) => entry.loc),
              market: (options.searchSettings ?? defaultSearchSettings).market,
              nextFindingId: () => ulid(),
              generatedAt: nowIso(),
            });
            if (contentOutcome.status === 'completed') {
              contentData = contentOutcome.data.data;
              contentFindings.push(...contentOutcome.data.findings);
              if (contentOutcome.data.signals !== null) {
                commercialData = contentOutcome.data.signals.data;
                commercialStatus = 'ok';
                signalFindings.push(...contentOutcome.data.signals.findings);
              } else {
                commercialStatus = 'failed';
              }
              contentStatus = contentData.benchmark_reason_code === null ? 'ok' : 'partial';
              if (contentData.benchmark_reason_code !== null) {
                contentReason = 'no_crawled_competitors';
                incompleteSections.push({
                  section: 'content',
                  status: 'partial',
                  reason_code: 'no_crawled_competitors',
                  stage: 'CONTENT',
                });
              }
              storeOutput('CONTENT', {
                pages_analyzed: contentData.summary.pages_analyzed,
                pages_benchmarked: contentData.summary.pages_benchmarked,
                page_plans: contentData.summary.page_plans,
                findings: contentData.summary.findings_total,
              });

              /**
               * R8. GEO/AEO reads the pages the content stage chose and the competitor pages
               * CP4 read — no network, no model. Its benchmark is absent for the same reason
               * the content one is, and it says so rather than comparing against nothing.
               */
              const geoOutcome = await runStage(createGeoStage(), {
                crawl,
                technical,
                content: contentData,
                search: searchData,
                competitors: competitorData,
                seedUrl: discovery.normalizedUrl,
                siteKind: commercialData?.site_profile.kind ?? 'unknown',
                offerMarkupReported: signalFindings.some(
                  (finding) => finding.code === 'COMMERCIAL.OFFER_SCHEMA.MISSING',
                ),
                nextFindingId: () => ulid(),
                generatedAt: nowIso(),
              });
              if (geoOutcome.status === 'completed') {
                geoData = geoOutcome.data.data;
                geoFindings.push(...geoOutcome.data.findings);
                if (geoData.benchmark_reason_code !== null) {
                  geoStatus = 'partial';
                  geoReason = 'no_crawled_competitors';
                  incompleteSections.push({
                    section: 'geo_aeo',
                    status: 'partial',
                    reason_code: 'no_crawled_competitors',
                    stage: 'GEO_AEO',
                  });
                } else {
                  geoStatus = 'ok';
                  geoReason = undefined;
                }
                storeOutput('GEO_AEO', geoData.summary);
              } else {
                geoStatus = geoOutcome.status === 'skipped' ? 'not_analyzed' : 'failed';
                geoReason =
                  geoOutcome.status === 'skipped'
                    ? ((geoOutcome.reasonCode ??
                        'no_readable_content') as IncompleteSection['reason_code'])
                    : 'internal_error';
                incompleteSections.push({
                  section: 'geo_aeo',
                  status: geoStatus,
                  reason_code: geoReason,
                  stage: 'GEO_AEO',
                });
              }
            } else {
              contentStatus = contentOutcome.status === 'skipped' ? 'not_analyzed' : 'failed';
              contentReason =
                contentOutcome.status === 'skipped'
                  ? ((contentOutcome.reasonCode ??
                      'no_readable_content') as IncompleteSection['reason_code'])
                  : 'internal_error';
              incompleteSections.push({
                section: 'content',
                status: contentStatus === 'failed' ? 'failed' : 'not_analyzed',
                reason_code: contentReason,
                stage: 'CONTENT',
              });
              // GEO reads the pages content chose; with none chosen there is nothing to read.
              markSkipped('CONTENT', ['GEO_AEO']);
              geoReason = contentReason;
              incompleteSections.push({
                section: 'geo_aeo',
                status: 'not_analyzed',
                reason_code: contentReason,
                stage: 'GEO_AEO',
              });
            }

            /**
             * R9. Browser time on a chosen sample, after every cheaper stage: it needs the
             * templates and the mapped landings to choose, and it must not delay them.
             */
            if (deps.performance === undefined) {
              markSkipped('GEO_AEO', ['PERFORMANCE']);
            } else {
              const performanceOutcome = await runStage(createPerformanceStage(deps.performance), {
                crawl,
                technical,
                search: searchData,
                seedUrl: discovery.normalizedUrl,
                previous: null,
                nextId: () => ulid(),
                now: nowIso,
              });
              if (performanceOutcome.status === 'completed') {
                const outcome = performanceOutcome.data;
                performanceData = outcome.data;
                performanceFindings.push(...outcome.findings);
                performanceEvidence.push(...outcome.evidence);
                const verdict = performanceSectionOf(outcome.data);
                performanceStatus = verdict.status;
                performanceReason = verdict.reason;
                if (verdict.reason !== undefined) {
                  incompleteSections.push({
                    section: 'performance',
                    status: verdict.status,
                    reason_code: verdict.reason,
                    stage: 'PERFORMANCE',
                  });
                }
                if (outcome.providerRequests > 0 && outcome.data.field.provider !== null) {
                  performanceUsage = {
                    provider: outcome.data.field.provider,
                    operation: 'field.query',
                    request_count: outcome.providerRequests,
                    cost_usd: 0,
                    occurred_at: nowIso(),
                    cache_hits: 0,
                    failures: outcome.providerFailures,
                    cost_rub: 0,
                    cost_basis: 'estimated',
                    pricing_snapshot_version: 'free_api',
                    latency_ms_total: outcome.providerLatencyMs,
                    status: outcome.providerFailures === 0 ? 'ok' : 'partial',
                  };
                }
                storeOutput('PERFORMANCE', outcome.data.summary);
              } else {
                performanceStatus =
                  performanceOutcome.status === 'skipped' ? 'not_analyzed' : 'failed';
                performanceReason =
                  performanceOutcome.status === 'skipped'
                    ? ((performanceOutcome.reasonCode ??
                        'renderer_unavailable') as IncompleteSection['reason_code'])
                    : 'internal_error';
                incompleteSections.push({
                  section: 'performance',
                  status: performanceStatus,
                  reason_code: performanceReason,
                  stage: 'PERFORMANCE',
                });
              }
            }

            /**
             * R4. The intent layer closes here, once the SERP snapshots and the crawl are both
             * in. Findings are emitted after it rather than before, so the plan of work is
             * built from the final confidence.
             */
            if (searchData !== null) {
              const finalized = finalizeSearchIntent({
                search: searchData,
                pages: crawl.pages,
                templates: technical?.templates ?? [],
                nextId: () => ulid(),
                generatedAt: nowIso(),
                rulesetVersion: SEARCH_INTENT_RULESET_VERSION,
                seedUrl: discovery.normalizedUrl,
              });
              searchData = finalized.search;
              searchCoverageScore = finalized.search.coverage_score;
              searchIntentFindings.push(...finalized.findings);
              searchEvidence.push(...finalized.evidence);
            }
          } else {
            incompleteSections.push({
              section: 'technical',
              status: 'failed',
              reason_code: 'internal_error',
              stage: 'TECHNICAL',
            });
          }
        } else {
          markSkipped('CRAWL_RAW');
          incompleteSections.push({
            section: 'technical',
            status: 'not_analyzed',
            reason_code: 'target_blocked',
            stage: 'CRAWL_RAW',
          });
        }
      } else {
        markSkipped('DISCOVERY');
        incompleteSections.push({
          section: 'technical',
          status: 'not_analyzed',
          reason_code: 'target_blocked',
          stage: 'DISCOVERY',
        });
      }
    } finally {
      // No orphan Chromium: the browser dies with the audit, successful or not (CP1 § 22).
      await renderer?.close().catch(() => undefined);
    }

    const pages: PageRecord[] = crawl?.pages ?? [];
    const seedPage =
      pages.find((page) => page.normalized_url === discovery?.normalizedUrl) ?? pages[0] ?? null;
    const seedState = crawl?.seedPageState ?? 'unreachable';

    // Nothing to audit means the audit failed, whatever else the crawl collected: the user
    // must not get a report about a site the scanner never actually read (CP1 § 24).
    if (crawl !== null && seedState !== 'ok') {
      errors.push({
        code: seedState === 'not_html' ? 'TARGET_NOT_HTML' : 'TARGET_HTTP_ERROR',
        message:
          seedState === 'not_html'
            ? 'The entry URL did not return an HTML document'
            : 'The entry URL could not be fetched, so there is nothing to audit',
      });
    }

    /**
     * A crawl that read every URL it discovered and lost three of them to timeouts has covered
     * the site; one the clock, the runaway guard or a page budget cut short has not. The
     * failures are reported either way, with their count and their reasons — what changes is
     * whether the audit calls its own scope incomplete (review § 1.1, § 16).
     */
    const failedPageCount = pages.filter(
      (page) => page.error_code !== null && page.error_code !== 'ROBOTS_DISALLOWED',
    ).length;
    const attemptedPages = Math.max(1, pages.length);
    const crawlCutShort =
      crawl !== null &&
      (crawl.limitedBy === 'wall_clock' ||
        crawl.limitedBy === 'cancelled' ||
        crawl.limitedBy === 'safety_cap' ||
        crawl.limitedBy === 'profile_max_pages');
    const crawlFailuresMaterial =
      failedPageCount >= crawlCoveragePolicy.minFailuresForPartial &&
      failedPageCount / attemptedPages > crawlCoveragePolicy.maxFailureShare;
    const partialCrawl = crawl !== null && (crawlCutShort || crawlFailuresMaterial);
    if (failedPageCount > 0 || crawlCutShort) {
      technicalGap ??= {
        stage: 'CRAWL_RAW',
        reason: crawlCutShort ? 'budget_exhausted' : 'internal_error',
      };
    }

    status = errors.length > 0 ? 'FAILED' : degraded || partialCrawl ? 'PARTIAL' : 'COMPLETED';

    const technicalData: TechnicalData | null = technical?.data ?? null;
    const findings: Finding[] = [
      ...(technical?.findings ?? []),
      ...contentFindings,
      ...geoFindings,
      ...performanceFindings,
      ...searchIntentFindings,
      ...signalFindings,
    ];

    /**
     * Technical Health is assembled once every finding it is defined over exists. Scored inside
     * TECHNICAL it could not see the lab Core Web Vitals, and "CLS poor" stood beside a score it
     * never touched.
     */
    const finalScore =
      technical === null
        ? null
        : scoreTechnicalHealth({
            findings: [...technical.findings, ...performanceFindings],
            coverage: technical.siteIntelligence.coverage,
            indexablePages: technical.data.indexability.indexable,
            // A URL closed in robots.txt on purpose (/login, ?ref=) is not an indexing failure.
            observedPages: pages.length - (technical.data.robots.intentional_blocks?.length ?? 0),
            performanceState:
              performanceData === null
                ? 'not_measured'
                : performanceData.lab.status === 'measured'
                  ? 'measured'
                  : performanceData.lab.status === 'partial'
                    ? 'partial'
                    : 'not_measured',
            performanceCoverage: labCoverageOf(performanceData),
          });

    const llmModel = deps.createLlmProvider?.()?.model ?? null;
    if (performanceUsage !== null) providerUsage = [...providerUsage, performanceUsage];
    const evidence: Evidence[] = [
      ...(discovery?.evidence ?? []),
      ...(crawl?.evidence ?? []),
      ...(render?.evidence ?? []),
      ...(classify?.evidence ?? []),
      ...(probe?.evidence ?? []),
      ...searchEvidence,
      ...performanceEvidence,
    ];

    if (technicalData !== null && technicalGap !== null) {
      incompleteSections.push({
        section: 'technical',
        status: 'partial',
        reason_code: technicalGap.reason,
        stage: technicalGap.stage,
      });
    }

    const resultInput: Omit<BuildAuditResultInput, 'strategicAnalysis'> = {
      auditId,
      status,
      profile,
      appVersion: deps.appVersion,
      createdAt,
      startedAt: createdAt,
      finishedAt: nowIso(),
      inputUrl: options.inputUrl,
      previousAuditId: null,
      normalizedUrl: discovery?.normalizedUrl ?? parsed.toString(),
      host: discovery?.host ?? parsed.hostname,
      pages,
      seedPage,
      technical: {
        status: technicalData === null ? 'not_analyzed' : technicalGap !== null ? 'partial' : 'ok',
        ...(technicalData === null
          ? { reasonCode: 'internal_error' }
          : technicalGap === null
            ? {}
            : { reasonCode: technicalGap.reason }),
        data: technicalData,
        completedAt: technicalData === null ? null : nowIso(),
      },
      siteIntelligence: {
        status: technical === null ? 'not_analyzed' : classify === null ? 'partial' : 'ok',
        ...(classify === null ? { reasonCode: 'internal_error' } : {}),
        data: technical?.siteIntelligence ?? null,
        completedAt: technical === null ? null : nowIso(),
      },
      searchIntelligence: {
        status: searchStatus,
        ...(searchReason === undefined ? {} : { reasonCode: searchReason }),
        data: searchData,
        completedAt: searchData === null ? null : nowIso(),
      },
      competitorIntelligence: {
        status: competitorStatus,
        ...(competitorReason === undefined ? {} : { reasonCode: competitorReason }),
        data: competitorData,
        completedAt: competitorData === null ? null : nowIso(),
      },
      content: {
        status: contentStatus,
        ...(contentReason === undefined ? {} : { reasonCode: contentReason }),
        data: contentData,
        completedAt: contentData === null ? null : nowIso(),
      },
      geoAeo: {
        status: geoStatus,
        ...(geoReason === undefined ? {} : { reasonCode: geoReason }),
        data: geoData,
        completedAt: geoData === null ? null : nowIso(),
      },
      performance: {
        status: performanceStatus,
        ...(performanceReason === undefined ? {} : { reasonCode: performanceReason }),
        data: performanceData,
        completedAt: performanceData === null ? null : nowIso(),
      },
      templates: technical?.templates ?? [],
      screenshots: classify?.screenshots ?? [],
      score: finalScore,
      performanceScore: scorePerformanceHealth({
        findings: performanceFindings,
        coverage: labCoverageOf(performanceData),
      }),
      commercialFactors: {
        status: commercialStatus,
        ...(commercialData === null
          ? { reasonCode: commercialStatus === 'failed' ? 'internal_error' : 'no_readable_content' }
          : {}),
        data: commercialData,
        completedAt: commercialData === null ? null : nowIso(),
      },
      llm:
        llmModel === null
          ? null
          : {
              provider: llmModel.provider,
              model: llmModel.modelId,
              reasoningEffort: llmModel.reasoningEffort,
              promptVersion: llmUsage[0]?.prompt_version ?? null,
            },
      searchCoverageScore,
      opportunities: searchOpportunities,
      providerUsage,
      llmUsage,
      findings,
      evidence,
      warnings: [
        ...warnings,
        ...errors.map((error) => ({
          code: error.code,
          stage: null,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        })),
      ],
      incompleteSections,
      crawlStartedAt,
      crawlFinishedAt,
      crawlLimitedBy: (crawl?.limitedBy ?? 'not_limited') as CrawlLimit,
      crawlPlan:
        crawl === undefined || crawl === null
          ? null
          : {
              version: crawl.plan.version,
              patterns_found: crawl.plan.patternsFound,
              patterns_sampled: crawl.plan.patternsSampled,
              selected_by_reason: crawl.plan.byReason,
            },
      crawlKeyPages: crawl?.keyPages ?? null,
      crawlUrlsDiscovered: crawl?.urlsDiscovered ?? null,
      crawlExcluded: crawl?.excluded ?? [],
      crawlSafetyCapTriggered: crawl?.safetyCapTriggered ?? false,
      pagesRendered: render?.report.rendered ?? 0,
    };

    /**
     * CP5. The analyst reads the finished `AuditResult` and nothing else — it measures
     * nothing, so it can only run once every measurement is in, and a draft of the very
     * object the report will show is the honest input. A FAILED audit is never sent: there
     * is nothing to reason about, and spending on it would be spending on nothing (CP5 § 1).
     */
    const draft = parseAuditResult(
      buildAuditResult({
        ...resultInput,
        strategicAnalysis: { status: 'not_analyzed', data: null, completedAt: null },
      }),
    );

    let analysis: StrategicAnalysisData | null = null;
    if (status !== 'FAILED') {
      const analystOutcome = await runStage(createStrategicAnalysisStage(deps), draft);
      if (analystOutcome.status === 'completed') {
        analysis = analystOutcome.data.data;
        llmUsage.push(...analystOutcome.data.llmUsage);
        storeOutput('AI_ANALYST', {
          analysis_status: analysis.analysis_status,
          input_hash: analysis.input_hash,
          input_bytes: analysis.input_bytes,
          root_causes: analysis.root_causes.length,
          priorities: analysis.priorities.length,
          dropped: analysis.validation.dropped,
        });
      }
    } else {
      markSkipped('COMPETITIVE_GAPS', ['AI_ANALYST']);
    }

    /**
     * R13. The plan is derived, not asked for: it groups the findings the audit already holds
     * by the edit that fixes them, folds the analyst's priorities into those groups and puts
     * them in a reproducible order. It runs after the analyst because a priority can only be
     * folded into a group once it exists, and before the result is written because the plan
     * is part of the result rather than a rendering of it.
     */
    const actionPlan = buildActionPlan({
      findings,
      templates: technical?.templates ?? [],
      priorities: analysis?.priorities ?? [],
    });

    const assembled = parseAuditResult(
      buildAuditResult({
        ...resultInput,
        llmUsage,
        llm:
          resultInput.llm === null || resultInput.llm === undefined
            ? null
            : {
                ...resultInput.llm,
                promptVersion: analysis?.prompt_version ?? resultInput.llm.promptVersion ?? null,
              },
        actionPlan: actionPlan.plan,
        strategicAnalysis: {
          // An analysis that ran and found no model is `ok` as a section with an honest
          // `analysis_status`; only an audit that never asked is `not_analyzed` (CP5 § 16).
          status: analysis === null ? 'not_analyzed' : 'ok',
          ...(analysis === null ? { reasonCode: 'internal_error' } : {}),
          data: analysis === null ? null : { ...analysis, priorities: actionPlan.priorities },
          completedAt: analysis === null ? null : nowIso(),
        },
      }),
    );

    const withheld = withholdUnsafeRecommendations(assembled);
    // What the client will actually read is the withheld result, so that is what is inspected.
    let clientChecks: { code: string; violations: string[] }[] = [];
    try {
      clientChecks = deps.reportRenderer.inspectClientReport?.({ result: withheld }) ?? [];
    } catch (cause) {
      logger.warn('client report inspection failed', { code: AppError.from(cause).code });
      clientChecks = [{ code: 'client_report_inspected', violations: ['inspection_failed'] }];
    }

    /**
     * Gated on the result the client receives, not on the one the withholding filter was given.
     * A guard that removes an unsupported sentence and a gate that then reports the removed
     * sentence as a defect are the same fact counted twice: the document is consistent, and
     * marking it inconsistent puts a raw gate code on the cover of a report with nothing wrong
     * with it. What the guard took out is recorded — in `validation.dropped`, in
     * `contradicted_claim_codes` and in the warning below — so nothing is silently dropped.
     */
    const quality = runReportQualityGates(withheld, {
      diff: null,
      clientChecks,
    });
    if (quality.status === 'inconsistent' && status === 'COMPLETED') status = 'PARTIAL';
    const failedChecks = quality.checks.filter((check) => !check.passed);
    const withheldClaims = [
      ...new Set(
        (withheld.strategic_analysis.data?.priorities ?? []).flatMap(
          (priority) => priority.contradicted_claim_codes,
        ),
      ),
    ].sort();
    // What the guard removed is on the record, next to everything else the run had to drop.
    if (withheldClaims.length > 0) {
      assembled.warnings.push({
        code: 'LLM_CLAIM_CONTRADICTED_MEASUREMENT',
        stage: 'AI_ANALYST',
        message: 'Analyst sentences contradicting a measurement were removed before printing',
        details: { claims: withheldClaims },
      });
    }
    const result = parseAuditResult({
      ...withheld,
      report_quality: quality,
      metadata: { ...assembled.metadata, status },
      warnings:
        quality.status === 'inconsistent'
          ? [
              ...assembled.warnings,
              {
                code: 'REPORT_QUALITY_INCONSISTENT',
                stage: 'REPORT',
                message: 'Report consistency gates failed',
                details: { checks: failedChecks.map((check) => check.code) },
              },
            ]
          : assembled.warnings,
    });

    const resultPath = deps.artifacts.writeAuditResult(result);
    deps.audits.saveResult(result, resultPath);

    let pdfPath: string | null = null;
    // A PARTIAL audit still gets its report: hiding the incomplete result would hide the
    // work that did succeed (AUDIT_PIPELINE.md § 1).
    if (status !== 'FAILED') {
      const reportRecord = records.get('REPORT')!;
      persist({ ...reportRecord, status: 'running', started_at: nowIso() });
      emit('REPORT', 'stage.report.rendering_pdf');
      try {
        pdfPath = await deps.reportRenderer.renderPdf({
          result,
          destinationPath: deps.artifacts.pdfPath(auditId),
        });
        deps.audits.setPdfPath(auditId, pdfPath);
        persist({ ...records.get('REPORT')!, status: 'completed', completed_at: nowIso() });
      } catch (error) {
        const appError = AppError.from(error);
        logger.error('pdf render failed', { code: appError.code });
        persist({
          ...records.get('REPORT')!,
          status: 'failed',
          completed_at: nowIso(),
          errors: [appError.toJSON()],
        });
        // REPORT is a required stage: an audit that cannot produce its report is FAILED
        // rather than silently reported as COMPLETED (AUDIT_PIPELINE.md § 6).
        status = 'FAILED';
      }
    } else {
      markSkipped('TECHNICAL');
    }

    let finalResult = result;
    if (status !== result.metadata.status) {
      finalResult = parseAuditResult({
        ...result,
        metadata: { ...result.metadata, status, finished_at: nowIso() },
      });
      deps.audits.saveResult(finalResult, deps.artifacts.writeAuditResult(finalResult));
    }

    deps.audits.setStatus(auditId, status);
    // A finished audit reports 100%, whatever the weighted sum says. A failed optional stage
    // leaves the weighted total short, and a progress bar stuck at 85% on a finished audit
    // reads as "still working".
    finished = true;
    emit(
      null,
      status === 'COMPLETED'
        ? 'audit.completed'
        : status === 'PARTIAL'
          ? 'audit.partial'
          : 'audit.failed',
    );

    return { auditId, result: finalResult, pdfPath };
  }

  return { runAudit };
}

export type AuditCore = ReturnType<typeof createAuditCore>;

const SERP_REASON_CODES: Record<
  NonNullable<SerpRun['reason']>,
  IncompleteSection['reason_code']
> = {
  stage_deadline_exhausted: 'budget_exhausted',
  query_budget_exhausted: 'budget_exhausted',
  not_started_due_to_global_cancel: 'budget_exhausted',
  provider_error: 'provider_error',
  quota_rate_limited: 'provider_error',
  provider_returned_no_results: 'no_serp_results',
  no_eligible_clusters: 'no_serp_results',
  provider_not_configured: 'provider_not_configured',
  not_recorded: 'provider_error',
};

/**
 * Which half of the search block came up short, named by its own cause. A SERP stage that
 * never got to make a call is a budget or clock matter, and it is reported under that name
 * rather than as a provider failure.
 */
export function searchIncompleteSectionOf(
  run: SerpRun,
  failedSeeds: { seed: string; code: string }[],
): IncompleteSection {
  if (run.status !== 'measured' && run.reason !== null) {
    return {
      section: 'search_demand',
      status: 'partial',
      reason_code: SERP_REASON_CODES[run.reason],
      stage: 'SEARCH_SERP',
    };
  }
  return {
    section: 'search_demand',
    status: 'partial',
    reason_code: failedSeeds.length > 0 ? 'provider_error' : 'budget_exhausted',
    stage: failedSeeds.length > 0 ? 'WORDSTAT_EXPANSION' : 'SEARCH_SERP',
  };
}

/**
 * The section's own verdict from what each source achieved. Field data being unconfigured is
 * an ordinary state, but a section holding only lab numbers is still partial, and says which
 * source it lacks.
 */
export function performanceSectionOf(data: PerformanceData): {
  status: 'ok' | 'partial' | 'not_analyzed';
  reason: IncompleteSection['reason_code'] | undefined;
} {
  const labOk = data.lab.status === 'measured' || data.lab.status === 'partial';
  const fieldOk = data.field.status === 'measured' || data.field.status === 'partial';
  const labReason: IncompleteSection['reason_code'] =
    data.lab.status === 'renderer_unavailable'
      ? 'renderer_unavailable'
      : data.lab.reason_code === 'budget_exhausted'
        ? 'budget_exhausted'
        : 'render_failed';
  const fieldReason: IncompleteSection['reason_code'] =
    data.field.status === 'provider_not_configured' ? 'provider_not_configured' : 'provider_error';

  if (!labOk && !fieldOk) return { status: 'not_analyzed', reason: labReason };
  if (data.lab.status === 'measured' && data.field.status === 'measured') {
    return { status: 'ok', reason: undefined };
  }
  if (data.lab.status !== 'measured') return { status: 'partial', reason: labReason };
  // Lab complete; the field half answered with no record for this site — that is a result.
  if (data.field.status === 'no_data') return { status: 'ok', reason: undefined };
  return { status: 'partial', reason: fieldReason };
}
