import { describe, expect, it } from 'vitest';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildAnalystInput, buildRefIndex } from '../src/stages/analyst/input.js';
import { parseAnalystJson, validateAnalystAnswer } from '../src/stages/analyst/validate.js';

const audit = cp4AuditResult();
const index = buildRefIndex(audit, buildAnalystInput(audit));

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';
const CLUSTER = 'c_aaaaaaaaaaaa';

const answer = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  executive_assessment: {
    short_summary: 'Сайт находят хуже, чем страницы из топа.',
    readiness: 'early',
    main_constraint: 'Страницы раскрывают меньше информации',
  },
  root_causes: [
    {
      id: 'rc_1',
      title: 'Коммерческая информация раскрыта слабее',
      explanation: 'На прочитанных страницах топа есть цена, на странице сайта её нет.',
      confidence: 'medium',
      inference_type: 'comparative_observation',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
      affected_areas: ['commercial'],
    },
  ],
  priorities: [
    {
      rank: 1,
      title: 'Раскрыть цену',
      action: 'Показать стоимость на целевой странице.',
      why_now: 'Это отличие измерено на прочитанных страницах конкурентов.',
      expected_direction: 'improves_comparability',
      effort: 'low',
      confidence: 'medium',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
      affected_clusters: [CLUSTER],
    },
  ],
  ...overrides,
});

describe('analyst response parsing', () => {
  it('reads JSON out of a fenced reply', () => {
    const parsed = parseAnalystJson('```json\n{"root_causes":[]}\n```');
    expect(parsed).toEqual({ root_causes: [] });
  });

  it('returns null for a reply that carries no object', () => {
    expect(parseAnalystJson('извините, не могу')).toBeNull();
  });
});

