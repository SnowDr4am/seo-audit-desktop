import { reportConfig } from '@scanner/config';
import {
  analystCompletenessOf,
  findingDefinition,
  isFindingCode,
  isLabOnlyServerTiming,
  reportFactsOf,
  type AuditResult,
  type ReportFacts,
  type Finding,
  type FindingCategory,
  type PageRecord,
  type SiteIntelligenceData,
  type TechnicalData,
  type TemplateCluster,
} from '@scanner/report-schema';
import { createTranslator, type ReportLocale, type Translate } from './i18n/index.js';
import { formatReportDate } from './formatDate.js';
import { buildSearchView, clientClusterLabel, pathOf, type SearchView } from './searchViewModel.js';
import {
  buildCompetitorView,
  competitorReasonLabel,
  type CompetitorView,
} from './competitorViewModel.js';
import { buildAnalystView, type AnalystView } from './analystViewModel.js';
import { buildDevBrief, type DevBriefView } from './devBriefViewModel.js';
import {
  buildClientActionLayerView,
  findingTitleOf,
  pluralRu,
  type ClientActionLayerView,
} from './clientActionViewModel.js';
import { buildContentView, type ContentView } from './contentViewModel.js';
import { buildGeoView, type GeoView } from './geoViewModel.js';
import { buildPerformanceView, type PerformanceView } from './performanceViewModel.js';
import { buildDiffView, type DiffView } from './diffViewModel.js';
import { buildActionPlanView, type ActionPlanView } from './actionPlanViewModel.js';
import { renderedScope, takeRendered, type Rendered } from './renderedScope.js';
import { buildMainReportView, type MainReportView } from './mainViewModel.js';
import { buildClientAppendixView, type ClientAppendixView } from './appendixViewModel.js';

export type ViewRow = { key: string; label: string; value: string; emphasis?: boolean };

export type CoverageRow = {
  key: string;
  label: string;
  statusLabel: string;
  status: string;
  reasonLabel: string | null;
};

export type MetricView = { key: string; label: string; value: string; hint: string | null };

export type FindingFactView = { code: string; label: string; value: string };

export type FindingScope = 'site' | 'template' | 'page';

export type FindingTemplateRow = {
  templateId: string;
  templateLabel: string;
  affected: number;
  observed: number;
  coverageLabel: string;
  kind: 'systemic' | 'exception' | 'mixed';
  kindLabel: string;
  sampleUrls: string[];
};

export type TemplateRepresentativeView = {
  url: string;
  reasonLabel: string;
  depth: string;
  findings: number;
  wordCount: number;
  screenshot: string | null;
};

export type TemplateFindingView = {
  code: string;
  title: string;
  severity: string;
  severityLabel: string;
  affected: number;
  observed: number;
  observedLabel: string;
  kind: 'systemic' | 'exception' | 'mixed';
  kindLabel: string;
  sampleUrls: string[];
};

export type TemplateOutlierView = { url: string; reasons: string[] };

export type TemplateView = {
  id: string;
  label: string;
  pageType: string;
  pageTypeLabel: string;
  confidence: number;
  confidenceLabel: string;
  reasons: string[];
  urlPatterns: string[];
  observed: number;
  discovered: number;
  coverageLabel: string;
  rendered: number;
  indexable: number;
  depthLabel: string;
  characteristics: ViewRow[];
  representatives: TemplateRepresentativeView[];
  systemic: TemplateFindingView[];
  exceptions: TemplateFindingView[];
  outliers: TemplateOutlierView[];
  screenshots: ScreenshotView[];
  /** A few pages, a numbered name and nothing found: counted in a group row, not a row of its own. */
  groupable: boolean;
  /** Developer evidence, deliberately not the headline of the template card. */
  fingerprint: string;
  algorithmVersion: string;
};

export type TemplateGroupView = {
  pageType: string;
  pageTypeLabel: string;
  label: string;
  templates: number;
  observed: number;
  indexable: number;
  templateIds: string[];
};

export type ScreenshotView = {
  ref: string;
  url: string;
  templateId: string;
  templateLabel: string;
  pageTypeLabel: string;
  capturedAtLabel: string;
  viewportLabel: string;
  renderStateLabel: string;
  /** `data:` URI when the caller supplied the bytes; the PDF cannot fetch files itself. */
  dataUri: string | null;
};

export type PageTypeRowView = {
  pageType: string;
  label: string;
  observed: number;
  discovered: number;
  indexable: number;
  templates: number;
  discoveredLabel: string;
};

export type ScoreBreakdownRow = {
  code: string;
  label: string;
  detail: string;
  delta: string;
};

/**
 * The first page a decision-maker reads. Every line is assembled from `AuditResult` alone —
 * no model writes it, and nothing here states a cause. "The site is not found for N checked
 * queries" is an observation; "the site is not found *because* of X" would be a claim the
 * audit cannot support (polish § 7).
 */
export type ExecutiveSummaryView = {
  headline: MetricView[];
  findings: string[];
  actions: { title: string; detail: string }[];
  findingsEmptyLabel: string;
  actionsEmptyLabel: string;
};

/**
 * The pre-report gates, as the cover states them when they failed. A reader who is told the
 * report did not pass a consistency check is owed the sentence that says which one and what it
 * means; `systemic_cwv_not_understated` on the cover of a client document is a machine talking
 * to itself (review § 5.4). The code stays — in `report_quality`, and in the appendix row —
 * because that is what a developer greps for.
 */
export type QualityView = {
  status: 'ok' | 'degraded' | 'inconsistent';
  banner: string | null;
  failed: {
    code: string;
    /** Short human name of the check. */
    label: string;
    /** What the check found, in words. `null` when the check carries no detail. */
    humanMessage: string | null;
    /** The raw violation list, for the appendix and for `report_quality`. */
    detail: string | null;
  }[];
};

/** Public analytics, commercial and trust signals, one row per question with its scope. */
export type SignalsView = {
  available: boolean;
  unavailableLabel: string | null;
  rows: ViewRow[];
  disclaimer: string;
};

export type PerformanceScoreView = {
  value: number;
  /** Pages the lab actually measured, and out of how many it selected. */
  scopeLabel: string;
  confidenceLabel: string | null;
  noteLabels: string[];
};

export type ScoreView = {
  value: number;
  version: string;
  experimental: boolean;
  /**
   * Из чего сложился штраф, словами. Печатается там же, где число, — иначе композитная оценка
   * читается как приговор всему техническому SEO.
   */
  composition: string | null;
  noteLabels: string[];
  breakdown: ScoreBreakdownRow[];
  /**
   * Speed as its own number over its own sample, printed next to the composite instead of
   * inside it. `null` when the lab measured nothing (review § 5.1).
   */
  performance: PerformanceScoreView | null;
};

export type FindingView = {
  id: string;
  code: string;
  /** The report section the finding belongs to — how a screen shows one section's findings. */
  section: string;
  scope: FindingScope;
  scopeLabel: string;
  systemic: boolean;
  templateRows: FindingTemplateRow[];
  severity: string;
  severityLabel: string;
  category: string;
  categoryLabel: string;
  title: string;
  description: string;
  affectedCount: number;
  totalCount: number;
  affectedLabel: string;
  sampleUrls: string[];
  /** The page a page-scoped finding is about, so same-titled rows in a compact table differ. */
  samplePath: string | null;
  facts: FindingFactView[];
  inference: string | null;
  contested: boolean;
  recommendation: string | null;
  evidenceCount: number;
  evidenceLabel: string;
};

/**
 * One problem, one row. The stored findings stay granular — «этот кластер на этой странице» is
 * a real distinction to a machine — but printing them one per cluster put the same sentence
 * about `/ru/ozhivit-foto` on the page three times in a row, with the same recommendation and
 * the same denominator (review § 5.5). Rows that agree on the defect, the pages and the fix
 * become one, and the row says how many findings it stands for.
 */
function dedupeFindingViews(views: FindingView[], t: Translate): FindingView[] {
  const byKey = new Map<string, { view: FindingView; count: number }>();
  const order: string[] = [];
  for (const view of views) {
    const key = [
      view.code,
      view.scope,
      view.samplePath ?? '',
      [...view.sampleUrls].sort().join('|'),
      view.affectedCount,
      view.totalCount,
      view.recommendation ?? '',
    ].join('::');
    const known = byKey.get(key);
    if (known === undefined) {
      byKey.set(key, { view, count: 1 });
      order.push(key);
      continue;
    }
    known.count += 1;
    known.view = {
      ...known.view,
      evidenceCount: Math.max(known.view.evidenceCount, view.evidenceCount),
      // Facts differ between merged rows only in which cluster they name; the union keeps
      // every example without repeating the sentence above them.
      facts: [...known.view.facts, ...view.facts].filter(
        (fact, index, all) => all.findIndex((entry) => entry.label === fact.label) === index,
      ),
    };
  }
  return order.map((key) => {
    const entry = byKey.get(key)!;
    if (entry.count === 1) return entry.view;
    return {
      ...entry.view,
      title: `${entry.view.title} · ${fillTemplate(t('finding.merged_occurrences'), {
        count: entry.count,
      })}`,
    };
  });
}

export type FindingGroupView = {
  severity: string;
  label: string;
  count: number;
  items: FindingView[];
};

export type PageView = {
  url: string;
  /** `/ru/video-iz-foto`. The table states the host once and prints paths (polish § 9). */
  path: string;
  pageType: string;
  pageTypeLabel: string;
  pageTypeConfidence: number;
  templateId: string | null;
  templateLabel: string | null;
  screenshot: string | null;
  /** Compact drawer facts; each is `null` when the page carries nothing to show. */
  headingsLabel: string | null;
  hreflangLabel: string | null;
  imagesLabel: string | null;
  socialLabel: string | null;
  linksLabel: string;
  typeReasons: string[];
  status: number;
  statusLabel: string;
  indexable: boolean;
  indexabilityLabel: string;
  title: string | null;
  h1: string | null;
  depth: string;
  canonicalLabel: string;
  renderLabel: string;
  renderDiffLabels: string[];
  errorCode: string | null;
  errorLabel: string | null;
};

export type DuplicateView = { value: string; count: number; urls: string[] };

export type RenderComparisonView = {
  url: string;
  path: string;
  reasonLabel: string;
  statusLabel: string;
  rawText: string;
  renderedText: string;
  differences: string[];
};

export type ReportViewModel = {
  locale: ReportLocale;
  /** Every total the report quotes, computed once (`reportFactsOf`). */
  facts: ReportFacts;
  quality: QualityView | null;
  signals: SignalsView;
  /**
   * When the data behind each block was actually collected. The audit's own date is the date
   * it ran; a search half served entirely from a cache filled six days earlier is a different
   * fact, and it belonged on the cover rather than in an appendix (review § 5.6).
   */
  freshness: { key: string; label: string; value: string }[];
  statusNote: string | null;
  /**
   * Что из клиентских разделов не сформировалось из-за сбоя аналитика — на первой странице,
   * рядом со статусом. Отсылка «см. раздел «Что вошло в аудит»» отправляла читателя туда, где
   * про сбой не было сказано ни слова.
   */
  synthesisNote: { title: string; detail: string } | null;
  brand: { name: string; productName: string };
  analyzed: boolean;
  header: {
    title: string;
    subtitle: string;
    host: string;
    targetUrl: string;
    generatedAtLabel: string;
    generatedAt: string;
    auditId: string;
    statusLabel: string;
    status: string;
  };
  titles: Record<
    | 'overview'
    | 'pageBasics'
    | 'coverage'
    | 'warnings'
    | 'howToRead'
    | 'summary'
    | 'findings'
    | 'crawl'
    | 'indexability'
    | 'onPage'
    | 'architecture'
    | 'rawRender'
    | 'pages'
    | 'templates'
    | 'siteStructure'
    | 'internationalization'
    | 'social'
    | 'images'
    | 'headings'
    | 'hostTls'
    | 'externalLinks'
    | 'screenshots'
    | 'score'
    | 'search'
    | 'searchCoverage'
    | 'searchOpportunities'
    | 'searchCompetitors'
    | 'competitors'
    | 'competitorGaps'
    | 'competitorAppendix'
    | 'analyst'
    | 'content'
    | 'geo'
    | 'performance'
    | 'changes'
    | 'actionPlan'
    | 'searchMethodology'
    | 'methodology'
    | 'appendix'
    | 'executive'
    | 'commercialFactors'
    | 'appendixDivider',
    string
  >;
  meta: ViewRow[];
  metrics: MetricView[];
  overview: ViewRow[];
  pageBasics: ViewRow[];
  crawl: ViewRow[];
  robots: ViewRow[];
  sitemaps: ViewRow[];
  statusDistribution: ViewRow[];
  indexability: ViewRow[];
  canonical: ViewRow[];
  onPage: ViewRow[];
  architecture: ViewRow[];
  /**
   * Duplicate groups are printed a page below `onPage`, which states how many pages carry a
   * duplicated Title. The table is cut; the count is not — so the table declares its own cut
   * rather than reading as the whole of that number (R1).
   */
  duplicates: {
    titles: Rendered<DuplicateView>;
    descriptions: Rendered<DuplicateView>;
    urlVariants: Rendered<DuplicateView>;
  };
  findingGroups: FindingGroupView[];
  findingsEmptyLabel: string;
  /** The readable half of the report, before «Приложение» (see `mainViewModel`). */
  main: MainReportView;
  /** Findings no main card stands for, one compact row each, for the appendix. */
  remainingFindings: FindingView[];
  /** The findings behind the main cards, with their addresses and facts, for the appendix. */
  mainEvidence: FindingView[];
  /** What the client PDF prints after «Приложение»; the desktop keeps its detailed tabs. */
  clientAppendix: ClientAppendixView;
  /** CP2 site intelligence, empty when CLASSIFY never produced anything. */
  templates: TemplateView[];
  /**
   * A template earns a full card when there is something to say about it: more than one page,
   * a systemic problem or a structural exception. The rest are listed compactly, so the report
   * stays a site audit rather than a per-URL dump (CP2 § 28). Nothing is dropped — `remaining`
   * holds every template `detailed` did not take, and `listed` plus the members of `groups`
   * are exactly `remaining`.
   */
  templateSplit: {
    detailed: TemplateView[];
    remaining: TemplateView[];
    listed: TemplateView[];
    groups: TemplateGroupView[];
    groupsSummary: string | null;
  };
  pageTypes: PageTypeRowView[];
  siteCoverage: ViewRow[];
  architecture2: ViewRow[];
  screenshots: ScreenshotView[];
  score: ScoreView | null;
  /** CP3. `available: false` when the search stages never ran (CP3 § 34). */
  search: SearchView;
  /** CP4. `available: false` when no competitor was qualified or the block never ran. */
  competitors: CompetitorView;
  content: ContentView;
  /** R8. `available: false` — "not checked" — whenever the signals were never measured. */
  geo: GeoView;
  /** R9. Lab and field as two sources; `available: false` — "not measured" — otherwise. */
  performance: PerformanceView;
  /** R12. What changed since the baseline audit; `available: false` when there is none. */
  changes: DiffView;
  actionPlan: ActionPlanView;
  /** CP5. `available: false` when no analysis was produced — never a stand-in for one. */
  analyst: AnalystView;
  executive: ExecutiveSummaryView;
  /** Тот же список правок, записанный как задачи исполнителю (см. `devBriefViewModel`). */
  devBrief: DevBriefView;
  /** Единый нормализованный слой задач, из которого собраны все клиентские разделы. */
  clientActions: ClientActionLayerView;
  hreflang: ViewRow[];
  social: ViewRow[];
  images: ViewRow[];
  headingsSummary: ViewRow[];
  hostTls: ViewRow[];
  externalLinks: ViewRow[];
  redirectLoops: ViewRow[];
  pages: PageView[];
  /** The page table as printed, with its declared cut. */
  pagesTable: Rendered<PageView>;
  screenshotsShown: ScreenshotView[];
  renderComparisons: RenderComparisonView[];
  renderSummary: ViewRow[];
  appendix: ViewRow[];
  coverage: { hint: string; rows: CoverageRow[] };
  /** Shown as small secondary text in the appendix, never as executive copy (polish § 12). */
  appendixHint: string;
  modelVersionsLabel: string;
  warnings: { code: string; message: string }[];
  /** The same warnings, one line per cause with its count: 27 identical lines say nothing more. */
  warningsGrouped: { code: string; message: string; count: number }[];
  modelLine: string | null;
  disclaimer: string;
  footer: { generatedBy: string; schemaVersion: string; appVersion: string };
};

