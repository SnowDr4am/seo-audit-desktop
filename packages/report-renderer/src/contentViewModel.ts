import type { AuditResult, ContentData, ContentPageAnalysis } from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { devTaskPlanOf, type DevTaskPlan } from './devBriefViewModel.js';
import { pathOf } from './searchViewModel.js';
import { takeRendered, type Rendered } from './renderedScope.js';

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

export type ContentPageView = {
  url: string;
  path: string;
  pageTypeLabel: string;
  clusterLabel: string | null;
  /** "Сравнивалось с 7 страницами Топа с 4 доменов" or the honest "сравнивать не с чем". */
  scopeLabel: string;
  /** What made the compared pages comparable: the same cluster, or only the same page type. */
  basisLabel: string | null;
  words: number;
  /** `null` when there was no Top of this type to compare against. */
  topWordsLabel: string | null;
  outlineLabel: string;
  signalLabels: string[];
  missingTopics: { topic: string; presentOn: number; of: number }[];
  coveredTopics: number;
  expectedTopics: number;
  /** R7, in the executor's words — the same builder the brief and its Markdown use. */
  plan: DevTaskPlan | null;
};

export type ContentView = {
  available: boolean;
  statusLabel: string;
  unavailableLabel: string | null;
  metrics: { key: string; label: string; value: string; hint: string | null }[];
  pages: ContentPageView[];
  /** What the PDF prints: one table row per page, with its own declared cut. */
  rendered: Rendered<ContentPageView>;
  /** Why nothing was compared against a Top, when nothing was. */
  benchmarkNote: string | null;
  disclaimer: string;
};

const PAGE_LIMIT = 10;

const SIGNAL_KEYS = [
  'faq_schema',
  'faq_headings',
  'question_headings',
  'author_named',
  'date_stated',
  'sources_cited',
  'examples_shown',
  'lists_used',
  'tables_used',
  'media_used',
  'cta_present',
  'form_present',
] as const;

/**
 * The content section as the report shows it. Like every other view model it computes nothing
 * new: the numbers are the ones the analysis stored, and a page with no Top of its own kind
 * says so in words rather than showing an empty gap list that reads as "nothing missing".
 */
export function buildContentView(result: AuditResult, t: Translate): ContentView {
  const section = result.content;
  const data: ContentData | null = section.data;

  if (data === null) {
    return {
      available: false,
      statusLabel: t(`section_status.${section.status}`),
      unavailableLabel:
        section.reason_code === undefined
          ? t('content.unavailable')
          : t(`reason.${section.reason_code}`),
      metrics: [],
      pages: [],
      rendered: takeRendered([], PAGE_LIMIT, t),
      benchmarkNote: null,
      disclaimer: t('content.disclaimer'),
    };
  }

  const pages = data.pages.map((page) => pageView(page, t));

  return {
    available: true,
    statusLabel: t(`section_status.${section.status}`),
    unavailableLabel: null,
    metrics: [
      {
        key: 'pages_analyzed',
        label: t('content.metric.pages_analyzed'),
        value: String(data.summary.pages_analyzed),
        // "С эталоном Топа: 0" on an audit that read no Top claimed a comparison that found
        // nothing; the benchmark note below says why there was none.
        hint:
          data.benchmark_reason_code === null
            ? fill(t('content.metric.pages_analyzed_hint'), {
                benchmarked: data.summary.pages_benchmarked,
              })
            : null,
      },
      {
        key: 'page_plans',
        label: t('content.metric.page_plans'),
        value: String(data.summary.page_plans),
        hint: null,
      },
      {
        key: 'findings',
        label: t('content.metric.findings'),
        value: String(data.summary.findings_total),
        hint: null,
      },
    ],
    pages,
    rendered: takeRendered(pages, PAGE_LIMIT, t),
    benchmarkNote:
      data.benchmark_reason_code === null
        ? null
        : t(`content.benchmark.${data.benchmark_reason_code}`),
    disclaimer: t('content.disclaimer'),
  };
}

function pageView(page: ContentPageAnalysis, t: Translate): ContentPageView {
  const benchmark = page.benchmark;
  const expectations = benchmark?.expectations ?? [];

  return {
    url: page.url,
    path: pathOf(page.url),
    pageTypeLabel: t(`page_type.${page.page_type}`, page.page_type),
    clusterLabel: page.cluster_label,
    scopeLabel:
      benchmark === null
        ? t('content.scope.page_only')
        : fill(t('content.scope.benchmarked'), {
            pages: benchmark.pages_measured,
            domains: benchmark.domains,
          }),
    basisLabel: benchmark === null ? null : t(`content.basis.${benchmark.basis}`),
    words: page.measured.content_word_count,
    topWordsLabel:
      benchmark === null
        ? null
        : fill(t('content.top_words'), {
            p25: benchmark.content_words.p25,
            median: benchmark.content_words.median,
            p75: benchmark.content_words.p75,
          }),
    outlineLabel: fill(t('content.outline'), {
      h2: page.measured.outline.h2_count,
      h3: page.measured.outline.h3_count,
      lists: page.measured.lists,
      tables: page.measured.tables,
    }),
    signalLabels: SIGNAL_KEYS.filter((code) => page.measured.signals.includes(code)).map((code) =>
      t(`content.signal.${code}`, code),
    ),
    missingTopics: expectations
      .filter((topic) => !topic.covered)
      .map((topic) => ({ topic: topic.topic, presentOn: topic.present_on, of: topic.of })),
    coveredTopics: expectations.filter((topic) => topic.covered).length,
    expectedTopics: expectations.length,
    plan: page.plan === null ? null : devTaskPlanOf(page.plan, t),
  };
}
