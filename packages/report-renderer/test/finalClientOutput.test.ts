import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import {
  clusterWith,
  finalAuditResult,
  findingOf,
  landingOf,
  opportunityOf,
  overlapOf,
  pagePlanOf,
  sharedIntentRelation,
  PAGE_A,
  PAGE_B,
} from '../../report-schema/test/finalClientFixture.js';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { renderReportHtml } from '../src/html.js';
import { analystDisclosureOf, clientTextOf, inspectClientModel } from '../src/clientInspection.js';

const demand = (frequency: number) => ({
  version: 'demand@1',
  primary_query_frequency: frequency,
  keyword_count: 3,
  cluster_demand_index: frequency,
  level: 'high' as const,
  frequency_metric: 'yandex_wordstat_shows_30d',
});

const textOf = (result: AuditResult): string =>
  clientTextOf(renderReportHtml(buildReportViewModel(result)));

const checks = (result: AuditResult): { code: string; violations: string[] }[] => {
  const vm = buildReportViewModel(result);
  return inspectClientModel(vm, renderReportHtml(vm));
};

const failing = (result: AuditResult): string[] =>
  checks(result)
    .filter((check) => check.violations.length > 0)
    .map((check) => check.code);

describe('final pass · what the client document may say', () => {
  const speedAudit = (): AuditResult =>
    finalAuditResult({
      findings: [
        findingOf('PERFORMANCE.CLS.HIGH', { id: 'f-cls', severity: 'high' }),
        findingOf('PERFORMANCE.LCP.SLOW', { id: 'f-lcp', severity: 'high' }),
        findingOf('PERFORMANCE.TTFB.SLOW', { id: 'f-ttfb' }),
      ],
    });

  it('prints CLS, LCP and the TTFB diagnostic inside the developer brief', () => {
    const vm = buildReportViewModel(speedAudit());
    const titles = vm.devBrief.tasks.map((task) => task.title).join(' | ');

    expect(titles).toContain('CLS');
    expect(titles).toContain('LCP');
    expect(titles).toContain('TTFB');
    expect(vm.devBrief.selfContained).toBe(true);
    expect(failing(speedAudit())).not.toContain('developer_brief_covers_critical_findings');
  });

  it('gives every brief task what to do, where and why', () => {
    for (const task of buildReportViewModel(speedAudit()).devBrief.tasks) {
      expect(task.action).not.toBe('');
      expect(task.where.length).toBeGreaterThan(0);
      expect(task.why).not.toBe('');
    }
  });

  it('names a lab-only TTFB as a lab reading, not as a proven backend defect', () => {
    const text = textOf(speedAudit());
    expect(text).toContain('Лабораторный TTFB выше ориентира');
    expect(text).not.toContain('Долгий ответ сервера');
  });

  it('keeps an unsupported Title rewrite out of the brief and in the plan as a decision', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({ cluster_id: 'cluster_a', serp_queries: [], landing: landingOf(PAGE_A) }),
      ],
      pages: [pagePlanOf(PAGE_A, { action: 'replace', value: 'Бот для обработки фото' })],
    });
    const vm = buildReportViewModel(result);

    expect(vm.devBrief.tasks).toEqual([]);
    // A decision is not a numbered line of work: it is listed apart, for a specialist.
    expect(
      vm.actionPlan.horizons
        .flatMap((horizon) => horizon.groups)
        .some((g) => g.metadata.length > 0),
    ).toBe(false);
    const metadata = vm.actionPlan.decisions.find((group) => group.metadata.length > 0)!;
    expect(metadata.status).toBe('needs_review');
    expect(metadata.metadata.every((entry) => entry.proposed === null)).toBe(true);
    expect(metadata.metadata[0]?.reviewNote).toContain(
      'выдача по этому направлению спроса не проверялась',
    );
  });

  it('never prints "оставить одну посадочную" without naming the page', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          landing: landingOf(PAGE_A),
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: demand(200_000),
        }),
      ],
    });
    const text = textOf(result);

    expect(text).not.toContain('Оставить одну посадочную');
    expect(text).toContain('Выбрать основную посадочную');
    expect(text).toContain('/ru/nejroset-dlya-foto');
    expect(text).toContain('/ru/obrabotka-foto-nejrosetyu');
  });

  it('states a redirect only with its source, its target and the checks before it', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          landing: landingOf(PAGE_A),
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: demand(200_000),
        }),
        clusterWith({
          cluster_id: 'cluster_b',
          landing: landingOf(PAGE_A),
          demand: demand(90_000),
        }),
      ],
      opportunities: [opportunityOf({ id: 'op_1', cluster_id: 'cluster_a' })],
      relations: [sharedIntentRelation('cluster_a', 'cluster_b', { primary: 'cluster_a' })],
    });
    const group = buildReportViewModel(result)
      .actionPlan.horizons.flatMap((horizon) => horizon.groups)
      .find((entry) => entry.landing?.preferredPath !== null && entry.landing !== null)!;

    expect(group.landing?.preferredPath).toBe('/ru/nejroset-dlya-foto');
    expect(group.landing?.secondaryPaths).toEqual(['/ru/obrabotka-foto-nejrosetyu']);
    const checklist = group.landing!.redirectChecklist.join(' | ');
    expect(checklist).toContain('органический трафик');
    expect(checklist).toContain('внутренние ссылки');
    expect(checklist).toContain('canonical');
    expect(checklist).toContain('301');
    expect(group.whatText).toContain('пересечение посадочных редиректа не требует');
  });

  it('prints partial SERP coverage as partial, with the same state in every section', () => {
    const vm = buildReportViewModel(cp4AuditResult());
    const row = vm.coverage.rows.find((entry) => entry.key === 'serp')!;

    expect(row.statusLabel).toBe(
      vm.facts.collection.serp.state === 'completed' ? 'Проверено полностью' : row.statusLabel,
    );
    expect(failing(cp4AuditResult())).not.toContain('search_collection_label_consistent');
  });

  it('states a partially checked SERP as «Проверено частично» with its ratio', () => {
    const base = cp4AuditResult();
    const search = base.search_intelligence.data!;
    // Two confirmed clusters, one of them with a checked result page.
    const withPartial: AuditResult = {
      ...base,
      search_intelligence: {
        ...base.search_intelligence,
        data: {
          ...search,
          clusters: [
            ...search.clusters,
            {
              ...search.clusters[0]!,
              cluster_id: 'c_extra',
              serp_queries: [],
              opportunity_id: null,
            },
          ],
        },
      },
    };
    const vm = buildReportViewModel(withPartial);
    const row = vm.coverage.rows.find((entry) => entry.key === 'serp')!;

    expect(row.statusLabel).toBe('Проверено частично');
    expect(row.reasonLabel).toContain('1 кластерам из 2');
  });

  it('does not print anything the layer withheld, and labels what it did not decide', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          landing: landingOf(PAGE_A),
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: demand(200_000),
        }),
      ],
    });
    const vm = buildReportViewModel(result);
    const printed = vm.actionPlan.horizons.flatMap((horizon) => horizon.groups);

    expect(printed.every((group) => group.status !== 'withheld')).toBe(true);
    for (const group of printed) {
      if (group.status === 'actionable') continue;
      expect(group.statusLabel).not.toBeNull();
    }
    expect(failing(result)).not.toContain('client_action_consistency');
  });

  it('keeps the executive steps inside the plan they came from', () => {
    const vm = buildReportViewModel(speedAudit());
    const planTitles = new Set(vm.actionPlan.executiveGroups.map((group) => group.title));

    for (const action of vm.executive.actions) expect(planTitles.has(action.title)).toBe(true);
  });
});

