import {
  opportunityInvariantViolations,
  searchCoverageScopeOf,
  serpMeasurementOf,
  serpSelectionMeasured,
  canonicalCandidatesOf,
  isUnsupportedCluster,
} from '@scanner/report-schema';
import type {
  AuditResult,
  DiscoveredCompetitor,
  KeywordCluster,
  SearchIntelligenceData,
  SearchOpportunity,
} from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { formatReportDate } from './formatDate.js';
import { takeRendered, type Rendered } from './renderedScope.js';

export type SearchMetricView = { key: string; label: string; value: string; hint: string | null };

export type SearchClusterView = {
  id: string;
  label: string;
  primaryKeyword: string;
  /** Provider frequency, formatted. Never relabelled as traffic or visitors (CP3 § 9). */
  frequency: string;
  frequencyMetricLabel: string;
  keywordCount: number;
  demandLevel: string;
  demandLevelLabel: string;
  demandIndex: string;
  intent: string;
  intentLabel: string;
  trendLabel: string | null;
  landingUrl: string | null;
  /** `/ru/video-iz-foto` — what a reader can hold in their head. Full URL stays in evidence. */
  landingPath: string | null;
  landingLabel: string;
  /** The best candidate the mapper would not commit to, stated as a candidate, never a landing. */
  candidateLabel: string | null;
  /** The same candidates as paths, and how many more the label summarised as «+N». */
  candidatePaths: string[];
  candidateMore: number;
  landingStatus: string;
  positionLabel: string;
  bestRank: number | null;
  coverage: string;
  coverageLabel: string;
  opportunityLevel: string | null;
  opportunityLabel: string | null;
  /** The confirmation ladder: `confirmed` / `ambiguous` / `rejected`. */
  relevanceStatus: string;
  relevanceLabel: string;
  relevanceConfidence: string;
  recommendationEligible: boolean;
  relevanceSignals: string[];
  relevanceBlockers: string[];
  representativeQueries: string[];
  relatedKeywords: { query: string; frequency: string }[];
  rankingUrls: string[];
  topDomains: { domain: string; rank: number }[];
  mappingEvidence: { label: string; detail: string | null }[];
  coverageReasons: string[];
  /** Set when several of the site's pages are candidates for this cluster. */
  overlap: { kind: string; title: string; explanation: string; urls: string[] } | null;
};

export type SearchOpportunityView = {
  id: string;
  clusterLabel: string;
  level: string;
  levelLabel: string;
  score: number;
  /** Raw code, kept next to the label so the developer brief can look up its own texts. */
  type: string;
  typeLabel: string;
  actionLabel: string;
  effortLabel: string;
  reasons: string[];
  landingUrl: string | null;
  landingPath: string | null;
  positionLabel: string;
  frequency: string;
  /** Named, explainable inputs; `known: false` where the audit did not measure the input. */
  components: { code: string; label: string; value: string; known: boolean }[];
  capLabels: string[];
};

export type SearchCompetitorView = {
  domain: string;
  appearances: number;
  clusters: number;
  bestRank: number;
  avgRank: string;
};

/**
 * The overlap table counts across every cluster the audit holds — confirmed or not — because
 * `summary.landing_overlap_risks` does. Printing the risks of the forty confirmed clusters the
 * table happens to show, under a number counted over all hundred and two, was the shape of the
 * inconsistency R1 removes.
 */
export type SearchOverlapView = {
  /** Clusters where several of the site's pages are candidates. */
  riskTotal: number;
  /** Clusters where two of the site's URLs were actually seen ranking. */
  observedTotal: number;
  /** Both totals in words, so the sentence beside a truncated table names what it counted. */
  totalsLabel: string;
  explanation: string | null;
};

/**
 * R4 on the page. One row per compared pair of clusters, and the section's whole job is to
 * keep three things apart that a reader would otherwise merge into "duplicate pages":
 *
 * — «Риск пересечения посадочных»: two of *our* pages could answer one cluster. Read off the
 *   crawl. The engine may never have been asked.
 * — «Каннибализация видна в выдаче»: two of *our* URLs were actually seen for one cluster.
 * — «Один поисковый интент»: the engine answers two *clusters* with the same result pages,
 *   so a second landing is unlikely to earn its place — true whether the site has two pages
 *   for them, one, or none.
 *
 * The numbers a reader does not need are in the drill-down, not on the row: nobody has to know
 * what a Jaccard is to read "8 of 10 result URLs are the same", and nobody should have to take
 * "one intent" on trust either.
 */
export type SearchIntentPairView = {
  key: string;
  clusterA: string;
  clusterB: string;
  status: string;
  statusLabel: string;
  statusExplanation: string;
  confidenceLabel: string;
  /** «8 общих URL из 10 сравнённых» — the overlap in words. */
  overlapLabel: string;
  /** The shared result URLs, shortened for the page; the full list stays in evidence. */
  sharedUrls: string[];
  /** Ratios and counts, for the reader who wants to check the verdict. */
  technical: { label: string; value: string }[];
  /** Why no verdict was reached, in the reader's words. Empty on a pair that reached one. */
  blockers: string[];
  /** Our own pages the recommendation is about, as paths. */
  landingPaths: string[];
  /**
   * One state for the pair's landings, and the only thing the row says about them: a reason
   * "no landing mapped" next to a URL was two readings of one record.
   */
  landingState: 'both' | 'shared_page' | 'one_side' | 'none';
  landingStateLabel: string;
  actionLabel: string;
  actionReasons: string[];
  /** R10 corroboration, stated as its own sentence and never merged with the SERP evidence. */
  queries: { a: string[]; b: string[] };
  collectedAtLabel: string | null;
};