/**
 * Warnings are written once, in English, at the place that raised them — a stage has no
 * locale and inventing one there would put report copy inside the pipeline. The report maps
 * the fixed set of messages it can actually show; anything unmapped is printed as raised,
 * which is worse than a translation and better than a blank line (polish § 7).
 */
const WARNING_MESSAGE_KEYS: Record<string, string> = {
  'A competitor page could not be read': 'warning.competitor_page_unread',
  'A competitor page could not be rendered': 'warning.competitor_page_unrendered',
  'An extra result page could not be checked': 'warning.extra_serp_unchecked',
  'A result page could not be checked': 'warning.serp_unchecked',
  'SERP checks stopped at the configured budget': 'warning.serp_budget',
  'SERP checks stopped at the SERP stage deadline': 'warning.serp_stage_deadline',
  'SERP checks stopped because the search block reached its overall deadline':
    'warning.global_deadline',
  'Ambiguous queries kept their deterministic verdict': 'warning.ambiguous_kept',
  'Keyword demand provider refused the request': 'warning.wordstat_refused',
  'Keyword expansion stopped at the configured budget': 'warning.keywords_budget',
  'Trend data was not collected for a cluster': 'warning.trends_missing',
  'Host variants could not be checked': 'warning.host_variants',
  'TLS certificate could not be inspected': 'warning.tls_uninspected',
  'External links could not be verified': 'warning.external_links',
  'A new-page recommendation contradicted the search data and was dropped':
    'warning.new_landing_dropped',
};

/**
 * Warnings reach the report as whatever `AppError.message` the failing stage carried, so the
 * table above cannot be complete: a network or provider failure arrives with Node's own
 * English text ("Request timed out", "Invalid IP address: undefined"). The error code is
 * shown beside the message anyway, so an unmapped message falls back to the sentence for its
 * code rather than to the internals.
 */
const localizedWarning = (code: string, message: string, t: Translate): string => {
  const key = WARNING_MESSAGE_KEYS[message];
  if (key !== undefined) return t(key, message);
  return t(`warning.code.${code}`, message);
};

/**
 * Предупреждения, описывающие, как пайплайн починил сам себя: «рекомендация противоречила
 * данным выдачи и не вошла в отчёт». Для читателя это не сведения о его сайте, а сведения о
 * нашей кухне, и они порождают вопрос «а что ещё вы отфильтровали». Запись остаётся в
 * `AuditResult.warnings`; из клиентского документа она убрана.
 */
const PIPELINE_SELF_REPAIR_CODES: ReadonlySet<string> = new Set([
  'LANDING_ACTION_RECONCILED_WITH_INTENT',
  'OPPORTUNITY_INVARIANT_DROPPED',
  'NEW_LANDING_RECOMMENDATION_DROPPED',
]);

const PIPELINE_SELF_REPAIR_MESSAGES: ReadonlySet<string> = new Set([
  'A new-page recommendation contradicted the search data and was dropped',
  'Ambiguous queries kept their deterministic verdict',
]);

const SECTION_KEYS = [
  'technical',
  'content',
  'search_demand',
  'serp',
  'competitors',
  'commercial_factors',
  'performance',
  'geo_aeo',
] as const;

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;

const formatDate = (iso: string, locale: ReportLocale): string => formatReportDate(iso, locale);

const formatNumber = (value: number, locale: ReportLocale): string =>
  new Intl.NumberFormat(locale === 'ru' ? 'ru-RU' : 'en-GB').format(value);

const formatDuration = (ms: number, t: Translate): string => {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} ${t('unit.seconds')}`;
  return `${Math.floor(seconds / 60)} ${t('unit.minutes')} ${seconds % 60} ${t('unit.seconds')}`;
};

const MAX_FACT_ROWS = 4;
const PAGE_TABLE_LIMIT = 25;
const SCREENSHOT_LIMIT = 4;
const DUPLICATE_GROUP_LIMIT = 8;
const DETAILED_TEMPLATE_LIMIT = 2;
const REDIRECT_LOOP_LIMIT = 10;
const EXCLUSION_SAMPLE_LIMIT = 3;

const excludedUrlLabel = (url: string, host: string): string => {
  try {
    const parsed = new URL(url);
    return parsed.host === host || parsed.hostname === host ? pathOf(url) : url;
  } catch {
    return url;
  }
};

const SMALL_TEMPLATE_MAX_PAGES = 4;
/** Below this a group row saves nothing over the rows it would replace. */
const TEMPLATE_GROUP_MIN = 3;

const isSignificantTemplate = (template: TemplateView): boolean =>
  !template.groupable &&
  (template.observed > 1 || template.systemic.length > 0 || template.outliers.length > 0);

/**
 * A full crawl splits a content site into dozens of two-to-four-page templates; one table row
 * each turned the appendix into five pages of «общий шаблон N». They are counted per page type
 * instead, and the counts add up to the same totals. Their findings are not lost: every finding
 * is printed in the findings section with its pages, whatever row its template sits in.
 */
const isGroupableCluster = (cluster: TemplateCluster, describedByLabel: boolean): boolean =>
  !describedByLabel &&
  cluster.outliers.length === 0 &&
  cluster.coverage.observed <= SMALL_TEMPLATE_MAX_PAGES;

/**
 * Lossless: whatever `detailed` does not take stays in `remaining`, so this split needs no
 * declared cut — it decides how a template is shown, not whether it is shown.
 */
function templateSplitOf(
  templates: TemplateView[],
  t: Translate,
): ReportViewModel['templateSplit'] {
  const detailed = templates.filter(isSignificantTemplate).slice(0, DETAILED_TEMPLATE_LIMIT);
  const shown = new Set(detailed.map((template) => template.id));
  const remaining = templates.filter((template) => !shown.has(template.id));
  const groupable = remaining.filter((template) => template.groupable);
  if (groupable.length < TEMPLATE_GROUP_MIN) {
    return { detailed, remaining, listed: remaining, groups: [], groupsSummary: null };
  }

  const byType = new Map<string, TemplateView[]>();
  for (const template of groupable) {
    byType.set(template.pageType, [...(byType.get(template.pageType) ?? []), template]);
  }
  const groups: TemplateGroupView[] = [...byType.entries()]
    .map(([pageType, members]) => ({
      pageType,
      pageTypeLabel: members[0]!.pageTypeLabel,
      label: fillTemplate(t('template.group_row'), { count: members.length }),
      templates: members.length,
      observed: members.reduce((sum, member) => sum + member.observed, 0),
      indexable: members.reduce((sum, member) => sum + member.indexable, 0),
      templateIds: members.map((member) => member.id),
    }))
    .sort((a, b) => b.templates - a.templates || (a.pageType < b.pageType ? -1 : 1));

  const sizes = groupable.map((template) => template.observed);
  const [minPages, maxPages] = [Math.min(...sizes), Math.max(...sizes)];
  const groupsSummary = fillTemplate(t('template.group_summary'), {
    templates: pluralRu(groupable.length, 'мелкий шаблон', 'мелких шаблона', 'мелких шаблонов'),
    pages: minPages === maxPages ? String(minPages) : `${minPages}–${maxPages}`,
    breakdown: groups
      .map(
        (group) =>
          `${t(`page_type.plural.${group.pageType}`, '') || group.pageTypeLabel.toLowerCase()} — ${group.templates}`,
      )
      .join(', '),
  });

  return {
    detailed,
    remaining,
    listed: remaining.filter((template) => !template.groupable),
    groups,
    groupsSummary,
  };
}

/**
 * A measured value the reader is meant to check the finding against. It used to be
 * `JSON.stringify`, cut at 300 characters — which on a host-variant list produced a wall of
 * quoted field names ending mid-token. The names are ours; only the values are evidence, so
 * only the values are printed, one row per observation.
 */
const scalarText = (value: unknown, limit: number): string | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') return value.length > limit ? `${value.slice(0, limit)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
};

/**
 * Fields of a fact row whose values are taxonomy codes rather than measurements. The row is
 * built from the values alone, so an untranslated one reached the reader as itself — a page
 * list read "… · skipped_level · h1 → h3" and a host probe ended in "DNS_RESOLUTION_FAILED".
 * A key with no entry for its value keeps the value, which is what a status code or a
 * robots rule needs.
 */
const CODED_FACT_FIELDS: Record<string, string> = {
  code: 'fact.value.code.',
  state: 'fact.value.state.',
  error_code: 'error.',
  blocked_by: 'indexability.blocker.',
  block_reason: 'robots.block_reason.',
};

const fieldText = (key: string, value: unknown, limit: number, t: Translate): string | null => {
  const scalar = scalarText(value, limit);
  if (scalar === null) return null;
  const prefix = CODED_FACT_FIELDS[key];
  if (prefix === undefined) return scalar;
  const label = t(`${prefix}${scalar}`, '');
  return label === '' ? scalar : label;
};

const rowText = (value: unknown, limit: number, t: Translate): string => {
  const scalar = scalarText(value, limit);
  if (scalar !== null) return scalar;
  if (Array.isArray(value)) {
    return value
      .map((item) => scalarText(item, limit))
      .filter((item): item is string => item !== null)
      .join(', ');
  }
  if (typeof value !== 'object' || value === null) return '';
  return (
    Object.entries(value)
      // Ids, template fingerprints and hashes identify a record for the audit, not for a reader.
      .filter(([key]) => !INTERNAL_FACT_FIELDS.test(key))
      .map(([key, item]) =>
        Array.isArray(item) ? rowText(item, limit, t) : (fieldText(key, item, limit, t) ?? ''),
      )
      .filter((item) => item !== '')
      .join(' · ')
  );
};

const INTERNAL_FACT_FIELDS = /(^|_)(ids?|template_id|templates|fingerprint|hash)$/;

const metricValueText = (metric: string, value: number): string =>
  metric === 'cls'
    ? value.toFixed(2).replace('.', ',')
    : value >= 1000
      ? `${(value / 1000).toFixed(1).replace('.', ',')} с`
      : `${Math.round(value)} мс`;

const METRIC_FACT = /^performance\.(?:lab|field)_(lcp|cls|ttfb|fcp|inp)(?:_p75)?$/;
const SPREAD_FACT = /^performance\.lab_(lcp|cls|ttfb)_spread$/;

/**
 * Facts whose shape the report knows are stated as sentences. The generic rendering joins the
 * values of a record in field order, which on a spread record printed "2 · 3 · template · 2 ·
 * 77c26ac3204c9edc · …css" — correct and unreadable.
 */
