import { describe, expect, it } from 'vitest';
import { cp2AuditResult } from '../../report-schema/test/cp2Fixture.js';
import { cp3AuditResult, searchIntelligenceFixture } from '../../report-schema/test/cp3Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';

describe('CP3 report view model', () => {
  it('renders the search section from a CP3 audit', () => {
    const vm = buildReportViewModel(cp3AuditResult());

    expect(vm.search.available).toBe(true);
    expect(vm.search.engine).toBe('Яндекс');
    expect(vm.search.region).toBe('Россия');
    expect(vm.search.clusters).toHaveLength(1);
    expect(vm.search.clusters[0]?.positionLabel).toBe('#14');
    expect(vm.search.clusters[0]?.coverageLabel).toBe('Покрыт слабо');
    expect(vm.search.opportunities[0]?.actionLabel).toBe('Дожать до Топ-10');
  });

  /**
   * The audit buys result pages for a bounded set of clusters, so "не найден в Топ-50" is a
   * statement about the clusters it checked. The report has to print that denominator, and
   * what happened to the rest, or the sentence overstates what was measured (R2).
   */
  it('states how much of the demand got a result page and what happened to the rest', () => {
    const stored = cp3AuditResult();
    const data = stored.search_intelligence.data!;
    // Three more confirmed clusters that got no result page: the counts come from the clusters.
    for (const index of [1, 2, 3]) {
      data.clusters.push({
        ...structuredClone(data.clusters[0]!),
        cluster_id: `c_unchecked_${index}`,
        serp_queries: [],
      });
    }
    data.summary.serp_clusters_checked = 1;
    data.summary.serp_clusters_skipped = 3;
    data.summary.serp_selection = [{ code: 'confirmed_cluster', clusters: 1 }];
    data.summary.serp_skipped_reasons = [
      { code: 'below_selection_budget', clusters: 2 },
      { code: 'relevance_rejected', clusters: 1 },
    ];

    const vm = buildReportViewModel(stored);
    const coverage = vm.search.metrics.find((metric) => metric.key === 'serp_coverage');

    expect(coverage?.value).toBe('1 / 4');
    expect(coverage?.hint).toContain('3');

    const methodology = vm.search.methodology.join(' ');
    expect(methodology).toContain('кластер подтверждён — 1');
    expect(methodology).toContain('ниже приоритета, бюджет исчерпан — 2');
    expect(methodology).toContain('запрос не о сайте — 1');
    // Raw enum codes never reach the reader.
    expect(methodology).not.toContain('below_selection_budget');
  });

  it('shows both score axes without blending them', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    const keys = vm.metrics.map((metric) => metric.key);
    expect(keys).toContain('technical_health');
    expect(keys).toContain('search_coverage');
    expect(vm.search.coverageScore?.value).toBe(45);
  });

  it('labels frequency as a Wordstat metric, never as traffic', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    const cluster = vm.search.clusters[0]!;
    expect(cluster.frequencyMetricLabel).toContain('Wordstat');
    // ru-RU groups with a non-breaking space; asserting it keeps the locale honest.
    expect(cluster.frequency).toBe('46\u00a0770');

    // The word "трафик" is allowed exactly once — in the methodology note that says the
    // number is *not* traffic. Nothing that presents a number may use it.
    const presented = JSON.stringify({
      metrics: vm.search.metrics,
      clusters: vm.search.clusters,
      opportunities: vm.search.opportunities,
    }).toLowerCase();
    for (const forbidden of ['посетител', 'трафик', 'кликов', 'visitors']) {
      expect(presented).not.toContain(forbidden);
    }
  });

  it('shows the highest single frequency rather than a sum of overlapping ones', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    const metric = vm.search.metrics.find((entry) => entry.key === 'max_frequency');
    expect(metric?.value).toBe('46\u00a0770');
    expect(metric?.label).toBe('Максимальная частотность');
  });

  it('says "not found within the checked top N" instead of position 0', () => {
    const base = cp3AuditResult();
    const data = searchIntelligenceFixture();
    const vm = buildReportViewModel({
      ...base,
      search_intelligence: {
        status: 'ok',
        data: {
          ...data,
          clusters: [
            { ...data.clusters[0]!, best_rank: null, not_found_within_top: 50, ranking_urls: [] },
          ],
          serp: [{ ...data.serp[0]!, best_rank: null, not_found_within_top: 50 }],
        },
        stage: 'WORDSTAT_EXPANSION',
        completed_at: null,
      },
    });

    expect(vm.search.clusters[0]?.positionLabel).toBe('Не найден в Топ-50');
    expect(vm.search.clusters[0]?.positionLabel).not.toContain('#0');
  });

  it('says the visibility was not checked when no SERP was collected', () => {
    const base = cp3AuditResult();
    const data = searchIntelligenceFixture();
    const vm = buildReportViewModel({
      ...base,
      search_intelligence: {
        status: 'partial',
        data: {
          ...data,
          clusters: [
            {
              ...data.clusters[0]!,
              serp_queries: [],
              best_rank: null,
              not_found_within_top: null,
            },
          ],
          serp: [],
        },
        stage: 'WORDSTAT_EXPANSION',
        completed_at: null,
      },
    });
    expect(vm.search.clusters[0]?.positionLabel).toBe('Выдача не проверялась');
  });

  it('reports an unavailable provider as a state, not as absent demand', () => {
    const vm = buildReportViewModel({
      ...cp2AuditResult(),
      search_intelligence: {
        status: 'not_analyzed',
        reason_code: 'provider_not_configured',
        data: null,
        stage: 'WORDSTAT_EXPANSION',
        completed_at: null,
      },
    });

    expect(vm.search.available).toBe(false);
    expect(vm.search.unavailableLabel).not.toBeNull();
    expect(vm.search.clusters).toEqual([]);
    // The technical half of the report is untouched.
    expect(vm.templates.length).toBeGreaterThan(0);
    expect(vm.score).not.toBeNull();
  });

  it('surfaces a partial run instead of pretending the budget was enough', () => {
    const data = searchIntelligenceFixture();
    const vm = buildReportViewModel({
      ...cp3AuditResult(),
      search_intelligence: {
        status: 'partial',
        reason_code: 'budget_exhausted',
        data: {
          ...data,
          limits: { ...data.limits, budget_limit_reached: true, stopped_by: ['serp_budget'] },
        },
        stage: 'WORDSTAT_EXPANSION',
        completed_at: null,
      },
    });
    expect(vm.search.budgetNote).toContain('serp_budget');
  });

  it('states the collection date so nothing reads as live data', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.collectedAtLabel).not.toBeNull();
  });

  it('carries the provider cost as an estimate, and says so beside the number', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    // The number is a number; the caveat is stated once under the table rather than inside a
    // column narrow enough to break it one letter per line (polish § 9, § 10).
    expect(vm.search.providers[0]?.costLabel).toMatch(/₽/);
    expect(vm.search.cost?.estimateNote).toContain('оценка');
  });

  it('explains the demand index caveat in the methodology', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.methodology.join(' ')).toContain('не складываются');
  });

  it('keeps the report a set of decisions rather than a keyword dump', () => {
    const data = searchIntelligenceFixture();
    const many = Array.from({ length: 200 }, (_, index) => ({
      ...data.clusters[0]!,
      cluster_id: `c_${index}`,
      primary_keyword: `запрос ${index}`,
    }));

    const vm = buildReportViewModel({
      ...cp3AuditResult(),
      search_intelligence: {
        status: 'ok',
        data: { ...data, clusters: many },
        stage: 'WORDSTAT_EXPANSION',
        completed_at: null,
      },
    });

    expect(vm.search.clusters).toHaveLength(200);
    expect(vm.search.rendered.clusters.items.length).toBeLessThanOrEqual(15);
    expect(vm.search.rendered.clusters.scope).toMatchObject({
      total: 200,
      shown: 12,
      truncated: true,
    });
    expect(vm.search.rendered.clusters.scope.label).toBe('Показано 12 из 200');
  });

  /**
   * A pre-R2 audit never ran the SERP selection bookkeeping, so its counters parse as the
   * schema default. Printing "0 / 102" would claim the run checked nothing, on a file that
   * checked twelve clusters — a measurement it never made (R1).
   */
  it('says the SERP selection was never counted instead of printing a default zero', () => {
    const legacy = cp3AuditResult();
    legacy.search_intelligence.data!.limits.budget_version = 'search_budget@1';

    const vm = buildReportViewModel(legacy);
    const coverage = vm.search.metrics.find((metric) => metric.key === 'serp_coverage');

    expect(vm.search.serpSelectionMeasured).toBe(false);
    expect(coverage?.value).toBe('—');
    expect(coverage?.hint).toContain('не вела учёт');
    expect(vm.search.methodology.join(' ')).not.toContain('Выдача проверена для кластеров');
  });

  /**
   * The overlap table and `summary.landing_overlap_risks` have to count the same population.
   * Deriving the rows from the confirmed clusters the table happened to print made the two
   * disagree on every audit with more than `CLUSTER_LIMIT` clusters (R1).
   */
  it('counts landing overlap over confirmed clusters, not over the rows the table prints', () => {
    const data = searchIntelligenceFixture();
    const base = data.clusters[0]!;
    const many = Array.from({ length: 60 }, (_, index) => ({
      ...base,
      cluster_id: `c_${index}`,
      primary_keyword: `запрос ${index}`,
      // Every cluster carries an overlap and half of them were never confirmed: the client
      // count, the table and its scope all stand on the confirmed half.
      relevance: {
        ...base.relevance,
        status: index % 2 === 0 ? ('confirmed' as const) : ('ambiguous' as const),
      },
      coverage: 'cannibalization_risk' as const,
      cannibalization: {
        cluster_id: `c_${index}`,
        kind: 'landing_overlap_risk' as const,
        reason_codes: ['multiple_candidates'],
        urls: ['https://example.com/a', 'https://example.com/b'],
        score_gap: null,
        ranking_urls: [],
        provider_observation: null,
      },
    }));

    const vm = buildReportViewModel({
      ...cp3AuditResult(),
      search_intelligence: {
        status: 'ok',
        data: {
          ...data,
          clusters: many,
          summary: { ...data.summary, clusters: 60, landing_overlap_risks: 60 },
        },
        stage: 'WORDSTAT_EXPANSION',
        completed_at: null,
      },
    });

    expect(vm.search.rendered.overlaps.scope.total).toBe(30);
    expect(vm.search.rendered.overlaps.items).toHaveLength(12);
    expect(vm.search.rendered.overlaps.scope.label).toBe('Показано 12 из 30');
    expect(vm.search.overlap.riskTotal).toBe(30);
    expect(vm.search.overlap.totalsLabel).toContain('30');
    expect(vm.facts.search.overlap_risks_confirmed).toBe(30);
  });
});

