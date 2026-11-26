import type {
  AuditResult,
  CompetitiveGap,
  ContentBenchmark,
  CompetitorCandidate,
  CompetitorIntelligenceData,
  CompetitorSignal,
} from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { clientPhraseLabel, pathOf } from './searchViewModel.js';
import { takeRendered, type Rendered } from './renderedScope.js';

export type CompetitorMetricView = {
  key: string;
  label: string;
  value: string;
  hint: string | null;
};

export type CompetitorCardView = {
  domain: string;
  kind: string;
  kindLabel: string;
  qualified: boolean;
  /** True only when its ranking page was read and confirmed — the gap denominators use it. */
  comparable: boolean;
  /** How much of the domain the audit managed to read, in words (CP4 calibration § 2, § 10). */
  evidenceLabel: string;
  /** Set when the domain competes for the intent without being a business competitor. */
  sectionNote: string | null;
  confidenceLabel: string;
  /** How many of the checked result pages this domain appeared in. */
  appearances: number;
  clusterCount: number;
  clusterLabels: string[];
  positionLabel: string;
  rankingPaths: { url: string; path: string }[];
  pagesFetched: number;
  /**
   * The client card: who it is, where it meets the site, what it has that the site lacks. The
   * qualification trace below stays for the app's drill-down and is not printed.
   */
  overlapLabel: string;
  topicLabels: string[];
  pageKindLabel: string | null;
  advantageLabels: string[];
  /** Why it was qualified, in words a reader can check against the evidence. */
  reasons: string[];
  blockers: string[];
};

export type CompetitorGapView = {
  id: string;
  dimension: string;
  dimensionLabel: string;
  /** Raw code, kept next to the label so the developer brief can look up its own texts. */
  factor: string;
  factorLabel: string;
  severity: string;
  severityLabel: string;
  /** "4 из 5 карточек" — the whole claim CP4 is allowed to make, denominator attached. */
  prevalenceLabel: string;
  /** The document type both sides share, or `null` when the comparison crossed types (R5). */
  pageType: string | null;
  pageTypeLabel: string | null;
  competitorPresent: number;
  competitorCount: number;
  clusterLabel: string;
  /** Every cluster the same observation was measured on (CP4 calibration § 6). */
  clusterLabels: string[];
  mergedObservations: number;
  targetUrl: string | null;
  targetPath: string | null;
  explanation: string;
  recommendation: string;
  scopeLabel: string;
  confidenceLabel: string;
  evidence: { url: string; path: string; domain: string }[];
};

/** One measurable page property as the Top spends it, and what the audited page spends (R5). */
export type ContentBenchmarkView = {
  pageType: string;
  pageTypeLabel: string;
  pagesMeasured: number;
  domainCount: number;
  targetPath: string | null;
  metrics: {
    code: string;
    label: string;
    /** "380 – 1 240" — a range, never a target. */
    rangeLabel: string;
    medianLabel: string;
    targetLabel: string | null;
  }[];
};

export type CompetitorView = {
  available: boolean;
  /** Every domain the checked result pages produced, not only the ones shown below. */
  candidateCount: number;
  /** Qualified by SERP evidence. */
  confirmedCount: number;
  /** Of those, the ones whose page was read — the only ones any comparison counts. */
  comparableCount: number;
  /** Qualified candidates whose pages could not be read at all. */
  inaccessibleCount: number;
  unavailableLabel: string | null;
  statusLabel: string;
  metrics: CompetitorMetricView[];
  /** Business competitors whose pages were read: the ones a comparison may rest on. */
  competitors: CompetitorCardView[];
  /** Pages that compete for an intent on a domain whose business was not confirmed. */
  sectionCompetitors: CompetitorCardView[];
  /** Qualified candidates the audit could not read. Never presented as investigated. */
  inaccessible: CompetitorCardView[];
  /** Domains that ranked but are not a product benchmark, with the reason (CP4 § 3). */
  otherPresence: CompetitorCardView[];
  gaps: CompetitorGapView[];
  /** The short list the main report shows; the rest stays in the appendix (CP4 § 14). */
  topGaps: CompetitorGapView[];
  /** Empty whenever no page type was read on enough pages, across enough domains (R5). */
  contentBenchmarks: ContentBenchmarkView[];
  /** What the report prints, each subset carrying its own declared cut (R1). */
  rendered: {
    competitors: Rendered<CompetitorCardView>;
    sectionCompetitors: Rendered<CompetitorCardView>;
    otherPresence: Rendered<CompetitorCardView>;
    gaps: Rendered<CompetitorGapView>;
    topGaps: Rendered<CompetitorGapView>;
  };
  kindBreakdown: { code: string; label: string; count: number }[];
  representativeQueries: { query: string; clusterLabel: string; sourceLabel: string }[];
  budget: { label: string; value: string }[];
  methodology: string[];
  modelVersions: { label: string; value: string }[];
  cardLabels: { topics: string; pageKind: string; advantages: string; pages: string };
  disclaimer: string;
};

