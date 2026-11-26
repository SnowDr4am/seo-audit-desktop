import { z } from 'zod';
import { serpIntentPolicy } from '@scanner/config';
import { ULID_PATTERN } from '@scanner/shared/browser';
import { evidence } from './evidence.js';
import { migrateAuditResult } from './migrations/index.js';
import { finding, scoreAxis } from './finding.js';
import { crawlSummary, pageInventory } from './page.js';
import { auditArtifacts, siteIntelligenceData, templateInventory } from './siteIntelligence.js';
import { searchIntelligenceData, searchOpportunity } from './searchIntelligence.js';
import { competitorIntelligenceData } from './competitorIntelligence.js';
import { contentData } from './content.js';
import { geoAeoData } from './geoAeo.js';
import { labCoverage, performanceData } from './performance.js';
import { actionPlan, emptyActionPlan } from './actionPlan.js';
import { siteSignalsData } from './siteSignals.js';
import { reportQuality } from './reportQualitySchema.js';
import { strategicAnalysisData } from './strategicAnalysis.js';
import { technicalData } from './technical.js';
import { SCHEMA_VERSION } from './version.js';
import {
  auditStatus,
  incompleteSection,
  isoTimestamp,
  notImplementedSection,
  section,
  sectionStatus,
  warning,
} from './primitives.js';

export { SCHEMA_VERSION };

export const technicalSection = section(technicalData);
export type TechnicalSection = z.infer<typeof technicalSection>;

/**
 * R6 content. A `Section` for the same reason as the four analytical ones: an audit whose
 * crawl read no page worth analysing, or one whose competitor pages never arrived, has to be
 * distinguishable from a site whose content has nothing wrong with it. The first is
 * `not_analyzed` with a `reason_code`; the second carries data whose pages say
 * `scope: 'page_only'` and state no gap against a Top nobody read.
 */
export const contentSection = section(contentData);
export type ContentSection = z.infer<typeof contentSection>;

const notAnalyzedContent = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'CONTENT' as const,
  completed_at: null,
};

/**
 * R8 GEO/AEO. A `Section` for the reason every analytical section is one: an audit whose
 * content stage never ran has no pages to read signals from, and that has to read as "not
 * checked" rather than as a site with no answers, no FAQ and no markup. A stored audit from
 * before R8 carries the old placeholder, which parses here unchanged as `data: null`.
 */
export const geoAeoSection = section(geoAeoData);
export type GeoAeoSection = z.infer<typeof geoAeoSection>;

/**
 * R9 performance. A `Section` so that "no browser and no field key" reads as not measured,
 * never as a fast site. A stored audit from before R9 carries the placeholder, which parses
 * here unchanged as `data: null`.
 */
export const performanceSection = section(performanceData);
export type PerformanceSection = z.infer<typeof performanceSection>;

const notAnalyzedPerformance = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'PERFORMANCE' as const,
  completed_at: null,
};

/**
 * Public trust, commercial and analytics signals (`site_signals@1`), read off the pages the
 * crawl and the render sample opened. A `Section` so an audit that read no page says "not
 * checked" instead of a site with no prices, no contacts and no analytics.
 */
export const commercialFactorsSection = section(siteSignalsData);
export type CommercialFactorsSection = z.infer<typeof commercialFactorsSection>;

const notAnalyzedCommercialFactors = {
  status: 'not_implemented' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'CONTENT' as const,
  completed_at: null,
};

const notAnalyzedGeoAeo = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'GEO_AEO' as const,
  completed_at: null,
};

/**
 * CP2 site intelligence. It is a `Section` like the analytical sections so an audit that
 * could not classify anything says so explicitly instead of shipping an empty template list
 * that reads like "this site has no templates".
 */
export const siteIntelligenceSection = section(siteIntelligenceData);
export type SiteIntelligenceSection = z.infer<typeof siteIntelligenceSection>;

/**
 * CP3 search intelligence. Like site intelligence it is a `Section`: an audit whose provider
 * was unreachable reports that honestly instead of shipping an empty cluster list that reads
 * like "nobody searches for this" (CP3 § 34).
 */
export const searchIntelligenceSection = section(searchIntelligenceData);
export type SearchIntelligenceSection = z.infer<typeof searchIntelligenceSection>;

/**
 * CP4 competitor intelligence. A `Section` for the same reason as the two above: an audit
 * that could not qualify a single competitor has to say so, because an empty competitor list
 * reads like "this site has no competitors" (CP4 § 12).
 */
