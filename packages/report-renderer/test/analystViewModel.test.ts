import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { cp5AuditResult, strategicAnalysisFixture } from '../../report-schema/test/cp5Fixture.js';
import { clientTextOf } from '../src/clientInspection.js';
import { renderReportHtml } from '../src/html.js';
import { buildReportViewModel } from '../src/viewModel.js';

const analystOf = (result = cp5AuditResult()) => buildReportViewModel(result).analyst;

describe('CP5 analyst view model', () => {
  it('resolves every reference to a label the deterministic report already uses', () => {
    const view = analystOf();
    const refs = view.rootCauses.flatMap((cause) => cause.evidence);

    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref.label).not.toBe('');
      expect(ref.kindLabel).not.toBe('');
    }
    // A cluster reference reads as the cluster's own label, not as its id.
    const cluster = refs.find((ref) => ref.kind === 'cluster');
    expect(cluster?.label).toBe('ИИ фотосессия');
  });

  it('labels the block as an interpretation', () => {
    const view = analystOf();
    expect(view.available).toBe(true);
    expect(view.disclaimer).toContain('Интерпретация');
    expect(view.deterministicNote).not.toBe('');
  });

  it('carries the plan in order, with effort and confidence in words', () => {
    const view = analystOf();
    expect(view.priorities.map((entry) => entry.rank)).toEqual([1, 2]);
    // The horizon belongs to the plan of work, not to the analysis. A priority the plan holds
    // no task for says so instead of scheduling itself.
    expect(view.priorities[0]!.horizonLabel).toBeNull();
    expect(view.priorities[0]!.positionLabel).toBe('Отдельной задачи в плане работ нет');
    expect(view.priorities[0]!.effortLabel).toBe('мало работы');
    expect(view.priorities[0]!.confidenceLabel).toBe('средняя уверенность');
    // No invented magnitude: a direction is all the evidence supports.
    expect(view.priorities[0]!.directionLabel).toBe('сокращает отставание от топа');
  });

  it('keeps "what cannot be concluded" separate from the conclusions', () => {
    const view = analystOf();
    expect(view.doNotConclude.length).toBeGreaterThan(0);
    expect(view.uncertainties.length).toBeGreaterThan(0);
    expect(view.rootCauses.map((cause) => cause.title)).not.toContain(view.doNotConclude[0]);
  });

  it('says an audit without an analysis has none, and offers no substitute', () => {
    const view = analystOf(cp4AuditResult());
    expect(view.available).toBe(false);
    expect(view.rootCauses).toHaveLength(0);
    expect(view.priorities).toHaveLength(0);
    // Never asked: nothing to explain to the reader.
    expect(view.unavailableNote).toBeNull();
  });

  it('states plainly that a failed analysis did not run', () => {
    const view = analystOf({
      ...cp5AuditResult(),
      strategic_analysis: {
        status: 'ok',
        data: {
          ...strategicAnalysisFixture(),
          analysis_status: 'unavailable',
          reason_code: 'provider_not_configured',
        },
        stage: 'AI_ANALYST',
        completed_at: null,
      },
    });

    expect(view.available).toBe(false);
    // Две разные полноты: измерения и аналитический вывод. Обещать вторую, когда её нет,
    // отчёт не имеет права.
    expect(view.unavailableNote).toContain('Измеренные данные сохранены полностью');
    expect(view.unavailableNote).not.toContain('сохранены и полны');
    // The deterministic executive summary must not be recycled as if a model wrote it.
    expect(view.summary).toBeNull();
  });

  it('leaves the deterministic executive summary untouched either way', () => {
    const withAi = buildReportViewModel(cp5AuditResult()).executive;
    const withoutAi = buildReportViewModel(cp4AuditResult()).executive;
    expect(withAi.findings).toEqual(withoutAi.findings);
    expect(withAi.actions).toEqual(withoutAi.actions);
  });

  it('puts model, cost and rejections in the appendix rather than the narrative', () => {
    const vm = buildReportViewModel(cp5AuditResult());
    const appendix = JSON.stringify(vm.appendix);
    expect(appendix).toContain('Запросов к модели');
    expect(appendix).toContain('Стоимость запросов к модели');
    // A routing id is not a name a reader was given; an unknown model is simply not named.
    expect(appendix).not.toContain('claude-sonnet-5');
    expect(JSON.stringify(vm.analyst.rootCauses)).not.toContain('claude-sonnet-5');
  });

  it('states ranking coverage from the stored windows, never as all or nothing', () => {
    const full = cp5AuditResult();
    expect(analystOf(full).rankingCoverageNote).toBe(
      'Позиции проверены по всем 1 подтверждённым кластерам, глубина проверки — Топ-50.',
    );

    const partial = cp5AuditResult();
    const data = partial.search_intelligence.data!;
    const unchecked = structuredClone(data.clusters[0]!);
    unchecked.cluster_id = 'c_bbbbbbbbbbbb';
    unchecked.serp_queries = [];
    data.clusters.push(unchecked);
    expect(analystOf(partial).rankingCoverageNote).toBe(
      'Позиции проверены только по части подтверждённых кластеров: 1 из 2, глубина проверки — Топ-50. ' +
        'По остальным кластерам выводов о видимости делать нельзя.',
    );

    const none = cp5AuditResult();
    for (const cluster of none.search_intelligence.data!.clusters) cluster.serp_queries = [];
    expect(analystOf(none).rankingCoverageNote).toContain('не проверялась');
  });
});