const cardLabelsOf = (t: Translate): CompetitorView['cardLabels'] => ({
  topics: t('competitors.card.topics'),
  pageKind: t('competitors.card.page_kind'),
  advantages: t('competitors.card.advantages'),
  pages: t('competitors.card.pages'),
});

const emptyRendered = { items: [], scope: { total: 0, shown: 0, truncated: false, label: null } };

const percent = (value: number): string => `${Math.round(value * 100)}%`;

const fill = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

const domainOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/**
 * How much of each list the report prints. Single source for UI and PDF: a component that cut
 * one of these again would put a second, undeclared denominator on the page (R1).
 */
const MAIN_REPORT_GAPS = 5;
const MAX_GAPS = 30;
const MAX_RANKING_URLS = 3;
const REPORTED_COMPETITORS = 5;
const MAX_OTHER_PRESENCE = 12;

/**
 * A signal's `detail` is whatever the qualifier had to hand: a count, a rank, a share — or a
 * taxonomy value. The first three read as themselves; the last is an internal enum, and the
 * report printed it verbatim ("Ранжируется по коммерческому интенту · tool_action"). Names the
 * model uses among its own layers are not names a reader has been given.
 *
 * The qualification trace states its verdict as a small expression — `product_business ×
 * platform_tool → direct` — so every word of it is translated in place and the punctuation
 * that carries the meaning is left alone. A word with no entry of its own stays as it is,
 * which is what a count or a share needs.
 */
const WORD = /[a-z_]+/g;

const wordLabel = (word: string, t: Translate): string =>
  t(
    `search.intent.${word}`,
    t(`serp_kind.${word}`, t(`competitor.ceiling.${word}`, t(`competitor.trace.${word}`, word))),
  );

const detailLabel = (detail: string, t: Translate): string =>
  detail
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => part.replace(WORD, (word) => wordLabel(word, t)))
    .join(', ');

const reasonOf = (signal: CompetitorSignal, t: Translate): string => {
  const label = t(`competitor.signal.${signal.code}`);
  if (signal.detail === null || signal.detail.trim() === '') return label;
  return `${label} · ${detailLabel(signal.detail, t)}`;
};

const MAX_CARD_TOPICS = 3;

const cardOf = (
  candidate: CompetitorCandidate,
  clusterLabels: Map<string, string>,
  t: Translate,
  advantages: Map<string, string[]> = new Map(),
): CompetitorCardView => ({
  overlapLabel: fill(t('competitors.card.overlap'), {
    clusters: candidate.cluster_ids.length,
    appearances: candidate.appearances,
  }),
  topicLabels: candidate.cluster_ids
    .map((id) => clusterLabels.get(id))
    .filter((label): label is string => label !== undefined)
    .slice(0, MAX_CARD_TOPICS),
  pageKindLabel: t(`serp_kind.${candidate.result_kind}`, '') || null,
  advantageLabels: advantages.get(candidate.domain) ?? [],
  domain: candidate.domain,
  kind: candidate.kind,
  kindLabel: t(`competitor.kind.${candidate.kind}`),
  qualified: candidate.qualified,
  comparable: candidate.comparable,
  evidenceLabel: t(`competitor.evidence.${candidate.evidence_state}`),
  sectionNote:
    candidate.kind === 'competing_tool_or_section'
      ? t(`competitor.business_evidence.${candidate.business_evidence}`)
      : null,
  confidenceLabel: percent(candidate.confidence),
  appearances: candidate.appearances,
  clusterCount: candidate.cluster_ids.length,
  clusterLabels: candidate.cluster_ids
    .map((id) => clusterLabels.get(id))
    .filter((label): label is string => label !== undefined),
  // «#1» рядом с «#1» и «#3» — это лучшие позиции разных доменов, а не порядковый номер
  // карточки, и без подписи читатель понимает его как рейтинг. Номер печатается с тем, что он
  // означает, либо не печатается вовсе.
  positionLabel:
    candidate.best_rank === null ? '—' : `${t('competitor.best_rank')} ${candidate.best_rank}`,
  rankingPaths: candidate.ranking_urls
    .slice(0, MAX_RANKING_URLS)
    .map((url) => ({ url, path: pathOf(url) })),
  pagesFetched: candidate.pages_fetched,
  reasons: candidate.signals.map((signal) => reasonOf(signal, t)),
  blockers: candidate.blockers.map((code) => t(`competitor.blocker.${code.split(':')[0]}`, code)),
});