export const competitorIntelligenceSection = section(competitorIntelligenceData);
export type CompetitorIntelligenceSection = z.infer<typeof competitorIntelligenceSection>;

/**
 * CP5 strategic analysis. A `Section` like the four above, and for a sharper reason: an audit
 * that never asked a model must be distinguishable from one that asked and got no answer. The
 * first is `not_analyzed` with `data: null`; the second carries data whose `analysis_status`
 * says `unavailable` or `failed` (CP5 § 8, § 16).
 */
export const strategicAnalysisSection = section(strategicAnalysisData);
export type StrategicAnalysisSection = z.infer<typeof strategicAnalysisSection>;

const notAnalyzedStrategicAnalysis = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'AI_ANALYST' as const,
  completed_at: null,
};

const notAnalyzedCompetitorIntelligence = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'COMPETITOR_QUALIFICATION' as const,
  completed_at: null,
};

const notAnalyzedSearchIntelligence = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'WORDSTAT_EXPANSION' as const,
  completed_at: null,
};

const notAnalyzedSiteIntelligence = {
  status: 'not_analyzed' as const,
  reason_code: 'not_implemented_in_checkpoint' as const,
  data: null,
  stage: 'CLASSIFY' as const,
  completed_at: null,
};

export const auditMetadata = z.object({
  /**
   * R12. The completed audit of the same host this run is compared against. `null` is the
   * ordinary state: the first audit of a site, or one the user chose not to compare. The diff
   * itself is never stored — it is recomputed from the two snapshots, so it cannot go stale
   * when either side is re-parsed by a newer schema.
   */
  previous_audit_id: z.string().nullable().default(null),
  /**
   * Which model wrote the model-derived parts of this audit. `null` when no model was
   * configured, and on an audit written before the production model was pinned.
   */
  llm_provider: z.string().nullable().default(null),
  llm_model: z.string().nullable().default(null),
  llm_reasoning_effort: z.string().nullable().default(null),
  llm_prompt_version: z.string().nullable().default(null),
  created_at: isoTimestamp,
  started_at: isoTimestamp,
  finished_at: isoTimestamp.nullable(),
  status: auditStatus,
  profile: z.enum(['quick', 'deep']),
  app_version: z.string(),
  versions: z.object({
    schema: z.literal(SCHEMA_VERSION),
    analyzer_ruleset: z.string(),
    scoring: z.string(),
    prompts: z.record(z.string()),
    knowledge_snapshot: z.string(),
    llm_routing: z.string(),
    pricing_snapshot: z.string(),
    report_format: z.string(),
  }),
});
export type AuditMetadata = z.infer<typeof auditMetadata>;

export const target = z.object({
  input_url: z.string(),
  normalized_url: z.string(),
  final_url: z.string().nullable(),
  host: z.string(),
  http_status: z.number().int().nullable(),
  redirect_chain: z.array(z.object({ url: z.string(), status: z.number().int() })),
});
export type Target = z.infer<typeof target>;

export const axisScore = z.object({
  value: z.number().min(0).max(100),
  status: sectionStatus,
  contributions: z.array(
    z.object({
      signal_code: z.string(),
      raw: z.unknown(),
      normalized: z.number(),
      weight: z.number(),
      delta: z.number(),
      evidence_ids: z.array(z.string()),
    }),
  ),
  /** How far the value reads as the site rather than as the sample. `null` before it was recorded. */
  confidence: z.enum(['high', 'medium', 'low']).nullable().optional(),
  /** What the value was measured over; a lost lab page lowers this, not the penalty. */
  measurement_coverage: z.object({ performance: labCoverage.nullable() }).nullable().optional(),
});

export const scores = z.object({
  version: z.string(),
  axes: z.record(scoreAxis, axisScore),
  headline: z.object({
    page_formal: z.number().nullable(),
    content_visibility: z.number().nullable(),
  }),
  peer_baseline: z
    .array(
      z.object({
        competitor_host: z.string(),
        page_formal: z.number(),
        content_visibility: z.number(),
      }),
    )
    .nullable(),
  disclaimer_code: z.literal('SCORES_ARE_NOT_RANKING_PREDICTION'),
});

/**
 * One accounted provider call. CP3 added the fields the cost report needs; all of them carry
 * defaults so a CP0-CP2 audit still parses. `cost_basis` is what keeps the summary honest —
 * Yandex does not report the charge for an individual call, so ours is an estimate derived
 * from the published price list and says so (CP3 § 31).
 */
