import { clientActionPolicy as P, pageRetargetingPolicy, serpIntentPolicy } from '@scanner/config';
import type { AuditResult } from './auditResult.js';
import type { ActionGroup } from './actionPlan.js';
import type { ContentPageAnalysis, PagePlanTitle } from './content.js';
import type { Finding } from './finding.js';
import type { PageType } from './page.js';
import { isUnsupportedCluster } from './pageRetargeting.js';
import {
  findingDefinition,
  isFindingCode,
  remediationFamilyOf,
  seoTierOf,
  type SeoTier,
} from './findingCodes.js';
import type { CompetitiveGap } from './competitorIntelligence.js';
import type {
  KeywordCluster,
  SearchIntelligenceData,
  SearchOpportunity,
  SerpIntentRelation,
} from './searchIntelligence.js';
import { searchIndexVerdictOf } from './searchIntelligence.js';
import { newLandingBlockersOf } from './semanticGuards.js';

export const CLIENT_ACTIONS_VERSION = 'client_actions@1';

export type ClientActionOwner = 'seo' | 'developer' | 'content' | 'analytics';

/**
 * `actionable` — somebody can carry it out as written. `needs_review` — the evidence names the
 * problem but not the answer, so a specialist decides first. `informational` — worth knowing,
 * not a task. `withheld` — the audit formed it and then found it unsupported; it is recorded so
 * the reason survives, and it is printed nowhere.
 */
export type ClientActionStatus = 'actionable' | 'needs_review' | 'informational' | 'withheld';

export type ClientActionType =
  | 'technical'
  | 'performance'
  | 'performance_diagnostic'
  | 'metadata'
  | 'content'
  | 'analytics'
  | 'landing_consolidation'
  | 'landing_separation'
  /** Telling two pages apart without moving either: safe, and somebody can start today. */
  | 'landing_clarification'
  /** Which page keeps the demand is not settled; the task is the decision, not a move. */
  | 'landing_decision'
  /** Demand with no page on the site at all: the task is the new page. */
  | 'landing_create';

/**
 * Whether the task is about how the site ranks, or about running the site. Tracking tags are
 * worth having and are not a ranking factor — the report says so itself — so they sort below
 * every ranking-facing task rather than above them for being a one-line change.
 */
export type ClientActionRelevance = 'ranking' | 'operational';

export type ClientActionUrgencyReason =
  | 'data_not_collected_retroactively'
  | 'window_before_indexing'
  | 'nothing_counts_until_indexed'
  | 'unindexed_pages_first';

export type ClientActionLevel = 'high' | 'medium' | 'low';

export type ClientActionEvidence = { code: string; detail: string | null };

/** The two landings an overlap is about, and which of them the evidence chose. */
export type ClientActionLanding = {
  /** The page that keeps the demand. `null` whenever the evidence would not choose. */
  preferred_url: string | null;
  /** Pages whose targeting has to move, once `preferred_url` is known. */
  secondary_urls: string[];
  /** Every page in contention — what an SEO specialist has to decide between. */
  candidate_urls: string[];
  cluster_labels: string[];
  /** `serp_shared_intent`, `mapping_score_gap`, `observed_ranking_url`, … */
  reason_codes: string[];
  /** Why no page could be chosen: `no_confident_landing`, `serp_not_checked`, … */
  blocker_codes: string[];
};

/** One Title or H1 decision, and the one state it is in. */
export type ClientActionMetadata = {
  url: string;
  field: 'title' | 'h1';
  current: string | null;
  /** The new wording. Present only on an `actionable` metadata action. */
  proposed: string | null;
  clusters: string[];
  /** What stopped a ready wording: risk codes of the plan entry plus the eligibility gates. */
  blocker_codes: string[];
};

export type ClientAction = {
  id: string;
  type: ClientActionType;
  owner: ClientActionOwner;
  relevance: ClientActionRelevance;
  urls: string[];
  /** i18n code — the layer never holds prose. */
  title_code: string;
  title_params: Record<string, string | number>;
  action_code: string;
  action_params: Record<string, string | number>;
  evidence: ClientActionEvidence[];
  confidence: ClientActionLevel;
  impact: ClientActionLevel;
  severity: Finding['severity'];
  /**
   * The level of the SEO order this task belongs to (`SEO_TIERS`). The layer is read by it before
   * anything else: a task on a lower level is done first however cheap or certain the others are.
   */
  tier: SeoTier;
  /** `impact × confidence × actionability × risk`. Higher is read first. */
  priority: number;
  /**
   * The analyst's own rank for this work, where one of its priorities landed on this task.
   * An input to the order, never a second source of truth: the model's judgement separates two
   * tasks the measurements score identically, and cannot move either past a task the
   * measurements score higher. `null` when no priority named it.
   */
  analyst_rank: number | null;
  /** 1-based, over the whole layer. Two runs over one audit agree. */
  rank: number;
  horizon: 'now' | 'next' | 'later';
  /**
   * Due now whatever its level, because waiting has a cost of its own: data that is never
   * collected retroactively, or a URL and Title that are free to change only until the engine
   * indexes them. Urgent tasks are read first and always fall in «Сейчас».
   */
  urgent: boolean;
  urgency_reason: ClientActionUrgencyReason | null;
  /** True when carrying it out removes, merges or redirects a page. */
  destructive: boolean;
  verification_code: string | null;
  source_finding_ids: string[];
  source_group_id: string | null;
  /** Where the edit lands, so the view never has to look the stored group up again. */
  scope_kind: 'pages' | 'template' | 'site_wide';
  template_label: string | null;
  affected_pages: number;
  /** `provisional` when every finding behind it is low-confidence or contested. */
  admission: 'confirmed' | 'provisional';
  /** Ids of stored plan groups this one waits on. */
  depends_on_group_ids: string[];
  status: ClientActionStatus;
  /** Why the status is not `actionable`. Empty on an actionable task. */
  status_reason_codes: string[];
  landing: ClientActionLanding | null;
  metadata: ClientActionMetadata[];
};

export type ClientActionLayer = {
  version: string;
  actions: ClientAction[];
};

const OWNER_OF_WHO: Record<ActionGroup['who'], ClientActionOwner> = {
  dev: 'developer',
  content: 'content',
  marketing: 'seo',
  owner: 'seo',
};

/** Categories that describe running the site rather than how it ranks. */
const OPERATIONAL_CATEGORIES: ReadonlySet<string> = new Set(['ANALYTICS']);

const PERFORMANCE_PREFIX = 'PERFORMANCE.';

/** Findings whose fix is a Title and H1 rewrite: planned and ordered as metadata work. */
const WORDING_PREFIX = 'SEARCH.WORDING.';

/** Landing and wording decisions: which page answers which demand, and in whose words. */
const DEMAND_MATCH_TIER: SeoTier = 4;

const GAP_TIERS: Record<CompetitiveGap['dimension'], SeoTier> = {
  intent: 4,
  content: 5,
  structure: 5,
  commercial: 6,
  trust: 6,
};

