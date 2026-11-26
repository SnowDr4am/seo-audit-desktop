import { analystRepairPolicy, serpIntentPolicy } from '@scanner/config';
import type { AuditResult } from './auditResult.js';
import type { AnalystValidationLoss, StrategicAnalysisData } from './strategicAnalysis.js';

// ── Analyst validation loss ────────────────────────────────────────────────────

export type AnalystLossAssessment = { needed: boolean; reasons: string[] };

/**
 * Whether what the guard removed leaves the analysis structurally short. The reasons are the
 * policy's own words, so the stored record and the quality gate cannot disagree on why.
 */
export function analystLossAssessment(loss: AnalystValidationLoss): AnalystLossAssessment {
  const reasons: string[] = [];
  if (loss.assessment_returned && !loss.assessment_valid) {
    reasons.push('section_lost:executive_assessment');
  }
  if (!loss.assessment_returned) reasons.push('section_missing:executive_assessment');
  if (loss.raw_root_causes === 0) reasons.push('section_missing:root_causes');
  else if (loss.valid_root_causes === 0) reasons.push('section_lost:root_causes');
  if (loss.raw_priorities === 0) reasons.push('section_missing:priorities');
  else if (loss.valid_priorities === 0) reasons.push('section_lost:priorities');
  else if (
    loss.raw_priorities >= analystRepairPolicy.minPriorities &&
    loss.valid_priorities < analystRepairPolicy.minPriorities
  ) {
    reasons.push('priorities_below_minimum');
  }
  const raw = loss.raw_root_causes + loss.raw_priorities;
  const valid = loss.valid_root_causes + loss.valid_priorities;
  if (raw > 0 && (raw - valid) / raw > analystRepairPolicy.maxActionableLossShare) {
    reasons.push('actionable_loss_share');
  }
  return { needed: reasons.length > 0, reasons };
}

/** A rejection that removes the whole item rather than one of its sentences. */
const ITEM_DROPS = new Set([
  'invented_number',
  'invented_url',
  'empty_text',
  'no_resolvable_evidence',
  'recommendation_not_allowed',
]);

const ITEM_PATH = /^(root_causes|priorities)\[(\d+)\]$/;

/**
 * Audits written before analyst_repair@1 stored only the rejections. Whole-item rejections at an
 * item's own path are exactly the items the guard removed, so the loss is recoverable from them.
 */
export function analystLossOf(data: StrategicAnalysisData): AnalystValidationLoss {
  if (data.validation.loss !== null) return data.validation.loss;
  const removed = { root_causes: new Set<string>(), priorities: new Set<string>() };
  let assessmentDropped = false;
  for (const entry of data.validation.dropped) {
    if (!ITEM_DROPS.has(entry.code)) continue;
    if (entry.path === 'executive_assessment') assessmentDropped = true;
    const match = ITEM_PATH.exec(entry.path);
    if (match !== null) removed[match[1] as 'root_causes' | 'priorities'].add(match[2]!);
  }
  return {
    raw_root_causes: data.root_causes.length + removed.root_causes.size,
    valid_root_causes: data.root_causes.length,
    raw_priorities: data.priorities.length + removed.priorities.size,
    valid_priorities: data.priorities.length,
    assessment_returned: data.executive_assessment !== null || assessmentDropped,
    assessment_valid: data.executive_assessment !== null,
  };
}

export function analystValidationLossViolationsOf(result: AuditResult): string[] {
  const data = result.strategic_analysis.data;
  if (data === null || data.analysis_status !== 'completed' || data.from_cache) return [];
  const violations: string[] = [];
  const assessment = analystLossAssessment(analystLossOf(data));
  const skipped = data.validation.repair?.outcome === 'skipped_budget';
  if (assessment.needed && data.validation.repair_attempts === 0 && !skipped) {
    violations.push(`repair_not_run:${assessment.reasons.join('+')}`);
  }
  data.priorities.forEach((priority, index) => {
    if (priority.rank !== index + 1) violations.push(`priority_rank_gap:${priority.rank}`);
  });
  if (data.root_causes.some((cause) => cause.title.trim() === '')) {
    violations.push('root_cause_without_title');
  }
  return violations;
}