export const providerUsage = z.object({
  provider: z.string(),
  operation: z.string(),
  request_count: z.number().int().nonnegative(),
  cost_usd: z.number(),
  occurred_at: isoTimestamp,
  cache_hits: z.number().int().nonnegative().default(0),
  failures: z.number().int().nonnegative().default(0),
  cost_rub: z.number().default(0),
  cost_basis: z.enum(['provider_reported', 'estimated']).default('estimated'),
  pricing_snapshot_version: z.string().default('none'),
  latency_ms_total: z.number().int().nonnegative().default(0),
  status: z.enum(['ok', 'partial', 'failed']).default('ok'),
});

export const llmUsage = z.object({
  stage: z.string(),
  skill: z.string(),
  prompt_version: z.string(),
  provider: z.literal('openrouter'),
  model_class: z.enum(['cheap', 'strong']),
  model_id: z.string(),
  request_count: z.number().int().nonnegative(),
  input_tokens: z.number().int().nullable(),
  output_tokens: z.number().int().nullable(),
  cached_input_tokens: z.number().int().nullable(),
  credits_reported: z.number().nullable(),
  cost_usd: z.number(),
  cost_basis: z.enum(['provider_reported', 'estimated']),
  pricing_snapshot_version: z.string(),
  occurred_at: isoTimestamp,
  /**
   * A call that was sent and never came back usable still happened: it is recorded with
   * `failed`, zero cost and the error code, so the audit's call count is the real one.
   */
  outcome: z.enum(['completed', 'failed']).default('completed'),
  error_code: z.string().nullable().default(null),
  /** `repair` on the analyst's second, targeted call. */
  attempt: z.enum(['initial', 'repair']).default('initial'),
});

export type LlmUsageRecord = z.infer<typeof llmUsage>;
export type ProviderUsageRecord = z.infer<typeof providerUsage>;

export const costSummary = z.object({
  total_usd: z.number(),
  by_provider: z.record(z.number()),
  basis: z.enum(['provider_reported', 'estimated', 'mixed', 'none']),
});

const auditResultShape = z.object({
  schema_version: z.literal(SCHEMA_VERSION),
  audit_id: z.string().regex(ULID_PATTERN),
  metadata: auditMetadata,
  target,
  crawl_summary: crawlSummary,
  page_inventory: pageInventory,
  templates: templateInventory.default({ templates: [] }),
  site_intelligence: siteIntelligenceSection.default(notAnalyzedSiteIntelligence),
  search_intelligence: searchIntelligenceSection.default(notAnalyzedSearchIntelligence),
  competitor_intelligence: competitorIntelligenceSection.default(notAnalyzedCompetitorIntelligence),
  strategic_analysis: strategicAnalysisSection.default(notAnalyzedStrategicAnalysis),
  artifacts: auditArtifacts.default({ screenshots: [] }),

  technical: technicalSection,
  content: contentSection.default(notAnalyzedContent),
  search_demand: notImplementedSection,
  serp: notImplementedSection,
  competitors: notImplementedSection,
  commercial_factors: commercialFactorsSection.default(notAnalyzedCommercialFactors),
  performance: performanceSection.default(notAnalyzedPerformance),
  geo_aeo: geoAeoSection.default(notAnalyzedGeoAeo),

  evidence: z.array(evidence),
  findings: z.array(finding),
  /**
   * CP3 fills this from the search analysis. It is a projection of
   * `search_intelligence.data.opportunities`, kept at the top level so a consumer that only
   * wants "what should we do next" does not have to walk into a section.
   */
  opportunities: z.array(searchOpportunity).default([]),
  /**
   * R13. Deterministic grouping over the findings and the analyst's priorities. Top level
   * rather than inside `strategic_analysis`, because an audit that never asked a model still
   * has findings and still deserves a plan.
   */
  action_plan: actionPlan.default(emptyActionPlan),
  scores,
  executive_summary: z.unknown().nullable(),

  provider_usage: z.array(providerUsage),
  llm_usage: z.array(llmUsage),
  cost: costSummary,

  warnings: z.array(warning),
  incomplete_sections: z.array(incompleteSection),
  /**
   * Pre-report consistency gates. `inconsistent` means a critical invariant failed and the
   * report must not read as a valid result. `null` on an audit written before the gates.
   */
  report_quality: reportQuality.nullable().default(null),
});

/**
 * Invariants from DATA_MODEL.md § 3 live in the schema, not in a comment: an audit that
 * violates them must fail validation before it reaches the database, the UI or the PDF.
 */