describe('analyst structured output', () => {
  it('accepts a well-formed answer and resolves its references', () => {
    const result = validateAnalystAnswer(answer(), index);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(1);
    expect(result.answer.root_causes[0]!.evidence_refs[0]!.ref).toBe(GAP);
    expect(result.answer.priorities[0]!.rank).toBe(1);
    expect(result.dropped).toHaveLength(0);
  });

  /**
   * OpenRouter does not enforce the response schema, so a live model answers an enum with a
   * sentence. Coercing it to the fallback is right; doing it silently would hide how much of
   * the answer the guard actually had to correct.
   */
  it('records an enum answered outside its vocabulary instead of coercing it silently', () => {
    const result = validateAnalystAnswer(
      answer({
        executive_assessment: {
          short_summary: 'Сайт находят хуже, чем страницы из топа.',
          readiness: 'Технически готов, но требует доработки структуры.',
          main_constraint: 'Страницы раскрывают меньше информации',
        },
        priorities: [
          {
            ...(answer()['priorities'] as Record<string, unknown>[])[0],
            expected_direction: 'Рост позиций за счёт полноты ответа.',
          },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.executive_assessment?.readiness).toBe('unknown');
    expect(result.answer.priorities[0]!.expected_direction).toBe('unknown');
    expect(result.dropped.map((entry) => entry.path)).toEqual([
      'executive_assessment.readiness',
      'priorities[0].expected_direction',
    ]);
    expect(result.dropped.every((entry) => entry.code === 'invalid_enum')).toBe(true);
  });

  it('shortens an over-long line at a word rather than mid-word', () => {
    const long = `${'слово '.repeat(40)}конец`;
    const result = validateAnalystAnswer(
      answer({
        executive_assessment: {
          short_summary: 'Сайт находят хуже, чем страницы из топа.',
          readiness: 'early',
          main_constraint: long,
        },
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const constraint = result.answer.executive_assessment!.main_constraint;
    expect(constraint.endsWith('…')).toBe(true);
    expect(constraint.length).toBeLessThanOrEqual(160);
    expect(constraint.slice(0, -1).endsWith('слово')).toBe(true);
  });

  it('rejects an evidence ref the audit does not hold', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          {
            ...(answer()['root_causes'] as Record<string, unknown>[])[0],
            evidence_refs: [{ kind: 'gap', ref: 'gap_that_never_existed' }],
          },
        ],
      }),
      index,
    );

    // The whole item goes: a cause with nothing behind it is not a weaker cause, it is none.
    if (result.ok) expect(result.answer.root_causes).toHaveLength(0);
    expect(result.dropped.map((entry) => entry.code)).toContain('unknown_evidence_ref');
    expect(result.dropped.map((entry) => entry.code)).toContain('no_resolvable_evidence');
  });

  it('rejects an invented URL', () => {
    const result = validateAnalystAnswer(
      answer({
        priorities: [
          {
            ...(answer()['priorities'] as Record<string, unknown>[])[0],
            action: 'Переписать страницу https://invented.example/never-crawled и добавить блок.',
          },
        ],
      }),
      index,
    );

    expect(result.ok ? result.answer.priorities : []).toHaveLength(0);
    expect(result.dropped.map((entry) => entry.code)).toContain('invented_url');
  });

  it('rejects an invented URL in affected_urls without touching the rest', () => {
    const result = validateAnalystAnswer(
      answer({
        priorities: [
          {
            ...(answer()['priorities'] as Record<string, unknown>[])[0],
            affected_urls: ['https://demo.example/ru/ai-fotosessiya', 'https://invented.example/x'],
          },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities[0]!.affected_urls).toEqual([
      'https://demo.example/ru/ai-fotosessiya',
    ]);
    expect(result.dropped.map((entry) => entry.code)).toContain('invented_url');
  });

  it('rejects a number the evidence never stated', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          {
            ...(answer()['root_causes'] as Record<string, unknown>[])[0],
            explanation: 'Сайт теряет 37500 переходов в месяц из-за отсутствия цены.',
          },
        ],
      }),
      index,
    );

    expect(result.ok ? result.answer.root_causes : []).toHaveLength(0);
    expect(result.dropped.map((entry) => entry.code)).toContain('invented_number');
  });

  it('keeps a number the evidence did state', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          {
            ...(answer()['root_causes'] as Record<string, unknown>[])[0],
            explanation: 'Цена есть у 3 из 5 прочитанных страниц конкурентов, у сайта её нет.',
          },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(1);
  });

  it('will not let competitor prevalence be stated as a measured cause', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          {
            ...(answer()['root_causes'] as Record<string, unknown>[])[0],
            inference_type: 'observed_fact',
            explanation: 'Сайт не ранжируется из-за отсутствия цены на странице.',
          },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Not dropped — relabelled. The sentence may be worth reading; it is not a measurement.
    expect(result.answer.root_causes[0]!.inference_type).toBe('seo_inference');
    expect(result.dropped.map((entry) => entry.code)).toContain('causal_claim_as_fact');
  });

  it('caps root causes and priorities', () => {
    const cause = (answer()['root_causes'] as Record<string, unknown>[])[0]!;
    const priority = (answer()['priorities'] as Record<string, unknown>[])[0]!;
    const result = validateAnalystAnswer(
      answer({
        root_causes: Array.from({ length: 20 }, (_, position) => ({
          ...cause,
          id: `rc_${position}`,
        })),
        priorities: Array.from({ length: 20 }, (_, position) => ({
          ...priority,
          rank: position + 1,
        })),
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes.length).toBeLessThanOrEqual(7);
    expect(result.answer.priorities.length).toBeLessThanOrEqual(7);
    expect(result.dropped.map((entry) => entry.code)).toContain('over_limit');
  });

  it('re-issues ranks after filtering so the plan has no holes', () => {
    const priority = (answer()['priorities'] as Record<string, unknown>[])[0]!;
    const result = validateAnalystAnswer(
      answer({
        priorities: [
          { ...priority, rank: 1, evidence_refs: [{ kind: 'gap', ref: 'nope' }] },
          { ...priority, rank: 2 },
          { ...priority, rank: 3, title: 'Третье' },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities.map((entry) => entry.rank)).toEqual([1, 2]);
  });

  it('keeps unknowns as unknowns', () => {
    const result = validateAnalystAnswer(
      answer({
        uncertainties: [
          {
            text: 'Каннибализация не наблюдалась, измерялся только риск пересечения.',
            code: 'insufficient_evidence',
          },
        ],
        do_not_conclude: ['Что цена у конкурентов является фактором ранжирования.'],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.uncertainties).toHaveLength(1);
    expect(result.answer.uncertainties[0]!.code).toBe('insufficient_evidence');
    expect(result.answer.do_not_conclude).toHaveLength(1);
  });

  it('coerces an unknown enum value to the safest option instead of trusting it', () => {
    const result = validateAnalystAnswer(
      answer({
        priorities: [
          {
            ...(answer()['priorities'] as Record<string, unknown>[])[0],
            expected_direction: 'doubles_traffic',
            effort: 'trivial',
            confidence: 'certain',
          },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities[0]!.expected_direction).toBe('unknown');
    expect(result.answer.priorities[0]!.effort).toBe('medium');
    expect(result.answer.priorities[0]!.confidence).toBe('low');
  });

  it('refuses an answer with nothing left after validation', () => {
    const result = validateAnalystAnswer(
      { root_causes: [], priorities: [], executive_assessment: null },
      index,
    );
    expect(result.ok).toBe(false);
  });
});

/**
 * The live failure CP5 was blocked on: gemini-3.1-pro keeps writing "видимость ограничена
 * из-за …" in the executive copy, which the AuditResult does not establish and two prompt
 * revisions did not stop.
 */
describe('executive causal guard', () => {
  const assessment = (summary: string, constraint: string): Record<string, unknown> => ({
    executive_assessment: {
      short_summary: summary,
      readiness: 'early',
      main_constraint: constraint,
    },
  });

  it('removes only the causal sentence and keeps the descriptive ones', () => {
    const result = validateAnalystAnswer(
      answer(
        assessment(
          'На сайте отсутствуют выделенные посадочные для части подтверждённого спроса. ' +
            'Видимость ограничена из-за отсутствия выделенных посадочных и нехватки факторов доверия. ' +
            'Это подтверждённые gaps, которые стоит проверить как направления улучшения.',
          'Покрытие подтверждённого спроса',
        ),
      ),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const summary = result.answer.executive_assessment!.short_summary;
    expect(summary).toContain('отсутствуют выделенные посадочные для части');
    expect(summary).toContain('подтверждённые gaps');
    expect(summary).not.toContain('из-за');
    expect(result.dropped).toContainEqual({
      code: 'unsupported_causal_claim',
      path: 'executive_assessment.short_summary',
      detail: 'из-за',
    });
  });

  it('keeps a wholly descriptive assessment untouched', () => {
    const result = validateAnalystAnswer(
      answer(
        assessment(
          'У 5 из 5 сравнимых конкурентов найдены контакты и поддержка. ' +
            'По измеренным данным приоритет — расширение покрытия спроса и устранение конкурентных gaps.',
          'Неполное покрытие подтверждённого спроса',
        ),
      ),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.executive_assessment).not.toBeNull();
    expect(result.dropped).toHaveLength(0);
  });

  it('falls back to the deterministic executive read when nothing safe is left', () => {
    const result = validateAnalystAnswer(
      answer(
        assessment(
          'Сайт не ранжируется потому что нет выделенных посадочных. ' +
            'Из-за слабых факторов доверия сайт теряет трафик.',
          'Отсутствие посадочных является причиной низких позиций',
        ),
      ),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.executive_assessment).toBeNull();
    expect(
      result.dropped.filter((entry) => entry.code === 'unsupported_causal_claim'),
    ).toHaveLength(3);
  });

  it('leaves root causes and priorities alone', () => {
    const causal = answer(
      assessment('Видимость ограничена из-за отсутствия посадочных.', 'Нет посадочных'),
    );
    const result = validateAnalystAnswer(causal, index);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(1);
    expect(result.answer.root_causes[0]!.explanation).toBe(
      'На прочитанных страницах топа есть цена, на странице сайта её нет.',
    );
    expect(result.answer.priorities).toHaveLength(1);
    expect(result.answer.priorities[0]!.why_now).toBe(
      'Это отличие измерено на прочитанных страницах конкурентов.',
    );
  });

  /** The rejection travels with the audit, so it names the field and the connective, not the claim. */
  it('records the field and the marker without repeating the removed claim', () => {
    const result = validateAnalystAnswer(
      answer(assessment('Позиции низкие.', 'Отсутствие посадочных привело к падению видимости')),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const rejection = result.dropped.find((entry) => entry.code === 'unsupported_causal_claim')!;
    expect(rejection.path).toBe('executive_assessment.main_constraint');
    expect(rejection.detail).toBe('привело к');
    expect(rejection.detail).not.toContain('видимости');
  });
});

const cause = (title: string, explanation: string): Record<string, unknown> => ({
  id: 'rc_1',
  title,
  explanation,
  confidence: 'medium',
  inference_type: 'observed_fact',
  evidence_refs: [{ kind: 'gap', ref: GAP }],
  affected_areas: ['landing_mapping'],
});

const codes = (result: ReturnType<typeof validateAnalystAnswer>): string[] =>
  result.dropped.map((entry) => entry.code);

/** A copy of the audit with its ranking evidence rewritten, so the guard's inputs vary. */
const auditWhere = (mutate: (audit: ReturnType<typeof cp4AuditResult>) => void) => {
  const copy = cp4AuditResult();
  mutate(copy);
  return buildRefIndex(copy, buildAnalystInput(copy));
};

describe('overlap is not observed cannibalization', () => {
  it('drops a root cause that states cannibalization the audit never saw', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause(
            'Риск каннибализации трафика',
            'Несколько страниц конкурируют за один кластер, что размывает релевантность.',
          ),
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(0);
    expect(codes(result)).toContain('unsupported_cannibalization_claim');
    expect(
      result.dropped.find((entry) => entry.code === 'unsupported_cannibalization_claim')!.detail,
    ).toBe('traffic_cannibalization');
  });

  it('drops a ranking effect attributed to overlap described as «наложение»', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause(
            'Риск наложения посадочных',
            'Выявлены риски наложения посадочных страниц, что размывает поисковую релевантность.',
          ),
        ],
      }),
      index,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(0);
    expect(codes(result)).toContain('unsupported_cannibalization_claim');
  });

  it('drops «mutual competition of pages» even when only the title states it', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause(
            'Взаимная конкуренция существующих посадочных страниц и размытие поискового интента',
            'Для нескольких кластеров на один запрос подходят несколько адресов сайта.',
          ),
        ],
      }),
      index,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(0);
  });

  it('drops a count of overlap risks the audit never counted', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause(
            'Риск наложения посадочных страниц',
            'На сайте выявлено 987 рисков наложения посадочных страниц по схожим темам.',
          ),
        ],
      }),
      index,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(0);
    expect(codes(result)).toContain('invented_count');
  });

  it('drops "internal competition" presented as the reason the site does not rank', () => {
    // Live wording of the lumee.example audit, 2026-09-17: the top root cause of the executive summary.
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause(
            'Внутренняя конкуренция собственных страниц и неоднозначность сопоставления запросов',
            'Для нескольких групп запросов на сайте сосуществуют похожие посадочные страницы, из-за чего поисковый интент распределяется между ними.',
          ),
        ],
      }),
      index,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(0);
    expect(codes(result)).toContain('unsupported_cannibalization_claim');
  });

  it('keeps overlap stated as a risk and cannibalization stated as unproven', () => {
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause(
            'Риск пересечения посадочных',
            'Несколько страниц сайта подходят под один кластер. По текущим данным нельзя утверждать, что поисковая каннибализация уже происходит.',
          ),
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(1);
    expect(result.answer.root_causes[0]!.explanation).toContain('нельзя утверждать');
    expect(codes(result)).not.toContain('unsupported_cannibalization_claim');
  });

  it('lets the word through once two of the site pages were seen ranking together', () => {
    const observed = auditWhere((audit) => {
      audit.search_intelligence.data!.summary.observed_cannibalization = 1;
    });
    const result = validateAnalystAnswer(
      answer({
        root_causes: [
          cause('Каннибализация трафика', 'Две страницы сайта стоят в одной проверенной выдаче.'),
        ],
      }),
      observed,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.root_causes).toHaveLength(1);
    expect(codes(result)).not.toContain('unsupported_cannibalization_claim');
  });
});