const clientMetricRank = (code: string): number => {
  const index = CLIENT_METRIC_ORDER.indexOf(code);
  return index === -1 ? CLIENT_METRIC_ORDER.length : index;
};

/** Client reading order; anything unlisted keeps its stored position after these. */
const CLIENT_METRIC_ORDER = [
  'content_word_count',
  'word_count',
  'heading_count',
  'section_count',
  'image_count',
  'internal_link_count',
];

const benchmarkOf = (benchmark: ContentBenchmark, t: Translate): ContentBenchmarkView => ({
  pageType: benchmark.page_type,
  pageTypeLabel: t(`page_type.${benchmark.page_type}`, benchmark.page_type),
  pagesMeasured: benchmark.pages_measured,
  domainCount: benchmark.domains.length,
  targetPath: benchmark.target_url === null ? null : pathOf(benchmark.target_url),
  // A measurement with no name the reader knows is not printed under its code.
  /**
   * The page's own text first: it is the metric every other client-facing row uses, and the
   * whole-document count sat above it under the same words, giving two medians for one label
   * (review § 5.2).
   */
  metrics: benchmark.metrics
    .filter((metric) => t(`benchmark.metric.${metric.code}`, '') !== '')
    .sort((a, b) => clientMetricRank(a.code) - clientMetricRank(b.code))
    .map((metric) => ({
      code: metric.code,
      label: t(`benchmark.metric.${metric.code}`),
      rangeLabel: `${metric.p25} – ${metric.p75}`,
      medianLabel: String(metric.median),
      targetLabel: metric.target_value === null ? null : String(metric.target_value),
    })),
});

const gapOf = (gap: CompetitiveGap, t: Translate): CompetitorGapView => ({
  id: gap.id,
  dimension: gap.dimension,
  dimensionLabel: t(`gap.dimension.${gap.dimension}`),
  factor: gap.factor,
  factorLabel: t(`gap.factor.${gap.factor}`, gap.factor),
  severity: gap.severity,
  severityLabel: t(`gap.severity.${gap.severity}`),
  pageType: gap.page_type,
  pageTypeLabel: gap.page_type === null ? null : t(`page_type.${gap.page_type}`, gap.page_type),
  // The unit is named only when the denominator really is one kind of page; a comparison
  // drawn across types must not read as "4 of 5 cards".
  prevalenceLabel: fill(t(gap.page_type === null ? 'gap.prevalence' : 'gap.prevalence_typed'), {
    present: gap.competitor_present,
    total: gap.competitor_count,
    unit: gap.page_type === null ? '' : t(`page_type.plural.${gap.page_type}`, ''),
  }),
  competitorPresent: gap.competitor_present,
  competitorCount: gap.competitor_count,
  clusterLabel: clientPhraseLabel(gap.cluster_label),
  clusterLabels: (gap.cluster_labels.length > 0 ? gap.cluster_labels : [gap.cluster_label]).map(
    clientPhraseLabel,
  ),
  mergedObservations: gap.provenance.merged_observations,
  targetUrl: gap.target_url,
  targetPath: gap.target_url === null ? null : pathOf(gap.target_url),
  explanation: fill(t(gap.explanation_code), {
    factor: t(`gap.factor.${gap.factor}`, gap.factor),
    present: gap.competitor_present,
    total: gap.competitor_count,
    cluster: gap.cluster_label,
  }),
  recommendation: t(gap.recommendation_code, t('gap.recommendation.default')),
  scopeLabel: t(`gap.scope.${gap.provenance.scope}`),
  confidenceLabel: percent(gap.confidence),
  evidence: gap.evidence_urls.map((url) => ({ url, path: pathOf(url), domain: domainOf(url) })),
});

/**
 * The reason a competitor section is empty, said from this section's point of view. Most of
 * the codes it can carry are inherited from the search block — competitors are qualified out
 * of the checked SERP and nowhere else — and the shared wording for those ("Провайдер не
 * настроен") names a cause without naming what it cost. Falls back to the shared label, so a
 * code with no competitor-specific sentence still reads as a sentence.
 */