export type SearchIntentView = {
  /** False on an audit written before `serp_intent@1`: no pair was ever compared. */
  measured: boolean;
  sharedTotal: number;
  separateTotal: number;
  insufficientTotal: number;
  /** The three totals in one sentence, so a truncated table names what it counted. */
  totalsLabel: string;
  /** Pairs with no verdict are one sentence, not rows that each say "no decision". */
  unresolvedLabel: string | null;
  explanation: string;
  pairs: SearchIntentPairView[];
};

export type SearchProviderView = {
  key: string;
  label: string;
  requested: number;
  executed: number;
  cacheHits: number;
  failures: number;
  costLabel: string;
};

/**
 * What this run actually cost, separated from what the data cost. A cached audit reporting
 * "12 requests · 0 executed · ≈0 ₽" is true about the run and misleading about the evidence,
 * which was paid for earlier (polish § 10).
 */
export type SearchCostView = {
  requested: number;
  executed: number;
  cacheHits: number;
  costLabel: string;
  collectedEarlierLabel: string | null;
  provenanceNote: string;
  /**
   * The qualifier that used to live inside the money column and broke it one letter per line.
   * The number stays in the table; the caveat is stated once beneath it.
   */
  estimateNote: string;
};

export type SearchView = {
  available: boolean;
  /** Why the section is empty, when it is. Never rendered as "no demand" (CP3 § 34). */
  unavailableLabel: string | null;
  statusLabel: string;
  market: string;
  region: string;
  engine: string;
  language: string;
  collectedAtLabel: string | null;
  freshnessNote: string | null;
  /** Whether result pages were measured, and the stated cause when they were not. */
  serp: {
    state: 'measured' | 'partial' | 'not_measured';
    reasonLabel: string | null;
    line: string;
  };
  coverageScore: {
    /** `null` when the evidence was insufficient — rendered as a sentence, never as 0. */
    value: number | null;
    stateLabel: string;
    sufficiencyNote: string | null;
    version: string;
    /** What the number is called. On a sampled crawl it names the sample, not the site. */
    scopeLabel: string;
    denominatorNote: string;
    /** The sampling caveat, and `null` on a crawl broad enough not to need one. */
    scopeNote: string | null;
    breakdown: { label: string; detail: string }[];
    exclusions: { label: string; detail: string }[];
  } | null;
  metrics: SearchMetricView[];
  /** Full populations. Derived counters read these; nothing renders them directly. */
  clusters: SearchClusterView[];
  /** Clusters whose relevance was not confirmed. Research evidence, never a recommendation. */
  unconfirmedClusters: SearchClusterView[];
  opportunities: SearchOpportunityView[];
  competitors: SearchCompetitorView[];
  /** What the report prints, each subset carrying its own declared cut. UI and PDF read this. */
  rendered: {
    clusters: Rendered<SearchClusterView>;
    unconfirmedClusters: Rendered<SearchClusterView>;
    opportunities: Rendered<SearchOpportunityView>;
    overlaps: Rendered<SearchClusterView>;
    intentPairs: Rendered<SearchIntentPairView>;
    competitors: Rendered<SearchCompetitorView>;
  };
  /** The landing-overlap table's own denominators, counted over every cluster. */
  overlap: SearchOverlapView;
  /** R4. Cluster pairs the SERP was asked about, and what it answered. */
  intent: SearchIntentView;
  /**
   * Whether this audit ran the SERP selection bookkeeping at all. A pre-R2 file defaults its
   * counters to zero, and printing that zero would claim a measurement it never made.
   */
  serpSelectionMeasured: boolean;
  providers: SearchProviderView[];
  cost: SearchCostView | null;
  topics: { label: string; confidence: string; sources: string[] }[];
  /**
   * Пять разных знаменателей спроса, подписанные словами. Без легенды читатель видит подряд
   * 58 / 44 / 40 / 36 / 27 и вынужден догадываться, какое число к чему относится.
   */
  denominators: { label: string; value: string; note: string }[];
  seeds: string[];
  methodology: string[];
  budgetNote: string | null;
  relevanceHint: string;
  /** "Не подтверждено: N кластеров", then the examples; the full list stays in the data. */
  unconfirmedSummary: string;
  /** Model versions, kept for the appendix rather than the executive text (polish § 12). */
  modelVersions: { label: string; value: string }[];
};

const formatNumber = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale === 'ru' ? 'ru-RU' : 'en-US').format(value);

const fillTemplate = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

const formatDate = formatReportDate;

/**
 * The name a reader sees for a cluster. The stored `label` is built by joining the queries the
 * clustering put together — «Оживи фото нейросеть оживить фото онлайн» is nothing anybody
 * typed, and an SEO specialist reading it stops trusting the layer. The head query is a real
 * query somebody asked, so it names the row; the cluster's own identity is untouched.
 */
export const clientPhraseLabel = (value: string): string =>
  value.replace(/(^|\s)ии(?=\s|$)/giu, '$1ИИ').replace(/(^|\s)ai(?=\s|$)/giu, '$1AI');

export const clientClusterLabel = (cluster: {
  label: string;
  primary_keyword: string;
  representative_queries?: string[];
}): string => {
  const head = cluster.primary_keyword.trim() || (cluster.representative_queries ?? [])[0] || '';
  if (head === '') return cluster.label;
  const capitalized = head.charAt(0).toUpperCase() + head.slice(1);
  return clientPhraseLabel(capitalized);
};