function factText(code: string, value: unknown, t: Translate, locale: ReportLocale): string {
  const n = (count: number): string => formatNumber(count, locale);
  const record =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  const num = (key: string): number | null =>
    record !== null && typeof record[key] === 'number' ? record[key] : null;

  const metric = METRIC_FACT.exec(code)?.[1];
  if (metric !== undefined && Array.isArray(value)) {
    const lines = value.slice(0, MAX_FACT_ROWS).flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [];
      const row = item as Record<string, unknown>;
      if (typeof row['value'] !== 'number') return [];
      const where =
        typeof row['url'] === 'string'
          ? pathOf(row['url'])
          : row['scope'] === 'origin'
            ? t('fact.value.origin')
            : typeof row['key'] === 'string'
              ? pathOf(row['key'])
              : null;
      if (where === null) return [];
      const rating =
        typeof row['rating'] === 'string' ? t(`performance.rating.${row['rating']}`, '') : '';
      return [
        `${where} — ${metricValueText(metric, row['value'])}${rating === '' ? '' : ` (${rating})`}`,
      ];
    });
    if (lines.length > 0) return lines.join('\n');
  }

  const spread = SPREAD_FACT.exec(code)?.[1];
  if (spread !== undefined && record !== null) {
    const measured = num('measured');
    const scope =
      typeof record['scope'] === 'string'
        ? t(`fact.value.spread_scope.${record['scope']}`, '')
        : '';
    const parts: string[] = [];
    if (spread === 'ttfb') {
      const affected = num('affected');
      const median = num('median_ms');
      const min = num('min_ms');
      const max = num('max_ms');
      if (affected !== null && measured !== null) {
        parts.push(
          fillTemplate(t('fact.value.ttfb_spread'), {
            affected: n(affected),
            measured: n(measured),
          }),
        );
      }
      if (median !== null) {
        parts.push(
          fillTemplate(t('fact.value.median'), { value: metricValueText('ttfb', median) }),
        );
      }
      if (min !== null && max !== null && min !== max) {
        parts.push(
          fillTemplate(t('fact.value.range'), {
            min: metricValueText('ttfb', min),
            max: metricValueText('ttfb', max),
          }),
        );
      }
    } else {
      const poor = num('poor');
      if (poor !== null && measured !== null) {
        parts.push(
          fillTemplate(t('fact.value.cwv_spread'), { poor: n(poor), measured: n(measured) }),
        );
      }
      const blocking = Array.isArray(record['shared_render_blocking'])
        ? record['shared_render_blocking'].filter((url): url is string => typeof url === 'string')
        : [];
      if (blocking.length > 0) {
        parts.push(
          fillTemplate(t('fact.value.shared_blocking'), { paths: blocking.map(pathOf).join(', ') }),
        );
      }
    }
    if (scope !== '') parts.push(scope);
    if (parts.length > 0) return parts.join(' · ');
  }

  if (code === 'search.index_checked' && record !== null) {
    const checked = num('checked_urls');
    const inIndex = num('in_index_urls');
    if (checked !== null && inIndex !== null) {
      const total = (key: string): string => {
        const value = num(key);
        return value === null ? '—' : n(value);
      };
      return fillTemplate(t('fact.value.search_index'), {
        checked: n(checked),
        in_index: n(inIndex),
        site: total('site_found_total'),
        host: total('host_found_total'),
      });
    }
  }

  if (code === 'canonical.template_collapsed' && record !== null) {
    const pages = num('pages');
    const templatePages = num('template_pages');
    const target = typeof record['target'] === 'string' ? record['target'] : null;
    if (pages !== null && templatePages !== null && target !== null) {
      const pattern = typeof record['pattern'] === 'string' ? record['pattern'] : '';
      let text = fillTemplate(t('fact.value.canonical_collapsed'), {
        pages: n(pages),
        template_pages: n(templatePages),
        pattern,
        target: pathOf(target),
      }).replace(/\s+/g, ' ');
      if (record['target_is_home'] === true) {
        text = `${text} ${t('fact.value.canonical_collapsed_home')}`;
      }
      const rendered = num('only_after_render');
      if (rendered !== null) {
        text = `${text}; ${fillTemplate(t('fact.value.canonical_collapsed_rendered'), { count: n(rendered) })}`;
      }
      return text;
    }
  }

  if (code === 'search.serp_intent_overlap' && record !== null) {
    const count = (key: string): string =>
      typeof record[key] === 'number' ? String(record[key]) : '—';
    return fillTemplate(t('fact.value.serp_intent_overlap'), {
      a: typeof record.cluster_a === 'string' ? record.cluster_a : '',
      b: typeof record.cluster_b === 'string' ? record.cluster_b : '',
      shared: count('shared_urls'),
      compared: count('compared_results'),
    });
  }

  if (code === 'search.wording_script_mismatch' && record !== null) {
    const text = (key: string): string =>
      typeof record[key] === 'string' ? (record[key] as string) : '';
    return fillTemplate(t('fact.value.wording_script_mismatch'), {
      page: text('url') === '' ? '' : pathOf(text('url')),
      query: text('query'),
      query_form: text('query_form'),
      page_form: text('page_form'),
    });
  }

  if (code === 'search.wording_form_demand' && record !== null) {
    const frequency = num('frequency');
    const alternative = num('alternative_frequency');
    if (frequency !== null && alternative !== null) {
      return fillTemplate(t('fact.value.wording_form_demand'), {
        query: String(record['query'] ?? ''),
        frequency: n(frequency),
        alternative: String(record['alternative'] ?? ''),
        alternative_frequency: n(alternative),
      });
    }
  }

  if (code === 'search.landing_without_demand' && record !== null) {
    const url = typeof record['url'] === 'string' ? pathOf(record['url']) : '';
    const clusters = Array.isArray(record['clusters'])
      ? (record['clusters'] as { query?: unknown; frequency?: unknown }[])
      : [];
    const top = clusters
      .filter((row) => typeof row.frequency === 'number')
      .sort((a, b) => (b.frequency as number) - (a.frequency as number))[0];
    if (record['reason'] === 'low_demand' && top !== undefined) {
      return fillTemplate(t('fact.value.landing_low_demand'), {
        page: url,
        query: String(top.query ?? ''),
        frequency: n(top.frequency as number),
        min: n(num('min_demand') ?? 0),
      });
    }
    return fillTemplate(t('fact.value.landing_no_cluster'), { page: url });
  }

  if (code === 'search.landing_neighbour_demand' && Array.isArray(value)) {
    return value
      .filter(
        (row): row is { query: string; frequency: number } =>
          typeof row === 'object' &&
          row !== null &&
          typeof (row as Record<string, unknown>)['query'] === 'string' &&
          typeof (row as Record<string, unknown>)['frequency'] === 'number',
      )
      .map((row) =>
        fillTemplate(t('fact.value.demand_row'), { query: row.query, frequency: n(row.frequency) }),
      )
      .join('\n');
  }

  if (code === 'geo.competitors_with_product_offer' && record !== null) {
    const domains = Array.isArray(record['domains'])
      ? record['domains'].filter((domain): domain is string => typeof domain === 'string')
      : [];
    const withMarkup = num('with_markup');
    const read = num('read');
    if (withMarkup !== null && read !== null && domains.length > 0) {
      return fillTemplate(t('fact.value.competitors_with_product_offer'), {
        with: n(withMarkup),
        read: n(read),
        domains: domains.join(', '),
      });
    }
  }

  if (code === 'geo.product_offer_markup_absent' && record !== null) {
    const pages = num('pages_checked');
    if (pages !== null) {
      return fillTemplate(t('fact.value.product_offer_absent'), {
        pages: n(pages),
        key: n(num('key_pages') ?? 0),
      });
    }
  }

  if (code === 'search.brand_query' && record !== null && typeof record['query'] === 'string') {
    const rank = num('own_rank');
    return rank === null
      ? fillTemplate(t('fact.value.search_brand_missing'), {
          query: record['query'],
          depth: n(num('depth_checked') ?? 0),
        })
      : fillTemplate(t('fact.value.search_brand_found'), { query: record['query'], rank: n(rank) });
  }

  if (code === 'signals.contacts_not_found' && record !== null) {
    const pages = num('pages_checked');
    const rendered = num('rendered_pages_checked');
    if (pages !== null) {
      return fillTemplate(t('fact.value.contacts_scope'), {
        pages: n(pages),
        rendered: n(rendered ?? 0),
      });
    }
  }

  return compactValue(value, t);
}

const compactValue = (value: unknown, t: Translate, limit = 300): string => {
  if (value === null || value === undefined) return '—';
  const scalar = scalarText(value, limit);
  if (scalar !== null) return scalar;

  if (Array.isArray(value)) {
    const rows = value
      .slice(0, MAX_FACT_ROWS)
      .map((item) => rowText(item, 120, t))
      .filter((row) => row !== '');
    const more = value.length > MAX_FACT_ROWS ? `\n… ${value.length - MAX_FACT_ROWS}` : '';
    return rows.length === 0 ? '—' : `${rows.join('\n')}${more}`;
  }

  const row = rowText(value, 120, t);
  return row === '' ? '—' : row;
};

function buildFindingView(
  finding: Finding,
  t: Translate,
  locale: ReportLocale,
  templateLabels: Map<string, string>,
): FindingView {
  const definition = isFindingCode(finding.code) ? findingDefinition(finding.code) : null;
  const category: FindingCategory | 'OTHER' = definition?.category ?? 'OTHER';
  const inference = finding.inferences[0] ?? null;
  const scope: FindingScope =
    finding.scope.type === 'site'
      ? 'site'
      : finding.scope.type === 'template'
        ? 'template'
        : 'page';

  return {
    id: finding.id,
    code: finding.code,
    section: finding.section,
    scope,
    scopeLabel: t(`scope.${scope}`),
    systemic: finding.systemic,
    templateRows: finding.template_breakdown.map((row) => ({
      templateId: row.template_id,
      templateLabel: templateLabels.get(row.template_id) ?? row.template_id,
      affected: row.affected,
      observed: row.observed,
      // Never "% of the site": the denominator is what the bounded crawl checked (CP2 § 17).
      coverageLabel: `${formatNumber(row.affected, locale)} ${t('coverage.of_checked')} ${formatNumber(row.observed, locale)}`,
      kind: row.kind,
      kindLabel: t(`template_finding.${row.kind}`),
      sampleUrls: row.sample_urls,
    })),
    severity: finding.severity,
    severityLabel: t(`severity.${finding.severity}`),
    category,
    categoryLabel: t(`category.${category}`),
    title: findingTitleOf(finding, t),
    description: isLabOnlyServerTiming(finding)
      ? t(
          `finding.${finding.code}.lab_only.description`,
          t(`finding.${finding.code}.description`, ''),
        )
      : t(`finding.${finding.code}.description`, ''),
    affectedCount: finding.scope.affected.count,
    totalCount: finding.scope.affected.total,
    affectedLabel: `${formatNumber(finding.scope.affected.count, locale)} / ${formatNumber(
      finding.scope.affected.total,
      locale,
    )}`,
    sampleUrls: finding.scope.affected.sample_urls,
    samplePath:
      scope === 'page' && finding.scope.affected.sample_urls[0] !== undefined
        ? pathOf(finding.scope.affected.sample_urls[0])
        : null,
    // A fact with no label of its own is audit evidence, not report copy.
    facts: finding.facts
      .filter((fact) => t(`fact.${fact.code}`, '') !== '')
      .map((fact) => ({
        code: fact.code,
        label: t(`fact.${fact.code}`),
        value: factText(fact.code, fact.value, t, locale),
      })),
    inference: inference === null ? null : t(`${inference.code}`, ''),
    contested: inference?.contested ?? false,
    recommendation:
      finding.recommendation === null ? null : t(`${finding.recommendation.code}`, ''),
    evidenceCount: finding.evidence_ids.length,
    evidenceLabel: `${t('field.evidence_items')}: ${finding.evidence_ids.length}`,
  };
}

function buildPageView(
  page: PageRecord,
  t: Translate,
  templateLabels: Map<string, string>,
): PageView {
  const depth = page.depth === null ? t('page.depth_unlinked') : String(page.depth);
  const canonicalLabel =
    page.canonical.state === 'self'
      ? t('canonical.self')
      : page.canonical.state === 'other'
        ? (page.canonical.resolved ?? t('canonical.other'))
        : t(`canonical.${page.canonical.state}`);

  const raw = page.raw;
  const headingCounts = raw === null ? null : raw.heading_counts;

  return {
    url: page.normalized_url,
    path: pathOf(page.normalized_url),
    headingsLabel:
      headingCounts === null
        ? null
        : (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)
            .filter((level) => headingCounts[level] > 0)
            .map((level) => `${level.toUpperCase()}: ${headingCounts[level]}`)
            .join(' · ') || null,
    hreflangLabel:
      raw === null || raw.hreflang.length === 0
        ? null
        : raw.hreflang.map((entry) => `${entry.hreflang} → ${entry.href}`).join('\n'),
    imagesLabel:
      raw === null || raw.images.total === 0
        ? null
        : `${raw.images.total} · ${t('field.images_alt_missing')}: ${raw.images.alt_missing} · ${t('field.images_without_dimensions')}: ${raw.images.without_dimensions}`,
    socialLabel:
      raw === null
        ? null
        : [
            raw.social.og_title === null ? null : `og:title`,
            raw.social.og_description === null ? null : `og:description`,
            raw.social.og_image === null ? null : `og:image`,
            raw.social.og_url === null ? null : `og:url`,
            raw.social.twitter_card === null ? null : `twitter:card`,
          ]
            .filter((value): value is string => value !== null)
            .join(', ') || t('field.none'),
    linksLabel: `${t('field.inlinks')}: ${page.inlink_count} · ${t('field.outlinks')}: ${page.outlink_count}`,
    typeReasons: page.page_type_reasons.map((reason) => t(`classify_reason.${reason}`, reason)),
    pageType: page.page_type,
    pageTypeLabel: t(`page_type.${page.page_type}`),
    pageTypeConfidence: page.page_type_confidence,
    templateId: page.template_id,
    templateLabel:
      page.template_id === null ? null : (templateLabels.get(page.template_id) ?? page.template_id),
    screenshot: page.screenshot_ref,
    status: page.http_status,
    statusLabel:
      page.error_code === null
        ? String(page.http_status)
        : page.error_code === 'ROBOTS_DISALLOWED'
          ? t('page.status_robots')
          : t('page.status_error'),
    indexable: page.indexable.value,
    indexabilityLabel: page.indexable.value
      ? t('indexability.indexable')
      : t(
          `indexability.reason.${page.indexable.reason_code ?? 'unknown'}`,
          t('indexability.blocked'),
        ),
    title: page.raw?.title ?? null,
    h1: page.raw?.h1 ?? null,
    depth,
    canonicalLabel,
    renderLabel: t(`render.state.${page.render.state}`),
    renderDiffLabels: page.render.diff_codes.map((code) => t(`render_diff.${code}`, code)),
    errorCode: page.error_code,
    errorLabel: page.error_code === null ? null : t(`error.${page.error_code}`, page.error_code),
  };
}