/** A code outside the catalog is content-level work until somebody gives it a tier. */
export const tierOfFindings = (findings: readonly Finding[]): SeoTier =>
  findings.reduce<SeoTier>(
    (lowest, finding) =>
      isFindingCode(finding.code) ? (Math.min(lowest, seoTierOf(finding.code)) as SeoTier) : lowest,
    findings.some((finding) => isFindingCode(finding.code)) ? 10 : 5,
  );

/**
 * Lab-only speed findings whose number carries the emulated network of the profile. The task
 * they support is a measurement, not a repair: the audit did not separate the server's own
 * time from the round trip it added itself.
 */
const DIAGNOSTIC_CODES: ReadonlySet<string> = new Set(['PERFORMANCE.TTFB.SLOW']);

const SEVERITY_ORDER: Record<Finding['severity'], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const SEVERITY_IMPACT: Record<Finding['severity'], ClientActionLevel> = {
  critical: 'high',
  high: 'high',
  medium: 'medium',
  low: 'low',
  info: 'low',
};

const normalize = (url: string): string => url.replace(/\/+$/, '').toLowerCase();

/**
 * How a cluster is named to a reader. The stored label is a join of the queries the clustering
 * put in one row; the head query is a query somebody actually typed. Identity is unchanged —
 * only the name the client sees.
 */
const headQueryOf = (cluster: KeywordCluster | undefined, fallback: string): string => {
  const head = cluster?.primary_keyword.trim() ?? '';
  if (head === '') return fallback;
  const capitalized = head.charAt(0).toUpperCase() + head.slice(1);
  return capitalized.replace(/(^|\s)ии(?=\s|$)/giu, '$1ИИ').replace(/(^|\s)ai(?=\s|$)/giu, '$1AI');
};

const sortedUnique = (values: readonly string[]): string[] => [...new Set(values)].sort();

/** Whether this finding's number came from a third party rather than from our own lab. */
export const hasFieldEvidence = (finding: Finding): boolean =>
  finding.facts.some((fact) => fact.measured_by === 'provider');

const categoryOf = (code: string): string | null =>
  isFindingCode(code) ? findingDefinition(code).category : null;

/**
 * `PERFORMANCE.TTFB.SLOW` measured only in the lab is a reading of the profile as much as of
 * the server: the profile adds its own round trip to every first byte. The task stays — it is
 * the measurement that settles it — but it is a diagnostic, and the report says so.
 */
export function isLabOnlyServerTiming(finding: Finding): boolean {
  return DIAGNOSTIC_CODES.has(finding.code) && !hasFieldEvidence(finding);
}

const priorityOf = (input: {
  impact: ClientActionLevel;
  confidence: ClientActionLevel;
  status: ClientActionStatus;
  destructive: boolean;
}): number =>
  Number(
    (
      P.impactWeight[input.impact] *
      P.confidenceWeight[input.confidence] *
      P.actionabilityWeight[input.status] *
      (input.destructive ? P.destructiveRiskWeight : 1)
    ).toFixed(3),
  );

/**
 * When a task is due follows from its level, not from how its priority happened to score: a
 * foundation problem is «Сейчас» even when fixing it is uncertain work, and hygiene is «Позже»
 * even when it is a certain one-line change. Speed measured only in the lab never leaves
 * «Позже»: three emulated loads say nothing about how the site ranks.
 */
export const seoHorizonOf = (
  action: { tier: SeoTier; status: ClientActionStatus; confidence: ClientActionLevel },
  poorFieldData: boolean,
): ClientAction['horizon'] => {
  if (action.status === 'withheld' || action.status === 'informational') return 'later';
  if (action.tier === P.speedTier) return poorFieldData ? 'next' : 'later';
  if (action.tier <= P.nowMaxTier) {
    return action.status === 'actionable' && action.confidence !== 'low' ? 'now' : 'next';
  }
  return action.tier <= P.nextMaxTier ? 'next' : 'later';
};

/**
 * Codes whose fix changes a URL, a Title or H1, a canonical or what the robot is served in
 * their place. Before the engine has indexed the page such a change is free; afterwards it is a
 * migration that costs whatever the old address had earned.
 */
const WINDOW_CODE_PREFIXES = [
  'TECH.CANONICAL.',
  'TECH.RENDER.',
  'TECH.META.TITLE_',
  'TECH.HEADINGS.H1_',
  'TECH.DUPLICATES.',
  'TECH.HTTP.REDIRECT_',
  'SEARCH.INTENT.',
  'SEARCH.WORDING.',
  'SEARCH.LANDING.',
] as const;

const WINDOW_TYPES: ReadonlySet<ClientActionType> = new Set([
  'metadata',
  'landing_consolidation',
  'landing_separation',
  'landing_clarification',
  'landing_decision',
]);

const WINDOW_MIN_TIER: SeoTier = 2;

const urgencyOf = (
  action: Draft,
  windowBeforeIndexing: boolean,
): ClientActionUrgencyReason | null => {
  if (action.status === 'withheld' || action.status === 'informational') return null;
  if (action.type === 'analytics') return 'data_not_collected_retroactively';
  if (action.evidence.some((entry) => entry.code === 'SEARCH.INDEX.NOT_INDEXED')) {
    return 'nothing_counts_until_indexed';
  }
  if (action.evidence.some((entry) => entry.code === 'SEARCH.INDEX.PARTIAL')) {
    return 'unindexed_pages_first';
  }
  if (!windowBeforeIndexing) return null;
  if (action.tier < WINDOW_MIN_TIER || action.tier > DEMAND_MATCH_TIER) return null;
  const changesAddressOrName =
    WINDOW_TYPES.has(action.type) ||
    action.evidence.some((entry) =>
      WINDOW_CODE_PREFIXES.some((prefix) => entry.code.startsWith(prefix)),
    );
  return changesAddressOrName ? 'window_before_indexing' : null;
};

/** A URL the inventory never classified sits between a landing and an article. */
const UNKNOWN_PAGE_WEIGHT = 2;

type Draft = Omit<
  ClientAction,
  'rank' | 'horizon' | 'priority' | 'analyst_rank' | 'urgent' | 'urgency_reason'
>;

/**
 * One content finding over landings and articles alike is two jobs of different weight: the
 * landings are where the demand lands, the articles are the long tail. Printed as one task it
 * took the landings' place in the order and sent a content editor to the blog first.
 */
const splitContentByPageKind = (drafts: Draft[], weightOfUrl: (url: string) => number): Draft[] => {
  // Content work that touches only articles and listings is the long tail: it waits until the
  // pages people land on and pay on are complete and show price and seller.
  const longTail = (draft: Draft): Draft =>
    draft.urls.length > 0 && draft.urls.every((url) => weightOfUrl(url) < UNKNOWN_PAGE_WEIGHT)
      ? { ...draft, tier: P.longTailContentTier as SeoTier }
      : draft;
  return drafts.flatMap((draft) => {
    if (draft.tier !== P.contentTier) return [draft];
    const primary = draft.urls.filter((url) => weightOfUrl(url) >= UNKNOWN_PAGE_WEIGHT + 1);
    const rest = draft.urls.filter((url) => weightOfUrl(url) < UNKNOWN_PAGE_WEIGHT + 1);
    if (primary.length === 0 || rest.length === 0) return [longTail(draft)];
    return [
      { ...draft, id: `${draft.id}#primary`, urls: primary, affected_pages: primary.length },
      longTail({
        ...draft,
        id: `${draft.id}#secondary`,
        urls: rest,
        affected_pages: Math.max(rest.length, draft.affected_pages - primary.length),
      }),
    ];
  });
};

