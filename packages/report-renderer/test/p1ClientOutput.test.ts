import { describe, expect, it } from 'vitest';
import type { AuditResult, Finding, SerpIntentRelation } from '@scanner/report-schema';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { cp5AuditResult } from '../../report-schema/test/cp5Fixture.js';
import {
  aggregateMismatchesOf,
  clientTextOf,
  depthLabelMismatchesOf,
  developerTaskProblemsOf,
  emptyHeadingsOf,
  inspectClientReport,
  internalKeyLeaksOf,
  landingStateContradictionsOf,
} from '../src/clientInspection.js';
import { printStyles } from '../src/components/styles.js';
import { renderReportHtml } from '../src/html.js';
import { createTranslator } from '../src/i18n/index.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { contentAuditResult, geoAuditResult, performanceAuditResult } from './contentFixture.js';

const htmlOf = (result: AuditResult, previous: AuditResult | null = null): string =>
  renderReportHtml(buildReportViewModel(result, { previous }));
const textOf = (result: AuditResult, previous: AuditResult | null = null): string =>
  clientTextOf(htmlOf(result, previous));

const evidence = {
  queries_a: ['нейросеть фото'],
  queries_b: ['фото нейросетью'],
  serp_checked_a: true,
  serp_checked_b: true,
  results_a: 50,
  results_b: 50,
  compared_results: 50,
  shared_urls: [],
  shared_domains: [],
  url_jaccard: 0,
  domain_jaccard: 0,
  intent_agreement: 'agree',
  page_type_agreement: 'agree',
  blockers: [],
  collected_at: null,
};

const relation = (
  b: string,
  status: SerpIntentRelation['status'],
  recommendation: Partial<SerpIntentRelation['recommendation']>,
): SerpIntentRelation =>
  ({
    cluster_a_id: 'c_aaaaaaaaaaaa',
    cluster_b_id: b,
    status,
    confidence: 0.8,
    evidence,
    recommendation: {
      action: 'clarify_targeting',
      reason_codes: [],
      landing_urls: [],
      primary_cluster_id: null,
      ...recommendation,
    },
  }) as unknown as SerpIntentRelation;

const withRelations = (relations: SerpIntentRelation[]): AuditResult => {
  const result = cp3AuditResult();
  const search = result.search_intelligence.data!;
  search.versions.serp_intent = 'serp_intent@1';
  search.intent_relations = relations;
  const count = (status: string): number =>
    relations.filter((entry) => entry.status === status).length;
  search.summary.shared_intent_pairs = count('shared_intent');
  search.summary.separate_intent_pairs = count('separate_intent');
  search.summary.insufficient_intent_pairs = count('insufficient_serp_evidence');
  return result;
};