/**
 * How the crawl's page budget was spent (R3). An audit crawled before the planner existed
 * says so rather than showing zeroes, which would read as "no pattern found".
 */
const crawlPatterns = (result: AuditResult, t: Translate, n: (value: number) => string): string => {
  const plan = result.crawl_summary.plan;
  if (plan === null) return t('crawl.plan_not_recorded');
  return `${n(plan.patterns_sampled)} ${t('metric.of')} ${n(plan.patterns_found)}`;
};

const crawlSelection = (
  result: AuditResult,
  t: Translate,
  n: (value: number) => string,
): string => {
  const plan = result.crawl_summary.plan;
  if (plan === null) return t('crawl.plan_not_recorded');
  const parts = Object.entries(plan.selected_by_reason)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([reason, count]) => [t(`crawl_selection.${reason}`, ''), count] as const)
    .filter(([label]) => label !== '')
    .map(([label, count]) => `${label} — ${n(count)}`);
  return parts.length === 0 ? t('field.none') : parts.join(' · ');
};

const rows = (
  t: Translate,
  entries: [key: string, value: string, emphasis?: boolean][],
): ViewRow[] =>
  entries.map(([key, value, emphasis]) => ({
    key,
    label: t(`field.${key}`, key),
    value,
    ...(emphasis === true ? { emphasis: true } : {}),
  }));

/**
 * The scoring model's input record, in words. Everything here is a field the model actually
 * read; nothing is inferred, and an unrecognised shape falls back to a compact rendering
 * rather than to an empty cell.
 */
function scoreContributionDetail(raw: unknown, t: Translate, locale: ReportLocale): string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return compactValue(raw, t, 120);
  const record = raw as Record<string, unknown>;
  const parts: string[] = [];

  const affected = record['affected'];
  const total = record['total'];
  if (typeof affected === 'number' && typeof total === 'number') {
    parts.push(
      `${t('score.affected')}: ${formatNumber(affected, locale)} ${t('coverage.of_checked')} ${formatNumber(total, locale)}`,
    );
  }
  const indexable = record['indexable'];
  const observed = record['observed'];
  if (typeof indexable === 'number' && typeof observed === 'number') {
    parts.push(
      `${t('score.indexable')}: ${formatNumber(indexable, locale)} ${t('coverage.of_checked')} ${formatNumber(observed, locale)}`,
    );
  }
  const severity = record['severity'];
  if (typeof severity === 'string') parts.push(t(`severity.${severity}`, severity));
  const scope = record['scope'];
  if (typeof scope === 'string') parts.push(t(`scope.${scope}`, scope));
  if (record['systemic'] === true) parts.push(t('score.systemic'));
  else if (record['systemic'] === false) parts.push(t('score.isolated'));
  const capped = record['capped'];
  if (typeof capped === 'object' && capped !== null) {
    const { by, uncapped_delta: uncapped } = capped as { by?: unknown; uncapped_delta?: unknown };
    const kind = Array.isArray(by) && by.includes('performance') ? 'performance' : 'severity';
    if (typeof uncapped === 'number') {
      parts.push(
        fillTemplate(t(`score.capped.${kind}`), {
          uncapped: formatNumber(Number(uncapped.toFixed(1)), locale),
        }),
      );
    }
  }

  return parts.length === 0 ? compactValue(raw, t, 120) : parts.join(' · ');
}

const fillTemplate = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

const percent = (ratio: number | null, locale: ReportLocale): string =>
  ratio === null
    ? '—'
    : `${new Intl.NumberFormat(locale === 'ru' ? 'ru-RU' : 'en-GB', { maximumFractionDigits: 1 }).format(ratio * 100)}%`;

/**
 * A failed check's own detail, in words. A violation is `<subject>:<reason>` or just
 * `<reason>`; the reason is looked up under the check's own code, and the subject — `cls`,
 * `lcp`, a section name — is prefixed where the report has a name for it. Anything the
 * dictionary has no sentence for is left out rather than printed as a token, so the reader
 * never meets `cls:not_in_now` (review § 5.4).
 */
function qualityDetailMessage(code: string, detail: string | null, t: Translate): string | null {
  if (detail === null || detail.trim() === '') return null;
  const sentences = detail
    .split(';')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map((entry) => {
      const colon = entry.indexOf(':');
      const subject = colon === -1 ? null : entry.slice(0, colon);
      const reason = colon === -1 ? entry : entry.slice(colon + 1);
      const message = t(`quality.detail.${code}.${reason}`, '');
      if (message === '') return null;
      const subjectLabel = subject === null ? '' : t(`quality.subject.${subject}`, '');
      return subjectLabel === '' ? message : `${subjectLabel}: ${message}`;
    })
    .filter((entry): entry is string => entry !== null);
  const unique = [...new Set(sentences)];
  return unique.length === 0 ? null : unique.join(' ');
}

/**
 * The first page, and the strictest layer of the report. Every number comes from `facts`;
 * every step comes from a task the plan admitted on measured evidence. A score computed over a
 * sample says so next to itself, a figure whose evidence did not clear its bar is replaced by
 * the sentence saying so, and nothing unmeasured is printed as zero.
 */
function buildExecutiveSummary(
  facts: ReportFacts,
  competitors: CompetitorView,
  actionPlan: ActionPlanView,
  t: Translate,
  locale: ReportLocale,
): ExecutiveSummaryView {
  const n = (value: number): string => formatNumber(value, locale);
  const ratioOf = (part: number | null, whole: number | null): string =>
    part === null || whole === null
      ? t('exec.not_recorded')
      : fillTemplate(t('exec.ratio_of'), { part: n(part), whole: n(whole) });
  const coverage = facts.search.coverage;
  const serp = facts.search.serp;
  const presence = facts.search.presence;
  const serpReason = serp.reason === null ? '—' : t(`serp.reason.${serp.reason}`, serp.reason);
  const coverageReasons = coverage.reasons
    .map((code) => t(`coverage.sufficiency.reason.${code}`, code))
    .join('; ');

  const healthScope =
    facts.crawl.urls_discovered !== null && facts.crawl.urls_discovered > facts.crawl.pages_fetched
      ? fillTemplate(t('exec.health_scope'), {
          fetched: n(facts.crawl.pages_fetched),
          discovered: n(facts.crawl.urls_discovered),
          ratio: percent(facts.crawl.crawl_ratio, locale),
        })
      : fillTemplate(t('exec.health_scope_all'), { fetched: n(facts.crawl.pages_fetched) });

  const headline: MetricView[] = [
    ...(facts.technical_health.value === null
      ? []
      : [
          {
            key: 'exec_health',
            label: t('exec.health'),
            value: String(facts.technical_health.value),
            hint: `${healthScope} · ${t(
              facts.technical_health.includes_performance &&
                facts.technical_health.performance_state !== 'not_measured'
                ? 'exec.health_perf_included'
                : 'exec.health_perf_missing',
            )}`,
          },
        ]),
    ...(!facts.search.available
      ? []
      : [
          {
            key: 'exec_coverage',
            label: t('exec.coverage'),
            value: coverage.value === null ? '—' : String(coverage.value),
            hint:
              coverage.value === null
                ? `${t('exec.coverage_insufficient')}${coverageReasons === '' ? '' : `: ${coverageReasons}`}`
                : `${t(`coverage.sufficiency.state.${coverage.state}`)} · ${fillTemplate(
                    t('exec.coverage_context'),
                    {
                      serp: ratioOf(serp.checked_clusters, serp.eligible_clusters),
                      landings: ratioOf(
                        facts.crawl.seo_landings_crawled,
                        facts.crawl.seo_landings_known,
                      ),
                    },
                  )}`,
          },
        ]),
    {
      key: 'exec_pages',
      label: t('exec.pages'),
      value: n(facts.crawl.pages_fetched),
      hint:
        facts.crawl.seo_landings_known === null
          ? null
          : fillTemplate(t('exec.fact.landings'), {
              // `null` is "not recorded", and printing it as 0 would state a measurement.
              crawled:
                facts.crawl.seo_landings_crawled === null
                  ? t('exec.not_recorded')
                  : n(facts.crawl.seo_landings_crawled),
              known: n(facts.crawl.seo_landings_known),
            }),
    },
    {
      key: 'exec_visibility',
      label: t('exec.presence'),
      value:
        presence.state === 'not_measured'
          ? '—'
          : `${n(presence.queries_with_site ?? 0)} / ${n(presence.checked_queries)}`,
      hint:
        presence.state === 'not_measured'
          ? fillTemplate(t('exec.presence_not_measured'), { reason: serpReason })
          : fillTemplate(
              t(
                presence.state === 'observed_in_serp'
                  ? 'exec.presence_observed'
                  : 'exec.presence_not_observed',
              ),
              {
                count: n(presence.queries_with_site ?? 0),
                checked: n(presence.checked_queries),
                depth: n(presence.depth ?? 0),
              },
            ),
    },
  ];

  const findings: string[] = [];
  if (facts.technical_health.value !== null) {
    const composition = scoreCompositionOf(facts, t, locale);
    findings.push(
      [fillTemplate(t('exec.fact.health'), { value: facts.technical_health.value }), composition]
        .filter((part): part is string => part !== null)
        .join(' '),
    );
  }
  if (facts.crawl.cut_short && facts.crawl.urls_discovered !== null) {
    findings.push(
      fillTemplate(
        t(facts.crawl.safety_cap_triggered ? 'exec.fact.crawl_safety_cap' : 'exec.fact.crawl_cut'),
        {
          fetched: n(facts.crawl.pages_fetched),
          discovered: n(facts.crawl.urls_discovered),
          ratio: percent(facts.crawl.crawl_ratio, locale),
        },
      ),
    );
  } else if (facts.crawl.failed_total > 0 && facts.crawl.urls_discovered !== null) {
    // Attempted everything, lost a few. Different from a scope the audit declined, and the
    // sentence says which of the two happened (review § 16).
    findings.push(
      fillTemplate(t('exec.fact.crawl_complete_with_failures'), {
        fetched: n(facts.crawl.pages_fetched),
        discovered: n(facts.crawl.urls_discovered),
        failed: n(facts.crawl.failed_total),
      }),
    );
  }
  if (facts.search.available) {
    if (coverage.state === 'insufficient_evidence' || coverage.value === null) {
      findings.push(
        fillTemplate(t('exec.fact.coverage_insufficient'), {
          reasons:
            coverageReasons === ''
              ? t(`coverage.sufficiency.state.${coverage.state}`)
              : coverageReasons,
        }),
      );
    } else if (coverage.state === 'low_confidence') {
      findings.push(
        fillTemplate(t('exec.fact.coverage_low'), {
          value: coverage.value,
          reasons: coverageReasons,
        }),
      );
    } else {
      findings.push(
        fillTemplate(t('exec.fact.coverage'), {
          value: coverage.value,
          clusters:
            facts.search.confirmed === null ? t('exec.not_recorded') : n(facts.search.confirmed),
        }),
      );
    }
    findings.push(
      presence.state === 'not_measured'
        ? fillTemplate(t('exec.fact.presence_not_measured'), { reason: serpReason })
        : fillTemplate(
            t(
              presence.state === 'observed_in_serp'
                ? 'exec.fact.presence_observed'
                : 'exec.fact.presence_not_observed',
            ),
            {
              count: n(presence.queries_with_site ?? 0),
              checked: n(presence.checked_queries),
              depth: n(presence.depth ?? 0),
            },
          ),
    );
    if ((facts.search.overlap_risks_confirmed ?? 0) > 0) {
      findings.push(
        fillTemplate(t('exec.fact.overlap'), {
          count: n(facts.search.overlap_risks_confirmed ?? 0),
        }),
      );
    }
  }
  if (competitors.available && competitors.confirmedCount > 0) {
    findings.push(
      fillTemplate(t('exec.fact.competitors'), {
        candidates: n(competitors.candidateCount),
        qualified: n(competitors.confirmedCount),
        comparable: n(competitors.comparableCount),
      }),
    );
  }
  const leadGap = competitors.topGaps.find((gap) => gap.severity === 'high');
  if (leadGap !== undefined) findings.push(leadGap.explanation);
  if (facts.findings.errors > 0) {
    findings.push(fillTemplate(t('exec.fact.errors'), { count: n(facts.findings.errors) }));
  }
  if (facts.findings.systemic > 0) {
    findings.push(
      fillTemplate(t('exec.fact.systemic'), {
        count: n(facts.findings.systemic),
        total: n(facts.findings.total),
      }),
    );
  }

  /**
   * «С чего начать» — это первые задачи того же плана работ, и ничего кроме. Раньше здесь
   * собирался собственный список из разрывов и точек роста, и рядом с «Сейчас» на соседней
   * странице стояли два разных топ-3 об одном и том же аудите.
   */
  const actions: { title: string; detail: string }[] = actionPlan.executiveGroups
    .slice(0, 5)
    .map((group) => ({
      title: group.title,
      detail: [group.whereLabel, group.whatText]
        .filter((part) => part !== null && part !== '')
        .join(' · '),
    }));

  return {
    headline,
    findings: findings.slice(0, 7),
    actions: actions.slice(0, 5),
    findingsEmptyLabel: t('exec.no_findings'),
    actionsEmptyLabel: t('exec.no_actions'),
  };
}

