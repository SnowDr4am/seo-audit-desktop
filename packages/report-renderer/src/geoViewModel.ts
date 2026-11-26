import type { AuditResult, GeoPageAnalysis } from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { pathOf } from './searchViewModel.js';
import { takeRendered, type Rendered } from './renderedScope.js';

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

const PAGE_LIMIT = 8;

export type GeoPageView = {
  url: string;
  path: string;
  pageTypeLabel: string;
  clusterLabel: string | null;
  scopeLabel: string;
  basisLabel: string | null;
  questionsLabel: string;
  questions: { text: string; answerLabel: string; answer: string; excerpt: string | null }[];
  clusterQuestions: { query: string; statusLabel: string }[];
  entities: { label: string; issues: string[] }[];
  /** Signals the page shows, as words — never a list of what it lacks. */
  signals: string[];
  /** Why an expectation does not apply to this page type, when it does not. */
  expectationNote: string | null;
  benchmark: { label: string; value: string }[];
};

export type GeoView = {
  available: boolean;
  statusLabel: string;
  unavailableLabel: string | null;
  metrics: { key: string; label: string; value: string; hint: string | null }[];
  pages: GeoPageView[];
  rendered: Rendered<GeoPageView>;
  site: { label: string; value: string }[];
  benchmarkNote: string | null;
  disclaimer: string;
};

/**
 * R8 on the page. Like every section view it computes nothing: the counts are what the stage
 * stored. An audit that never measured these signals — a stored run from before R8, or one
 * whose content stage had no page — says "not checked" rather than showing zeros.
 */
export function buildGeoView(result: AuditResult, t: Translate): GeoView {
  const section = result.geo_aeo;
  const data = section.data;

  if (data === null) {
    return {
      available: false,
      statusLabel: t(`status.${section.status}`),
      unavailableLabel:
        section.status === 'not_implemented' ||
        section.reason_code === undefined ||
        section.reason_code === 'not_implemented_in_checkpoint'
          ? t('geo.not_checked')
          : `${t('geo.not_checked')}: ${t(`reason.${section.reason_code}`).toLowerCase()}`,
      metrics: [],
      pages: [],
      rendered: takeRendered([], PAGE_LIMIT, t),
      site: [],
      benchmarkNote: null,
      disclaimer: t('geo.disclaimer'),
    };
  }

  const summary = data.summary;
  return {
    available: true,
    statusLabel: t(`status.${section.status}`),
    unavailableLabel: null,
    metrics: [
      {
        key: 'pages',
        label: t('geo.metric.pages'),
        value: String(summary.pages_analyzed),
        hint: fill(t('geo.metric.pages_hint'), { benchmarked: summary.pages_benchmarked }),
      },
      {
        key: 'questions',
        label: t('geo.metric.questions'),
        value: String(summary.questions_total),
        hint: fill(t('geo.metric.questions_hint'), { direct: summary.questions_direct }),
      },
      {
        key: 'cluster_questions',
        label: t('geo.metric.cluster_questions'),
        value: String(summary.cluster_questions_total),
        hint: fill(t('geo.metric.cluster_questions_hint'), {
          answered: summary.cluster_questions_answered,
        }),
      },
      {
        key: 'structured',
        label: t('geo.metric.structured'),
        value: String(summary.pages_with_structured_data),
        hint: fill(t('geo.metric.structured_hint'), { faq: summary.pages_with_faq_schema }),
      },
    ],
    pages: data.pages.map((page) => pageView(page, t)),
    rendered: takeRendered(
      data.pages.map((page) => pageView(page, t)),
      PAGE_LIMIT,
      t,
    ),
    site: [
      {
        label: t('geo.site.organization_names'),
        value:
          data.site.organization_names.length === 0 ? '—' : data.site.organization_names.join(', '),
      },
      {
        label: t('geo.site.organization_pages'),
        value: `${data.site.pages_with_organization} / ${summary.pages_analyzed}`,
      },
      { label: t('geo.site.about_link'), value: t(data.site.about_link ? 'geo.yes' : 'geo.no') },
      {
        label: t('geo.site.contact_link'),
        value: t(data.site.contact_link ? 'geo.yes' : 'geo.no'),
      },
    ],
    benchmarkNote:
      data.benchmark_reason_code === null ? null : t(`geo.benchmark.${data.benchmark_reason_code}`),
    disclaimer: t('geo.disclaimer'),
  };
}

function pageView(page: GeoPageAnalysis, t: Translate): GeoPageView {
  const signals = page.signals;
  const present: string[] = [];
  if (signals.lead_summary) present.push(t('geo.signal.lead_summary'));
  if (signals.tables > 0) present.push(t('geo.signal.tables'));
  if (signals.ordered_lists > 0) present.push(t('geo.signal.ordered_lists'));
  if (signals.definition_lists > 0) present.push(t('geo.signal.definition_lists'));
  if (signals.numeric_facts > 0) {
    present.push(fill(t('geo.signal.numeric_facts'), { count: signals.numeric_facts }));
  }
  if (signals.formats_named > 0) {
    present.push(fill(t('geo.signal.formats_named'), { count: signals.formats_named }));
  }
  if (signals.author_named) present.push(t('geo.signal.author_named'));
  if (signals.date_stated) present.push(t('geo.signal.date_stated'));
  if (signals.organization_schema) present.push(t('geo.signal.organization_schema'));
  if (signals.schema_types.length > 0) present.push(`JSON-LD: ${signals.schema_types.join(', ')}`);

  const benchmark = page.benchmark;
  return {
    url: page.url,
    path: pathOf(page.url),
    pageTypeLabel: t(`page_type.${page.page_type}`, page.page_type),
    clusterLabel: page.cluster_label,
    scopeLabel:
      benchmark === null
        ? t('geo.scope.page_only')
        : fill(t('geo.scope.benchmarked'), {
            pages: benchmark.pages_measured,
            domains: benchmark.domains,
          }),
    basisLabel: benchmark === null ? null : t(`content.basis.${benchmark.basis}`),
    questionsLabel: fill(t('geo.questions'), {
      total: signals.questions,
      direct: signals.questions_direct,
    }),
    questions: page.questions.map((question) => ({
      text: question.text,
      answer: question.answer,
      answerLabel: t(`geo.answer.${question.answer}`),
      excerpt: question.answer_excerpt,
    })),
    clusterQuestions: page.cluster_questions.map((question) => ({
      query: question.query,
      statusLabel: t(`geo.cluster.${question.status}`),
    })),
    entities: page.entities.map((entity) => ({
      label: `${entity.types.join(', ')}${entity.name === null ? '' : ` — ${entity.name}`}`,
      issues: [
        ...(entity.missing_fields.length === 0
          ? []
          : [fill(t('geo.entity.missing'), { fields: entity.missing_fields.join(', ') })]),
        ...(entity.name_on_page === false ? [t('geo.entity.name_not_on_page')] : []),
      ],
    })),
    signals: present,
    expectationNote: page.expects.authorship ? null : t('geo.expects.no_authorship'),
    benchmark: (benchmark?.signals ?? []).map((signal) => ({
      label: t(`geo.benchmark_signal.${signal.code}`),
      value: fill(t('geo.benchmark_value'), { present: signal.present_on, total: signal.of }),
    })),
  };
}
