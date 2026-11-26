import { describe, expect, it } from 'vitest';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';

const vm = () => buildReportViewModel(cp4AuditResult());

describe('CP4 report view model', () => {
  it('exposes the qualified competitors with the reasons they were qualified', () => {
    const view = vm().competitors;
    expect(view.available).toBe(true);
    expect(view.competitors).toHaveLength(4);
    expect(view.competitors[0]?.domain).toBe('alpha.example');
    expect(view.competitors[0]?.comparable).toBe(true);
    expect(view.competitors[0]?.kindLabel).toBe('Прямой продуктовый конкурент');
    expect(view.competitors[0]?.reasons.join(' ')).toContain('Повторяется в проверенных выдачах');
  });

  it('keeps a content domain out of the competitor list and states why', () => {
    const view = vm().competitors;
    expect(view.competitors.map((entry) => entry.domain)).not.toContain('journal.example');
    const other = view.otherPresence.find((entry) => entry.domain === 'journal.example');
    expect(other?.kindLabel).toBe('Контентный конкурент');
    expect(other?.blockers.join(' ')).toContain('Контентный тип результата');
  });

  it('states every gap as a comparison with its denominator', () => {
    const view = vm().competitors;
    const content = view.gaps.find((gap) => gap.factorLabel === 'Требования к исходным данным');
    expect(content?.prevalenceLabel).toBe('4 из 5');
    expect(content?.explanation).toContain('4 из 5');
    expect(content?.recommendation).toBe('Перечислить требования к исходным материалам.');
  });

  it('names the commercial denominator as compared, not qualified, competitors', () => {
    const view = vm().competitors;
    const commercial = view.gaps.find((gap) => gap.factorLabel === 'Открытая цена');
    expect(commercial?.explanation).toContain('3 из 5 сравниваемых конкурентов');
    // `qualified` and `comparable` are different denominators, so the wider word may not
    // stand over the narrower count.
    expect(JSON.stringify(view.gaps)).not.toContain('квалифицированных конкурентов');
  });

  it('never claims a ranking effect', () => {
    const view = vm().competitors;
    const text = JSON.stringify(view);
    for (const phrase of ['ранжируется хуже', 'фактор ранжирования', 'поэтому сайт']) {
      expect(text).not.toContain(phrase);
    }
    expect(view.disclaimer).toContain('не утверждение о факторах ранжирования');
  });

  it('shows what kind of results the checked SERPs actually contained', () => {
    const view = vm().competitors;
    const labels = view.kindBreakdown.map((row) => row.label);
    expect(labels).toContain('Сервис поисковой системы');
    expect(labels).toContain('Контент');
  });

  it('reports the budget it was allowed and the budget it used', () => {
    const view = vm().competitors;
    const pages = view.budget.find((row) => row.label === 'Скачано страниц');
    expect(pages?.value).toBe('11 / 50');
    const rendered = view.budget.find((row) => row.label === 'Страниц открыто в браузере');
    expect(rendered?.value).toBe('1 / 5');
    const stopped = view.budget.find((row) => row.label === 'Что остановило');
    expect(stopped?.value).toBe('лимиты не достигнуты');
  });

  it('says the section is unavailable rather than showing an empty competitor list', () => {
    const view = buildReportViewModel(cp3AuditResult()).competitors;
    expect(view.available).toBe(false);
    expect(view.competitors).toEqual([]);
    expect(view.unavailableLabel).not.toBeNull();
  });

  it('adds a competitive fact to the executive summary only when it was measured', () => {
    const withCompetitors = vm().executive;
    expect(withCompetitors.findings.join(' ')).toContain('4 из 5');
    // Порядок шагов теперь задаётся impact × уверенность × исполнимость, а не разделом
    // отчёта, из которого пришёл шаг: разрыв становится задачей плана и стоит там, куда его
    // ставят его собственные доказательства, а не первым просто потому, что он от конкурентов.
    const plan = buildReportViewModel(cp4AuditResult()).actionPlan;
    expect(
      plan.horizons
        .flatMap((horizon) => horizon.groups)
        .map((group) => group.title)
        .join(' '),
    ).toContain('4 из 5');

    const without = buildReportViewModel(cp3AuditResult()).executive;
    expect(without.findings.join(' ')).not.toContain('4 из 5');
  });
});