describe('measured assessment when the model gave none', () => {
  const failed = (): AuditResult => ({
    ...cp5AuditResult(),
    strategic_analysis: {
      status: 'failed',
      data: {
        ...strategicAnalysisFixture(),
        analysis_status: 'failed',
        reason_code: 'provider_timeout',
        executive_assessment: null,
        root_causes: [],
        priorities: [],
      },
      stage: 'AI_ANALYST',
      completed_at: null,
    },
  });

  const firstSteps = (vm: ReturnType<typeof buildReportViewModel>) =>
    vm.clientActions.actions
      .filter((action) => action.status === 'actionable' || action.status === 'needs_review')
      .slice(0, 3)
      .map((action) => ({ order: action.order, title: action.title }));

  it('prints measured numbers and the first plan tasks under its own label on a timeout', () => {
    const vm = buildReportViewModel(failed());
    const view = vm.analyst;
    const measured = view.measuredAssessment!;

    expect(view.available).toBe(false);
    expect(view.summary).toBeNull();
    expect(view.unavailableNote).toContain('AI-анализ не удалось выполнить');
    expect(measured.label).toBe(
      'Краткая оценка по измеренным данным (AI-анализ недоступен: провайдер не ответил за отведённое время)',
    );
    expect(measured.label).not.toContain(view.disclaimer);

    const text = measured.sentences.join(' ');
    expect(measured.sentences.length).toBeGreaterThanOrEqual(3);
    expect(measured.sentences.length).toBeLessThanOrEqual(6);
    expect(text).toContain(`Техническое состояние — ${vm.facts.technical_health.value} из 100`);
    expect(text).toContain(`Покрытие поискового спроса — ${vm.facts.search.coverage.value} из 100`);
    const presence = vm.facts.search.presence;
    expect(text).toContain(
      `найден по ${presence.queries_with_site} из ${presence.checked_queries} запросов (Топ-${presence.depth})`,
    );
    expect(text).toContain(
      `«критично»: ${vm.facts.findings.critical}, уровня «высоко»: ${vm.facts.findings.high}`,
    );

    expect(measured.steps.map(({ order, title }) => ({ order, title }))).toEqual(firstSteps(vm));
    expect(measured.steps.length).toBe(3);
  });

  it('adds the measured assessment next to a completed analysis that has no assessment', () => {
    const base = cp5AuditResult();
    const vm = buildReportViewModel({
      ...base,
      strategic_analysis: {
        ...base.strategic_analysis,
        data: { ...base.strategic_analysis.data!, executive_assessment: null },
      },
    });
    expect(vm.analyst.available).toBe(true);
    expect(vm.analyst.assessmentFallback).toContain('Общая оценка не сформирована');
    expect(vm.analyst.measuredAssessment?.label).toBe(
      'Краткая оценка по измеренным данным (AI-анализ не сформировал общую оценку)',
    );
    expect(vm.analyst.measuredAssessment?.steps.map((step) => step.order)).toEqual(
      firstSteps(vm).map((step) => step.order),
    );
  });

  it('prefers the model assessment when there is one', () => {
    expect(analystOf().measuredAssessment).toBeNull();
    // Never asked: the section stays out of the report.
    expect(analystOf(cp4AuditResult()).measuredAssessment).toBeNull();
  });

  it('prints no number the facts and the plan do not hold', () => {
    const vm = buildReportViewModel(failed());
    const measured = vm.analyst.measuredAssessment!;
    const facts = vm.facts;
    // 100 is the scale of both scores, not a measurement.
    const allowed = new Set(
      [
        100,
        facts.technical_health.value,
        facts.search.coverage.value,
        facts.search.presence.queries_with_site,
        facts.search.presence.checked_queries,
        facts.search.presence.depth,
        facts.findings.critical,
        facts.findings.high,
        ...vm.clientActions.actions.map((action) => action.order),
      ]
        .filter((value): value is number => value !== null)
        .map(String),
    );
    const titles = vm.clientActions.actions.map((action) => action.title).join(' ');
    const printed = [
      measured.label,
      measured.note,
      ...measured.sentences,
      ...measured.steps.map((step) => `№${step.order} ${step.horizonLabel}`),
    ].join(' ');
    for (const digits of printed.match(/\d+/g) ?? []) {
      expect(allowed.has(digits) || titles.includes(digits), digits).toBe(true);
    }
    // No ranking promise or cause is read into the numbers.
    expect(printed).not.toMatch(/потому что|приведёт|вырастет|рост позиций|гарантир/i);
  });

  it('keeps the measured assessment on the desktop view, out of the PDF', () => {
    const vm = buildReportViewModel(failed());
    expect(vm.analyst.measuredAssessment!.sentences.length).toBeGreaterThan(0);
    const text = clientTextOf(renderReportHtml(vm));
    expect(text).not.toContain('Краткая оценка по измеренным данным');
    expect(text).not.toContain(vm.analyst.unavailableNote!);
  });
});