/** `https://site.tld/ru/video-iz-foto` → `/ru/video-iz-foto`; the host is stated once. */
export const pathOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}`;
    return path === '' ? '/' : path;
  } catch {
    return url;
  }
};

const fill = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

/**
 * "Not found in the checked Top-N" is a different statement from "position 0", and the UI
 * must never collapse the two: a public audit only ever sees the window it paid for
 * (CP3 § 21).
 */
const positionLabelFor = (
  bestRank: number | null,
  notFoundWithinTop: number | null,
  serpChecked: boolean,
  t: Translate,
): string => {
  if (bestRank !== null) return `#${bestRank}`;
  if (!serpChecked) return t('search.position.not_checked');
  // An unrecorded depth is not a depth of zero: «Не найден в Топ-0» states a window nobody
  // checked. Without the number the sentence says what was actually measured.
  if (notFoundWithinTop === null) return t('search.position.not_found_depth_unknown');
  return `${t('search.position.not_found_within')}${notFoundWithinTop}`;
};

/**
 * An opportunity component stores its value twice: `value` as points and `label` as the raw
 * enum member the points came from (`very_high`, `not_found`, `s`). The catalogue that turns
 * each of those domains into Russian already exists — this maps a component to its own.
 */
const COMPONENT_VALUE_KEYS: Record<string, string> = {
  demand: 'search.demand',
  visibility_gap: 'search.visibility',
  landing_coverage: 'search.landing_state',
  technical_readiness: 'search.technical_state',
  effort: 'search.effort',
  final_priority: 'search.opportunity',
};

const componentValue = (code: string, label: string, known: boolean, t: Translate): string => {
  if (!known) return t('search.component.unknown');
  const prefix = COMPONENT_VALUE_KEYS[code];
  return prefix === undefined ? label : t(`${prefix}.${label}`, label);
};

/**
 * How much of each list the report prints. They live here and nowhere else: a component that
 * cuts a list again would put a second, undeclared denominator on the page (R1).
 */
const CLUSTER_LIMIT = 12;
const UNCONFIRMED_LIMIT = 5;
const OPPORTUNITY_LIMIT = 10;
const OVERLAP_LIMIT = 12;
const INTENT_PAIR_LIMIT = 12;
const SERP_COMPETITOR_LIMIT = 12;

/**
 * A landing signal's `detail` is usually the matched text — a Title, an H1, a slug — which
 * reads as itself. `page_type_intent` is the exception: its detail is the page-type code, and
 * the drill-down printed it verbatim ("Тип страницы соответствует намерению — landing").
 */
const signalDetail = (code: string, detail: string | null, t: Translate): string | null => {
  if (detail === null || detail.trim() === '') return detail;
  if (code !== 'page_type_intent') return detail;
  const label = t(`page_type.${detail}`, '');
  return label === '' ? detail : label;
};

/**
 * How the SERP budget was spent, in the report's own words. The audit buys result pages for a
 * bounded set of clusters, so "не найден в Топ-50" is a statement about the clusters it
 * checked and about nothing else — which only holds up if the report also prints how many
 * clusters that was, and what it did with the rest (R2).
 */
const serpCoverageLines = (
  summary: SearchIntelligenceData['summary'],
  counts: { checked: number; confirmed: number },
  measured: boolean,
  t: Translate,
  n: (value: number) => string,
): string[] => {
  if (!measured) return [];

  const listed = (rows: { code: string; clusters: number }[], prefix: string): string =>
    rows.map((row) => `${t(`${prefix}.${row.code}`, row.code)} — ${n(row.clusters)}`).join('; ');
  const sum = (rows: { clusters: number }[]): number =>
    rows.reduce((total, row) => total + row.clusters, 0);

  const unchecked = counts.confirmed - counts.checked;
  const lines = [
    `${t('search.method.serp_coverage')} ${n(counts.checked)} ${t('search.method.of')} ${n(counts.confirmed)}.`,
  ];
  // The per-reason breakdowns are printed only when they add up to the same population; the
  // stored reasons also count clusters that were never confirmed.
  if (summary.serp_selection.length > 0 && sum(summary.serp_selection) === counts.checked) {
    lines.push(
      `${t('search.method.serp_selection')} ${listed(summary.serp_selection, 'search.serp_selection')}.`,
    );
  }
  if (unchecked > 0) {
    lines.push(
      sum(summary.serp_skipped_reasons) === unchecked
        ? `${t('search.method.serp_skipped')} ${n(unchecked)} — ${listed(summary.serp_skipped_reasons, 'search.serp_skipped')}.`
        : `${t('search.method.serp_skipped')} ${n(unchecked)}.`,
    );
  }
  return lines;
};

const emptyRendered = { items: [], scope: { total: 0, shown: 0, truncated: false, label: null } };