describe('P1 · no internal keys reach the client document', () => {
  it('does not print a benchmark metric under its code', () => {
    const result = cp4AuditResult();
    result.competitor_intelligence.data!.content_benchmarks = [
      {
        version: 'content_benchmark@1',
        page_type: 'landing',
        pages_measured: 4,
        domains: ['alpha.example', 'beta.example'],
        target_url: 'https://demo.example/ru/ai-fotosessiya',
        metrics: [
          {
            code: 'word_count',
            median: 150,
            p25: 100,
            p75: 200,
            min: 80,
            max: 260,
            target_value: 120,
          },
          {
            code: 'content_word_count',
            median: 140,
            p25: 90,
            p75: 190,
            min: 70,
            max: 250,
            target_value: 110,
          },
        ],
      },
    ];
    const labels = buildReportViewModel(result).competitors.contentBenchmarks.flatMap((entry) =>
      entry.metrics.map((metric) => metric.label),
    );
    expect(labels).toContain('Слов в тексте');
    expect(labels).not.toContain('content_word_count');
    expect(textOf(result)).not.toContain('content_word_count');
  });

  it('does not print an action group key in the comparison with the previous audit', () => {
    const previous = contentAuditResult();
    previous.action_plan.groups.push({
      ...structuredClone(previous.action_plan.groups[0]!),
      id: 'ag_02',
      title_code: 'action_group.remediation.not_a_known_title',
    });
    const text = textOf(contentAuditResult(), previous);
    expect(text).toContain('Формулировки под спрос');
    expect(text).not.toContain('action_group.');
  });

  it('states a spread fact in words and never prints the template fingerprint', () => {
    const result = cp1AuditResult();
    const base = result.findings[0]!;
    const finding: Finding = {
      ...structuredClone(base),
      id: 'f_cls',
      code: 'PERFORMANCE.CLS.HIGH',
      severity: 'high',
      facts: [
        {
          kind: 'VERIFIED_FACT',
          code: 'performance.lab_cls_spread',
          value: {
            poor: 2,
            measured: 3,
            scope: 'template',
            templates_measured: 2,
            templates: ['77c26ac3204c9edc'],
            shared_render_blocking: ['https://example.com/assets/index-Bin9W3CH.css'],
          },
          measured_by: 'crawler',
          evidence_ids: [],
        },
      ],
    };
    result.findings = [finding];
    const facts = buildReportViewModel(result)
      .findingGroups.flatMap((group) => group.items)
      .flatMap((item) => item.facts.map((fact) => fact.value));
    expect(facts.join(' ')).toContain('плохо на 2 из 3 проверенных страниц');
    expect(facts.join(' ')).not.toContain('77c26ac3204c9edc');
    const text = textOf(result);
    expect(text).not.toContain('77c26ac3204c9edc');
    expect(text).not.toContain('PERFORMANCE.CLS.HIGH');
  });

  it('finds the shapes of internal identifiers a regression would leak', () => {
    expect(
      internalKeyLeaksOf(
        'content_word_count · action_group.remediation.title_tag · c_ec1eb86c68eb · ' +
          'подтвердил CP3 · serp_result_classification@2 · 77c26ac3204c9edc · PERFORMANCE.LCP.SLOW',
      ),
    ).toEqual(
      expect.arrayContaining([
        'snake_case_key:content_word_count',
        'dotted_key:action_group.remediation.title_tag',
        'snake_case_key:c_ec1eb86c68eb',
        'checkpoint:CP3',
        'versioned_id:serp_result_classification@2',
        'hash:77c26ac3204c9edc',
        'dotted_code:PERFORMANCE.LCP.SLOW',
      ]),
    );
    // A slug, an asset and a shell placeholder are the site's and the developer's own text.
    expect(
      internalKeyLeaksOf(
        'https://example.com/ru/some_page /assets/index-Bin9W3CH.css curl -w "%{time_starttransfer}"',
      ),
    ).toEqual([]);
  });

  it('passes the client inspection on every fixture report', () => {
    for (const result of [cp1AuditResult(), cp3AuditResult(), cp4AuditResult(), cp5AuditResult()]) {
      const failed = inspectClientReport(result).filter((check) => check.violations.length > 0);
      expect(failed).toEqual([]);
    }
  });
});