// ── Group-derived actions ──────────────────────────────────────────────────────

const groupAction = (group: ActionGroup, findings: Finding[]): Draft => {
  const categories = findings.map((finding) => categoryOf(finding.code));
  const operational =
    categories.length > 0 &&
    categories.every((code) => code !== null && OPERATIONAL_CATEGORIES.has(code));
  const performance = findings.some((finding) => finding.code.startsWith(PERFORMANCE_PREFIX));
  const diagnostic =
    findings.length > 0 && findings.every((finding) => isLabOnlyServerTiming(finding));
  const wording =
    findings.length > 0 && findings.every((finding) => finding.code.startsWith(WORDING_PREFIX));
  /**
   * The stronger of what the finding's own definition estimates and what its severity implies.
   * A code whose usual impact is `medium` can be raised to `high` severity by how much of the
   * site it covers and how sure the analyzer is — a systemic, high-confidence CLS is exactly
   * that — and reading only the definition put such a task below its own severity in the plan
   * (review § 2).
   */
  const impacts = [
    ...findings.map((finding) => finding.impact.estimate),
    ...findings.map((finding) => SEVERITY_IMPACT[finding.severity]),
    SEVERITY_IMPACT[group.severity],
  ];
  const impact: ClientActionLevel = impacts.includes('high')
    ? 'high'
    : impacts.includes('medium')
      ? 'medium'
      : 'low';
  /**
   * A measured problem is a task even when its reading is contested: «профилировать сдвиги
   * вёрстки на этих трёх страницах» is safe to carry out whatever one concludes from the
   * number, and the contested reading is printed next to it rather than used to hide the work.
   * What disqualifies a task is having nothing observed under it at all.
   */
  const status: ClientActionStatus = group.evidence_count === 0 ? 'needs_review' : 'actionable';

  return {
    id: `group:${group.id}`,
    tier: tierOfFindings(findings),
    type: diagnostic
      ? 'performance_diagnostic'
      : performance
        ? 'performance'
        : operational
          ? 'analytics'
          : wording
            ? 'metadata'
            : group.who === 'content'
              ? 'content'
              : 'technical',
    owner: operational ? 'analytics' : OWNER_OF_WHO[group.who],
    relevance: operational ? 'operational' : 'ranking',
    urls: group.affected_urls,
    title_code: group.title_code,
    title_params: group.template_label === null ? {} : { template: group.template_label },
    action_code: `finding_group:${group.finding_codes[0] ?? group.remediation_code}`,
    action_params: { pages: group.affected_pages },
    evidence: findings.map((finding) => ({
      code: finding.code,
      detail: `${finding.scope.affected.count}/${finding.scope.affected.total}`,
    })),
    confidence: group.confidence,
    impact,
    severity: group.severity,
    destructive: false,
    verification_code: group.finding_codes[0] ?? null,
    source_finding_ids: group.finding_ids,
    source_group_id: group.id,
    scope_kind: group.scope_kind,
    template_label: group.template_label,
    affected_pages: group.affected_pages,
    admission: group.admission,
    depends_on_group_ids: group.depends_on,
    status,
    status_reason_codes: status === 'actionable' ? [] : ['no_evidence_rows'],
    landing: null,
    metadata: [],
  };
};

/**
 * Findings the stored plan never grouped. An audit written before the plan existed, a plan
 * whose grouping dropped a rule, a fixture that carries findings and no plan — in every case a
 * measured problem must still reach the reader as a task. They are grouped here by the same
 * key the plan uses (where the edit lands, who makes it, which edit it is), so the layer covers
 * every finding whatever shape the stored plan is in.
 */
const ungroupedActions = (findings: Finding[]): Draft[] => {
  const drafts = new Map<string, Finding[]>();
  for (const finding of findings) {
    const templateId = finding.scope.template_id ?? null;
    const anchor =
      templateId ??
      (finding.scope.type === 'url'
        ? (finding.scope.affected.sample_urls[0] ?? finding.id)
        : finding.section);
    const remediation = isFindingCode(finding.code)
      ? remediationFamilyOf(finding.code)
      : 'unspecified';
    const key = `${anchor}:${finding.effort.who}:${remediation}`;
    drafts.set(key, [...(drafts.get(key) ?? []), finding]);
  }
  return [...drafts.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([key, group]) => {
      const first = group[0]!;
      const remediation = isFindingCode(first.code)
        ? remediationFamilyOf(first.code)
        : 'unspecified';
      const urls = sortedUnique(group.flatMap((finding) => finding.scope.affected.sample_urls));
      const severity = group
        .map((finding) => finding.severity)
        .sort((a, b) => SEVERITY_ORDER[a] - SEVERITY_ORDER[b])[0]!;
      return {
        ...groupAction(
          {
            id: `ungrouped:${key}`,
            kind:
              first.scope.template_id !== undefined
                ? 'template'
                : first.scope.type === 'url'
                  ? 'page'
                  : 'site',
            template_id: first.scope.template_id ?? null,
            template_label: null,
            title_code: `action_group.remediation.${remediation}`,
            remediation_code: remediation,
            who: first.effort.who,
            finding_ids: group.map((finding) => finding.id),
            finding_codes: sortedUnique(group.map((finding) => finding.code)),
            priority_ranks: [],
            root_cause_ids: [],
            affected_urls: urls,
            affected_pages: Math.max(urls.length, ...group.map((f) => f.scope.affected.count), 0),
            severity,
            combined_effort: 'medium',
            horizon: 'later',
            confidence: group.some((f) => f.confidence === 'low')
              ? 'low'
              : group.some((f) => f.confidence === 'medium')
                ? 'medium'
                : 'high',
            order: 0,
            order_reason_codes: [],
            depends_on: [],
            scope_kind: urls.length > 0 ? 'pages' : 'site_wide',
            evidence_count: new Set(
              group.flatMap((finding) => [
                ...finding.evidence_ids,
                ...finding.facts.flatMap((fact) => fact.evidence_ids),
              ]),
            ).size,
            admission: group.some(
              (finding) =>
                finding.confidence !== 'low' &&
                !finding.inferences.some((inference) => inference.contested),
            )
              ? 'confirmed'
              : 'provisional',
            executive_eligible: false,
          },
          group,
        ),
        // Nothing in the stored plan corresponds to it; the view reads the fields above instead.
        source_group_id: null,
      };
    });
};

// ── Metadata actions ───────────────────────────────────────────────────────────

/**
 * A Title or H1 change is the one instruction in this report that can make a working page
 * worse, so it is admitted only where every condition holds at once: the cluster is this
 * site's own and confident enough to act on, the page is mapped to it confidently, the page's
 * own role can carry the demand, the result page was actually checked, the retargeting policy
 * allows the move — and the plan holds a finished string rather than an invitation to invent
 * one. Anything short of that is a question for an SEO specialist, never a developer task.
 */