describe('CP3 confirmation ladder and cost provenance in the view model', () => {
  it('separates confirmed clusters from the ones that only remain as evidence', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.clusters.every((cluster) => cluster.relevanceStatus === 'confirmed')).toBe(
      true,
    );
    expect(
      vm.search.unconfirmedClusters.every((cluster) => cluster.relevanceStatus !== 'confirmed'),
    ).toBe(true);
  });

  it('states the denominator the coverage score was computed over', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.coverageScore?.denominatorNote).toContain('подтверждённые');
  });

  it('says part of the evidence was collected before this run, without stating its cost', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.search.cost?.provenanceNote).toContain('из локального кэша');
    expect(vm.search.cost?.provenanceNote).toContain('раньше этого запуска');
    expect(vm.search.cost?.collectedEarlierLabel).not.toBeNull();
    // Себестоимость запуска — внутренняя цифра; клиент видит свежесть данных, а не наш счёт.
    expect(vm.search.cost?.provenanceNote).not.toContain('₽');
  });

  it('keeps model identifiers out of the executive text and in the appendix', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    const executive = JSON.stringify(vm.executive);
    expect(executive).not.toContain('search_coverage@');
    expect(executive).not.toContain('opportunity@');
    expect(vm.modelVersionsLabel).toContain('search_coverage@2');
  });

  it('builds the executive summary from measurements, without stating a cause', () => {
    const vm = buildReportViewModel(cp3AuditResult());
    expect(vm.executive.headline.length).toBeGreaterThan(0);
    expect(vm.executive.findings.length).toBeGreaterThan(0);
    for (const fact of vm.executive.findings) {
      expect(fact).not.toMatch(/из-за|因|because/);
    }
  });
});