/**
 * `analyst_repair_failure_graceful`: a repair that was needed and did not help may cost the report
 * a section, never the analysis. The first valid answer survives, a missing assessment is stated
 * as not formed rather than left blank, and one repair is the most that was spent.
 */
export function analystRepairGracefulViolationsOf(result: AuditResult): string[] {
  const data = result.strategic_analysis.data;
  if (data === null) return [];
  const violations: string[] = [];
  // Hand-built results in tests carry only the fields a check needs.
  const analystRows = (result.llm_usage ?? []).filter((entry) => entry.stage === 'AI_ANALYST');
  const repairRows = analystRows.filter((entry) => entry.attempt === 'repair');
  if (repairRows.length > 1 || (data.validation?.repair_attempts ?? 0) > 1) {
    violations.push('more_than_one_repair');
  }

  const repair = data.validation?.repair ?? null;
  const firstAnswerValid =
    analystRows.some((entry) => entry.attempt === 'initial' && entry.outcome === 'completed') &&
    repair !== null &&
    !repair.reasons.includes('invalid_answer');
  if (data.analysis_status !== 'completed') {
    if (firstAnswerValid && repairRows.length > 0) violations.push('valid_first_answer_discarded');
    return violations;
  }

  const repairDidNotHelp =
    repair !== null &&
    repair.needed &&
    (repair.outcome === 'failed' ||
      repair.outcome === 'not_improved' ||
      repair.outcome === 'skipped_budget');
  if (repairDidNotHelp && data.root_causes.length === 0 && data.priorities.length === 0) {
    violations.push('first_result_lost');
  }
  if (data.executive_assessment === null && (data.assessment_fallback ?? null) === null) {
    violations.push('assessment_missing_without_fallback');
  }
  return violations;
}

// ── LLM accounting ─────────────────────────────────────────────────────────────

export type LlmAccounting = {
  /** Requests the model answered, every stage together. */
  calls: number;
  /** Requests sent that never came back usable. */
  failed: number;
  /** Of all requests, the analyst's targeted repairs. */
  repairs: number;
  /** Answers served from the local cache instead of a request. */
  cache_hits: number;
  cost_usd: number;
};

export function llmAccountingOf(result: AuditResult): LlmAccounting {
  const usage = result.llm_usage;
  const sum = (entries: typeof usage): number =>
    entries.reduce((total, entry) => total + entry.request_count, 0);
  const analyst = result.strategic_analysis.data;
  return {
    calls: sum(usage.filter((entry) => entry.outcome === 'completed')),
    failed: sum(usage.filter((entry) => entry.outcome === 'failed')),
    repairs: sum(usage.filter((entry) => entry.attempt === 'repair')),
    cache_hits: analyst?.from_cache === true ? analyst.usage.cache_hits : 0,
    cost_usd: Number(usage.reduce((total, entry) => total + entry.cost_usd, 0).toFixed(6)),
  };
}

export function llmAccountingViolationsOf(result: AuditResult): string[] {
  const violations: string[] = [];
  const analyst = result.strategic_analysis.data;
  const analystRows = result.llm_usage.filter((entry) => entry.stage === 'AI_ANALYST');
  // Hand-built results in tests carry only the fields a check needs; no usage, nothing to compare.
  if (analyst !== null && analyst.usage !== undefined && !analyst.from_cache) {
    const live = analystRows
      .filter((entry) => entry.outcome === 'completed')
      .reduce((total, entry) => total + entry.request_count, 0);
    if (live !== analyst.usage.live_executions) {
      violations.push(`analyst_live:${analyst.usage.live_executions}≠usage:${live}`);
    }
    const repairs = analystRows
      .filter((entry) => entry.outcome === 'completed' && entry.attempt === 'repair')
      .reduce((total, entry) => total + entry.request_count, 0);
    if (repairs !== analyst.usage.repair_requests) {
      violations.push(`analyst_repairs:${analyst.usage.repair_requests}≠usage:${repairs}`);
    }
    if (analyst.validation.repair_attempts < analyst.usage.repair_requests) {
      violations.push('repair_requests_exceed_attempts');
    }
  }
  const openrouter = result.cost.by_provider['openrouter'];
  const spent = llmAccountingOf(result).cost_usd;
  if (
    result.llm_usage.length > 0 &&
    openrouter !== undefined &&
    Math.abs(openrouter - spent) > 1e-6
  ) {
    violations.push(`cost:${openrouter}≠usage:${spent}`);
  }
  return violations;
}