const metadataBlockersOf = (
  entry: PagePlanTitle,
  cluster: KeywordCluster | undefined,
): string[] => {
  const blockers = new Set<string>(entry.risk_codes);
  if (entry.action !== 'replace' || entry.value === null) blockers.add('no_proposed_wording');
  if (cluster === undefined) blockers.add('cluster_not_in_audit');
  else {
    if (!cluster.relevance.recommendation_eligible)
      blockers.add('cluster_not_recommendation_eligible');
    if (cluster.serp_queries.length === 0) blockers.add('serp_not_checked_for_cluster');
    if (cluster.landing === null || cluster.landing.status === 'no_confident_landing') {
      blockers.add('landing_mapping_not_confident');
    }
    if (cluster.landing?.subject_conflict === true) blockers.add('mapping_subject_conflict');
    if (cluster.relevance.status !== 'confirmed') blockers.add('cluster_not_confirmed');
    const queryClass = cluster.relevance.query_class ?? null;
    if (
      queryClass !== null &&
      queryClass !== 'product_relevant' &&
      queryClass !== 'informational_relevant'
    ) {
      blockers.add('head_query_not_actionable');
    }
    const serpClass = cluster.relevance.serp_content?.class ?? null;
    if (serpClass !== null && serpClass !== 'product_tool' && serpClass !== 'category_content') {
      blockers.add('serp_intent_not_product');
    }
  }
  if (entry.page_role === 'information' && entry.action === 'replace') {
    blockers.add('page_topic_preserved');
  }
  const confidence = entry.confidence ?? null;
  if (confidence === null || confidence < P.metadataMinMappingConfidence) {
    blockers.add('mapping_confidence_below_threshold');
  }
  if (confidence !== null && confidence < pageRetargetingPolicy.replaceMinMappingConfidence) {
    blockers.add('retargeting_confidence_below_threshold');
  }
  return [...blockers].sort();
};

const metadataActionOf = (
  page: ContentPageAnalysis,
  clustersByLabel: Map<string, KeywordCluster>,
): Draft | null => {
  const plan = page.plan;
  if (plan === null) return null;
  const entries = (['title', 'h1'] as const)
    .map((field) => ({ field, entry: plan[field] }))
    .filter((row): row is { field: 'title' | 'h1'; entry: PagePlanTitle } => row.entry !== null)
    // «Оставить как есть» is the absence of a task, not a task.
    .filter((row) => row.entry.action !== 'keep');
  if (entries.length === 0) return null;

  const metadata: ClientActionMetadata[] = entries.map((row) => {
    const cluster = clustersByLabel.get(row.entry.clusters[0] ?? '');
    const blockers = metadataBlockersOf(row.entry, cluster);
    return {
      url: plan.url,
      field: row.field,
      current: row.entry.current,
      proposed: blockers.length === 0 ? row.entry.value : null,
      clusters: row.entry.clusters,
      blocker_codes: blockers,
    };
  });

  const blocked = metadata.some((row) => row.blocker_codes.length > 0);
  const status: ClientActionStatus = blocked ? 'needs_review' : 'actionable';
  return {
    id: `metadata:${plan.url}`,
    tier: DEMAND_MATCH_TIER,
    type: 'metadata',
    owner: blocked ? 'seo' : 'developer',
    relevance: 'ranking',
    urls: [plan.url],
    title_code: 'client_action.metadata.title',
    title_params: { page: plan.url },
    action_code: blocked ? 'client_action.metadata.review' : 'client_action.metadata.replace',
    action_params: {},
    evidence: metadata.map((row) => ({
      code: `page_plan.${row.field}`,
      detail: row.clusters.join(', ') || null,
    })),
    confidence: blocked ? 'low' : 'medium',
    impact: 'medium',
    severity: 'medium',
    // Renaming a page that already works is the destructive half of on-page work.
    destructive: true,
    verification_code: blocked ? null : 'client_action.metadata.check',
    source_finding_ids: [],
    source_group_id: null,
    scope_kind: 'pages',
    template_label: null,
    affected_pages: 1,
    admission: 'confirmed',
    depends_on_group_ids: [],
    status,
    status_reason_codes: blocked ? sortedUnique(metadata.flatMap((row) => row.blocker_codes)) : [],
    landing: null,
    metadata,
  };
};

// ── Landing actions ────────────────────────────────────────────────────────────

/**
 * The pages in contention for a cluster, as the mapping decided them — the one list every section
 * prints. Audits written before the mapping recorded it fall back to the overlap record.
 */
export const canonicalCandidatesOf = (cluster: KeywordCluster | undefined): string[] => {
  if (cluster === undefined) return [];
  const recorded = cluster.landing?.candidate_urls;
  if (recorded !== undefined && recorded.length > 0) return [...new Set(recorded)];
  return [
    ...new Set([
      ...(cluster.landing?.primary_url === null || cluster.landing?.primary_url === undefined
        ? []
        : [cluster.landing.primary_url]),
      ...(cluster.cannibalization?.urls ?? []),
    ]),
  ];
};

const landingOfCluster = (cluster: KeywordCluster | undefined): string | null =>
  cluster?.landing?.status === 'primary' ? cluster.landing.primary_url : null;

/**
 * Which page keeps the demand when two of them claim it. The answer is only ever read off
 * evidence already in the audit: the merge verdict names the cluster whose landing stays, and
 * that cluster's mapping names the page. Where it does not, the report says the choice has not
 * been made — it never writes "keep one" and leaves the reader to guess which.
 */
const preferredLandingOf = (
  relations: SerpIntentRelation[],
  clustersById: Map<string, KeywordCluster>,
  clusterId: string,
): {
  preferred: string | null;
  secondary: string[];
  candidates: string[];
  reasons: string[];
  blockers: string[];
} => {
  const related = relations.filter(
    (relation) =>
      (relation.cluster_a_id === clusterId || relation.cluster_b_id === clusterId) &&
      relation.status === 'shared_intent' &&
      relation.confidence >= serpIntentPolicy.actionableConfidence,
  );
  const candidates = sortedUnique(
    related.flatMap((relation) => relation.recommendation.landing_urls),
  );
  const decisive = related.find(
    (relation) =>
      relation.recommendation.action === 'merge_landings' &&
      relation.recommendation.primary_cluster_id !== null,
  );
  const reasons = sortedUnique(related.flatMap((relation) => relation.recommendation.reason_codes));
  if (decisive === undefined) {
    return {
      preferred: null,
      secondary: [],
      candidates,
      reasons,
      blockers: ['no_merge_verdict_above_action_bar'],
    };
  }
  const preferred = landingOfCluster(clustersById.get(decisive.recommendation.primary_cluster_id!));
  if (preferred === null) {
    return {
      preferred: null,
      secondary: [],
      candidates,
      reasons,
      blockers: ['primary_cluster_has_no_confident_landing'],
    };
  }
  const secondary = candidates.filter((url) => normalize(url) !== normalize(preferred));
  if (secondary.length === 0) {
    return {
      preferred: null,
      secondary: [],
      candidates,
      reasons,
      blockers: ['no_secondary_landing'],
    };
  }
  return { preferred, secondary, candidates, reasons, blockers: [] };
};