/**
 * Имя шаблона, которое читатель может проверить по адресам рядом с ним. Метка берётся из
 * URL-паттерна, и на многоязычном сайте она регулярно оказывается ярлыком другой языковой
 * ветки: «шаблон /en/*» над списком русских адресов — технический отпечаток, а не описание.
 * Там, где метка не описывает собственные адреса шаблона, печатается нейтральный номер.
 */
function templateLabelDescribes(cluster: TemplateCluster): boolean {
  // The label may name one URL family or two joined with ` + `; it describes the template
  // when every address under it belongs to a family the label names.
  const prefixes = cluster.label
    .split('+')
    .map((part) => part.trim().split('*')[0] ?? '')
    .filter((prefix) => prefix.trim() !== '');
  const urls = cluster.urls.length > 0 ? cluster.urls : cluster.representatives.map((r) => r.url);
  const paths = urls.map((url) => pathOf(url));
  return (
    prefixes.length === 0 ||
    paths.length === 0 ||
    paths.every((path) => prefixes.some((prefix) => path.startsWith(prefix)))
  );
}

/**
 * Numbers run without gaps over the numbered names alone, and the templates printed one per row
 * take the first numbers: the ones folded into a group row come last, so the names a reader
 * meets in the appendix and in the plan read 1, 2, 3 rather than 4, 17, 52.
 */
function clientTemplateLabels(
  clusters: readonly TemplateCluster[],
  t: Translate,
): Map<string, string> {
  const out = new Map<string, string>();
  const generic: TemplateCluster[] = [];
  for (const cluster of clusters) {
    if (templateLabelDescribes(cluster)) out.set(cluster.template_id, cluster.label);
    else generic.push(cluster);
  }
  const ordered = [
    ...generic.filter((cluster) => !isGroupableCluster(cluster, false)),
    ...generic.filter((cluster) => isGroupableCluster(cluster, false)),
  ];
  ordered.forEach((cluster, index) => {
    out.set(cluster.template_id, fillTemplate(t('template.generic_label'), { index: index + 1 }));
  });
  return out;
}

/**
 * Из чего сложилась оценка — рядом с самой оценкой, а не в приложении. «64 из 100» под
 * заголовком «Техническое состояние» читается как «треть технического SEO сломана», тогда как
 * почти весь штраф может приходиться на лабораторную скорость нескольких страниц. Предложение
 * собирается из чисел аудита; захардкоженного текста здесь нет.
 */
function scoreCompositionOf(facts: ReportFacts, t: Translate, locale: ReportLocale): string | null {
  const penalty = facts.technical_health.penalty;
  if (facts.technical_health.value === null || penalty.total === 0) return null;
  const share = penalty.performance_share ?? 0;
  const coverage = facts.technical_health.performance_coverage;
  if (share < reportConfig.scoreCompositionShare) return null;
  const n = (value: number): string => formatNumber(value, locale);
  return fillTemplate(
    t(
      coverage === null
        ? 'score.composition.performance_dominant_unknown_scope'
        : 'score.composition.performance_dominant',
    ),
    {
      percent: Math.round(share * 100),
      pages: coverage === null ? '—' : n(coverage.valid),
      selected: coverage === null ? '—' : n(coverage.selected),
      rest:
        penalty.other_signal_codes.length === 0
          ? t('score.composition.no_other_penalty')
          : fillTemplate(t('score.composition.other_penalty'), {
              points: new Intl.NumberFormat(locale, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              }).format(penalty.from_other),
            }),
    },
  );
}

/**
 * The analyst half of completeness, stated where the status is stated. A run whose synthesis
 * did not finish says which sections are missing and that the measured half is not affected —
 * instead of «результаты сохранены и полны» over a report that lost its conclusions.
 */
function synthesisNoteOf(
  result: AuditResult,
  t: Translate,
): { title: string; detail: string } | null {
  const completeness = analystCompletenessOf(result);
  if (completeness.synthesis_complete) return null;
  return {
    title: t(`analyst.completeness.${completeness.synthesis_state}`, ''),
    detail: fillTemplate(t('analyst.completeness.detail'), {
      sections: completeness.missing_section_codes
        .map((code) => t(`analyst.section.${code}`, code))
        .join(', '),
    }),
  };
}

/**
 * The only place derived report values are computed (ADR-0006 / REPORTING.md § 1).
 * Both the result screen and the PDF consume this object, so their numbers cannot diverge.
 */