export function competitorReasonLabel(code: string, t: Translate): string {
  return t(`competitors.reason.${code}`, t(`reason.${code}`));
}

/**
 * The single builder the app screen and the PDF both read. It formats what CP4 measured and
 * adds nothing: no new comparison is computed here, and no sentence claims a ranking effect
 * (CP4 § 12, § 14).
 */
export function buildCompetitorView(
  result: AuditResult,
  t: Translate,
  clusterLabels: Map<string, string>,
): CompetitorView {
  const section = result.competitor_intelligence;
  const data: CompetitorIntelligenceData | null = section.data;

  const empty: CompetitorView = {
    available: false,
    candidateCount: 0,
    confirmedCount: 0,
    comparableCount: 0,
    inaccessibleCount: 0,
    // `not_implemented_in_checkpoint` on this section can only come from the schema default,
    // which means the audit predates CP4. Saying "coming in a future version" about a file
    // written before the feature existed would misdescribe it.
    unavailableLabel:
      section.reason_code === undefined
        ? t('competitors.unavailable')
        : section.reason_code === 'not_implemented_in_checkpoint'
          ? t('competitors.unavailable_legacy')
          : competitorReasonLabel(section.reason_code, t),
    statusLabel: t(`section_status.${section.status}`),
    metrics: [],
    competitors: [],
    sectionCompetitors: [],
    inaccessible: [],
    otherPresence: [],
    gaps: [],
    topGaps: [],
    contentBenchmarks: [],
    rendered: {
      competitors: emptyRendered,
      sectionCompetitors: emptyRendered,
      otherPresence: emptyRendered,
      gaps: emptyRendered,
      topGaps: emptyRendered,
    },
    kindBreakdown: [],
    representativeQueries: [],
    budget: [],
    methodology: [],
    modelVersions: [],
    cardLabels: cardLabelsOf(t),
    disclaimer: t('competitors.disclaimer'),
  };

  if (data === null) return empty;

  const qualified = data.candidates.filter((candidate) => candidate.qualified);
  const business = qualified.filter(
    (candidate) =>
      candidate.comparable &&
      (candidate.kind === 'direct_product_competitor' ||
        candidate.kind === 'adjacent_product_competitor'),
  );
  const sections = qualified.filter(
    (candidate) => candidate.comparable && candidate.kind === 'competing_tool_or_section',
  );
  const unreadable = data.candidates.filter(
    (candidate) =>
      candidate.evidence_state === 'inaccessible' || candidate.evidence_state === 'render_required',
  );
  const other = data.candidates
    .filter((candidate) => !candidate.qualified)
    .sort((a, b) => b.visibility_proxy - a.visibility_proxy);

  // Gaps arrive already merged: the same observation is one record in the structured result
  // rather than one per cluster, so the screen and the file show what the data says
  // (CP4 calibration § 6).
  const gaps = data.gaps.map((gap) => gapOf(gap, t));
  const contentBenchmarks = data.content_benchmarks.map((benchmark) => benchmarkOf(benchmark, t));
  // What a competitor has and the site lacks is read off the measured gaps whose evidence is its
  // own pages — never off the qualification signals.
  const advantages = new Map<string, string[]>();
  for (const gap of gaps) {
    for (const domain of new Set(gap.evidence.map((entry) => entry.domain))) {
      const owner = data.candidates.find(
        (candidate) => domain === candidate.domain || domain.endsWith(`.${candidate.domain}`),
      );
      if (owner === undefined) continue;
      const list = advantages.get(owner.domain) ?? [];
      if (!list.includes(gap.factorLabel)) list.push(gap.factorLabel);
      advantages.set(owner.domain, list);
    }
  }
  const competitorCards = business.map((candidate) =>
    cardOf(candidate, clusterLabels, t, advantages),
  );
  const sectionCards = sections.map((candidate) => cardOf(candidate, clusterLabels, t, advantages));
  const otherCards = other.map((candidate) => cardOf(candidate, clusterLabels, t));

  return {
    available: true,
    candidateCount: data.summary.candidates,
    confirmedCount: qualified.length,
    comparableCount: data.summary.comparable,
    inaccessibleCount: unreadable.length,
    unavailableLabel: null,
    statusLabel: t(`section_status.${section.status}`),
    metrics: [
      // Three different populations, never one number standing in for another: a domain the
      // audit qualified as a competitor is not automatically one whose pages it could read
      // and compare (CP4 calibration § 2; polish § 4).
      {
        key: 'confirmed',
        label: t('competitors.metric.confirmed'),
        value: String(data.summary.qualified),
        hint: fill(t('competitors.metric.confirmed_hint'), {
          candidates: data.summary.candidates,
          comparable: data.summary.comparable,
        }),
      },
      {
        key: 'serps',
        label: t('competitors.metric.serps'),
        value: String(data.summary.representative_queries),
        hint: fill(t('competitors.metric.serps_hint'), {
          results: data.summary.serp_results_classified,
        }),
      },
      {
        key: 'pages',
        label: t('competitors.metric.pages'),
        value: String(data.summary.competitor_pages_fetched),
        hint: fill(t('competitors.metric.pages_hint'), {
          allowed: data.budget.total_pages_allowed,
        }),
      },
      {
        key: 'gaps',
        label: t('competitors.metric.gaps'),
        value: String(data.summary.gaps_total),
        hint: fill(t('competitors.metric.gaps_hint'), { high: data.summary.gaps_high }),
      },
    ],
    competitors: competitorCards,
    sectionCompetitors: sectionCards,
    inaccessible: unreadable.map((candidate) => cardOf(candidate, clusterLabels, t)),
    otherPresence: otherCards,
    gaps,
    contentBenchmarks,
    topGaps: gaps.slice(0, MAIN_REPORT_GAPS),
    rendered: {
      competitors: takeRendered(competitorCards, REPORTED_COMPETITORS, t),
      sectionCompetitors: takeRendered(sectionCards, REPORTED_COMPETITORS, t),
      otherPresence: takeRendered(otherCards, MAX_OTHER_PRESENCE, t),
      gaps: takeRendered(gaps, MAX_GAPS, t),
      topGaps: takeRendered(gaps, MAIN_REPORT_GAPS, t),
    },
    kindBreakdown: Object.entries(data.summary.kind_counts)
      .map(([code, count]) => ({
        code,
        label: t(`serp_kind.${code}`),
        count: count ?? 0,
      }))
      .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)),
    representativeQueries: data.representative_queries.map((entry) => ({
      query: entry.query,
      clusterLabel: entry.cluster_label,
      sourceLabel: t(`competitors.query_source.${entry.source}`),
    })),
    budget: [
      {
        label: t('competitors.budget.serps'),
        value: `${data.budget.representative_serps_used} / ${data.budget.representative_serps_allowed}`,
      },
      {
        label: t('competitors.budget.extra_serps'),
        value: `${data.budget.extra_serp_queries_used} / ${data.budget.extra_serp_queries_allowed}`,
      },
      {
        label: t('competitors.budget.domains'),
        value: `${data.budget.candidate_domains_considered} / ${data.budget.candidate_domains_allowed}`,
      },
      {
        label: t('competitors.budget.qualified'),
        value: `${data.budget.qualified_used} / ${data.budget.qualified_allowed}`,
      },
      {
        label: t('competitors.budget.pages'),
        value: `${data.budget.total_pages_fetched} / ${data.budget.total_pages_allowed}`,
      },
      {
        label: t('competitors.budget.failed'),
        value: String(data.budget.total_pages_failed),
      },
      {
        label: t('competitors.budget.rendered'),
        value: `${data.budget.rendered_probes_used} / ${data.budget.rendered_probes_allowed}`,
      },
      {
        label: t('competitors.budget.stopped_by'),
        value:
          data.budget.stopped_by.length === 0
            ? t('competitors.budget.not_limited')
            : data.budget.stopped_by
                .map((code) => t(`competitors.stopped.${code}`, code))
                .join(', '),
      },
    ],
    methodology: [
      t('competitors.methodology.representative'),
      t('competitors.methodology.classification'),
      t('competitors.methodology.qualification'),
      t('competitors.methodology.crawl'),
      t('competitors.methodology.comparison'),
    ],
    modelVersions: [
      { label: t('competitors.version.classification'), value: data.versions.classification },
      { label: t('competitors.version.qualification'), value: data.versions.qualification },
      { label: t('competitors.version.profile'), value: data.versions.profile },
      { label: t('competitors.version.content_gap'), value: data.versions.content_gap },
      { label: t('competitors.version.commercial_gap'), value: data.versions.commercial_gap },
      { label: t('competitors.version.trust_gap'), value: data.versions.trust_gap },
      { label: t('competitors.version.budget'), value: data.versions.budget },
    ],
    cardLabels: cardLabelsOf(t),
    disclaimer: t('competitors.disclaimer'),
  };
}