describe('final pass · what the client document may not contain', () => {
  const audit = (): AuditResult => cp4AuditResult();

  it('keeps the run cost, the provider bookkeeping and the topic percentages out', () => {
    const text = textOf(audit());
    expect(text).not.toContain('₽');
    expect(text).not.toContain('Стоимость этого запуска');
    expect(text).not.toContain('Определённые тематики сайта');
  });

  it('keeps stylesheet class names out of the template cards', () => {
    const vm = buildReportViewModel(audit());
    const keys = vm.templates.flatMap((template) => template.characteristics.map((row) => row.key));
    expect(keys).not.toContain('classes');
  });

  it('keeps the pipeline’s own self-repair notes out of the warnings', () => {
    const base = audit();
    const withWarning: AuditResult = {
      ...base,
      warnings: [
        ...base.warnings,
        {
          code: 'LANDING_ACTION_RECONCILED_WITH_INTENT',
          message: 'A landing action was reconciled with the intent analysis',
          stage: 'SEARCH_OPPORTUNITIES' as const,
        },
      ],
    };
    const vm = buildReportViewModel(withWarning);
    expect(vm.warnings.map((warning) => warning.code)).not.toContain(
      'LANDING_ACTION_RECONCILED_WITH_INTENT',
    );
  });

  it('explains the competitor rank instead of printing a bare number', () => {
    const vm = buildReportViewModel(audit());
    for (const competitor of vm.competitors.competitors) {
      if (competitor.positionLabel === '—') continue;
      expect(competitor.positionLabel).toContain('лучшая позиция');
    }
  });

  it('names a cluster by a query somebody typed, not by the join of several', () => {
    const base = audit();
    const search = base.search_intelligence.data!;
    const vm = buildReportViewModel({
      ...base,
      search_intelligence: {
        ...base.search_intelligence,
        data: {
          ...search,
          clusters: search.clusters.map((cluster) => ({
            ...cluster,
            label: 'оживи фото нейросеть оживить фото онлайн',
            primary_keyword: 'оживить фото',
          })),
        },
      },
    });
    expect(vm.search.clusters[0]?.label).toBe('Оживить фото');
  });

  it('prints the legend for the demand denominators', () => {
    const vm = buildReportViewModel(audit());
    const labels = vm.search.denominators.map((row) => row.label);

    expect(labels).toContain('Подтверждённые кластеры');
    expect(labels).toContain('Кластеров с проверенной выдачей');
    expect(vm.search.denominators.every((row) => row.note !== '')).toBe(true);
  });

  it('names a repeated-alt task after the defect it fixes', () => {
    const result = finalAuditResult({
      findings: [findingOf('TECH.IMAGES.DUPLICATE_ALT', { id: 'f-alt' })],
    });
    const titles = buildReportViewModel(result)
      .actionPlan.horizons.flatMap((horizon) => horizon.groups)
      .flatMap((group) => [group.title, ...group.items.map((item) => item.title)]);

    expect(titles.join(' ')).toContain('Повторяющийся alt');
    expect(titles.join(' ')).not.toContain('Атрибуты alt у изображений');
  });
});