export function buildReportViewModel(
  result: AuditResult,
  options: {
    locale?: ReportLocale;
    /** `ref → data:` URI. Supplied by whoever can read the artifact directory. */
    screenshots?: Record<string, string>;
    /**
     * R12. The baseline audit, already migrated to the current schema. The comparison is
     * computed here, from the two snapshots, and never read from storage.
     */
    previous?: AuditResult | null;
  } = {},
): ReportViewModel {
  const locale = options.locale ?? reportConfig.defaultLocale;
  const t = createTranslator(locale);
  const n = (value: number): string => formatNumber(value, locale);

  const pages = result.page_inventory.pages;
  const seed =
    pages.find((page) => page.normalized_url === result.target.normalized_url) ?? pages[0] ?? null;
  const technical: TechnicalData | null = result.technical.data;
  const site: SiteIntelligenceData | null = result.site_intelligence.data;
  const clusters: TemplateCluster[] = site?.templates ?? result.templates.templates;
  const templateLabels = clientTemplateLabels(clusters, t);
  const screenshotData = options.screenshots ?? {};

  const search = buildSearchView(result, t, locale);
  const competitors = buildCompetitorView(
    result,
    t,
    new Map(
      (result.search_intelligence.data?.clusters ?? []).map(
        (cluster) => [cluster.cluster_id, clientClusterLabel(cluster)] as const,
      ),
    ),
  );
  const none = t('field.none');
  const missing = t('field.missing');

  const overview: ViewRow[] = [
    { key: 'input_url', label: t('field.input_url'), value: result.target.input_url },
    {
      key: 'final_url',
      label: t('field.final_url'),
      value: result.target.final_url ?? none,
      emphasis: true,
    },
    {
      key: 'http_status',
      label: t('field.http_status'),
      value: result.target.http_status === null ? none : String(result.target.http_status),
      emphasis: true,
    },
    { key: 'host', label: t('field.host'), value: result.target.host },
    {
      key: 'redirects',
      label: t('field.redirects'),
      value:
        result.target.redirect_chain.length === 0
          ? t('field.no_redirects')
          : result.target.redirect_chain.map((hop) => `${hop.status} → ${hop.url}`).join('\n'),
    },
  ];

  const pageBasics: ViewRow[] = [
    { key: 'title', label: t('field.title'), value: seed?.raw?.title ?? missing, emphasis: true },
    { key: 'h1', label: t('field.h1'), value: seed?.raw?.h1 ?? missing, emphasis: true },
    {
      key: 'h1_count',
      label: t('field.h1_count'),
      value: seed === null || seed.raw === null ? none : String(seed.raw.h1_count),
    },
    {
      key: 'text_chars',
      label: t('field.text_chars'),
      value:
        seed === null || seed.raw === null ? none : `${n(seed.raw.text_chars)} ${t('field.chars')}`,
      emphasis: true,
    },
    { key: 'content_type', label: t('field.content_type'), value: seed?.raw?.content_type ?? none },
    {
      key: 'fetched_at',
      label: t('field.fetched_at'),
      value: seed === null || seed.raw === null ? none : formatDate(seed.raw.fetched_at, locale),
    },
  ];

  const facts = reportFactsOf(result);

  const indexableCount = technical?.indexability.indexable ?? 0;
  const scoreValue = result.scores.axes.technical?.value ?? null;
  const labCoverage = facts.technical_health.performance_coverage;
  const labCoverageIncomplete =
    labCoverage !== null && labCoverage.selected > 0 && labCoverage.state !== 'complete'
      ? labCoverage
      : null;

  const searchCoverageValue = facts.search.coverage.value;

  const metrics: MetricView[] = [
    ...(scoreValue === null
      ? []
      : [
          {
            key: 'technical_health',
            label: t('metric.technical_health'),
            value: String(scoreValue),
            hint: [
              facts.crawl.urls_discovered !== null &&
              facts.crawl.urls_discovered > facts.crawl.pages_fetched
                ? fillTemplate(t('exec.health_scope'), {
                    fetched: n(facts.crawl.pages_fetched),
                    discovered: n(facts.crawl.urls_discovered),
                    ratio: percent(facts.crawl.crawl_ratio, locale),
                  })
                : t('metric.experimental'),
              ...(labCoverageIncomplete === null
                ? []
                : [
                    fillTemplate(t('exec.health_performance_coverage'), {
                      valid: n(labCoverageIncomplete.valid),
                      selected: n(labCoverageIncomplete.selected),
                    }),
                  ]),
            ].join(' · '),
          },
        ]),
    // Two axes, never blended: "Health 90" and "Coverage 90" say different things about a
    // site, and one number would hide both (CP3 § 29).
    ...(searchCoverageValue === null
      ? []
      : [
          {
            key: 'search_coverage',
            label: t('metric.search_coverage'),
            value: String(searchCoverageValue),
            // The model identifier belongs in the appendix, not next to the headline number.
            hint: `${t(`coverage.sufficiency.state.${facts.search.coverage.state}`)} · ${t(
              'search.metric.of',
            )} ${n(facts.search.confirmed ?? 0)} ${t('search.unit.clusters')}`,
          },
        ]),
    {
      key: 'pages_crawled',
      label: t('metric.pages_crawled'),
      value: n(result.crawl_summary.pages_fetched),
      hint:
        result.crawl_summary.pages_failed > 0
          ? `${t('metric.failed')}: ${n(result.crawl_summary.pages_failed)}`
          : null,
    },
    {
      key: 'indexable',
      label: t('metric.indexable'),
      value: n(indexableCount),
      hint: technical === null ? null : `${t('metric.of')} ${n(pages.length)}`,
    },
    {
      key: 'errors',
      label: t('metric.errors'),
      value: n(facts.findings.errors),
      hint: null,
    },
    {
      key: 'warnings',
      label: t('metric.warnings'),
      value: n(facts.findings.warnings),
      hint: `${t('severity.medium')} ${n(facts.findings.medium)} · ${t('severity.low')} ${n(facts.findings.low)}`,
    },
    {
      key: 'templates',
      label: t('metric.templates'),
      value: n(clusters.length),
      hint:
        site === null ? null : `${t('metric.unclassified')} ${n(site.unclassified_urls.length)}`,
    },
    {
      key: 'systemic',
      label: t('metric.systemic'),
      value: n(facts.findings.systemic),
      hint: `${t('metric.of')} ${n(facts.findings.total)}`,
    },
    {
      key: 'rendered',
      label: t('metric.rendered'),
      value: n(result.crawl_summary.pages_rendered),
      hint: technical === null ? null : `${t('metric.budget')} ${n(technical.render.budget)}`,
    },
  ];

  const crawl: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['crawl_seed', technical.crawl.seed_url],
          ['crawl_pages_requested', n(technical.crawl.pages_requested)],
          ['crawl_pages_fetched', n(technical.crawl.pages_fetched), true],
          ['crawl_pages_failed', n(technical.crawl.pages_failed)],
          ['crawl_blocked_by_robots', n(technical.crawl.pages_blocked_by_robots)],
          ['crawl_urls_discovered', n(technical.crawl.urls_discovered)],
          ['crawl_urls_not_visited', n(technical.crawl.urls_not_visited)],
          ['crawl_max_depth', n(technical.crawl.max_depth_reached)],
          ['crawl_retries', n(technical.crawl.retries)],
          ['crawl_duration', formatDuration(technical.crawl.duration_ms, t)],
          ['crawl_limited_by', t(`crawl_limit.${technical.crawl.limited_by}`)],
          /**
           * What the crawl refused and why. A URL missing from the audit is a fact with a
           * cause: a filter combination, a calendar, a loop — not a gap the reader has to
           * guess at (full crawl, coverage).
           */
          ...(result.crawl_summary.excluded.length === 0
            ? []
            : ([
                [
                  'crawl_excluded',
                  result.crawl_summary.excluded
                    .map((entry) => {
                      const line = `${t(`crawl_exclusion.${entry.reason}`, entry.reason)}: ${n(entry.count)}`;
                      const samples = entry.sample_urls
                        .slice(0, EXCLUSION_SAMPLE_LIMIT)
                        .map((url) => excludedUrlLabel(url, technical.crawl.host));
                      return samples.length === 0 ? line : `${line} — ${samples.join(', ')}`;
                    })
                    .join('\n'),
                ],
              ] as [string, string][])),
          ['crawl_patterns', crawlPatterns(result, t, n)],
          ['crawl_selection', crawlSelection(result, t, n)],
        ]);

  const robots: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['robots_url', technical.robots.url],
          [
            'robots_status',
            technical.robots.available
              ? String(technical.robots.status ?? '')
              : t('robots.unavailable'),
            true,
          ],
          ['robots_groups', n(technical.robots.group_count)],
          ['robots_rules', n(technical.robots.rule_count)],
          [
            'robots_crawl_delay',
            technical.robots.crawl_delay_ms === null
              ? none
              : `${n(technical.robots.crawl_delay_ms)} ${t('unit.ms')}`,
          ],
          [
            'robots_sitemaps',
            technical.robots.sitemap_declarations.length === 0
              ? none
              : technical.robots.sitemap_declarations.join('\n'),
          ],
          ['robots_allowed', n(technical.robots.states.allowed ?? 0)],
          ['robots_disallowed', n(technical.robots.states.disallowed ?? 0)],
        ]);

  const sitemaps: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          [
            'sitemap_documents',
            technical.sitemaps.documents.length === 0
              ? none
              : technical.sitemaps.documents
                  .map(
                    (document) =>
                      `${document.url} — ${
                        document.error_code === null
                          ? (document.status ?? '—')
                          : t(`error.${document.error_code}`, document.error_code)
                      } · ${t(`sitemap.kind.${document.kind}`)} · ${n(document.url_count)} URL`,
                  )
                  .join('\n'),
          ],
          ['sitemap_total_urls', n(technical.sitemaps.total_urls), true],
          ['sitemap_urls_crawled', n(technical.sitemaps.urls_crawled)],
          ['sitemap_urls_not_crawled', n(technical.sitemaps.urls_not_crawled)],
          ['sitemap_missing_pages', n(technical.sitemaps.crawled_urls_missing_from_sitemap)],
          ['sitemap_limited', technical.sitemaps.limited ? t('field.yes') : t('field.no')],
        ]);

  const statusDistribution: ViewRow[] =
    technical === null
      ? []
      : Object.entries(technical.status_distribution)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([status, count]) => ({
            key: status,
            label: status.startsWith('error:') ? t(`error.${status.slice(6)}`, status) : status,
            value: n(count),
          }));

  const indexability: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['idx_indexable', n(technical.indexability.indexable), true],
          ['idx_noindex', n(technical.indexability.noindex)],
          ['idx_robots_blocked', n(technical.indexability.robots_blocked)],
          ['idx_canonicalized', n(technical.indexability.canonicalized_away)],
          ['idx_non_html', n(technical.indexability.non_html)],
          ['idx_error', n(technical.indexability.error)],
        ]);

  const canonical: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['canonical_self', n(technical.canonical.self), true],
          ['canonical_other', n(technical.canonical.other)],
          ['canonical_missing', n(technical.canonical.missing)],
          ['canonical_invalid', n(technical.canonical.invalid)],
          ['canonical_clusters', n(technical.canonical.clusters.length)],
        ]);

  const onPage: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['onpage_titles_missing', n(technical.on_page.titles_missing)],
          ['onpage_titles_duplicated', n(technical.on_page.titles_duplicated)],
          ['onpage_descriptions_missing', n(technical.on_page.descriptions_missing)],
          ['onpage_descriptions_duplicated', n(technical.on_page.descriptions_duplicated)],
          ['onpage_h1_missing', n(technical.on_page.h1_missing)],
          ['onpage_h1_multiple', n(technical.on_page.h1_multiple)],
          ['onpage_hreflang_pages', n(technical.on_page.hreflang_pages)],
          ['onpage_structured_data_pages', n(technical.on_page.structured_data_pages)],
        ]);

  const architecture: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['links_internal', n(technical.link_graph.internal_links_total), true],
          ['links_external', n(technical.link_graph.external_links_total)],
          ['links_nofollow', n(technical.link_graph.nofollow_internal)],
          ['links_broken', n(technical.link_graph.broken_internal)],
          ['links_redirecting', n(technical.link_graph.redirecting_internal)],
          [
            'depth_histogram',
            Object.entries(technical.link_graph.depth_histogram)
              .sort(([a], [b]) =>
                a === 'unlinked' ? 1 : b === 'unlinked' ? -1 : Number(a) - Number(b),
              )
              .map(
                ([depth, count]) =>
                  `${depth === 'unlinked' ? t('page.depth_unlinked') : `${t('field.depth')} ${depth}`}: ${n(count)}`,
              )
              .join('\n'),
          ],
          [
            'links_without_inlinks',
            facts.links.pages_without_observed_inlinks === null
              ? t('field.not_recorded', '—')
              : n(facts.links.pages_without_observed_inlinks),
          ],
        ]);

  const findingGroups: FindingGroupView[] = SEVERITIES.map((severity) => {
    const items = dedupeFindingViews(
      result.findings
        .filter((finding) => finding.severity === severity)
        .sort((a, b) => a.priority.rank - b.priority.rank)
        .map((finding) => buildFindingView(finding, t, locale, templateLabels)),
      t,
    );
    return { severity, label: t(`severity.${severity}`), count: items.length, items };
  }).filter((group) => group.count > 0);

  const screenshotViews: ScreenshotView[] = result.artifacts.screenshots.map((shot) => ({
    ref: shot.ref,
    url: shot.url,
    templateId: shot.template_id,
    templateLabel: templateLabels.get(shot.template_id) ?? shot.template_id,
    pageTypeLabel: t(`page_type.${shot.page_type}`),
    capturedAtLabel: formatDate(shot.captured_at, locale),
    viewportLabel: `${shot.viewport.width}×${shot.viewport.height}`,
    renderStateLabel: t(`render.state.${shot.render_state}`, shot.render_state),
    dataUri: screenshotData[shot.ref] ?? null,
  }));

  const findingTitle = (code: string): string => t(`finding.${code}.title`, code);

  const templateFindingView = (row: {
    code: string;
    severity: string;
    affected: number;
    observed: number;
    kind: 'systemic' | 'exception' | 'mixed';
    sample_urls: string[];
  }): TemplateFindingView => ({
    code: row.code,
    title: findingTitle(row.code),
    severity: row.severity,
    severityLabel: t(`severity.${row.severity}`, row.severity),
    affected: row.affected,
    observed: row.observed,
    observedLabel: `${n(row.affected)} ${t('coverage.of_checked')} ${n(row.observed)}`,
    kind: row.kind,
    kindLabel: t(`template_finding.${row.kind}`),
    sampleUrls: row.sample_urls,
  });

  const templates: TemplateView[] = clusters.map((cluster) => ({
    id: cluster.template_id,
    label: templateLabels.get(cluster.template_id) ?? cluster.label,
    pageType: cluster.page_type,
    pageTypeLabel: t(`page_type.${cluster.page_type}`),
    confidence: cluster.page_type_confidence,
    confidenceLabel: `${Math.round(cluster.page_type_confidence * 100)}%`,
    reasons: cluster.page_type_reasons.map((reason) => t(`classify_reason.${reason}`, reason)),
    urlPatterns: cluster.url_patterns,
    observed: cluster.coverage.observed,
    discovered: cluster.coverage.discovered,
    coverageLabel:
      cluster.coverage.discovered > cluster.coverage.observed
        ? `${n(cluster.coverage.observed)} ${t('coverage.of_discovered')} ${n(cluster.coverage.discovered)}`
        : `${n(cluster.coverage.observed)}`,
    rendered: cluster.coverage.rendered,
    indexable: cluster.indexable,
    depthLabel:
      cluster.depth.min === null
        ? t('page.depth_unlinked')
        : cluster.depth.min === cluster.depth.max
          ? String(cluster.depth.min)
          : `${cluster.depth.min}–${cluster.depth.max}`,
    // CSS-класс из вёрстки — отпечаток для разработчика, а не описание шаблона: «border,
    // flex, font-medium» в SEO-отчёте ничего клиенту не говорит. Строка без собственной
    // подписи в клиентский отчёт не идёт; сам отпечаток остаётся в `AuditResult`.
    characteristics: cluster.characteristics
      .filter((row) => t(`template_characteristic.${row.key}`, '') !== '')
      .map((row) => ({
        key: row.key,
        label: t(`template_characteristic.${row.key}`),
        value: row.value,
      })),
    representatives: cluster.representatives.map((representative) => ({
      url: representative.url,
      reasonLabel: t(`representative.${representative.reason_code}`, representative.reason_code),
      depth:
        representative.depth === null ? t('page.depth_unlinked') : String(representative.depth),
      findings: representative.findings,
      wordCount: representative.word_count,
      screenshot: representative.screenshot_ref,
    })),
    systemic: cluster.findings.filter((row) => row.kind === 'systemic').map(templateFindingView),
    exceptions: cluster.findings.filter((row) => row.kind === 'exception').map(templateFindingView),
    outliers: cluster.outliers.map((outlier) => ({
      url: outlier.url,
      reasons: outlier.reason_codes.map((code) => t(`outlier.${code}`, code)),
    })),
    screenshots: screenshotViews.filter((shot) => shot.templateId === cluster.template_id),
    groupable: isGroupableCluster(cluster, templateLabelDescribes(cluster)),
    fingerprint: cluster.fingerprint,
    algorithmVersion: cluster.algorithm_version,
  }));

  const pageTypes: PageTypeRowView[] = (site?.page_types ?? []).map((row) => ({
    pageType: row.page_type,
    label: t(`page_type.${row.page_type}`),
    observed: row.observed,
    discovered: row.discovered,
    indexable: row.indexable,
    templates: row.templates,
    discoveredLabel:
      row.discovered > row.observed
        ? `${n(row.observed)} ${t('coverage.of_discovered')} ${n(row.discovered)}`
        : `${n(row.observed)}`,
  }));

  const siteCoverage: ViewRow[] =
    site === null
      ? []
      : rows(t, [
          ['coverage_discovered', n(site.coverage.discovered)],
          ['coverage_observed', n(site.coverage.observed), true],
          ['coverage_rendered', n(site.coverage.rendered)],
          [
            'coverage_ratio',
            site.coverage.ratio === null ? none : `${(site.coverage.ratio * 100).toFixed(1)}%`,
          ],
          ['coverage_sampled', site.coverage.sampled ? t('field.yes') : t('field.no')],
        ]);

  const architecture2: ViewRow[] =
    site === null
      ? []
      : rows(t, [
          [
            'arch_sitemap_only',
            n(facts.links.pages_reached_only_via_sitemap ?? site.architecture.sitemap_only_pages),
          ],
          ['arch_not_in_sitemap', n(site.architecture.crawled_not_in_sitemap)],
          [
            'arch_without_inlinks',
            n(
              facts.links.pages_without_observed_inlinks ?? site.architecture.pages_without_inlinks,
            ),
          ],
          [
            'arch_by_type',
            site.architecture.by_page_type
              .map(
                (row) =>
                  `${t(`page_type.${row.page_type}`)}: ${n(row.observed)} · ${t('field.depth')} ${
                    row.avg_depth === null ? '—' : row.avg_depth
                  } · ${t('field.inlinks')} ${row.avg_inlinks}`,
              )
              .join('\n'),
          ],
        ]);

  const scoreComposition = scoreCompositionOf(facts, t, locale);

  const scoreAxis = result.scores.axes.technical ?? null;
  const score: ScoreView | null =
    scoreAxis === undefined || scoreAxis === null
      ? null
      : {
          value: scoreAxis.value,
          version: result.scores.version,
          experimental: result.scores.version.startsWith('technical-health'),
          composition: scoreComposition,
          noteLabels: [
            t('score.disclaimer'),
            ...(facts.crawl.cut_short ? [t('score.note.based_on_small_sample')] : []),
            t(
              facts.technical_health.includes_performance &&
                facts.technical_health.performance_state !== 'not_measured'
                ? 'score.note.includes_lab_performance'
                : 'score.note.performance_not_measured',
            ),
            ...(() => {
              const coverage = facts.technical_health.performance_coverage;
              return coverage === null || coverage.selected === 0 || coverage.state === 'complete'
                ? []
                : [
                    fillTemplate(t('score.note.performance_coverage_incomplete'), {
                      valid: coverage.valid,
                      selected: coverage.selected,
                    }),
                  ];
            })(),
          ],
          /**
           * `raw` is the scoring model's own input record. Printing it as JSON put a debug
           * dump on the second page of a report a director reads; the same numbers are
           * stated as a sentence instead, and the record stays in `AuditResult` for anyone
           * who wants it (polish § 12).
           */
          breakdown: scoreAxis.contributions.map((contribution) => ({
            code: contribution.signal_code,
            label: findingTitle(contribution.signal_code),
            detail: scoreContributionDetail(contribution.raw, t, locale),
            delta: contribution.delta.toFixed(1),
          })),
          performance: (() => {
            const axis = result.scores.axes.performance ?? null;
            const coverage = axis?.measurement_coverage?.performance ?? null;
            if (axis === null || axis === undefined) return null;
            return {
              value: axis.value,
              scopeLabel:
                coverage === null
                  ? t('exec.not_recorded')
                  : fillTemplate(t('score.performance.scope'), {
                      valid: n(coverage.valid),
                      selected: n(coverage.selected),
                    }),
              confidenceLabel:
                axis.confidence === null || axis.confidence === undefined
                  ? null
                  : t(`score.confidence.${axis.confidence}`, ''),
              noteLabels: [t('score.performance.note')],
            };
          })(),
        };

  // The hreflang findings count pages; a page with three broken pairs is one page there, so
  // the appendix counts the same unit or the two numbers disagree.
  const pagesOf = (issues: { url: string }[]): number => new Set(issues.map((i) => i.url)).size;
  const hreflang: ViewRow[] =
    technical === null || technical.hreflang.pages_with_hreflang === 0
      ? []
      : rows(t, [
          ['hreflang_pages', n(technical.hreflang.pages_with_hreflang), true],
          ['hreflang_entries', n(technical.hreflang.entries)],
          ['hreflang_languages', technical.hreflang.languages.join(', ') || none],
          ['hreflang_x_default', technical.hreflang.has_x_default ? t('field.yes') : t('field.no')],
          ['hreflang_invalid', n(pagesOf(technical.hreflang.invalid))],
          ['hreflang_duplicates', n(pagesOf(technical.hreflang.duplicates))],
          ['hreflang_missing_self', n(technical.hreflang.missing_self.length)],
          ['hreflang_missing_reciprocal', n(pagesOf(technical.hreflang.missing_reciprocal))],
          ['hreflang_unverified', n(pagesOf(technical.hreflang.unverified))],
          ['hreflang_target_not_ok', n(pagesOf(technical.hreflang.target_not_ok))],
        ]);

  const social: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['social_pages', n(technical.social.pages_checked)],
          ['social_og_title_missing', n(technical.social.og_title_missing)],
          ['social_og_description_missing', n(technical.social.og_description_missing)],
          ['social_og_image_missing', n(technical.social.og_image_missing)],
          ['social_og_url_missing', n(technical.social.og_url_missing)],
          ['social_og_url_mismatch', n(technical.social.og_url_mismatch)],
          ['social_twitter_card_missing', n(technical.social.twitter_card_missing)],
          [
            'social_shared_images',
            technical.social.shared_og_images.length === 0
              ? none
              : technical.social.shared_og_images
                  .slice(0, 5)
                  .map((group) => `${group.count} × ${group.image}`)
                  .join('\n'),
          ],
        ]);

  const images: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['images_total', n(technical.images.images_total), true],
          ['images_alt_missing', n(technical.images.alt_missing)],
          ['images_alt_empty', n(technical.images.alt_empty)],
          ['images_without_dimensions', n(technical.images.without_dimensions)],
          ['images_lazy', n(technical.images.lazy)],
          ['images_external', n(technical.images.external)],
          ['images_pages_missing_alt', n(technical.images.pages_with_missing_alt.length)],
          ['images_probed', n(technical.images.probed)],
        ]);

  const headingsSummary: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['headings_total', n(technical.headings.headings_total), true],
          [
            'headings_levels',
            Object.entries(technical.headings.level_counts)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([level, count]) => `${level.toUpperCase()}: ${n(count)}`)
              .join(' · ') || none,
          ],
          ['headings_skipped', n(technical.headings.skipped_levels.length)],
          ['headings_empty', n(technical.headings.empty_headings.length)],
          ['headings_starts_below_h1', n(technical.headings.starts_below_h1.length)],
          ['headings_repeated', n(technical.headings.repeated_headings.length)],
        ]);

  const hostTls: ViewRow[] =
    technical === null || !technical.host.checked
      ? []
      : rows(t, [
          ['host_canonical', technical.host.canonical_host ?? t('host.ambiguous'), true],
          ['host_scheme', technical.host.canonical_scheme ?? none],
          [
            'host_https',
            technical.host.https_available === null
              ? t('field.not_established')
              : technical.host.https_available
                ? t('field.yes')
                : t('field.no'),
          ],
          [
            'host_http_redirect',
            technical.host.http_redirects_to_https === null
              ? t('field.unknown')
              : technical.host.http_redirects_to_https
                ? t('field.yes')
                : t('field.no'),
          ],
          [
            'host_multiple_live',
            technical.host.multiple_live_variants ? t('field.yes') : t('field.no'),
          ],
          /**
           * The chain, hop by hop. `status` is the status of the *final* response, so
           * printing "http://site/ → 200 → https://site/" read as though the HTTP address
           * had answered 200 itself. Where the hops were recorded the real codes are shown;
           * where they were not — audits written before they were kept — the line says the
           * redirect was confirmed rather than inventing a code for it (polish § 11).
           */
          [
            'host_variants',
            technical.host.variants
              .map((variant) => {
                if (variant.error_code !== null)
                  return `${variant.url} → ${t(`error.${variant.error_code}`, variant.error_code)}`;
                const hops = variant.redirect_chain
                  .map((hop) => `${hop.url} → ${hop.status}`)
                  .join('\n  ');
                if (variant.redirects === 0) {
                  return `${variant.url} → ${variant.status ?? '—'}`;
                }
                if (variant.redirect_chain.length === 0) {
                  const target = variant.final_url ?? '—';
                  return `${variant.url} ⇒ ${target} → ${variant.status ?? '—'}\n  ${t(
                    'host.redirect_chain_unknown',
                  )}`;
                }
                return `${hops}\n  ${variant.final_url ?? '—'} → ${variant.status ?? '—'}`;
              })
              .join('\n'),
          ],
          [
            'tls_valid',
            technical.tls.valid === null
              ? t('field.unknown')
              : technical.tls.valid
                ? t('field.yes')
                : t('field.no'),
          ],
          ['tls_issuer', technical.tls.issuer ?? t('field.unknown')],
          ['tls_valid_to', technical.tls.valid_to ?? t('field.unknown')],
          [
            'tls_days_left',
            technical.tls.days_until_expiry === null
              ? t('field.unknown')
              : n(technical.tls.days_until_expiry),
          ],
          ['tls_protocol', technical.tls.protocol ?? t('field.unknown')],
        ]);

  const externalLinks: ViewRow[] =
    technical === null || technical.external_links.unique_urls === 0
      ? []
      : rows(t, [
          ['external_unique', n(technical.external_links.unique_urls), true],
          [
            'external_checked',
            `${n(technical.external_links.checked)} / ${n(technical.external_links.budget)}`,
          ],
          ['external_ok', n(technical.external_links.ok)],
          ['external_redirect', n(technical.external_links.redirect)],
          ['external_broken', n(technical.external_links.broken)],
          ['external_unverified', n(technical.external_links.unverified)],
        ]);

  const redirectLoops: ViewRow[] =
    technical === null || technical.redirect_loops.loops.length === 0
      ? []
      : rows(t, [
          ['redirect_loops_count', n(technical.redirect_loops.loops.length), true],
          [
            'redirect_loops_list',
            [
              ...technical.redirect_loops.loops
                .slice(0, REDIRECT_LOOP_LIMIT)
                .map((loop) => `${t(`redirect_loop.${loop.kind}`)}: ${loop.chain.join(' → ')}`),
              // The count above is over every loop; this list is not, and says so.
              ...(technical.redirect_loops.loops.length > REDIRECT_LOOP_LIMIT
                ? [
                    renderedScope(technical.redirect_loops.loops.length, REDIRECT_LOOP_LIMIT, t, n)
                      .label ?? '',
                  ]
                : []),
            ].join('\n'),
          ],
        ]);

  const renderComparisons: RenderComparisonView[] =
    technical === null
      ? []
      : technical.render.comparisons.map((comparison) => ({
          url: comparison.url,
          path: pathOf(comparison.url),
          reasonLabel: t(`render_reason.${comparison.reason_code}`, comparison.reason_code),
          statusLabel: t(`render.state.${comparison.status}`),
          rawText: `${n(comparison.raw.text_chars)} ${t('field.chars')}`,
          renderedText:
            comparison.rendered === null
              ? none
              : `${n(comparison.rendered.text_chars)} ${t('field.chars')}`,
          differences: comparison.diff_codes.map((code) => t(`render_diff.${code}`, code)),
        }));

  const renderSummary: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          ['render_budget', n(technical.render.budget)],
          ['render_selected', n(technical.render.selected)],
          ['render_rendered', n(technical.render.rendered), true],
          ['render_failed', n(technical.render.failed)],
        ]);

  const appendix: ViewRow[] =
    technical === null
      ? []
      : rows(t, [
          [
            'limit_max_pages',
            technical.crawl.limits.max_pages === null
              ? t('limit.max_pages.full_crawl')
              : n(technical.crawl.limits.max_pages),
          ],
          [
            'limit_safety_max_pages',
            technical.crawl.limits.safety_max_pages === 0
              ? t('exec.not_recorded')
              : n(technical.crawl.limits.safety_max_pages),
          ],
          ['limit_max_depth', n(technical.crawl.limits.max_depth)],
          ['limit_max_render', n(technical.crawl.limits.max_render_pages)],
          ['limit_concurrency', n(technical.crawl.limits.concurrency)],
          ['limit_timeout', `${n(technical.crawl.limits.request_timeout_ms)} ${t('unit.ms')}`],
          [
            'limit_response_bytes',
            `${n(Math.round(technical.crawl.limits.max_response_bytes / 1024 / 1024))} MB`,
          ],
          ['limit_redirects', n(technical.crawl.limits.max_redirects)],
          ['limit_crawl_wall_clock', formatDuration(technical.crawl.limits.wall_clock_ms, t)],
          ['limit_retries', n(technical.crawl.limits.retry_max_attempts)],
        ]);

  // CP5 accounting sits in the appendix, never in the narrative: which model answered and
  // what it cost is developer evidence, not something a decision-maker reads first.
  const clientActions = buildClientActionLayerView(result, t, templateLabels);
  const actionPlanView = buildActionPlanView(clientActions, t);
  const analyst = buildAnalystView(result, t, facts, clientActions.actions);
  const findingViewById = new Map(
    result.findings.map(
      (finding) => [finding.id, buildFindingView(finding, t, locale, templateLabels)] as const,
    ),
  );
  const main = buildMainReportView({
    result,
    facts,
    t,
    locale,
    layer: clientActions,
    plan: actionPlanView,
    findingOf: (id) => findingViewById.get(id) ?? null,
  });
  const coveredByMain = new Set(main.findings.items.flatMap((item) => item.findingIds));
  const bySeverityThenRank = (a: Finding, b: Finding): number =>
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
    a.priority.rank - b.priority.rank;
  const mainEvidence = dedupeFindingViews(
    [...result.findings]
      .filter((finding) => coveredByMain.has(finding.id))
      .sort(bySeverityThenRank)
      .map((finding) => findingViewById.get(finding.id)!),
    t,
  );
  const remainingFindings = dedupeFindingViews(
    [...result.findings]
      .filter((finding) => !coveredByMain.has(finding.id))
      .sort(bySeverityThenRank)
      .map((finding) => findingViewById.get(finding.id)!),
    t,
  );
  // The main part points at the appendix table by its size; the count is of its rows.
  main.findings.moreNote =
    remainingFindings.length === 0
      ? null
      : fillTemplate(t('main.findings.more'), { count: remainingFindings.length });
  appendix.push(
    ...analyst.meta.map((row) => ({
      key: `analyst_${row.label}`,
      label: row.label,
      value: row.value,
    })),
  );

  /**
   * CP4 compares pricing, contacts, reviews, legal identity, trial, refund and CTA between
   * the target page and the competitor pages it managed to read. That is not the standalone
   * commercial audit this row was written for, but it is not nothing either — so the row
   * says "partially", with the scope spelled out, rather than claiming either extreme
   * (polish § 6).
   */
  const commercialPartly =
    result.commercial_factors.data === null &&
    competitors.available &&
    competitors.comparableCount > 0;

  // One state per section (`facts.collection`): the label and its reason are read off it, so
  // "checked" can never stand beside "the budget ran out".
  const stoppedBy = result.competitor_intelligence.data?.budget.stopped_by ?? [];
  const coverageRows: CoverageRow[] = SECTION_KEYS.map((key) => {
    if (key === 'commercial_factors' && commercialPartly) {
      return {
        key,
        label: t(`audit_section.${key}`),
        status: 'partial',
        statusLabel: t('collection.state.partial'),
        reasonLabel: t('coverage.commercial_partial'),
      };
    }
    const { state, reason_code: reason } = facts.collection[key];
    const reasonLabel =
      reason === null
        ? null
        : key === 'technical' && reason.startsWith('crawl_')
          ? fillTemplate(t(`coverage.technical.${reason}`, t(`reason.${reason}`, '')), {
              fetched: n(facts.crawl.pages_fetched),
              failed: n(facts.crawl.pages_failed),
              discovered: n(facts.crawl.urls_discovered ?? facts.crawl.pages_requested),
            }) || null
          : key === 'serp' && reason === 'serp_partial_cluster_coverage'
            ? fillTemplate(t('coverage.serp.partial_cluster_coverage'), {
                checked: n(facts.search.serp.checked_clusters),
                eligible: n(facts.search.serp.eligible_clusters ?? 0),
              })
            : key === 'competitors' && state === 'partial' && stoppedBy.length > 0
              ? fillTemplate(t('competitors.partial.stopped'), {
                  stopped: stoppedBy
                    .map((code) => t(`competitors.stopped.${code}`, ''))
                    .filter((label) => label !== '')
                    .join(', '),
                })
              : key === 'competitors'
                ? competitorReasonLabel(reason, t)
                : t(`coverage.${key}.${reason}`, '') || t(`reason.${reason}`, '') || null;
    return {
      key,
      label: t(`audit_section.${key}`),
      status: state === 'completed' ? 'ok' : state === 'complete_with_failures' ? 'partial' : state,
      statusLabel: t(`collection.state.${state}`),
      reasonLabel,
    };
  });

  // «Завершён» is the pipeline's word for "every stage ran"; beside sections the report itself
  // calls «Проверено частично» it reads as a contradiction unless the cover names them.
  const partialSectionLabels = SECTION_KEYS.filter(
    (key) =>
      (key === 'commercial_factors' && commercialPartly) ||
      facts.collection[key].state === 'partial',
  ).map((key) => t(`audit_section.${key}`));

  const quality = result.report_quality;
  const pageViews = [...pages]
    .sort(
      (a, b) =>
        (a.depth ?? Number.MAX_SAFE_INTEGER) - (b.depth ?? Number.MAX_SAFE_INTEGER) ||
        (a.normalized_url < b.normalized_url ? -1 : 1),
    )
    .map((page) => buildPageView(page, t, templateLabels));
  const warningViews = result.warnings
    .filter(
      (warning) =>
        !PIPELINE_SELF_REPAIR_CODES.has(warning.code) &&
        !PIPELINE_SELF_REPAIR_MESSAGES.has(warning.message),
    )
    .map((warning) => ({
      code: warning.code,
      message: localizedWarning(warning.code, warning.message, t),
    }));
  const warningGroups = new Map<string, { code: string; message: string; count: number }>();
  for (const warning of warningViews) {
    const key = `${warning.code}|${warning.message}`;
    const entry = warningGroups.get(key) ?? { ...warning, count: 0 };
    entry.count += 1;
    warningGroups.set(key, entry);
  }

  return {
    locale,
    facts,
    quality:
      quality === null
        ? null
        : {
            status: quality.status,
            banner: quality.status === 'ok' ? null : t(`quality.banner.${quality.status}`),
            failed: quality.checks
              .filter((check) => !check.passed)
              .map((check) => ({
                code: check.code,
                label: t(`quality.check.${check.code}`, check.code),
                humanMessage: qualityDetailMessage(check.code, check.detail, t),
                detail: check.detail,
              })),
          },
    signals: buildSignalsView(result, t, n),
    freshness: dataFreshnessRows(result, t, locale),
    statusNote:
      t(`report.status_note.${result.metadata.status}`, '') ||
      (result.metadata.status === 'COMPLETED' && partialSectionLabels.length > 0
        ? fillTemplate(t('report.status_note.completed_partial_sections'), {
            sections: partialSectionLabels.join(', '),
          })
        : null),
    synthesisNote: synthesisNoteOf(result, t),
    brand: reportConfig.brand,
    analyzed: technical !== null,
    header: {
      title: t('report.title'),
      subtitle: t('report.subtitle'),
      host: result.target.host,
      targetUrl: result.target.final_url ?? result.target.normalized_url,
      generatedAtLabel: t('report.generated_at'),
      generatedAt: formatDate(result.metadata.finished_at ?? result.metadata.created_at, locale),
      auditId: result.audit_id,
      statusLabel: t(`audit_status.${result.metadata.status}`),
      status: result.metadata.status,
    },
    titles: {
      overview: t('section.overview'),
      pageBasics: t('section.page_basics'),
      coverage: t('section.coverage'),
      warnings: t('section.warnings'),
      howToRead: t('section.how_to_read'),
      summary: t('section.summary'),
      findings: t('section.findings'),
      crawl: t('section.crawl'),
      indexability: t('section.indexability'),
      onPage: t('section.on_page'),
      architecture: t('section.architecture'),
      rawRender: t('section.raw_render'),
      pages: t('section.pages'),
      templates: t('section.templates'),
      siteStructure: t('section.site_structure'),
      internationalization: t('section.internationalization'),
      social: t('section.social'),
      images: t('section.images'),
      headings: t('section.headings'),
      hostTls: t('section.host_tls'),
      externalLinks: t('section.external_links'),
      screenshots: t('section.screenshots'),
      score: t('section.score'),
      search: t('section.search'),
      searchCoverage: t('section.search_coverage'),
      searchOpportunities: t('section.search_opportunities'),
      searchCompetitors: t('section.search_competitors'),
      competitors: t('section.competitors'),
      competitorGaps: t('section.competitor_gaps'),
      competitorAppendix: t('section.competitor_appendix'),
      analyst: t('section.analyst'),
      content: t('section.content'),
      geo: t('section.geo'),
      performance: t('section.performance'),
      changes: t('section.changes'),
      actionPlan: t('action_plan.title'),
      searchMethodology: t('section.search_methodology'),
      methodology: t('section.methodology'),
      appendix: t('section.appendix'),
      executive: t('exec.title'),
      commercialFactors: t('section.commercial_factors'),
      appendixDivider: t('section.appendix_divider'),
    },
    meta: [
      { key: 'audit_id', label: t('report.audit_id'), value: result.audit_id },
      {
        key: 'profile',
        label: t('report.profile'),
        value: t(`report.profile.${result.metadata.profile}`),
      },
      { key: 'schema', label: t('report.schema_version'), value: result.schema_version },
      { key: 'app', label: t('report.app_version'), value: result.metadata.app_version },
    ],
    metrics,
    overview,
    pageBasics,
    crawl,
    robots,
    sitemaps,
    statusDistribution,
    indexability,
    canonical,
    onPage,
    architecture,
    duplicates: {
      titles: takeRendered(technical?.duplicates.titles ?? [], DUPLICATE_GROUP_LIMIT, t, n),
      descriptions: takeRendered(
        technical?.duplicates.descriptions ?? [],
        DUPLICATE_GROUP_LIMIT,
        t,
        n,
      ),
      urlVariants: takeRendered(
        technical?.duplicates.url_variants ?? [],
        DUPLICATE_GROUP_LIMIT,
        t,
        n,
      ),
    },
    findingGroups,
    findingsEmptyLabel: t('findings.empty'),
    main,
    remainingFindings,
    mainEvidence,
    clientAppendix: buildClientAppendixView({
      result,
      facts,
      t,
      n,
      search,
      competitors,
      plan: actionPlanView,
      remainingFindings,
      statusLine:
        result.metadata.status === 'COMPLETED'
          ? null
          : fillTemplate(t('appendix.method.status'), {
              status: t(`audit_status.${result.metadata.status}`),
            }),
      // Search, result pages, speed and the crawl get their own plain lines in the method
      // block; a section this app version never collects is not a gap in this audit.
      sectionGaps: coverageRows
        .filter(
          (row) =>
            row.status !== 'ok' &&
            !['technical', 'search_demand', 'serp', 'performance', 'commercial_factors'].includes(
              row.key,
            ) &&
            row.reasonLabel !== t('reason.not_implemented_in_checkpoint'),
        )
        .map((row) => `${row.label}: ${(row.reasonLabel ?? row.statusLabel).replace(/\.$/, '')}.`),
    }),
    templates,
    templateSplit: templateSplitOf(templates, t),
    pageTypes,
    siteCoverage,
    architecture2,
    screenshots: screenshotViews,
    score,
    search,
    competitors,
    content: buildContentView(result, t),
    geo: buildGeoView(result, t),
    performance: buildPerformanceView(result, t),
    changes: buildDiffView(result, options.previous ?? null, t),
    actionPlan: actionPlanView,
    analyst,
    executive: buildExecutiveSummary(facts, competitors, actionPlanView, t, locale),
    devBrief: buildDevBrief(result, clientActions, t),
    clientActions,
    hreflang,
    social,
    images,
    headingsSummary,
    hostTls,
    externalLinks,
    redirectLoops,
    pages: pageViews,
    pagesTable: takeRendered(pageViews, PAGE_TABLE_LIMIT, t, n),
    screenshotsShown: screenshotViews
      .filter((shot) => shot.dataUri !== null)
      .slice(0, SCREENSHOT_LIMIT),
    renderComparisons,
    renderSummary,
    appendix,
    coverage: { hint: t('coverage.hint'), rows: coverageRows },
    appendixHint: t('appendix.hint'),
    modelVersionsLabel: [
      ...(result.scores.axes.technical === undefined
        ? []
        : [`technical_health: ${result.scores.version}`]),
      ...search.modelVersions.map((entry) => `${entry.label}: ${entry.value}`),
    ].join(' · '),
    warnings: warningViews,
    warningsGrouped: [...warningGroups.values()],
    modelLine:
      result.metadata.llm_model === null
        ? null
        : [
            result.metadata.llm_provider,
            result.metadata.llm_model,
            result.metadata.llm_reasoning_effort,
          ]
            .filter((part): part is string => part !== null && part !== '')
            .join(' · '),
    disclaimer: t('disclaimer.scores'),
    footer: {
      generatedBy: `${t('footer.generated_by')} ${reportConfig.brand.name} — ${reportConfig.brand.productName}`,
      schemaVersion: result.schema_version,
      appVersion: result.metadata.app_version,
    },
  };
}