export function buildSearchView(result: AuditResult, t: Translate, locale: string): SearchView {
  const section = result.search_intelligence;
  const data: SearchIntelligenceData | null = section.data;

  const empty: SearchView = {
    available: false,
    unavailableLabel:
      section.reason_code === undefined
        ? t('search.unavailable')
        : t(`reason.${section.reason_code}`),
    statusLabel: t(`status.${section.status}`),
    market: '—',
    region: '—',
    engine: '—',
    language: '—',
    collectedAtLabel: null,
    freshnessNote: null,
    coverageScore: null,
    metrics: [],
    clusters: [],
    unconfirmedClusters: [],
    opportunities: [],
    competitors: [],
    serp: { state: 'not_measured', reasonLabel: null, line: '' },
    rendered: {
      clusters: emptyRendered,
      unconfirmedClusters: emptyRendered,
      opportunities: emptyRendered,
      overlaps: emptyRendered,
      intentPairs: emptyRendered,
      competitors: emptyRendered,
    },
    overlap: { riskTotal: 0, observedTotal: 0, totalsLabel: '', explanation: null },
    intent: {
      measured: false,
      sharedTotal: 0,
      separateTotal: 0,
      insufficientTotal: 0,
      totalsLabel: '',
      unresolvedLabel: null,
      explanation: t('search.intent.explain'),
      pairs: [],
    },
    serpSelectionMeasured: false,
    providers: [],
    cost: null,
    denominators: [],
    topics: [],
    seeds: [],
    methodology: [],
    budgetNote: null,
    relevanceHint: t('search.relevance.hint'),
    unconfirmedSummary: '',
    modelVersions: [],
  };

  if (data === null) return empty;

  const n = (value: number): string => formatNumber(value, locale);
  const scope = searchCoverageScopeOf(result);

  const serpByCluster = new Map<string, typeof data.serp>();
  for (const query of data.serp) {
    if (query.cluster_id === null) continue;
    serpByCluster.set(query.cluster_id, [...(serpByCluster.get(query.cluster_id) ?? []), query]);
  }

  const opportunityById = new Map(
    data.opportunities.map((opportunity) => [opportunity.cluster_id, opportunity] as const),
  );

  const clusterView = (cluster: KeywordCluster): SearchClusterView => {
    const serp = serpByCluster.get(cluster.cluster_id) ?? [];
    const opportunity = opportunityById.get(cluster.cluster_id);
    const landing = cluster.landing;

    const topDomains = serp
      .flatMap((query) => query.results.slice(0, 5))
      .map((entry) => ({ domain: entry.domain, rank: entry.rank }))
      .slice(0, 10);

    // A URL is printed as the landing only where the mapper committed to one; an ambiguous or
    // unconfident candidate next to "нет посадочной" read as a page that both exists and does not.
    const committed =
      landing !== null && (landing.status === 'primary' || landing.status === 'secondary_only');
    const landingUrl = committed
      ? (landing.primary_url ?? landing.secondary_urls[0] ?? null)
      : null;
    const candidates = canonicalCandidatesOf(cluster);
    const candidatePaths = committed ? [] : candidates.slice(0, 3).map(pathOf);
    const landingLabel =
      landing === null || landing.status === 'none'
        ? t('search.landing.none')
        : landing.status === 'ambiguous'
          ? t('search.landing.ambiguous')
          : landing.status === 'no_confident_landing'
            ? t('search.landing.no_confident_landing')
            : (landing.primary_url ?? landing.secondary_urls[0] ?? t('search.landing.none'));

    const risk = cluster.cannibalization;

    return {
      id: cluster.cluster_id,
      label: clientClusterLabel(cluster),
      primaryKeyword: cluster.primary_keyword,
      frequency: n(cluster.demand.primary_query_frequency),
      frequencyMetricLabel: t('search.metric.frequency'),
      keywordCount: cluster.demand.keyword_count,
      demandLevel: cluster.demand.level,
      demandLevelLabel: t(`search.demand.${cluster.demand.level}`),
      demandIndex: n(cluster.demand.cluster_demand_index),
      intent: cluster.intent,
      intentLabel: t(`search.intent.${cluster.intent}`),
      trendLabel: cluster.dynamics === null ? null : t(`search.trend.${cluster.dynamics.trend}`),
      landingUrl,
      landingPath: landingUrl === null ? null : pathOf(landingUrl),
      landingLabel,
      candidateLabel:
        candidatePaths.length === 0
          ? null
          : fill(t('search.landing.candidate'), {
              path:
                candidates.length > candidatePaths.length
                  ? `${candidatePaths.join(', ')} +${candidates.length - candidatePaths.length}`
                  : candidatePaths.join(', '),
            }),
      candidatePaths,
      candidateMore: candidates.length - candidatePaths.length,
      landingStatus: landing?.status ?? 'none',
      positionLabel: positionLabelFor(
        cluster.best_rank,
        cluster.not_found_within_top,
        cluster.serp_queries.length > 0,
        t,
      ),
      bestRank: cluster.best_rank,
      coverage: cluster.coverage,
      coverageLabel: t(`search.coverage.${cluster.coverage}`),
      opportunityLevel: opportunity?.level ?? null,
      opportunityLabel:
        opportunity === undefined ? null : t(`search.opportunity.${opportunity.level}`),
      relevanceStatus: cluster.relevance.status,
      relevanceLabel: t(`search.relevance.${cluster.relevance.status}`),
      // A rejected cluster has no confidence worth a number: "Отклонён 0%" reads as a score.
      relevanceConfidence:
        cluster.relevance.status === 'rejected'
          ? ''
          : `${Math.round(cluster.relevance.confidence * 100)}%`,
      recommendationEligible: cluster.relevance.recommendation_eligible,
      relevanceSignals: cluster.relevance.signals.map((signal) =>
        signal.detail === null
          ? t(`search.signal.${signal.code}`, signal.code)
          : `${t(`search.signal.${signal.code}`, signal.code)} — ${signal.detail}`,
      ),
      // The composite blocker says both halves; audits written before it was made exclusive
      // list them all three, which read as the report repeating itself.
      relevanceBlockers: cluster.relevance.blockers
        .filter(
          (code) =>
            !(
              code === 'intent_unknown' &&
              cluster.relevance.blockers.includes('unknown_intent_without_product_signal')
            ),
        )
        .map((code) => t(`search.blocker.${code}`, ''))
        .filter((label) => label !== ''),
      representativeQueries: cluster.representative_queries,
      relatedKeywords: data.keywords
        .filter((keyword) => keyword.cluster_id === cluster.cluster_id)
        .slice(0, 12)
        .map((keyword) => ({ query: keyword.query, frequency: n(keyword.frequency) })),
      rankingUrls: cluster.ranking_urls,
      topDomains,
      mappingEvidence:
        landing === null
          ? []
          : landing.signals.map((signal) => ({
              label: t(`search.signal.${signal.code}`, signal.code),
              detail: signalDetail(signal.code, signal.detail, t),
            })),
      coverageReasons: cluster.coverage_reasons.map((code) => t(`search.reason.${code}`, code)),
      overlap:
        risk === null
          ? null
          : {
              kind: risk.kind,
              title:
                risk.kind === 'observed_cannibalization'
                  ? t('search.coverage.observed_cannibalization')
                  : t('search.overlap.title'),
              explanation:
                risk.kind === 'observed_cannibalization'
                  ? t('search.overlap.observed_explain')
                  : t('search.overlap.explain'),
              urls: candidates.length >= 2 ? candidates : risk.urls,
            },
    };
  };

  const views = data.clusters.map(clusterView);
  const clusters = views.filter((cluster) => cluster.relevanceStatus === 'confirmed');
  const unconfirmedClusters = views.filter((cluster) => cluster.relevanceStatus !== 'confirmed');
  // Confirmed clusters only, like every other client count: a cluster rejected as a competitor's
  // brand is research evidence and must not reappear here as the site's own overlap.
  const overlaps = clusters.filter((cluster) => cluster.overlap !== null);
  const overlapRisks = overlaps.filter(
    (cluster) => cluster.overlap?.kind === 'landing_overlap_risk',
  );
  const overlapObserved = overlaps.filter(
    (cluster) => cluster.overlap?.kind === 'observed_cannibalization',
  );
  // `serp[].cluster_id` predates the SERP merge; the cluster's own queries are what was checked.
  const checkedClusters = data.clusters.filter(
    (cluster) => cluster.relevance.status === 'confirmed' && cluster.serp_queries.length > 0,
  ).length;
  const confirmedClusters = clusters.length;

  const labelOf = new Map(
    data.clusters.map((cluster) => [cluster.cluster_id, clientClusterLabel(cluster)] as const),
  );
  const serpState = serpMeasurementOf(data);
  const serpReasonLabel =
    data.serp_run.reason === null
      ? null
      : t(`serp.reason.${data.serp_run.reason}`, data.serp_run.reason);
  const intentMeasured = data.versions.serp_intent !== '' && serpState !== 'not_measured';
  const pairCount = (status: string): number =>
    intentPairs.filter((pair) => pair.status === status).length;
  const clusterById = new Map(
    data.clusters.map((cluster) => [cluster.cluster_id, cluster] as const),
  );
  // A pair about demand the semantic layer refused to act on is not advice about the site's pages.
  const intentPairs: SearchIntentPairView[] = data.intent_relations
    .filter(
      (relation) =>
        !isUnsupportedCluster(clusterById.get(relation.cluster_a_id)) &&
        !isUnsupportedCluster(clusterById.get(relation.cluster_b_id)),
    )
    .map((relation) => {
      const evidence = relation.evidence;
      const bothChecked = evidence.serp_checked_a && evidence.serp_checked_b;
      // Ratios over a result page nobody fetched are not 0.00; they are not there.
      const technical: { label: string; value: string }[] = [
        ...(bothChecked
          ? [
              { label: t('search.intent.tech.compared'), value: n(evidence.compared_results) },
              {
                label: t('search.intent.tech.results'),
                value: `${n(evidence.results_a)} / ${n(evidence.results_b)}`,
              },
              { label: t('search.intent.tech.shared_urls'), value: n(evidence.shared_urls.length) },
              {
                label: t('search.intent.tech.url_jaccard'),
                value: evidence.url_jaccard.toFixed(2),
              },
              {
                label: t('search.intent.tech.domain_jaccard'),
                value: evidence.domain_jaccard.toFixed(2),
              },
            ]
          : []),
        {
          label: t('search.intent.tech.intent_agreement'),
          value: t(`search.intent.agreement.${evidence.intent_agreement}`),
        },
        {
          label: t('search.intent.tech.page_type_agreement'),
          value: t(`search.intent.agreement.${evidence.page_type_agreement}`),
        },
      ];
      const recommendation = relation.recommendation;
      const distinctLandings = [...new Set(recommendation.landing_urls)];
      const landingState: SearchIntentPairView['landingState'] =
        distinctLandings.length === 0
          ? 'none'
          : distinctLandings.length >= 2
            ? 'both'
            : recommendation.reason_codes.includes('no_landing_mapped')
              ? 'one_side'
              : 'shared_page';
      const alreadySeparate = recommendation.reason_codes.includes('landings_already_separate');
      return {
        key: `${relation.cluster_a_id}|${relation.cluster_b_id}`,
        clusterA: labelOf.get(relation.cluster_a_id) ?? relation.cluster_a_id,
        clusterB: labelOf.get(relation.cluster_b_id) ?? relation.cluster_b_id,
        status: relation.status,
        statusLabel: t(`search.intent.status.${relation.status}`),
        statusExplanation: t(`search.intent.status_explain.${relation.status}`),
        confidenceLabel: `${Math.round(relation.confidence * 100)}%`,
        overlapLabel: bothChecked
          ? fill(t('search.intent.overlap'), {
              shared: n(evidence.shared_urls.length),
              compared: n(evidence.compared_results),
            })
          : t('search.serp.not_measured_short', 'выдача не проверялась'),
        sharedUrls: evidence.shared_urls.slice(0, 6),
        technical,
        blockers: evidence.blockers
          .map((code) => t(`search.intent.blocker.${code}`, ''))
          .filter((label) => label !== ''),
        landingPaths: distinctLandings.map(pathOf),
        landingState,
        landingStateLabel: t(`search.intent.landing.${landingState}`),
        // "Развести запросы по разным страницам" over pages that already are separate asks for
        // work that is done; the action says what the data says instead.
        actionLabel: alreadySeparate
          ? t('search.intent.action.keep_separate')
          : t(`search.intent.action.${recommendation.action}`),
        // Landing reasons are stated once, by `landingStateLabel`.
        actionReasons: recommendation.reason_codes
          .filter(
            (code) =>
              code !== 'no_landing_mapped' &&
              code !== 'one_landing_serves_both' &&
              code !== 'landings_already_separate',
          )
          .map((code) => t(`search.intent.reason.${code}`, ''))
          .filter((label) => label !== ''),
        queries: { a: evidence.queries_a.slice(0, 4), b: evidence.queries_b.slice(0, 4) },
        collectedAtLabel:
          evidence.collected_at === null ? null : formatDate(evidence.collected_at, locale),
      } satisfies SearchIntentPairView;
    });

  // Audits stored before opportunity@4 can hold "optimize the existing page" with no page;
  // the current pipeline drops those, and a reopened old audit must not print them either.
  const printable = data.opportunities.filter(
    (opportunity) => opportunityInvariantViolations(opportunity).length === 0,
  );
  const serpUnmeasured = serpMeasurementOf(data) === 'not_measured';
  const opportunities: SearchOpportunityView[] = printable.map((opportunity) => {
    // Same ceiling opportunity@4 applies at scoring time, for audits stored before it existed.
    const capped =
      serpUnmeasured &&
      (opportunity.level === 'high' || opportunity.level === 'very_high') &&
      !opportunity.level_caps.includes('coverage_evidence_insufficient');
    const level = capped ? 'medium' : opportunity.level;
    return {
      id: opportunity.id,
      clusterLabel: labelOf.get(opportunity.cluster_id) ?? opportunity.cluster_label,
      level,
      levelLabel: t(`search.opportunity.${level}`),
      score: opportunity.score,
      type: opportunity.type,
      typeLabel: t(`search.action.${opportunity.type}`),
      actionLabel: t(`search.action.${opportunity.type}`),
      effortLabel: t(`search.effort.${opportunity.effort}`),
      // The caps are rendered on their own line; leaving them in the bullet list as well made
      // every capped opportunity state the same sentence twice.
      reasons: opportunity.reasons
        .filter((reason) => !reason.code.startsWith('capped_'))
        .map((reason) => t(`search.why.${reason.code}`, reason.code)),
      landingUrl: opportunity.landing_url,
      landingPath: opportunity.landing_url === null ? null : pathOf(opportunity.landing_url),
      positionLabel: positionLabelFor(
        opportunity.best_rank,
        opportunity.not_found_within_top,
        opportunity.inputs.visibility !== 'not_checked',
        t,
      ),
      frequency: n(opportunity.primary_query_frequency),
      components: opportunity.components.map((component) => ({
        code: component.code,
        label: t(`search.component.${component.code}`, component.code),
        value: componentValue(component.code, component.label, component.known, t),
        known: component.known,
      })),
      capLabels: [
        ...opportunity.level_caps,
        ...(capped ? ['coverage_evidence_insufficient'] : []),
      ].map((code) => t(`search.why.capped_${code}`, code)),
    };
  });

  const competitors: SearchCompetitorView[] = data.competitors.map(
    (competitor: DiscoveredCompetitor) => ({
      domain: competitor.domain,
      appearances: competitor.appearances,
      clusters: competitor.cluster_ids.length,
      bestRank: competitor.best_rank,
      avgRank: competitor.avg_rank.toFixed(1),
    }),
  );

  const providers: SearchProviderView[] = data.provider_summary.map((entry) => ({
    key: `${entry.provider}.${entry.operation}`,
    label: t(`search.provider.${entry.operation}`, entry.operation),
    requested: entry.requested,
    executed: entry.executed,
    cacheHits: entry.cache_hits,
    failures: entry.failures,
    costLabel: `≈ ${entry.estimated_cost_rub.toFixed(2)} ₽`,
  }));

  const totals = data.provider_summary.reduce(
    (sum, entry) => ({
      requested: sum.requested + entry.requested,
      executed: sum.executed + entry.executed,
      cacheHits: sum.cacheHits + entry.cache_hits,
      rub: sum.rub + entry.estimated_cost_rub,
    }),
    { requested: 0, executed: 0, cacheHits: 0, rub: 0 },
  );

  const oldest = data.freshness.oldest_evidence_at;
  const cost: SearchCostView | null =
    data.provider_summary.length === 0
      ? null
      : {
          requested: totals.requested,
          executed: totals.executed,
          cacheHits: totals.cacheHits,
          costLabel: `≈ ${totals.rub.toFixed(2)} ₽`,
          estimateNote: t('search.cost.estimated'),
          collectedEarlierLabel: oldest === null ? null : formatDate(oldest, locale),
          // Свежесть данных читателю нужна: часть ответов взята из локального кэша, и это
          // меняет, на какой момент относятся позиции. Себестоимость запуска — нет: это наша
          // внутренняя цифра, и в клиентском отчёте ей не место.
          provenanceNote:
            totals.cacheHits === 0
              ? t('search.cost.all_live')
              : fill(t('search.cost.provenance'), {
                  cache: totals.cacheHits,
                  requested: totals.requested,
                }),
        };

  const collectedAt = data.freshness.collected_at;
  const summary = data.summary;
  const serpSelectionKnown = serpSelectionMeasured(data);

  return {
    available: true,
    unavailableLabel: null,
    statusLabel: t(`status.${section.status}`),
    market: t(`search.market.${data.settings.market}`),
    region: data.settings.region.label,
    engine: t(`search.engine.${data.settings.engine}`),
    language: t(`search.language.${data.settings.language}`),
    collectedAtLabel: collectedAt === null ? null : formatDate(collectedAt, locale),
    freshnessNote: data.freshness.from_cache ? t('search.freshness.cached') : null,
    serp: {
      state: serpState,
      reasonLabel: serpReasonLabel,
      line:
        serpState === 'not_measured'
          ? fill(t('search.serp.not_measured'), { reason: serpReasonLabel ?? '—' })
          : fill(t('search.serp.checked'), {
              clusters: n(checkedClusters),
              eligible: n(confirmedClusters),
              queries: n(summary.serp_queries_checked),
              depth: n(data.limits.serp_depth),
            }),
    },
    coverageScore:
      data.coverage_score === null
        ? null
        : {
            value: data.coverage_score.value,
            stateLabel: t(
              `coverage.sufficiency.state.${data.coverage_score.sufficiency?.state ?? (data.coverage_score.value === null ? 'not_measured' : 'measured')}`,
            ),
            sufficiencyNote: (() => {
              const sufficiency = data.coverage_score.sufficiency;
              if (sufficiency === null || sufficiency.state === 'measured') return null;
              const reasons = sufficiency.reasons
                .map((code) => t(`coverage.sufficiency.reason.${code}`, code))
                .join('; ');
              return fill(
                t(
                  sufficiency.state === 'insufficient_evidence'
                    ? 'search.coverage.insufficient'
                    : 'search.coverage.low_confidence',
                ),
                { reasons },
              );
            })(),
            version: data.coverage_score.version,
            scopeLabel:
              scope.scope === 'sampled_site_observation'
                ? t('search.coverage.scope.sampled')
                : t('search.coverage.scope.broad'),
            scopeNote:
              scope.scope === 'sampled_site_observation'
                ? fillTemplate(t('search.coverage.scope.sampled_note'), {
                    observed: n(scope.observed),
                    discovered: n(scope.discovered ?? scope.observed),
                  })
                : null,
            denominatorNote: `${t('search.coverage.denominator')}: ${n(
              data.coverage_score.clusters_scored,
            )} ${t('search.unit.clusters')} ${t('search.metric.of')} ${n(
              data.coverage_score.clusters_total,
            )}.`,
            breakdown: data.coverage_score.contributions
              .map((entry) => ({
                label: t(`search.coverage.${entry.code}`, ''),
                detail: `${entry.clusters} ${t('search.unit.clusters')}`,
              }))
              .filter((row) => row.label !== ''),
            exclusions: data.coverage_score.exclusions
              .map((entry) => ({
                label: t(`search.blocker.${entry.code}`, ''),
                detail: `${entry.clusters} ${t('search.unit.clusters')}`,
              }))
              .filter((row) => row.label !== ''),
          },
    denominators: [
      {
        label: t('search.denominator.confirmed'),
        value: n(summary.clusters_confirmed),
        note: t('search.denominator.confirmed_note'),
      },
      {
        label: t('search.denominator.eligible'),
        value: n(summary.clusters_recommendation_eligible),
        note: t('search.denominator.eligible_note'),
      },
      {
        label: t('search.denominator.opportunities'),
        value: n(data.opportunities.length),
        note: t('search.denominator.opportunities_note'),
      },
      {
        label: t('search.denominator.serp_queries'),
        value: n(summary.serp_queries_checked),
        note: t('search.denominator.serp_queries_note'),
      },
      {
        label: t('search.denominator.serp_clusters'),
        value: `${n(checkedClusters)} ${t('search.metric.of')} ${n(confirmedClusters)}`,
        note: t('search.denominator.serp_clusters_note'),
      },
    ],
    metrics: [
      {
        key: 'clusters',
        label: t('search.metric.confirmed'),
        value: n(summary.clusters_confirmed),
        hint: `${t('search.metric.confirmed_hint')}: ${n(summary.clusters)}`,
      },
      {
        // Confirmed and recommendation-ready are two different denominators, and the report
        // says both: a confirmed cluster is market evidence, an eligible one is an action.
        key: 'recommendation_eligible',
        label: t('search.metric.recommendation_eligible'),
        value: n(summary.clusters_recommendation_eligible),
        hint: `${t('search.metric.recommendation_eligible_hint')}: ${n(
          summary.clusters_confirmed,
        )}`,
      },
      {
        key: 'keywords',
        label: t('search.metric.keywords'),
        value: n(summary.keywords_relevant),
        hint: `${t('search.metric.collected')}: ${n(summary.keywords_collected)}`,
      },
      {
        key: 'max_frequency',
        // Deliberately the single highest frequency, not a sum: adding overlapping Wordstat
        // numbers together would invent an audience nobody measured (CP3 § 14, § 36).
        label: t('search.metric.max_frequency'),
        value: n(summary.max_primary_frequency),
        hint: t('search.metric.max_frequency_hint'),
      },
      {
        // The window the audit paid for, not a fixed Top-10: "0 in Top-10" over a Top-50 check
        // understates what was looked at.
        key: 'found_within_depth',
        label: fill(t('search.metric.found_within_depth'), { depth: n(data.limits.serp_depth) }),
        value:
          summary.queries_not_found === null
            ? '—'
            : `${n(summary.serp_queries_checked - summary.queries_not_found)} / ${n(summary.serp_queries_checked)}`,
        hint:
          summary.queries_not_found === null
            ? (serpReasonLabel ?? t('serp.state.not_measured'))
            : `${t('search.metric.not_found')}: ${n(summary.queries_not_found)}`,
      },
      {
        // Which clusters the audit actually asked about. Printed next to the positions so a
        // reader never reads "не найден" as a verdict on the clusters nobody checked. An audit
        // written before the bookkeeping existed says so instead of showing its default zero.
        key: 'serp_coverage',
        label: t('search.metric.serp_coverage'),
        value: serpSelectionKnown ? `${n(checkedClusters)} / ${n(confirmedClusters)}` : '—',
        hint: !serpSelectionKnown
          ? t('search.metric.serp_coverage_unmeasured')
          : confirmedClusters === checkedClusters
            ? null
            : `${t('search.metric.serp_not_checked')}: ${n(confirmedClusters - checkedClusters)}`,
      },
      {
        key: 'opportunities',
        label: t('search.metric.opportunities_high'),
        value: n(
          opportunities.filter(
            (opportunity) => opportunity.level === 'high' || opportunity.level === 'very_high',
          ).length,
        ),
        hint: `${t('search.metric.of')} ${n(printable.length)}`,
      },
    ],
    clusters,
    unconfirmedClusters,
    opportunities,
    competitors,
    rendered: {
      clusters: takeRendered(clusters, CLUSTER_LIMIT, t, n),
      unconfirmedClusters: takeRendered(unconfirmedClusters, UNCONFIRMED_LIMIT, t, n),
      opportunities: takeRendered(opportunities, OPPORTUNITY_LIMIT, t, n),
      overlaps: takeRendered(overlaps, OVERLAP_LIMIT, t, n),
      intentPairs: takeRendered(
        intentPairs.filter((pair) => pair.status !== 'insufficient_serp_evidence'),
        INTENT_PAIR_LIMIT,
        t,
        n,
      ),
      competitors: takeRendered(competitors, SERP_COMPETITOR_LIMIT, t, n),
    },
    overlap: {
      riskTotal: overlapRisks.length,
      observedTotal: overlapObserved.length,
      totalsLabel: fill(t('search.overlap.totals'), {
        risk: n(overlapRisks.length),
        observed: n(overlapObserved.length),
      }),
      explanation: overlaps[0]?.overlap?.explanation ?? null,
    },
    intent: {
      measured: intentMeasured,
      sharedTotal: pairCount('shared_intent'),
      separateTotal: pairCount('separate_intent'),
      insufficientTotal: pairCount('insufficient_serp_evidence'),
      totalsLabel: intentMeasured
        ? fill(t('search.intent.totals'), {
            shared: n(pairCount('shared_intent')),
            separate: n(pairCount('separate_intent')),
            insufficient: n(pairCount('insufficient_serp_evidence')),
          })
        : serpState === 'not_measured' && data.versions.serp_intent !== ''
          ? fill(t('search.intent.not_measured_serp'), { reason: serpReasonLabel ?? '—' })
          : t('search.intent.not_measured'),
      unresolvedLabel: (() => {
        const count = intentPairs.filter(
          (pair) => pair.status === 'insufficient_serp_evidence',
        ).length;
        return intentMeasured && count > 0
          ? fill(t('search.intent.unresolved_summary'), { count: n(count) })
          : null;
      })(),
      explanation: t('search.intent.explain'),
      pairs: intentPairs,
    },
    serpSelectionMeasured: serpSelectionKnown,
    providers,
    cost,
    // A schema.org type is markup vocabulary, not a subject (site_topics@2 no longer emits one).
    topics: data.topics
      .filter((topic) => topic.sources.some((source) => source !== 'schema_type'))
      .map((topic) => ({
        label: topic.label,
        confidence: `${Math.round(topic.confidence * 100)}%`,
        sources: topic.sources.map((source) => t(`search.topic_source.${source}`, source)),
      })),
    seeds: data.seeds.map((seed) => seed.query),
    methodology: [
      `${t('search.method.metric')} ${t('search.method.metric_detail')}`,
      `${t('search.method.region')} ${data.settings.region.label}.`,
      `${t('search.method.sample')} ${n(summary.seeds)} / ${n(summary.keywords_collected)} / ${n(summary.clusters)}.`,
      `${t('search.method.serp')} ${n(summary.serp_queries_checked)}, ${t('search.method.depth')} ${n(data.limits.serp_depth)}.`,
      ...serpCoverageLines(
        summary,
        { checked: checkedClusters, confirmed: confirmedClusters },
        serpSelectionKnown,
        t,
        n,
      ),
      t('search.method.aggregate_caveat'),
      t('search.method.cache'),
      t('search.relevance.hint'),
    ],
    budgetNote: data.limits.budget_limit_reached
      ? `${t('search.budget.reached')} ${data.limits.stopped_by.join(', ')}`
      : null,
    relevanceHint: t('search.relevance.hint'),
    unconfirmedSummary: [
      fill(t('search.unconfirmed.summary'), { count: n(unconfirmedClusters.length) }),
      ...(data.seed_rejections.length === 0
        ? []
        : [fill(t('search.seeds.rejected'), { count: n(data.seed_rejections.length) })]),
    ].join(' '),
    modelVersions: Object.entries(data.versions)
      .filter(([, version]) => version !== '')
      .map(([key, version]) => ({ label: key, value: version })),
  };
}

export type { SearchOpportunity };