const LANDING_TYPES: ReadonlySet<string> = new Set([
  'consolidate_landing',
  'clarify_landing_targeting',
  'separate_landing_intents',
  'resolve_cannibalization',
]);

const opportunityAction = (
  opportunity: SearchOpportunity,
  search: SearchIntelligenceData,
  clustersById: Map<string, KeywordCluster>,
): Draft | null => {
  if (!LANDING_TYPES.has(opportunity.type)) return null;
  const cluster = clustersById.get(opportunity.cluster_id);
  const frequency = opportunity.primary_query_frequency;
  const impact: ClientActionLevel =
    frequency >= P.materialOverlapFrequency * 10
      ? 'high'
      : frequency >= P.materialOverlapFrequency
        ? 'medium'
        : 'low';

  if (opportunity.type === 'consolidate_landing') {
    const decision = preferredLandingOf(
      search.intent_relations,
      clustersById,
      opportunity.cluster_id,
    );
    const resolved = decision.preferred !== null;
    const canonical = canonicalCandidatesOf(cluster);
    const candidates = sortedUnique(
      resolved
        ? [decision.preferred!, ...decision.secondary]
        : canonical.length > 0
          ? canonical
          : decision.candidates,
    );
    return {
      id: `landing:${opportunity.id}`,
      tier: DEMAND_MATCH_TIER,
      type: resolved ? 'landing_consolidation' : 'landing_decision',
      owner: 'seo',
      relevance: 'ranking',
      urls: resolved ? [decision.preferred!, ...decision.secondary] : candidates,
      title_code: resolved
        ? 'client_action.landing.consolidate.title'
        : 'client_action.landing.decide.title',
      title_params: { cluster: headQueryOf(cluster, opportunity.cluster_label) },
      action_code: resolved
        ? 'client_action.landing.consolidate.do'
        : 'client_action.landing.decide.do',
      action_params: {},
      evidence: [
        { code: 'serp_intent.shared_intent', detail: decision.reasons.join('+') || null },
        { code: 'cluster.demand', detail: String(frequency) },
      ],
      confidence: resolved ? 'medium' : 'low',
      impact,
      severity: 'medium',
      // Deciding which of two landings keeps the demand moves a page; the decision itself does not.
      destructive: resolved,
      verification_code: resolved
        ? 'client_action.landing.consolidate.check'
        : 'client_action.landing.decide.check',
      source_finding_ids: [],
      source_group_id: null,
      scope_kind: 'pages',
      template_label: null,
      affected_pages: resolved ? 1 + decision.secondary.length : candidates.length,
      admission: 'confirmed',
      depends_on_group_ids: [],
      status: resolved ? 'actionable' : 'needs_review',
      status_reason_codes: resolved ? [] : decision.blockers,
      landing: {
        preferred_url: decision.preferred,
        secondary_urls: decision.secondary,
        candidate_urls: candidates,
        // A resolved merge moves pages other clusters are mapped to; the task names all of them.
        cluster_labels: resolved
          ? sortedUnique([
              opportunity.cluster_label,
              ...search.clusters
                .filter((entry) =>
                  canonicalCandidatesOf(entry).some((url) =>
                    candidates.some((candidate) => normalize(candidate) === normalize(url)),
                  ),
                )
                .filter(
                  (entry) =>
                    entry.landing?.primary_url !== undefined && entry.landing?.primary_url !== null,
                )
                .filter((entry) => candidates.includes(entry.landing!.primary_url!))
                .map((entry) => entry.label),
            ])
          : [opportunity.cluster_label],
        reason_codes: decision.reasons,
        blocker_codes: decision.blockers,
      },
      metadata: [],
    };
  }

  const candidates = sortedUnique(canonicalCandidatesOf(cluster));
  const separation = opportunity.type === 'separate_landing_intents';
  return {
    id: `landing:${opportunity.id}`,
    tier: DEMAND_MATCH_TIER,
    type: separation ? 'landing_separation' : 'landing_clarification',
    owner: 'seo',
    relevance: 'ranking',
    urls: candidates,
    title_code: separation
      ? 'client_action.landing.separate.title'
      : 'client_action.landing.clarify.title',
    title_params: { cluster: headQueryOf(cluster, opportunity.cluster_label) },
    action_code: separation
      ? 'client_action.landing.separate.do'
      : 'client_action.landing.clarify.do',
    action_params: {},
    evidence: [{ code: 'cluster.demand', detail: String(frequency) }],
    confidence: 'medium',
    impact,
    severity: 'medium',
    destructive: false,
    verification_code: 'client_action.landing.clarify.check',
    source_finding_ids: [],
    source_group_id: null,
    scope_kind: 'pages',
    template_label: null,
    affected_pages: candidates.length,
    admission: 'confirmed',
    depends_on_group_ids: [],
    status: candidates.length >= 2 ? 'actionable' : 'needs_review',
    status_reason_codes: candidates.length >= 2 ? [] : ['fewer_than_two_candidate_pages'],
    landing: {
      preferred_url: null,
      secondary_urls: [],
      candidate_urls: candidates,
      cluster_labels: [opportunity.cluster_label],
      reason_codes: [],
      blocker_codes: candidates.length >= 2 ? [] : ['fewer_than_two_candidate_pages'],
    },
    metadata: [],
  };
};

/**
 * A cluster with real demand and no page to land on. The opportunity table lists it among
 * fifteen others; the plan has to say it as work — which page, for which query, how much demand.
 * Only for demand the audit accepted and a new page its own data does not argue against: a
 * cluster with a candidate page, an overlap or a shared intent is answered on the page that
 * exists, and saying «create one» next to that would be the report contradicting itself.
 */
const createLandingAction = (
  opportunity: SearchOpportunity,
  search: SearchIntelligenceData,
  clustersById: Map<string, KeywordCluster>,
): Draft | null => {
  if (opportunity.type !== 'create_landing' || opportunity.landing_url !== null) return null;
  const cluster = clustersById.get(opportunity.cluster_id);
  if (cluster === undefined || isUnsupportedCluster(cluster)) return null;
  if (cluster.relevance.status !== 'confirmed' || !cluster.relevance.recommendation_eligible) {
    return null;
  }
  const frequency = opportunity.primary_query_frequency;
  if (frequency < P.landingCreateMinFrequency) return null;
  if (newLandingBlockersOf(cluster, search.intent_relations, clustersById).length > 0) return null;
  return {
    id: `landing_create:${opportunity.id}`,
    tier: DEMAND_MATCH_TIER,
    type: 'landing_create',
    owner: 'seo',
    relevance: 'ranking',
    urls: [],
    title_code: 'client_action.landing.create.title',
    title_params: { cluster: headQueryOf(cluster, opportunity.cluster_label), demand: frequency },
    action_code: 'client_action.landing.create.do',
    action_params: {},
    evidence: [{ code: 'cluster.demand', detail: String(frequency) }],
    confidence: 'medium',
    impact: frequency >= P.materialOverlapFrequency * 10 ? 'high' : 'medium',
    severity: 'medium',
    destructive: false,
    verification_code: 'client_action.landing.create.check',
    source_finding_ids: [],
    source_group_id: null,
    scope_kind: 'site_wide',
    template_label: null,
    affected_pages: 0,
    admission: 'confirmed',
    depends_on_group_ids: [],
    status: 'actionable',
    status_reason_codes: [],
    landing: null,
    metadata: [],
  };
};