/**
 * One row per block whose data may be older than the run. A block collected live during this
 * audit says so too: «свежесть не указана» would be a different, wrong statement.
 */
function dataFreshnessRows(
  result: AuditResult,
  t: Translate,
  locale: ReportLocale,
): { key: string; label: string; value: string }[] {
  const rows: { key: string; label: string; value: string }[] = [];
  const search = result.search_intelligence.data;
  if (search !== null) {
    const oldest = search.freshness.oldest_evidence_at ?? search.freshness.collected_at;
    rows.push({
      key: 'search',
      label: t('freshness.search'),
      value: search.freshness.from_cache
        ? oldest === null
          ? t('freshness.cached_unknown_date')
          : fillTemplate(t('freshness.cached'), { date: formatDate(oldest, locale) })
        : t('freshness.live'),
    });
  }
  const competitors = result.competitor_intelligence.data;
  if (competitors !== null) {
    rows.push({
      key: 'competitors',
      label: t('freshness.competitors'),
      value: competitors.freshness.from_cache
        ? competitors.freshness.collected_at === null
          ? t('freshness.cached_unknown_date')
          : fillTemplate(t('freshness.cached'), {
              date: formatDate(competitors.freshness.collected_at, locale),
            })
        : t('freshness.live'),
    });
  }
  return rows;
}