// ── Collection states ──────────────────────────────────────────────────────────

export const COLLECTION_SECTIONS = [
  'technical',
  'content',
  'search_demand',
  'serp',
  'competitors',
  'commercial_factors',
  'performance',
  'geo_aeo',
] as const;
export type CollectionSection = (typeof COLLECTION_SECTIONS)[number];

/**
 * `complete_with_failures` is the state a full crawl needed. «Проверено полностью» over a
 * sample was the old defect; «проверено частично» over 570 of 573 pages is the opposite one —
 * it reads as a scope the audit declined, when the audit attempted every URL and three did not
 * answer. The five states are what the counts can actually earn (review § 5.7, § 16).
 */
export type CollectionState =
  'completed' | 'complete_with_failures' | 'partial' | 'not_measured' | 'skipped_budget' | 'failed';

export type CollectionStatus = { state: CollectionState; reason_code: string | null };

type SectionWrapper = { status: string; reason_code?: string | undefined };

const sectionOf = (result: AuditResult, section: CollectionSection): SectionWrapper =>
  section === 'competitors'
    ? result.competitor_intelligence
    : (result[section] as unknown as SectionWrapper);

/**
 * One state per section, and the report's label is read off it and nothing else. The section
 * wrapper and `incomplete_sections` are two records of the same outcome; where they disagree
 * the less complete one wins, because "checked" beside "the budget ran out" is the contradiction.
 */
export type SerpClusterCoverage = { checked: number; eligible: number };

/**
 * Confirmed clusters whose result page was actually bought, out of all confirmed clusters. The
 * one ratio every sentence about SERP coverage is stated against.
 */
export function serpClusterCoverageOf(result: AuditResult): SerpClusterCoverage | null {
  const search = result.search_intelligence.data;
  if (search === null) return null;
  const confirmed = search.clusters.filter((cluster) => cluster.relevance.status === 'confirmed');
  if (confirmed.length === 0) return null;
  return {
    checked: confirmed.filter((cluster) => cluster.serp_queries.length > 0).length,
    eligible: confirmed.length,
  };
}

export function collectionStatesOf(
  result: AuditResult,
): Record<CollectionSection, CollectionStatus> {
  const incomplete = new Map(result.incomplete_sections.map((entry) => [entry.section, entry]));
  const out = {} as Record<CollectionSection, CollectionStatus>;
  for (const section of COLLECTION_SECTIONS) {
    const wrapper = sectionOf(result, section);
    const entry = incomplete.get(section);
    const reason = entry?.reason_code ?? wrapper.reason_code ?? null;
    let state: CollectionState =
      wrapper.status === 'ok'
        ? 'completed'
        : wrapper.status === 'partial'
          ? 'partial'
          : wrapper.status === 'failed'
            ? 'failed'
            : reason === 'budget_exhausted'
              ? 'skipped_budget'
              : 'not_measured';
    if (state === 'completed' && entry !== undefined) state = 'partial';

    /**
     * The technical section's state is the crawl's own arithmetic. A crawl that attempted every
     * URL it discovered and lost a few to timeouts is complete with failures; one a budget, the
     * clock or the runaway guard cut short is partial, whatever its failure count.
     */
    if (section === 'technical' && (state === 'completed' || state === 'partial')) {
      const crawl = result.crawl_summary;
      const cutShort =
        crawl.limited_by === 'wall_clock' ||
        crawl.limited_by === 'cancelled' ||
        crawl.limited_by === 'safety_cap' ||
        crawl.limited_by === 'profile_max_pages';
      if (cutShort) {
        out[section] = { state: 'partial', reason_code: `crawl_${crawl.limited_by}` };
        continue;
      }
      if (crawl.pages_failed > 0) {
        out[section] = { state: 'complete_with_failures', reason_code: 'crawl_pages_failed' };
        continue;
      }
      if (state === 'completed') {
        out[section] = { state: 'completed', reason_code: null };
        continue;
      }
    }
    // «Проверено» about the result pages means every confirmed cluster was looked up. Where
    // the budget bought 27 of 58, the honest word is «проверено частично», and it is the word
    // every section reads — the cover, «Что вошло в аудит», the search block and the summary.
    if (section === 'serp' && state === 'completed') {
      const coverage = serpClusterCoverageOf(result);
      if (coverage !== null && coverage.checked < coverage.eligible) {
        state = 'partial';
        out[section] = { state, reason_code: 'serp_partial_cluster_coverage' };
        continue;
      }
    }
    out[section] = { state, reason_code: state === 'completed' ? null : reason };
  }
  return out;
}