/**
 * An overlap the report states repeatedly and answers nowhere. Every confirmed cluster whose
 * landings contend, and which no opportunity already turned into a step, gets one here: the
 * pages, the demand, and the decision somebody has to make. A finding that exists without an
 * action is the shape of defect this layer was built to make impossible.
 */
const overlapActions = (search: SearchIntelligenceData, covered: Set<string>): Draft[] => {
  const clustersById = new Map(search.clusters.map((cluster) => [cluster.cluster_id, cluster]));
  return search.clusters
    .filter((cluster) => cluster.relevance.status === 'confirmed')
    .filter((cluster) => !isUnsupportedCluster(cluster))
    .filter((cluster) => !covered.has(cluster.cluster_id))
    .filter((cluster) => {
      const risk = cluster.cannibalization;
      return risk !== null && risk.urls.length >= 2;
    })
    .filter((cluster) => cluster.demand.primary_query_frequency >= P.materialOverlapFrequency)
    .sort(
      (a, b) =>
        b.demand.primary_query_frequency - a.demand.primary_query_frequency ||
        (a.cluster_id < b.cluster_id ? -1 : 1),
    )
    .map((cluster) => {
      const risk = cluster.cannibalization!;
      const observed = risk.kind === 'observed_cannibalization';
      const decision = preferredLandingOf(
        search.intent_relations,
        clustersById,
        cluster.cluster_id,
      );
      const resolved = decision.preferred !== null;
      const candidates = sortedUnique(canonicalCandidatesOf(cluster));
      return {
        id: `overlap:${cluster.cluster_id}`,
        tier: DEMAND_MATCH_TIER,
        type: resolved ? ('landing_consolidation' as const) : ('landing_decision' as const),
        owner: 'seo' as const,
        relevance: 'ranking' as const,
        urls: resolved ? [decision.preferred!, ...decision.secondary] : candidates,
        title_code: resolved
          ? 'client_action.landing.consolidate.title'
          : 'client_action.landing.decide.title',
        title_params: { cluster: headQueryOf(cluster, cluster.label) },
        action_code: resolved
          ? 'client_action.landing.consolidate.do'
          : 'client_action.landing.decide.do',
        action_params: {},
        evidence: [
          {
            code: observed ? 'cannibalization.observed' : 'cannibalization.landing_overlap_risk',
            detail: risk.reason_codes.join('+') || null,
          },
          { code: 'cluster.demand', detail: String(cluster.demand.primary_query_frequency) },
        ],
        /**
         * The conflict itself is measured off the crawl: two of the site's own pages map to one
         * cluster with close scores. What is open is which of them should win — and that is
         * exactly what the action asks for. Treating the whole thing as low confidence buried
         * the audit's most repeated conclusion under cosmetic work.
         */
        confidence: (observed || risk.reason_codes.includes('multiple_ranking_urls')
          ? 'high'
          : 'medium') as ClientActionLevel,
        impact: (cluster.demand.primary_query_frequency >= P.materialOverlapFrequency * 10
          ? 'high'
          : 'medium') as ClientActionLevel,
        severity: 'medium' as const,
        destructive: resolved,
        verification_code: resolved
          ? 'client_action.landing.consolidate.check'
          : 'client_action.landing.decide.check',
        source_finding_ids: [],
        source_group_id: null,
        scope_kind: 'pages' as const,
        template_label: null,
        affected_pages: resolved ? 1 + decision.secondary.length : candidates.length,
        admission: 'confirmed' as const,
        depends_on_group_ids: [],
        status: (resolved ? 'actionable' : 'needs_review') as ClientActionStatus,
        status_reason_codes: resolved ? [] : decision.blockers,
        landing: {
          preferred_url: decision.preferred,
          secondary_urls: decision.secondary,
          candidate_urls: candidates,
          cluster_labels: [cluster.label],
          reason_codes: risk.reason_codes,
          blocker_codes: decision.blockers,
        },
        metadata: [],
      };
    });
};

/**
 * A measured difference against the Top pages the audit actually read. It is content work on a
 * named page: a gap without a page to put it on is a fact about the market, not a task.
 */
const gapAction = (gap: CompetitiveGap): Draft | null => {
  if (gap.target_url === null) return null;
  const impact: ClientActionLevel =
    gap.severity === 'high' ? 'medium' : gap.severity === 'medium' ? 'low' : 'low';
  return {
    id: `gap:${gap.id}`,
    tier: GAP_TIERS[gap.dimension],
    type: 'content',
    owner: 'content',
    relevance: 'ranking',
    urls: [gap.target_url],
    title_code: 'client_action.gap.title',
    title_params: {
      factor_code: `gap.factor.${gap.factor}`,
      present: gap.competitor_present,
      total: gap.competitor_count,
    },
    action_code: gap.recommendation_code,
    action_params: {},
    evidence: [
      {
        code: 'competitor.prevalence',
        detail: `${gap.competitor_present}/${gap.competitor_count}`,
      },
    ],
    confidence: gap.confidence >= 0.7 ? 'medium' : 'low',
    impact,
    severity: gap.severity === 'high' ? 'medium' : 'low',
    destructive: false,
    verification_code: 'client_action.gap.check',
    source_finding_ids: [],
    source_group_id: null,
    scope_kind: 'pages',
    template_label: null,
    affected_pages: 1,
    admission: 'confirmed',
    depends_on_group_ids: [],
    status: 'actionable',
    status_reason_codes: [],
    landing: null,
    metadata: [],
  };
};

/**
 * One decision per pair of pages, not one per cluster. The same two landings contended for five
 * clusters in the audit that prompted this layer, and the plan of work printed five almost
 * identical rows — the reader sees repetition and the SEO specialist still has one decision to
 * make. Merging by the pages the decision is about says it once, with every cluster it settles.
 *
 * The merged action is the most conservative of its members: nothing is presented as a move
 * while any cluster on the same two pages still needs somebody to choose.
 */