describe('ranking claims against stored positions', () => {
  const ranks = (why: string, urls: string[] = []): Record<string, unknown> => ({
    priorities: [
      {
        rank: 1,
        title: 'Доработать страницу',
        action: 'Раскрыть форматы на целевой странице.',
        why_now: why,
        expected_direction: 'improves_comparability',
        effort: 'low',
        confidence: 'medium',
        evidence_refs: [{ kind: 'gap', ref: GAP }],
        affected_urls: urls,
      },
    ],
  });

  it('rejects "already ranks" when no position was observed anywhere', () => {
    const blind = auditWhere((audit) => {
      const data = audit.search_intelligence.data!;
      for (const query of data.serp) {
        query.site_positions = [];
        query.best_rank = null;
        query.not_found_within_top = 50;
      }
      for (const cluster of data.clusters) {
        cluster.ranking_urls = [];
        cluster.best_rank = null;
      }
    });
    const result = validateAnalystAnswer(answer(ranks('Эти страницы уже ранжируются.')), blind);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // `why_now` is presentation: it goes, the plan itself survives, and the report prints the
    // task's own deterministic reason rather than the action a second time.
    expect(result.answer.priorities[0]!.why_now).toBe('');
    expect(result.answer.priorities[0]!.action).toBe('Раскрыть форматы на целевой странице.');
    expect(codes(result)).toContain('unsupported_ranking_claim');
    expect(result.dropped.find((entry) => entry.code === 'unsupported_ranking_claim')!.detail).toBe(
      'no_position_observed',
    );
  });

  it('rejects it for a page the audit looked for and did not find', () => {
    const partial = auditWhere((audit) => {
      const data = audit.search_intelligence.data!;
      const seen = structuredClone(data.clusters[0]!);
      seen.cluster_id = 'c_bbbbbbbbbbbb';
      seen.best_rank = null;
      seen.ranking_urls = [];
      seen.not_found_within_top = 50;
      seen.landing = { ...seen.landing!, primary_url: 'https://demo.example/ru/video-iz-foto' };
      data.clusters.push(seen);
    });
    const result = validateAnalystAnswer(
      answer(ranks('Эта страница уже ранжируется.', ['https://demo.example/ru/video-iz-foto'])),
      partial,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dropped.find((entry) => entry.code === 'unsupported_ranking_claim')!.detail).toBe(
      'url_not_found_in_checked_top',
    );
  });

  it('accepts it for a page that was actually seen at a position', () => {
    const result = validateAnalystAnswer(
      answer(ranks('Эта страница уже ранжируется.', ['https://demo.example/ru/ai-fotosessiya'])),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities[0]!.why_now).toBe('Эта страница уже ранжируется.');
    expect(codes(result)).not.toContain('unsupported_ranking_claim');
  });

  it('leaves a denial of ranking alone', () => {
    const result = validateAnalystAnswer(
      answer(ranks('Сайт не найден в проверенной выдаче по этому кластеру.')),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities[0]!.why_now).toContain('не найден');
  });
});

describe('partial ranking evidence is not absent ranking evidence', () => {
  it('drops a claim that no ranking data exists when a window was checked', () => {
    const result = validateAnalystAnswer(
      answer({
        do_not_conclude: [
          'Нельзя делать выводы о позициях сайта, так как данные о ранжировании отсутствуют.',
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.do_not_conclude).toHaveLength(0);
    expect(codes(result)).toContain('contradicts_ranking_evidence');
  });

  it('keeps it when the audit really opened no result page', () => {
    const unchecked = auditWhere((audit) => {
      audit.search_intelligence.data!.serp = [];
    });
    const result = validateAnalystAnswer(
      answer({
        do_not_conclude: ['Данные о ранжировании отсутствуют.'],
      }),
      unchecked,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.do_not_conclude).toHaveLength(1);
    expect(codes(result)).not.toContain('contradicts_ranking_evidence');
  });

  it('keeps a statement scoped to the clusters that were not checked', () => {
    const result = validateAnalystAnswer(
      answer({
        uncertainties: [
          {
            text: 'Позиции проверены только по части кластеров; по остальным выводов о видимости делать нельзя.',
            code: 'clusters_without_serp_check',
          },
        ],
      }),
      index,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.uncertainties).toHaveLength(1);
  });
});