export function collectionStatusViolationsOf(result: AuditResult): string[] {
  const incomplete = new Set(result.incomplete_sections.map((entry) => entry.section));
  // `competitors` is a payload-free marker of `competitor_intelligence`; it must not claim more.
  const marker = result.competitors as unknown as SectionWrapper;
  const markerViolations = [
    ...(marker.status === 'ok' && result.competitor_intelligence.status !== 'ok'
      ? [`competitors_marker:ok_but_section_${result.competitor_intelligence.status}`]
      : []),
    ...(marker.status === 'ok' && marker.reason_code !== undefined && marker.reason_code !== null
      ? [`competitors:ok_with_reason_${marker.reason_code}`]
      : []),
  ];
  return [
    ...markerViolations,
    ...COLLECTION_SECTIONS.flatMap((section) => {
      const wrapper = sectionOf(result, section);
      if (wrapper.status !== 'ok') return [];
      return [
        ...(incomplete.has(section) ? [`${section}:ok_but_incomplete`] : []),
        ...(wrapper.reason_code !== undefined && wrapper.reason_code !== null
          ? [`${section}:ok_with_reason_${wrapper.reason_code}`]
          : []),
      ];
    }),
  ];
}

// ── Intent actions and their confidence ────────────────────────────────────────

/**
 * A categorical move of a page — merge two, split one — on a verdict the SERP layer holds with
 * less than its own action bar. The bars are the policy's; nothing here is tuned to one site.
 */
export function intentActionConfidenceViolationsOf(result: AuditResult): string[] {
  const search = result.search_intelligence.data;
  if (search === null || search.versions.serp_intent === '') return [];
  const violations: string[] = [];
  const best = new Map<string, { shared: number; separate: number }>();
  for (const relation of search.intent_relations) {
    if (relation.status === 'insufficient_serp_evidence') continue;
    const key = relation.status === 'shared_intent' ? 'shared' : 'separate';
    for (const id of [relation.cluster_a_id, relation.cluster_b_id]) {
      const entry = best.get(id) ?? { shared: 0, separate: 0 };
      entry[key] = Math.max(entry[key], relation.confidence ?? 1);
      best.set(id, entry);
    }
    const action = relation.recommendation?.action;
    if (
      action === 'merge_landings' &&
      relation.confidence < serpIntentPolicy.actionableConfidence
    ) {
      violations.push(`relation:${relation.cluster_a_id}|${relation.cluster_b_id}:merge_below_bar`);
    }
    if (
      action === 'separate_landings' &&
      relation.recommendation.reason_codes.includes('one_page_two_intents') &&
      relation.confidence < serpIntentPolicy.separationConfidence
    ) {
      violations.push(`relation:${relation.cluster_a_id}|${relation.cluster_b_id}:split_below_bar`);
    }
  }
  for (const opportunity of result.opportunities) {
    const entry = best.get(opportunity.cluster_id);
    if (
      opportunity.type === 'separate_landing_intents' &&
      (entry?.separate ?? 0) < serpIntentPolicy.separationConfidence
    ) {
      violations.push(`opportunity:${opportunity.id}:split_below_bar`);
    }
    if (
      opportunity.type === 'consolidate_landing' &&
      entry !== undefined &&
      entry.shared > 0 &&
      entry.shared < serpIntentPolicy.actionableConfidence
    ) {
      violations.push(`opportunity:${opportunity.id}:merge_below_bar`);
    }
  }
  return violations;
}

// ── Analyst completeness ───────────────────────────────────────────────────────