const mergeLandingActions = (actions: Draft[]): Draft[] => {
  const groups = new Map<string, Draft[]>();
  const rest: Draft[] = [];
  for (const action of actions) {
    if (action.landing === null) {
      rest.push(action);
      continue;
    }
    const key = sortedUnique(
      (action.landing.candidate_urls.length > 0 ? action.landing.candidate_urls : action.urls).map(
        normalize,
      ),
    ).join('|');
    groups.set(key, [...(groups.get(key) ?? []), action]);
  }

  const collapseEvidence = (entries: ClientActionEvidence[]): ClientActionEvidence[] => {
    const out = new Map<string, ClientActionEvidence>();
    for (const entry of entries) {
      const existing = out.get(entry.code);
      if (existing === undefined) {
        out.set(entry.code, entry);
        continue;
      }
      const left = Number(existing.detail ?? NaN);
      const right = Number(entry.detail ?? NaN);
      if (!Number.isNaN(left) && !Number.isNaN(right) && right > left) out.set(entry.code, entry);
    }
    return [...out.values()];
  };

  const LEVEL_ORDER: ClientActionLevel[] = ['low', 'medium', 'high'];
  const strongest = (values: ClientActionLevel[]): ClientActionLevel =>
    values.sort((a, b) => LEVEL_ORDER.indexOf(b) - LEVEL_ORDER.indexOf(a))[0] ?? 'low';

  const merged = [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([, members]) => {
      if (members.length === 1) return members[0]!;
      const undecided = members.find((member) => member.type === 'landing_decision');
      const resolved = members.find((member) => member.type === 'landing_consolidation');
      const separating = members.some((member) => member.type === 'landing_separation');
      const lead = undecided ?? (resolved !== undefined && !separating ? resolved : members[0]!);
      const clusters = sortedUnique(
        members.flatMap((member) => member.landing?.cluster_labels ?? []),
      );
      const named = clusters.slice(0, P.maxClusterLabels);
      return {
        ...lead,
        id: `landing_pair:${members.map((member) => member.id).sort()[0]}`,
        impact: strongest(members.map((member) => member.impact)),
        confidence: strongest(members.map((member) => member.confidence)),
        title_params: {
          ...lead.title_params,
          cluster:
            clusters.length > named.length
              ? `${named.join(', ')} (+${clusters.length - named.length})`
              : named.join(', '),
        },
        // One line of evidence per kind. Seven clusters on one pair of pages produced seven
        // "частотность головного запроса" rows saying the same thing about the same decision;
        // the strongest demand is the one that matters to whoever makes it.
        evidence: collapseEvidence(members.flatMap((member) => member.evidence)),
        landing: { ...lead.landing!, cluster_labels: clusters },
      };
    });

  return [...rest, ...merged];
};

// ── The layer ──────────────────────────────────────────────────────────────────

/**
 * One normalized list of everything the report tells the reader to do, built from what the
 * audit already measured. Every client section reads from it, so a task cannot be `actionable`
 * on one page and a question on another, and a task the audit withheld cannot reappear
 * somewhere that never heard about the withholding.
 *
 * It is a view over stored data, recomputed on open like `reportFactsOf` — nothing here is a
 * second analysis, and nothing is asked of a model.
 */
export function clientActionsOf(result: AuditResult): ClientActionLayer {
  const findingsById = new Map(result.findings.map((finding) => [finding.id, finding] as const));
  const search = result.search_intelligence.data;
  const clustersById = new Map(
    (search?.clusters ?? []).map((cluster) => [cluster.cluster_id, cluster] as const),
  );
  const clustersByLabel = new Map(
    (search?.clusters ?? []).map((cluster) => [cluster.label, cluster] as const),
  );

  const drafts: Draft[] = [];

  const grouped = new Set<string>();
  for (const group of result.action_plan.groups) {
    const findings = group.finding_ids
      .map((id) => findingsById.get(id))
      .filter((finding): finding is Finding => finding !== undefined);
    if (findings.length === 0) continue;
    for (const finding of findings) grouped.add(finding.id);
    drafts.push(groupAction(group, findings));
  }
  drafts.push(...ungroupedActions(result.findings.filter((finding) => !grouped.has(finding.id))));

  for (const page of result.content.data?.pages ?? []) {
    const action = metadataActionOf(page, clustersByLabel);
    if (action !== null) drafts.push(action);
  }

  const coveredClusters = new Set<string>();
  if (search !== null) {
    for (const opportunity of result.opportunities) {
      const action =
        opportunityAction(opportunity, search, clustersById) ??
        createLandingAction(opportunity, search, clustersById);
      if (action === null) continue;
      coveredClusters.add(opportunity.cluster_id);
      drafts.push(action);
    }
    drafts.push(...overlapActions(search, coveredClusters));
  }

  for (const gap of result.competitor_intelligence.data?.gaps ?? []) {
    const action = gapAction(gap);
    if (action !== null) drafts.push(action);
  }

  /**
   * The analyst's ranks enter here and nowhere else. A priority is attached to the group its
   * own evidence matched, so it names a task rather than a subject; the number it carries then
   * separates two tasks the measurements score identically. It cannot lift a task over one the
   * measurements rank higher — that is what made the executive list and the plan of work
   * disagree about the same four tasks (review § 4.1).
   */
  const analystRankByGroup = new Map<string, number>();
  for (const priority of result.strategic_analysis.data?.priorities ?? []) {
    if (priority.group_id === null) continue;
    const known = analystRankByGroup.get(priority.group_id);
    if (known === undefined || priority.rank < known) {
      analystRankByGroup.set(priority.group_id, priority.rank);
    }
  }

  const pageTypeByUrl = new Map<string, PageType>();
  for (const page of result.page_inventory.pages) {
    for (const url of [page.url, page.final_url, page.normalized_url]) {
      pageTypeByUrl.set(normalize(url), page.page_type);
    }
  }
  const weightOfUrl = (url: string): number => {
    const type = pageTypeByUrl.get(normalize(url));
    return type === undefined ? UNKNOWN_PAGE_WEIGHT : (P.pageKindWeight[type] ?? 1);
  };
  const pageWeightOf = (urls: readonly string[]): number =>
    urls.length === 0 ? UNKNOWN_PAGE_WEIGHT : Math.max(...urls.map(weightOfUrl));

  const { windowBeforeIndexing } = searchIndexVerdictOf(search?.index);
  const scored = splitContentByPageKind(mergeLandingActions(drafts), weightOfUrl).map((draft) => {
    const urgencyReason = urgencyOf(draft, windowBeforeIndexing);
    return {
      ...draft,
      urgent: urgencyReason !== null,
      urgency_reason: urgencyReason,
      priority: priorityOf(draft),
      analyst_rank:
        draft.source_group_id === null
          ? null
          : (analystRankByGroup.get(draft.source_group_id) ?? null),
    };
  });

  /**
   * Urgent work first, then the SEO order, then priority inside a level, then the analyst's own
   * order among equals, then the id so two runs agree. A tracking tag is level 0: it is not a
   * ranking factor, but every day without it is data that can never be collected afterwards.
   */
  const ordered = [...scored].sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    if (a.tier !== b.tier) return a.tier - b.tier;
    const weight = pageWeightOf(b.urls) - pageWeightOf(a.urls);
    if (weight !== 0) return weight;
    if (a.priority !== b.priority) return b.priority - a.priority;
    const left = a.analyst_rank ?? Number.MAX_SAFE_INTEGER;
    const right = b.analyst_rank ?? Number.MAX_SAFE_INTEGER;
    if (left !== right) return left - right;
    return a.id < b.id ? -1 : 1;
  });

  const hasPoorFieldData = (action: { source_finding_ids: string[] }): boolean =>
    action.source_finding_ids.some((id) => {
      const finding = findingsById.get(id);
      return finding !== undefined && hasFieldEvidence(finding);
    });

  const actions: ClientAction[] = ordered.map((action, index) => ({
    ...action,
    rank: index + 1,
    horizon: action.urgent ? 'now' : seoHorizonOf(action, hasPoorFieldData(action)),
  }));

  return { version: CLIENT_ACTIONS_VERSION, actions };
}