describe('P1 · one number per fact', () => {
  it('prints the checked share of the demand the same way in every section', () => {
    const vm = buildReportViewModel(cp5AuditResult());
    const { checked_clusters: checked, eligible_clusters: eligible } = vm.facts.search.serp;

    expect(vm.search.metrics.find((metric) => metric.key === 'serp_coverage')?.value).toBe(
      `${checked} / ${eligible}`,
    );
    expect(vm.search.serp.line).toContain(`${checked} из ${eligible}`);
    const hint = vm.executive.headline.find((metric) => metric.key === 'exec_coverage')?.hint;
    if (hint !== undefined && hint !== null && hint.includes('выдача:')) {
      expect(hint).toContain(`выдача: ${checked} из ${eligible}`);
    }
    expect(aggregateMismatchesOf(vm)).toEqual([]);
  });

  it('counts every model request of the audit in the appendix', () => {
    const result = cp5AuditResult();
    const analystRow = result.llm_usage.find((entry) => entry.stage === 'AI_ANALYST')!;
    result.llm_usage = [
      {
        ...analystRow,
        stage: 'KEYWORD_PROCESSING',
        skill: 'keyword-relevance',
        model_class: 'cheap',
      },
      { ...analystRow, stage: 'KEYWORD_PROCESSING', skill: 'search-intent', model_class: 'cheap' },
      {
        ...analystRow,
        stage: 'KEYWORD_PROCESSING',
        skill: 'search-intent',
        model_class: 'cheap',
        outcome: 'failed',
        error_code: 'PROVIDER_TIMEOUT',
        cost_usd: 0,
      },
      analystRow,
    ];
    const vm = buildReportViewModel(result);
    const row = (label: string) => vm.appendix.find((entry) => entry.label === label)?.value;

    expect(row('Запросов к модели')).toBe('3');
    expect(row('Запросов к модели без ответа')).toBe('1');
    expect(aggregateMismatchesOf(vm)).toEqual([]);
  });

  it('labels positions with the depth that was actually checked', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.metrics.map((metric) => metric.label)).toContain('Найдено в Топ-50');
    expect(vm.search.metrics.map((metric) => metric.label)).not.toContain('Запросов в Топ-10');
    expect(depthLabelMismatchesOf(vm)).toEqual([]);
  });

  it('states one landing state per intent pair and never "no landing" next to a URL', () => {
    const result = withRelations([
      relation('c_bbbbbbbbbbbb', 'separate_intent', {
        action: 'clarify_targeting',
        reason_codes: ['no_landing_mapped'],
        landing_urls: ['https://example.com/ru/ai-fotosessiya'],
      }),
      relation('c_cccccccccccc', 'shared_intent', {
        action: 'keep_single_landing',
        reason_codes: ['no_landing_mapped'],
      }),
    ]);
    const vm = buildReportViewModel(result);
    const [oneSide, none] = vm.search.intent.pairs;

    expect(oneSide).toMatchObject({ landingState: 'one_side' });
    expect(oneSide!.landingStateLabel).toBe('Посадочная назначена только одному кластеру');
    expect(oneSide!.actionReasons).not.toContain('Посадочная не назначена');
    expect(none).toMatchObject({ landingState: 'none', landingPaths: [] });
    expect(landingStateContradictionsOf(vm)).toEqual([]);
  });

  it('keeps contact details apart from a link to a contacts page', () => {
    const t = createTranslator('ru');
    expect(t('finding.TRUST.CONTACTS.NOT_FOUND.title')).toBe('Не найдены контактные данные');
    expect(t('finding.TRUST.CONTACTS.NOT_FOUND.description')).toContain(
      'Ссылка «Контакты» этому не противоречит',
    );

    const result = geoAuditResult();
    result.geo_aeo.data!.site.contact_link = true;
    const row = buildReportViewModel(result).geo.site.find((entry) =>
      entry.label.startsWith('Ссылка на страницу или раздел контактов'),
    );
    expect(row?.value).toBe('есть');
  });
});

describe('P1 · collection status is read off one state', () => {
  it('does not call a collection stopped before it started "checked"', () => {
    const result = cp4AuditResult();
    result.competitor_intelligence = {
      status: 'not_analyzed',
      reason_code: 'budget_exhausted',
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: null,
    };
    const row = buildReportViewModel(result).coverage.rows.find(
      (entry) => entry.key === 'competitors',
    )!;
    expect(row.status).toBe('skipped_budget');
    expect(row.statusLabel).toBe('Не завершено: закончился бюджет');
  });

  it('states a partial competitor collection as partial, with the limit that stopped it', () => {
    const result = cp4AuditResult();
    result.competitor_intelligence = {
      ...result.competitor_intelligence,
      status: 'partial',
      reason_code: 'budget_exhausted',
    };
    result.competitor_intelligence.data!.budget.stopped_by = ['domain_budget'];
    // The legacy marker said "ok"; the report must not believe it.
    result.competitors = { ...result.competitors, status: 'ok', reason_code: 'budget_exhausted' };
    const row = buildReportViewModel(result).coverage.rows.find(
      (entry) => entry.key === 'competitors',
    )!;

    expect(row.statusLabel).toBe('Проверено частично');
    expect(row.reasonLabel).toContain('лимит числа сравниваемых конкурентов');
    expect(row.reasonLabel).not.toContain('до того, как собрали выдачу');
  });
});