export const auditResultSchema = auditResultShape.superRefine((result, ctx) => {
  const evidenceIds = new Set(result.evidence.map((item) => item.id));

  const reportMissing = (ids: string[], path: (string | number)[]): void => {
    for (const id of ids) {
      if (evidenceIds.has(id)) continue;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path,
        message: `evidence id "${id}" is not present in AuditResult.evidence`,
      });
    }
  };

  result.findings.forEach((item, index) => {
    reportMissing(item.evidence_ids, ['findings', index, 'evidence_ids']);

    const factCodes = new Set(item.facts.map((fact) => fact.code));
    item.facts.forEach((fact, factIndex) => {
      reportMissing(fact.evidence_ids, ['findings', index, 'facts', factIndex, 'evidence_ids']);
    });

    item.inferences.forEach((inference, inferenceIndex) => {
      for (const code of inference.based_on_fact_codes) {
        if (factCodes.has(code)) continue;
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['findings', index, 'inferences', inferenceIndex, 'based_on_fact_codes'],
          message: `inference references fact code "${code}" that the finding does not state`,
        });
      }
    });
  });

  const fail = (path: (string | number)[], message: string): void => {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
  };

  checkSearchCounts(result, fail);
  checkCompetitorCounts(result, fail);
  checkAnalystRefs(result, fail);
  checkActionPlan(result, fail);
  checkGeoCounts(result, fail);
  checkPerformance(result, fail);
});

type Fail = (path: (string | number)[], message: string) => void;

/**
 * R9. The two rules that keep field and lab from passing for each other, and the two that
 * keep an unmeasured metric from passing for a zero: a lab row may not claim INP, a row sits
 * in the source it names, a measured row has a value and an unmeasured one has none, and the
 * sample never counts more pages than it chose.
 */
function checkPerformance(result: AuditResultShape, fail: Fail): void {
  const data = result.performance.data;
  if (data === null) return;
  const base = ['performance', 'data'] as const;

  const checkRows = (
    rows: { code: string; source: string; status: string; value: number | null }[],
    source: 'lab' | 'field',
    path: (string | number)[],
  ): void => {
    rows.forEach((row, index) => {
      if (row.source !== source) {
        fail([...path, index, 'source'], `a ${row.source} metric inside a ${source} block`);
      }
      if (source === 'lab' && row.code === 'inp' && row.status === 'measured') {
        fail(
          [...path, index, 'status'],
          'a page load has no interaction: lab INP cannot be measured',
        );
      }
      if ((row.status === 'measured') !== (row.value !== null)) {
        fail(
          [...path, index, 'value'],
          `${row.code}: status ${row.status} with value ${row.value}`,
        );
      }
    });
  };

  data.lab.runs.forEach((run, index) => {
    checkRows(run.metrics, 'lab', [...base, 'lab', 'runs', index, 'metrics']);
  });
  data.field.records.forEach((record, index) => {
    checkRows(record.metrics, 'field', [...base, 'field', 'records', index, 'metrics']);
  });

  const sampling = data.sampling;
  if (
    sampling.measured + (sampling.invalid ?? 0) + sampling.failed + sampling.not_started >
    sampling.selected
  ) {
    fail([...base, 'sampling', 'measured'], 'more pages accounted for than were selected');
  }
  if (sampling.selected > Math.min(sampling.budget, sampling.candidates)) {
    fail(
      [...base, 'sampling', 'selected'],
      'more pages selected than the budget or the candidates',
    );
  }
  if (data.lab.runs.filter((run) => run.status === 'measured').length !== sampling.measured) {
    fail([...base, 'sampling', 'measured'], 'measured count differs from the measured runs');
  }
}

/**
 * R8. A GEO benchmark may only count competitor pages whose signals were measured: a page read
 * by a build that never looked for an FAQ is not a page without one. And no share it prints may
 * claim more domains than it compared.
 */