function buildSignalsView(
  result: AuditResult,
  t: Translate,
  n: (value: number) => string,
): SignalsView {
  const data = result.commercial_factors.data;
  if (data === null) {
    return {
      available: false,
      unavailableLabel: t('signals.unavailable'),
      rows: [],
      disclaimer: t('signals.disclaimer'),
    };
  }
  const state = (value: string): string => t(`signals.state.${value}`, value);
  const presence = (value: string): string => t(`signals.presence.${value}`, value);
  const row = (key: string, label: string, value: string): ViewRow => ({ key, label, value });
  const providers = data.analytics.providers
    .map(
      (provider) =>
        `${t(`signals.provider.${provider.provider}`, provider.provider)}${provider.ids.length === 0 ? '' : ` (${provider.ids.join(', ')})`}`,
    )
    .join(', ');
  // A verdict, where the audit recorded one, says how far the search went; «не обнаружено» from
  // the raw HTML alone is not the same statement as after the site's scripts were read.
  const analyticsState =
    (data.analytics.verdict ?? null) === null
      ? state(data.analytics.state)
      : t(`signals.analytics_verdict.${data.analytics.verdict}`);
  const freeAccess = data.commercial.free_access ?? null;
  const freeAccessSources =
    freeAccess === null
      ? ''
      : [...new Set(freeAccess.evidence.map((entry) => entry.source))]
          .map((source) => t(`signals.source.${source}`, source))
          .join(', ');
  return {
    available: true,
    unavailableLabel: null,
    rows: [
      row(
        'site_kind',
        t('signals.field.site_kind'),
        t(`signals.site_kind.${data.site_profile.kind}`),
      ),
      row(
        'scope',
        t('signals.field.scope'),
        fillTemplate(t('signals.field.scope_value'), {
          static: n(data.scope.static_pages_checked),
          rendered: n(data.scope.rendered_pages_checked),
        }),
      ),
      row(
        'analytics',
        t('signals.field.analytics'),
        providers === '' ? analyticsState : `${analyticsState}: ${providers}`,
      ),
      row(
        'price',
        t('signals.field.price'),
        fillTemplate(t('signals.field.price_value'), {
          state: state(data.commercial.price_state),
          checked: n(data.commercial.pricing_pages_checked),
          known: n(data.commercial.pricing_pages_known),
        }),
      ),
      row(
        'contacts',
        t('signals.field.contacts'),
        data.trust.contacts.kinds.length === 0
          ? state(data.trust.contacts.state)
          : `${state(data.trust.contacts.state)}: ${data.trust.contacts.kinds
              .map((kind) => t(`signals.contact_kind.${kind}`, kind))
              .join(', ')}`,
      ),
      row(
        'contact_page',
        t('signals.field.contact_page'),
        presence(data.trust.contact_page.presence),
      ),
      row(
        'registration_ids',
        t('signals.field.registration_ids'),
        data.trust.registration_ids.markers.length === 0
          ? state(data.trust.registration_ids.state)
          : `${state(data.trust.registration_ids.state)}: ${data.trust.registration_ids.markers
              .map((marker) => t(`signals.legal_marker.${marker}`, marker))
              .join(', ')}`,
      ),
      row(
        'legal_details',
        t('signals.field.legal_details'),
        data.trust.legal_details.markers.length === 0
          ? state(data.trust.legal_details.state)
          : `${state(data.trust.legal_details.state)}: ${data.trust.legal_details.markers
              .map((marker) => t(`signals.legal_marker.${marker}`, marker))
              .join(', ')}`,
      ),
      row('terms', t('signals.field.terms'), presence(data.trust.terms_page.presence)),
      row('privacy', t('signals.field.privacy'), presence(data.trust.privacy_page.presence)),
      row('social_proof', t('signals.field.social_proof'), state(data.trust.social_proof.state)),
      ...(freeAccess === null
        ? []
        : [
            row(
              'free_access',
              t('signals.field.free_access'),
              freeAccessSources === ''
                ? t(`signals.free_access.${freeAccess.state}`)
                : `${t(`signals.free_access.${freeAccess.state}`)} (${freeAccessSources})`,
            ),
          ]),
    ],
    disclaimer: t('signals.disclaimer'),
  };
}