/**
 * Two different kinds of completeness, told apart because a reader who confuses them is
 * misinformed in the most damaging direction. `measurement` is what the deterministic pipeline
 * collected: crawl, technical checks, speed, demand, result pages. `synthesis` is what the
 * analyst managed to write on top of it.
 *
 * A failed synthesis costs the report its written conclusions and nothing else — every task in
 * the client action layer is derived from measurements, so the plan of work survives. The one
 * thing the report may never do is call the result complete while a client-facing section it
 * normally prints is missing.
 */
export type AnalystCompleteness = {
  /** `completed`, `partial` — some sections formed, `failed`, `not_run`. */
  synthesis_state: 'completed' | 'partial' | 'failed' | 'not_run';
  /** `executive_assessment`, `root_causes`, `priorities`. */
  missing_section_codes: string[];
  /** Whether the failure removed anything from the plan of work. It never does. */
  affects_action_plan: boolean;
  /** True only when every section the analyst normally writes is present. */
  synthesis_complete: boolean;
};

export function analystCompletenessOf(result: AuditResult): AnalystCompleteness {
  const wrapper = result.strategic_analysis as unknown as SectionWrapper;
  const data = result.strategic_analysis.data;
  const missing: string[] = [];
  if (data === null) {
    return {
      synthesis_state: wrapper.status === 'failed' ? 'failed' : 'not_run',
      missing_section_codes: ['executive_assessment', 'root_causes', 'priorities'],
      affects_action_plan: false,
      synthesis_complete: false,
    };
  }
  if (data.executive_assessment === null) missing.push('executive_assessment');
  if (data.root_causes.length === 0) missing.push('root_causes');
  if (data.priorities.length === 0) missing.push('priorities');
  const state: AnalystCompleteness['synthesis_state'] =
    data.analysis_status !== 'completed'
      ? data.analysis_status === 'failed'
        ? 'failed'
        : 'not_run'
      : missing.length === 0
        ? 'completed'
        : missing.length === 3
          ? 'failed'
          : 'partial';
  return {
    synthesis_state: state,
    missing_section_codes: missing,
    affects_action_plan: false,
    synthesis_complete: state === 'completed',
  };
}

// ── Trust detectors ────────────────────────────────────────────────────────────

/**
 * `trust_detectors_agree`. Two layers read the same pages of the same site for the same
 * commercial signals: `commercial_factors` (the site's own trust block) and the competitor
 * comparison's `target_profiles`. They used to hold two rule sets, and the report then said
 * «отзывы не найдены» in one section and «отзывы есть на 10 страницах» in another, with a
 * recommendation built from whichever was read first (review § 4.4).
 *
 * The rules are shared now; this gate is what keeps them shared. It compares verdicts, not
 * rules: a layer that found something the other did not is a drift, whichever layer moved.
 */
const DIRECT_CONTACT_EVIDENCE = new Set(['contact_email', 'contact_phone', 'contact_messenger']);

export function trustDetectorViolationsOf(result: AuditResult): string[] {
  const signals = result.commercial_factors.data;
  const profiles = (result.competitor_intelligence.data?.target_profiles ?? []).filter(
    (profile) => profile.commercial !== null && profile.commercial !== undefined,
  );
  if (signals === null || profiles.length === 0) return [];

  const presentIn = (factor: string): boolean =>
    profiles.some(
      (profile) =>
        (profile.commercial as Record<string, { state?: string } | undefined>)[factor]?.state ===
        'present',
    );

  const violations: string[] = [];
  if (signals.trust.social_proof.state === 'not_detected_in_checked_html' && presentIn('reviews')) {
    violations.push('reviews:signals_absent_profiles_present');
  }
  /**
   * Contacts are compared against the *direct* evidence codes only. A profile whose evidence is
   * a link to a contacts page or a support phrase states something about where contacts live,
   * which is a different fact from a phone number being on the page, and the two layers are
   * allowed to differ about it.
   */
  const directContact = profiles.some((profile) =>
    (
      (profile.commercial as Record<string, { evidence?: string[] } | undefined>)[
        'contacts_support'
      ]?.evidence ?? []
    ).some((code) => DIRECT_CONTACT_EVIDENCE.has(code)),
  );
  if (signals.trust.contacts.state === 'not_detected_in_checked_html' && directContact) {
    violations.push('contacts:signals_absent_profiles_present');
  }
  return violations;
}