function checkGeoCounts(result: AuditResultShape, fail: Fail): void {
  const data = result.geo_aeo.data;
  if (data === null) return;
  const base = ['geo_aeo', 'data'] as const;

  const measured = (result.competitor_intelligence.data?.competitor_profiles ?? []).filter(
    (profile) => !profile.is_target && profile.geo !== null,
  ).length;

  data.pages.forEach((page, index) => {
    const benchmark = page.benchmark;
    if (benchmark === null) return;
    if (benchmark.pages_measured > measured) {
      fail(
        [...base, 'pages', index, 'benchmark', 'pages_measured'],
        `the benchmark counts ${benchmark.pages_measured} competitor pages, but only ${measured} ` +
          'had their GEO signals measured',
      );
    }
    benchmark.signals.forEach((signal, signalIndex) => {
      if (signal.present_on > signal.of || signal.of > benchmark.domains) {
        fail(
          [...base, 'pages', index, 'benchmark', 'signals', signalIndex],
          `${signal.code}: ${signal.present_on} of ${signal.of} over ${benchmark.domains} domains`,
        );
      }
    });
  });

  const summary = data.summary;
  if (summary.questions_direct > summary.questions_total) {
    fail([...base, 'summary', 'questions_direct'], 'more direct answers than questions');
  }
  if (summary.cluster_questions_answered > summary.cluster_questions_total) {
    fail([...base, 'summary', 'cluster_questions_answered'], 'more answered than asked');
  }
  if (summary.pages_benchmarked > summary.pages_analyzed) {
    fail([...base, 'summary', 'pages_benchmarked'], 'more pages benchmarked than analysed');
  }
}

/**
 * The counts a report quotes and the arrays it quotes them from are written by different
 * stages, and a reader has no way to tell which one is wrong. These are the relations that
 * must hold for the numbers on the page to describe the same audit — a confirmation ladder
 * that only narrows, a coverage denominator that adds up, and a cluster count no subset may
 * exceed. Anything that violates one is a bug in the pipeline, not a property of a site, and
 * it must not reach the database, the UI or the PDF (DATA_MODEL.md § 3).
 */
function checkSearchCounts(result: AuditResultShape, fail: Fail): void {
  const data = result.search_intelligence.data;
  if (data === null) return;

  const base = ['search_intelligence', 'data'] as const;
  const summary = data.summary;
  const discovered = data.clusters.length;

  const ladder: [keyof typeof summary, number][] = [
    ['clusters_confirmed', summary.clusters_confirmed],
    ['clusters_ambiguous', summary.clusters_ambiguous],
    ['clusters_rejected', summary.clusters_rejected],
    ['clusters_high_demand', summary.clusters_high_demand],
  ];
  for (const [field, value] of ladder) {
    if (value > discovered) {
      fail(
        [...base, 'summary', field],
        `${String(field)} (${value}) exceeds the ${discovered} clusters that were discovered`,
      );
    }
  }

  if (summary.clusters_recommendation_eligible > summary.clusters_confirmed) {
    fail(
      [...base, 'summary', 'clusters_recommendation_eligible'],
      `${summary.clusters_recommendation_eligible} clusters are recommendation-eligible but only ` +
        `${summary.clusters_confirmed} were confirmed`,
    );
  }

  const verdicts =
    summary.clusters_confirmed + summary.clusters_ambiguous + summary.clusters_rejected;
  if (verdicts > discovered) {
    fail(
      [...base, 'summary', 'clusters_confirmed'],
      `confirmed + ambiguous + rejected (${verdicts}) exceeds the ${discovered} clusters discovered`,
    );
  }

  const coverage = data.coverage_score;
  if (coverage !== null) {
    if (coverage.clusters_scored + coverage.clusters_excluded > coverage.clusters_total) {
      fail(
        [...base, 'coverage_score', 'clusters_excluded'],
        `scored + excluded (${coverage.clusters_scored + coverage.clusters_excluded}) exceeds ` +
          `clusters_total (${coverage.clusters_total})`,
      );
    }
    if (coverage.clusters_total > discovered) {
      fail(
        [...base, 'coverage_score', 'clusters_total'],
        `the coverage denominator (${coverage.clusters_total}) counts more clusters than the ` +
          `${discovered} the audit discovered`,
      );
    }
  }

  // `observed_cannibalization` is the one word in the section that asserts two of the site's
  // URLs were seen competing for one cluster. What earns it is URLs read off the result page
  // itself — never a landing that merely *looks* like a second candidate (search_coverage@2).
  data.cannibalization.forEach((risk, index) => {
    if (risk.kind !== 'observed_cannibalization') return;
    if (risk.ranking_urls.length >= 2) return;
    fail(
      [...base, 'cannibalization', index, 'ranking_urls'],
      'observed_cannibalization requires at least two ranking URLs as evidence',
    );
  });

  checkIntentRelations(data, base, fail);

  // An opportunity is an instruction to spend money on a cluster, so it must stand on one the
  // audit actually holds — and, where the audit ran the confirmation ladder, on one the ladder
  // was willing to call the site's own. An audit written before `cluster_relevance` existed
  // never answered that question, and holding its opportunities to an answer it never gave
  // would fail a file that was correct when it was written.
  const clusterIds = new Set(data.clusters.map((cluster) => cluster.cluster_id));
  const confirmationRan = data.versions.cluster_relevance !== '';
  const eligible = new Set(
    data.clusters
      .filter((cluster) => cluster.relevance.recommendation_eligible)
      .map((cluster) => cluster.cluster_id),
  );
  data.opportunities.forEach((opportunity, index) => {
    const path = [...base, 'opportunities', index, 'cluster_id'];
    if (!clusterIds.has(opportunity.cluster_id)) {
      fail(
        path,
        `opportunity stands on cluster "${opportunity.cluster_id}", which is not in this audit`,
      );
      return;
    }
    if (!confirmationRan || eligible.has(opportunity.cluster_id)) return;
    fail(
      path,
      `opportunity stands on cluster "${opportunity.cluster_id}", which is not ` +
        'recommendation-eligible',
    );
  });
}