/** Everything a developer can be handed as written — the whole of the brief, and only it. */
export const developerActionsOf = (layer: ClientActionLayer): ClientAction[] =>
  layer.actions.filter((action) => action.owner === 'developer' && action.status === 'actionable');

// ── Gates over the layer ───────────────────────────────────────────────────────

/**
 * `developer_task_evidence_supported`: nothing a developer is told to do may rest on semantics
 * the audit itself calls unconfirmed. The shape this catches is the one that reached a client:
 * "rename this working landing after a cluster whose result page we never checked".
 */
export function developerTaskEvidenceViolationsOf(result: AuditResult): string[] {
  return clientActionsOf(result)
    .actions.filter((action) => action.owner === 'developer' && action.status === 'actionable')
    .flatMap((action) => [
      ...action.metadata
        .filter((entry) => entry.blocker_codes.length > 0 || entry.proposed === null)
        .map(
          (entry) => `${action.id}:${entry.field}:${entry.blocker_codes.join('+') || 'no_wording'}`,
        ),
      ...(action.destructive && action.confidence === 'low'
        ? [`${action.id}:destructive_on_low_confidence`]
        : []),
    ]);
}

/**
 * `metadata_action_single_state`: one page, one answer about its Title and H1. A card that asks
 * for a rewrite and states "Title и H1 не менять" three lines below is not a card an executor
 * can act on, and it is what the page plan and the supporting-content block used to produce
 * side by side.
 */
export function metadataStateViolationsOf(result: AuditResult): string[] {
  const violations: string[] = [];
  const byPage = new Map<string, number>();
  for (const action of clientActionsOf(result).actions) {
    if (action.type !== 'metadata') continue;
    for (const entry of action.metadata) {
      const key = `${entry.url}:${entry.field}`;
      byPage.set(key, (byPage.get(key) ?? 0) + 1);
      if (action.status === 'actionable' && entry.proposed === null) {
        violations.push(`${key}:actionable_without_wording`);
      }
      if (action.status !== 'actionable' && entry.proposed !== null) {
        violations.push(`${key}:wording_on_${action.status}`);
      }
      // The same demand cannot both name the page and be handed to supporting content.
      const page = (result.content.data?.pages ?? []).find((row) => row.url === entry.url);
      const supporting = new Set(
        (page?.plan?.supporting_content ?? []).map((row) => row.cluster_label),
      );
      for (const label of entry.clusters) {
        if (supporting.has(label)) violations.push(`${key}:${label}:named_and_supporting`);
      }
    }
  }
  for (const [key, count] of byPage) {
    if (count > 1) violations.push(`${key}:${count}_states`);
  }
  return violations;
}

/**
 * `consolidation_action_complete`: "оставить одну посадочную" is only an instruction when the
 * report says which one. Without a preferred page the action must be the decision itself, and
 * it must name the pages somebody is deciding between.
 */
export function consolidationViolationsOf(result: AuditResult): string[] {
  return clientActionsOf(result).actions.flatMap((action) => {
    if (action.landing === null) return [];
    const out: string[] = [];
    if (action.type === 'landing_consolidation') {
      if (action.landing.preferred_url === null) out.push(`${action.id}:no_preferred_url`);
      if (action.landing.secondary_urls.length === 0) out.push(`${action.id}:no_secondary_url`);
      if (action.status !== 'actionable') out.push(`${action.id}:consolidation_not_actionable`);
    }
    if (action.type === 'landing_decision') {
      if (action.status === 'actionable') out.push(`${action.id}:decision_stated_as_task`);
      if (action.landing.candidate_urls.length === 0) out.push(`${action.id}:no_candidates`);
      if (action.destructive) out.push(`${action.id}:destructive_without_decision`);
    }
    if (action.type === 'landing_clarification' || action.type === 'landing_separation') {
      // Telling two pages apart moves nothing; it must never be stated as a redirect.
      if (action.destructive) out.push(`${action.id}:destructive_clarification`);
      if (action.landing.candidate_urls.length < 2 && action.status === 'actionable') {
        out.push(`${action.id}:clarification_without_two_pages`);
      }
    }
    return out;
  });
}

/**
 * `developer_brief_covers_critical_findings`: a measured, high-impact developer problem cannot
 * be missing from the brief because it did not come from a page plan. The brief that shipped
 * held one metadata guess and neither of the two speed defects the same report called urgent.
 */
export function developerCoverageViolationsOf(result: AuditResult): string[] {
  const layer = clientActionsOf(result);
  const covered = new Set(developerActionsOf(layer).flatMap((action) => action.source_finding_ids));
  return result.findings
    .filter((finding) => finding.effort.who === 'dev')
    .filter((finding) => finding.severity === 'critical' || finding.severity === 'high')
    .filter((finding) => finding.confidence !== 'low')
    .filter((finding) => !covered.has(finding.id))
    .map((finding) => `${finding.code}:${finding.id}`);
}

/**
 * `high_overlap_has_next_action`: a semantic overlap the report states seven times is the
 * audit's own main conclusion. Leaving it as a diagnostic table — which is what happened — is
 * the report declining to finish its own sentence.
 */
export function analystActionLossViolationsOf(result: AuditResult): string[] {
  const covered = new Set(
    clientActionsOf(result)
      .actions.filter((action) => action.status !== 'withheld')
      .flatMap((action) => action.source_finding_ids),
  );
  return result.findings
    .filter((finding) => finding.provenance.produced_by.startsWith('analyzer:'))
    .filter((finding) => finding.severity === 'critical' || finding.severity === 'high')
    .filter((finding) => !covered.has(finding.id))
    .map((finding) => `deterministic_action_lost:${finding.code}`);
}

export function overlapActionViolationsOf(result: AuditResult): string[] {
  const search = result.search_intelligence.data;
  if (search === null) return [];
  const layer = clientActionsOf(result);
  const addressed = new Set(
    layer.actions
      .filter((action) => action.landing !== null && action.status !== 'withheld')
      .flatMap((action) => action.landing!.cluster_labels),
  );
  return (
    search.clusters
      .filter((cluster) => cluster.relevance.status === 'confirmed')
      // Demand nobody may act on is owed no action: the overlap stays in the research tables.
      .filter((cluster) => !isUnsupportedCluster(cluster))
      .filter((cluster) => (cluster.cannibalization?.urls.length ?? 0) >= 2)
      .filter((cluster) => cluster.demand.primary_query_frequency >= P.materialOverlapFrequency)
      .filter((cluster) => !addressed.has(cluster.label))
      .map((cluster) => `${cluster.cluster_id}:${cluster.label}`)
  );
}