describe('CP4 backward compatibility in the report', () => {
  it('describes an audit written before CP4 as such, not as a coming feature', () => {
    const legacy = {
      ...cp3AuditResult(),
      competitor_intelligence: {
        status: 'not_analyzed' as const,
        reason_code: 'not_implemented_in_checkpoint' as const,
        data: null,
        stage: 'COMPETITOR_QUALIFICATION' as const,
        completed_at: null,
      },
    };
    const view = buildReportViewModel(legacy).competitors;
    expect(view.available).toBe(false);
    expect(view.unavailableLabel).toContain('до появления анализа конкурентов');
    expect(view.statusLabel).toBe('не собиралось');
  });
});

describe('CP4 calibration in the report view', () => {
  const view = () => vm().competitors;

  it('separates compared competitors, competing sections and candidates left out', () => {
    const competitors = view();
    expect(competitors.competitors.map((entry) => entry.domain)).toEqual([
      'alpha.example',
      'beta.example',
      'gamma.example',
      'delta.example',
    ]);
    expect(competitors.sectionCompetitors.map((entry) => entry.domain)).toEqual([
      'lexicon.example',
    ]);
    expect(competitors.inaccessible.map((entry) => entry.domain)).toEqual(['locked.example']);
  });

  it('never presents a domain it could not read as one it investigated', () => {
    const locked = view().inaccessible[0]!;
    expect(locked.comparable).toBe(false);
    expect(locked.evidenceLabel).toBe('страницы недоступны');
    expect(locked.blockers).toContain('Страницы недоступны');
  });

  it('says of a section competitor that its business was not confirmed', () => {
    const section = view().sectionCompetitors[0]!;
    expect(section.kindLabel).toBe('Конкурирующая страница или раздел');
    expect(section.sectionNote).toContain('прямой бизнес-конкурент не подтверждён');
  });

  it('counts candidates, confirmed and compared as three different numbers', () => {
    const competitors = view();
    expect(competitors.candidateCount).toBe(7);
    expect(competitors.confirmedCount).toBe(6);
    expect(competitors.comparableCount).toBe(5);
    // The headline number is the qualified set; the compared set never stands in for it.
    const metric = competitors.metrics.find((entry) => entry.key === 'confirmed');
    expect(metric?.label).toBe('Подтверждено конкурентов');
    expect(metric?.value).toBe('6');
    expect(metric?.hint).toBe('кандидатов из выдачи — 7; сравнено конкурентов — 5');
    expect(competitors.metrics.some((entry) => entry.key === 'qualified')).toBe(false);
  });

  it('shows one merged observation with every cluster it was measured on', () => {
    const pricing = view().gaps.find((gap) => gap.factorLabel === 'Открытая цена');
    expect(pricing?.mergedObservations).toBe(2);
    expect(pricing?.clusterLabels).toEqual(['ИИ фотосессия', 'Нейросеть фото']);
  });

  /**
   * The full populations and the printed subsets are two different things, and the view model
   * is the only place that decides where the line falls — a component that sliced again would
   * put a second, undeclared denominator on the page (R1).
   */
  it('separates the measured population from the rows the report prints', () => {
    const competitors = view();

    expect(competitors.rendered.competitors.scope).toMatchObject({
      total: competitors.competitors.length,
      truncated: false,
      label: null,
    });
    expect(competitors.rendered.gaps.scope.total).toBe(competitors.gaps.length);
    expect(competitors.rendered.topGaps.scope.total).toBe(competitors.gaps.length);
  });

  it('declares the cut when there are more competitors than the report prints', () => {
    const stored = cp4AuditResult();
    const data = stored.competitor_intelligence.data!;
    const first = data.candidates.find((candidate) => candidate.qualified && candidate.comparable)!;
    const many = Array.from({ length: 9 }, (_, index) => ({
      ...first,
      domain: `rival-${index}.example`,
      kind: 'direct_product_competitor' as const,
    }));

    const competitors = buildReportViewModel({
      ...stored,
      competitor_intelligence: {
        ...stored.competitor_intelligence,
        data: { ...data, candidates: [...many, ...data.candidates] },
      },
    }).competitors;

    expect(competitors.competitors.length).toBeGreaterThan(5);
    expect(competitors.rendered.competitors.items).toHaveLength(5);
    expect(competitors.rendered.competitors.scope.label).toBe(
      `Показано 5 из ${competitors.competitors.length}`,
    );
  });
});