/**
 * R4. `shared_intent` is the audit's strongest statement about demand: it says a second
 * landing page is unlikely to earn its place. The rules that keep it from being said cheaply.
 *
 * A pair is stored once, in canonical order, so A-B and B-A cannot both exist and disagree.
 * Both clusters have to be clusters this audit holds — a relation that points at a cluster
 * merged away during refinement is a row a reader cannot look up. `shared_intent` needs both
 * result pages actually measured and the shared *URLs* under it, never domains alone: the same
 * marketplaces rank for every query in a market, and a domain overlap that produced no shared
 * URL is evidence about the market, not about the intent. And every page the recommendation
 * names has to be a page the crawl actually opened, or the plan points at nothing.
 */
function checkIntentRelations(
  data: NonNullable<AuditResultShape['search_intelligence']['data']>,
  base: readonly ['search_intelligence', 'data'],
  fail: Fail,
): void {
  const clusterIds = new Set(data.clusters.map((cluster) => cluster.cluster_id));
  const landingUrls = new Set<string>();
  for (const mapping of data.landing_mappings) {
    if (mapping.primary_url !== null) landingUrls.add(mapping.primary_url);
    for (const url of mapping.secondary_urls) landingUrls.add(url);
  }

  const seen = new Set<string>();
  data.intent_relations.forEach((relation, index) => {
    const path = [...base, 'intent_relations', index] as (string | number)[];

    if (relation.cluster_a_id === relation.cluster_b_id) {
      fail([...path, 'cluster_b_id'], 'a cluster cannot share an intent with itself');
      return;
    }
    if (relation.cluster_a_id > relation.cluster_b_id) {
      fail(
        [...path, 'cluster_a_id'],
        `pair (${relation.cluster_a_id}, ${relation.cluster_b_id}) is not in canonical order`,
      );
    }
    const key = [relation.cluster_a_id, relation.cluster_b_id].sort().join('|');
    if (seen.has(key)) fail([...path, 'cluster_a_id'], 'the same cluster pair is stated twice');
    seen.add(key);

    for (const [field, id] of [
      ['cluster_a_id', relation.cluster_a_id],
      ['cluster_b_id', relation.cluster_b_id],
    ] as const) {
      if (!clusterIds.has(id)) {
        fail([...path, field], `cluster "${id}" is not in this audit`);
      }
    }

    const evidence = relation.evidence;
    if (relation.status === 'shared_intent') {
      if (!evidence.serp_checked_a || !evidence.serp_checked_b) {
        fail(
          [...path, 'status'],
          'shared_intent stated over a pair where one result page was never checked',
        );
      }
      if (evidence.shared_urls.length < serpIntentPolicy.minSharedUrls) {
        fail(
          [...path, 'evidence', 'shared_urls'],
          `shared_intent requires at least ${serpIntentPolicy.minSharedUrls} shared ranking ` +
            `URLs; this pair has ${evidence.shared_urls.length}`,
        );
      }
      if (evidence.compared_results < serpIntentPolicy.minComparedResults) {
        fail(
          [...path, 'evidence', 'compared_results'],
          `shared_intent compared ${evidence.compared_results} results, below the ` +
            `${serpIntentPolicy.minComparedResults} the policy requires`,
        );
      }
    }

    if (relation.status === 'insufficient_serp_evidence' && evidence.blockers.length === 0) {
      fail(
        [...path, 'evidence', 'blockers'],
        'insufficient_serp_evidence with no reason recorded reads as an unexplained refusal',
      );
    }

    if (
      relation.status === 'separate_intent' &&
      (!evidence.serp_checked_a || !evidence.serp_checked_b)
    ) {
      fail(
        [...path, 'status'],
        'separate_intent stated over a pair where one result page was never checked — an ' +
          'unmeasured side is insufficient_serp_evidence, not a difference',
      );
    }

    if (evidence.compared_results > Math.min(evidence.results_a, evidence.results_b)) {
      fail(
        [...path, 'evidence', 'compared_results'],
        'the comparison window is wider than the shallower of the two result pages',
      );
    }

    const recommendation = relation.recommendation;
    if (
      relation.status === 'insufficient_serp_evidence' &&
      recommendation.action !== 'insufficient_evidence'
    ) {
      fail(
        [...path, 'recommendation', 'action'],
        `"${recommendation.action}" recommended on a pair with insufficient SERP evidence`,
      );
    }
    // Only checked when the audit holds landing mappings at all: a run whose mapping stage
    // produced none has no set to resolve against, and failing it would reject a file that
    // never claimed the page existed.
    if (landingUrls.size > 0) {
      for (const url of recommendation.landing_urls) {
        if (landingUrls.has(url)) continue;
        fail(
          [...path, 'recommendation', 'landing_urls'],
          `the recommendation names "${url}", which is not a landing this audit mapped`,
        );
      }
    }
  });

  const summary = data.summary;
  const tally =
    summary.shared_intent_pairs + summary.separate_intent_pairs + summary.insufficient_intent_pairs;
  if (tally !== data.intent_relations.length) {
    fail(
      [...base, 'summary', 'shared_intent_pairs'],
      `the three pair counts add up to ${tally}, but the audit holds ` +
        `${data.intent_relations.length} relations`,
    );
  }
}