describe('P1 · client-facing sections', () => {
  it('shows who a competitor is and where it meets the site, not how it was scored', () => {
    const vm = buildReportViewModel(cp4AuditResult());
    const card = vm.competitors.competitors.find((entry) => entry.domain === 'alpha.example')!;

    expect(card.overlapLabel).toMatch(/^Пересечение: \d+ кластеров · \d+ проверенных выдач$/);
    expect(card.advantageLabels.length).toBeGreaterThan(0);

    const text = textOf(cp4AuditResult());
    expect(text).not.toMatch(/уверенность \d+%/);
    expect(text).not.toContain('Итоговый потолок квалификации');
    expect(text).not.toContain('Совпадает задача домена');
  });

  it('folds pairs with no verdict into one sentence instead of rows', () => {
    const result = withRelations([
      relation('c_bbbbbbbbbbbb', 'shared_intent', {
        action: 'keep_single_landing',
        reason_codes: ['one_landing_serves_both'],
        landing_urls: ['https://example.com/ru/ai-fotosessiya'],
      }),
      ...['c_1', 'c_2', 'c_3'].map((id) =>
        relation(id, 'insufficient_serp_evidence', { action: 'insufficient_evidence' }),
      ),
    ]);
    const vm = buildReportViewModel(result);

    expect(vm.search.rendered.intentPairs.items).toHaveLength(1);
    expect(vm.search.intent.unresolvedLabel).toContain('3 пар');
    // The pair table is desktop evidence; the PDF prints neither it nor its verdicts.
    const html = renderReportHtml(vm);
    expect(html).not.toContain('Интенты и пересечение посадочных');
    expect(html).not.toContain('Решение не принимается — нет доказательств');
  });

  it('keeps the analyst section but omits an empty subsection, leaving no empty heading', () => {
    const result = cp5AuditResult();
    result.strategic_analysis.data!.root_causes = [];
    const html = htmlOf(result);

    expect(html).toContain('<h2>Выводы и план действий</h2>');
    // An empty subsection prints no heading of its own.
    expect(html).not.toContain('Главные причины');
    expect(emptyHeadingsOf(html)).toEqual([]);
  });

  it('never lets a heading end a page in print', () => {
    expect(printStyles).toContain('.keep-with-next { break-inside: avoid; }');
    expect(printStyles).toMatch(/h3, h4 \{ break-after: avoid; \}/);
  });
});

describe('P1 · developer tasks', () => {
  const planOf = (result: AuditResult) => result.content.data!.pages[0]!.plan!;

  it('creates no task for a plan that leaves the page as it is', () => {
    const result = contentAuditResult();
    const plan = planOf(result);
    plan.h1 = { ...plan.title!, action: 'keep' };
    plan.blocks_to_add = [];
    const vm = buildReportViewModel(result);

    expect(vm.devBrief.planTasks).toEqual([]);
    expect(renderReportHtml(vm)).not.toContain('Задание для разработчика');
  });

  it('creates no task when every recommendation of the plan was withheld', () => {
    const result = contentAuditResult();
    const plan = planOf(result);
    plan.title = null;
    plan.h1 = null;
    plan.blocks_to_add = [];
    expect(buildReportViewModel(result).devBrief.planTasks).toEqual([]);
  });

  it('numbers the printed tasks from one, whatever the global task list holds', () => {
    const result = contentAuditResult();
    const page = result.content.data!.pages[0]!;
    result.content.data!.pages.push({
      ...structuredClone(page),
      url: 'https://example.com/second',
      plan: { ...structuredClone(page.plan!), url: 'https://example.com/second' },
    });
    const vm = buildReportViewModel(result);

    expect(vm.devBrief.planTasks.map((task) => task.rank)).toEqual([1, 2]);
    expect(vm.devBrief.planTasks.every((task) => !/:\s*0(\D|$)/.test(task.problem))).toBe(true);
    expect(developerTaskProblemsOf(vm)).toEqual([]);
  });
});

describe('P1 · performance section', () => {
  it('states why a lab run measured nothing under its page, not as an empty card', () => {
    const result = performanceAuditResult();
    const run = result.performance.data!.lab.runs[0]!;
    result.performance.data!.lab.runs[0] = {
      ...run,
      status: 'failed',
      error_code: 'RENDER_FAILED',
      metrics: [],
      evidence_id: null,
    };
    const html = htmlOf(result);

    expect(emptyHeadingsOf(html)).toEqual([]);
    expect(clientTextOf(html)).toContain('не измерено');
  });
});

describe('P1 · performance wording', () => {
  it('names what to check for a slow server and asserts no cause', () => {
    const t = createTranslator('ru');
    for (const key of [
      'performance.check_server_response',
      'dev.PERFORMANCE.TTFB.SLOW.do',
      'performance.ttfb_slow_across_measured_pages',
    ]) {
      expect(t(key)).not.toMatch(/баз[аеы] данных|медленные запросы к базе|CDN/);
    }
    expect(t('performance.check_server_response')).toContain('не измерялась');
  });

  it('does not tell anyone to reserve space for banners and fonts it never measured', () => {
    const t = createTranslator('ru');
    expect(t('performance.fix_cls')).not.toMatch(
      /баннер|шрифт|Зарезервировать место под изображения/,
    );
  });
});