describe('final pass · a failed synthesis is disclosed, not smoothed over', () => {
  const partial = (): AuditResult => {
    const base = finalAuditResult({
      findings: [findingOf('PERFORMANCE.CLS.HIGH', { id: 'f-cls', severity: 'high' })],
    });
    return {
      ...base,
      metadata: { ...base.metadata, status: 'PARTIAL' },
      strategic_analysis: {
        status: 'failed',
        reason_code: 'provider_error',
        data: null,
        stage: 'AI_ANALYST',
        completed_at: null,
      },
    } as AuditResult;
  };

  it('names the sections the analyst did not form on the desktop view, not in the PDF', () => {
    const vm = buildReportViewModel(partial());

    expect(vm.synthesisNote?.title).toBe('Аналитический вывод выполнить не удалось');
    expect(vm.synthesisNote?.detail).toContain('общая оценка');
    // The PDF prints nothing the analyst writes, so a failed synthesis removes nothing from it.
    const html = renderReportHtml(vm);
    expect(html).not.toContain('Аналитический вывод');
    expect(html).toContain('Статус аудита: Частично выполнен');
  });

  it('never calls the result complete while the analysis is missing', () => {
    const text = textOf(partial());
    expect(text).not.toContain('сохранены и полны');
    expect(text).not.toContain('результаты полны');
    expect(failing(partial())).not.toContain('analyst_completeness_disclosed');
  });

  it('fails the gate when the PDF claims completeness over a failed synthesis', () => {
    const vm = buildReportViewModel(partial());
    const html = renderReportHtml(vm).replace(
      '<h2>Как собраны данные</h2>',
      '<h2>Как собраны данные</h2><p>Все результаты сохранены и полны.</p>',
    );
    expect(analystDisclosureOf(vm, html)).toContain('completeness_claimed:сохранены и полны');
  });

  it('keeps the deterministic developer tasks a failed analyst never touched', () => {
    const vm = buildReportViewModel(partial());
    expect(vm.devBrief.tasks.map((task) => task.title).join(' ')).toContain('CLS');
  });
});

describe('final pass · a composite score explains itself', () => {
  it('says where the penalty came from when speed dominates it', () => {
    const base = finalAuditResult();
    const result: AuditResult = {
      ...base,
      scores: {
        ...base.scores,
        version: 'technical-health@3',
        axes: {
          technical: {
            value: 64,
            status: 'ok',
            contributions: [
              {
                signal_code: 'PERFORMANCE.CLS.HIGH',
                raw: {},
                normalized: 1,
                weight: 1,
                delta: -35,
                evidence_ids: [],
              },
              {
                signal_code: 'TECH.META.TITLE_TOO_LONG',
                raw: {},
                normalized: 1,
                weight: 1,
                delta: -1,
                evidence_ids: [],
              },
            ],
          },
        },
      },
    } as AuditResult;
    const vm = buildReportViewModel(result);

    expect(vm.score?.composition).toContain('97%');
    expect(vm.score?.composition).toContain('не оценка всего технического SEO');
    expect(failing(result)).not.toContain('client_score_explained');
  });
});

describe('final pass · urgency', () => {
  it('says why an urgent task is due now in its «Почему» line', () => {
    const result = finalAuditResult({
      findings: [
        findingOf('TECH.CANONICAL.POINTS_TO_OTHER', { id: 'f-canonical' }),
        findingOf('SEARCH.INDEX.NOT_INDEXED', { id: 'f-index' }),
      ],
    });
    result.search_intelligence.data!.index = {
      status: 'checked',
      reason_code: null,
      checked_urls: 5,
      in_index_urls: 0,
      site_found_total: 0,
      host_found_total: 0,
      control_ok: true,
      collected_at: '2026-09-28T10:00:00.000Z',
      sample: [],
    };
    const vm = buildReportViewModel(result);
    const groups = vm.actionPlan.horizons.flatMap((horizon) => horizon.groups);
    const canonical = groups.find((group) => group.findingIds.includes('f-canonical'))!;
    const index = groups.find((group) => group.findingIds.includes('f-index'))!;

    expect(canonical.horizon).toBe('now');
    expect(canonical.whyText).toContain('страниц ещё нет в индексе');
    expect(index.whyText).not.toContain('Срочно');
    expect(textOf(result)).toContain('В индексе Яндекса нет ни одной страницы сайта');
  });
});