/**
 * The competitor section states three different populations — seen, qualified, actually read —
 * and the report's denominators depend on knowing which is which. They only ever narrow, and
 * a prevalence numerator can never exceed the sample it was counted over.
 */
function checkCompetitorCounts(result: AuditResultShape, fail: Fail): void {
  const data = result.competitor_intelligence.data;
  if (data === null) return;

  const base = ['competitor_intelligence', 'data'] as const;
  const summary = data.summary;

  if (summary.qualified > summary.candidates) {
    fail(
      [...base, 'summary', 'qualified'],
      `${summary.qualified} qualified competitors out of ${summary.candidates} candidates`,
    );
  }
  if (summary.comparable > summary.qualified) {
    fail(
      [...base, 'summary', 'comparable'],
      `${summary.comparable} comparable competitors out of ${summary.qualified} qualified`,
    );
  }
  if (summary.inaccessible > summary.qualified) {
    fail(
      [...base, 'summary', 'inaccessible'],
      `${summary.inaccessible} inaccessible competitors out of ${summary.qualified} qualified`,
    );
  }

  data.gaps.forEach((gap, index) => {
    if (gap.competitor_present > gap.competitor_count) {
      fail(
        [...base, 'gaps', index, 'competitor_present'],
        `${gap.competitor_present} competitors show the factor out of ${gap.competitor_count} ` +
          'that were compared',
      );
    }
    // A domain nobody could read is not a domain that lacks the factor. Counting it in the
    // denominator would turn our own blind spot into the site's disadvantage (CP4 § 5).
    if (gap.competitor_count > summary.comparable) {
      fail(
        [...base, 'gaps', index, 'competitor_count'],
        `the gap was measured over ${gap.competitor_count} competitors, but only ` +
          `${summary.comparable} were readable`,
      );
    }
    // R5. A gap stated inside a page type may not out-count the pages of that type the
    // audit read: "8 of 10 cards" has to mean ten cards were opened.
    if (gap.page_type !== null) {
      const readOfType = summary.pages_by_type[gap.page_type] ?? 0;
      if (gap.competitor_count > readOfType) {
        fail(
          [...base, 'gaps', index, 'competitor_count'],
          `the gap was measured over ${gap.competitor_count} ${gap.page_type} pages, but only ` +
            `${readOfType} pages of that type were read`,
        );
      }
    }
  });

  data.content_benchmarks.forEach((benchmark, index) => {
    const readOfType = summary.pages_by_type[benchmark.page_type] ?? 0;
    if (benchmark.pages_measured > readOfType) {
      fail(
        [...base, 'content_benchmarks', index, 'pages_measured'],
        `the distribution was measured over ${benchmark.pages_measured} ${benchmark.page_type} ` +
          `pages, but only ${readOfType} pages of that type were read`,
      );
    }
  });
}

