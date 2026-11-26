import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A second cluster, so there is a pair to state a relation about. */
function withPair(
  status: 'shared_intent' | 'separate_intent' | 'insufficient_serp_evidence',
  over: Record<string, unknown> = {},
): AuditResult {
  const result = clone(cp3AuditResult());
  const data = result.search_intelligence.data!;
  const first = data.clusters[0]!;
  data.clusters.push({
    ...clone(first),
    cluster_id: 'c_zzzzzzzzzzzz',
    label: 'ИИ фотосессия онлайн',
  });
  data.summary.clusters = data.clusters.length;
  data.summary.clusters_confirmed = data.clusters.length;
  data.summary.clusters_recommendation_eligible = data.clusters.length;
  data.coverage_score!.clusters_total = data.clusters.length;
  data.coverage_score!.clusters_scored = data.clusters.length;

  data.versions.serp_intent = 'serp_intent@1';
  data.intent_relations = [
    {
      cluster_a_id: 'c_aaaaaaaaaaaa',
      cluster_b_id: 'c_zzzzzzzzzzzz',
      status,
      confidence: status === 'insufficient_serp_evidence' ? 0 : 0.82,
      evidence: {
        queries_a: ['ии фотосессия'],
        queries_b: ['ии фотосессия онлайн'],
        serp_checked_a: true,
        serp_checked_b: status !== 'insufficient_serp_evidence',
        results_a: 10,
        results_b: status === 'insufficient_serp_evidence' ? 0 : 10,
        compared_results: status === 'insufficient_serp_evidence' ? 0 : 10,
        shared_urls:
          status === 'shared_intent'
            ? ['https://a.example/1', 'https://b.example/2', 'https://c.example/3']
            : [],
        shared_domains: status === 'shared_intent' ? ['a.example', 'b.example'] : [],
        url_jaccard: status === 'shared_intent' ? 0.6 : 0,
        domain_jaccard: status === 'shared_intent' ? 0.6 : 0,
        page_type_agreement: 'unknown',
        intent_a: 'tool_action',
        intent_b: 'tool_action',
        intent_agreement: 'agree',
        provider: 'yandex',
        collected_at: '2026-09-14T00:00:00.000Z',
        blockers: status === 'insufficient_serp_evidence' ? ['serp_not_checked_b'] : [],
      },
      recommendation:
        status === 'insufficient_serp_evidence'
          ? {
              action: 'insufficient_evidence',
              reason_codes: ['serp_evidence_insufficient'],
              landing_urls: [],
              primary_cluster_id: null,
            }
          : {
              action: status === 'shared_intent' ? 'keep_single_landing' : 'separate_landings',
              reason_codes: [
                status === 'shared_intent'
                  ? 'one_landing_serves_both'
                  : 'landings_already_separate',
              ],
              landing_urls: ['https://demo.example/ru/ai-fotosessiya'],
              primary_cluster_id: 'c_aaaaaaaaaaaa',
            },
      ...over,
    },
  ];
  data.summary.shared_intent_pairs = status === 'shared_intent' ? 1 : 0;
  data.summary.separate_intent_pairs = status === 'separate_intent' ? 1 : 0;
  data.summary.insufficient_intent_pairs = status === 'insufficient_serp_evidence' ? 1 : 0;
  return result;
}

describe('R4 — the intent block on the page', () => {
  it('says "not measured" on an audit that never compared a pair', () => {
    const vm = buildReportViewModel(cp3AuditResult());

    expect(vm.search.intent.measured).toBe(false);
    expect(vm.search.intent.pairs).toEqual([]);
    // The sentence a pre-R4 audit gets instead of an empty table: an empty table would read
    // as "no overlaps found", which is a claim about the site rather than about the audit.
    expect(vm.search.intent.totalsLabel).toContain('не сравнивались');
  });

  it('states one intent in words, with the numbers behind it available', () => {
    const vm = buildReportViewModel(withPair('shared_intent'));
    const pair = vm.search.intent.pairs[0]!;

    expect(vm.search.intent.measured).toBe(true);
    expect(pair.statusLabel).toBe('Один поисковый интент');
    expect(pair.overlapLabel).toBe('Общих URL: 3 из 10 сравнённых');
    // «Оставить одну посадочную» без имени страницы читается как «удалить вторую».
    expect(pair.actionLabel).toBe('Вторая посадочная не нужна — раскрыть оба запроса на одной');
    expect(pair.confidenceLabel).toBe('82%');
    // A reader does not need to know what a Jaccard is to read the row, but the number is
    // there for one who wants to check the verdict.
    expect(pair.technical.map((row) => row.label)).toContain('Пересечение по URL (Jaccard)');
    // Raw enum codes never reach the reader.
    expect(JSON.stringify(pair)).not.toContain('one_landing_serves_both');
  });

  it('keeps "not enough evidence" apart from "different intents"', () => {
    const insufficient = buildReportViewModel(withPair('insufficient_serp_evidence'));
    const separate = buildReportViewModel(withPair('separate_intent'));

    expect(insufficient.search.intent.pairs[0]?.statusLabel).toBe('Данных выдачи не хватило');
    expect(insufficient.search.intent.pairs[0]?.blockers).toContain(
      'Выдача по второму кластеру не проверялась',
    );
    expect(separate.search.intent.pairs[0]?.statusLabel).toBe('Разные интенты');
    expect(insufficient.search.intent.separateTotal).toBe(0);
  });

  it('counts the three states separately and prints the totals', () => {
    const vm = buildReportViewModel(withPair('shared_intent'));

    expect(vm.search.intent.sharedTotal).toBe(1);
    expect(vm.search.intent.totalsLabel).toContain('один интент — 1');
    // The overlap block keeps its own, different denominators — the three are not one number.
    expect(vm.search.overlap.riskTotal).toBe(0);
    expect(vm.search.overlap.observedTotal).toBe(0);
  });
});