/**
 * Every number, URL and domain in the narrative is a pointer into evidence the audit already
 * holds. A reference that resolves to nothing is the failure mode the whole analyst design
 * exists to prevent, and it must not survive into a stored report (CP5 § 2, § 10).
 */
/**
 * R13. The plan is a view over things the audit already holds, so every pointer in it must
 * resolve: a group that names a finding nobody recorded, or a priority pointing at a group
 * that is not there, is a plan describing work the audit never justified.
 */
function checkActionPlan(result: AuditResultShape, fail: Fail): void {
  const findingIds = new Set(result.findings.map((finding) => finding.id));
  const groupIds = new Set(result.action_plan.groups.map((group) => group.id));

  result.action_plan.groups.forEach((group, index) => {
    for (const id of group.finding_ids) {
      if (findingIds.has(id)) continue;
      fail(['action_plan', 'groups', index, 'finding_ids'], `unknown finding ${id}`);
    }
    for (const id of group.depends_on) {
      if (groupIds.has(id)) continue;
      fail(['action_plan', 'groups', index, 'depends_on'], `unknown action group ${id}`);
    }
  });

  // One finding, one group. A task that appears twice is a plan that double-counts the work.
  const seen = new Map<string, string>();
  result.action_plan.groups.forEach((group, index) => {
    for (const id of group.finding_ids) {
      const owner = seen.get(id);
      if (owner !== undefined) {
        fail(
          ['action_plan', 'groups', index, 'finding_ids'],
          `finding ${id} is already in group ${owner}`,
        );
        continue;
      }
      seen.set(id, group.id);
    }
  });

  const priorities = result.strategic_analysis.data?.priorities ?? [];
  priorities.forEach((priority, index) => {
    if (priority.group_id === null || groupIds.has(priority.group_id)) return;
    fail(
      ['strategic_analysis', 'data', 'priorities', index, 'group_id'],
      `unknown action group ${priority.group_id}`,
    );
  });
}

function checkAnalystRefs(result: AuditResultShape, fail: Fail): void {
  const data = result.strategic_analysis.data;
  if (data === null) return;

  const known = new Set<string>([
    ...result.evidence.map((item) => item.id),
    ...result.findings.map((item) => item.id),
    ...result.opportunities.map((item) => item.id),
    ...result.page_inventory.pages.map((page) => page.normalized_url),
    ...(result.search_intelligence.data?.clusters ?? []).map((cluster) => cluster.cluster_id),
    ...(result.competitor_intelligence.data?.gaps ?? []).map((gap) => gap.id),
    ...(result.competitor_intelligence.data?.candidates ?? []).map((candidate) => candidate.domain),
  ]);

  const check = (refs: { ref: string }[], path: (string | number)[]): void => {
    refs.forEach((reference, index) => {
      if (known.has(reference.ref)) return;
      fail(
        [...path, index, 'ref'],
        `evidence reference "${reference.ref}" resolves to nothing in this audit`,
      );
    });
  };

  const base = ['strategic_analysis', 'data'] as const;
  data.root_causes.forEach((cause, index) => {
    check(cause.evidence_refs, [...base, 'root_causes', index, 'evidence_refs']);
  });
  data.priorities.forEach((priority, index) => {
    check(priority.evidence_refs, [...base, 'priorities', index, 'evidence_refs']);
  });
  data.secondary_observations.forEach((observation, index) => {
    check(observation.evidence_refs, [...base, 'secondary_observations', index, 'evidence_refs']);
  });
}

type AuditResultShape = z.infer<typeof auditResultShape>;

export type AuditResult = AuditResultShape;

export function parseAuditResult(input: unknown): AuditResult {
  return auditResultSchema.parse(input);
}

export function safeParseAuditResult(
  input: unknown,
): { ok: true; value: AuditResult } | { ok: false; issues: z.ZodIssue[] } {
  const parsed = auditResultSchema.safeParse(input);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, issues: parsed.error.issues };
}

/**
 * Entry point for anything read off disk. Runs the migration chain first, so an audit saved
 * by an earlier checkpoint opens without a rescan (CHECKPOINTS.md § 1).
 */
export function parseStoredAuditResult(input: unknown): AuditResult {
  return parseAuditResult(migrateAuditResult(input));
}
