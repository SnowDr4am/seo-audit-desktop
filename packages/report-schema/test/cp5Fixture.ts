import type { AuditResult, StrategicAnalysisData } from '../src/index.js';
import { cp4AuditResult } from './cp4Fixture.js';

/**
 * A completed analysis over the CP4 fixture. Every reference in it resolves against that
 * audit — a finding id, a cluster id, an opportunity id, a gap id and a competitor domain —
 * which is the property the whole checkpoint rests on: a narrative line the reader cannot
 * trace back to a measurement has no business being in the report.
 */
export const strategicAnalysisFixture = (): StrategicAnalysisData => ({
  version: 'ai_analyst@1',
  analysis_status: 'completed',
  reason_code: null,
  input_version: 'analyst_input@1',
  input_hash: 'a'.repeat(40),
  input_bytes: 18_432,
  prompt_version: 'ai-analyst@2',
  provider: 'openrouter',
  model_id: 'claude-sonnet-5',
  model_class: 'strong',
  collected_at: '2026-09-08T09:12:00.000Z',
  from_cache: false,
  usage: {
    request_count: 1,
    live_executions: 1,
    cache_hits: 0,
    repair_requests: 0,
    input_tokens: 6400,
    output_tokens: 1100,
    cost_usd: 0.0476,
    cost_basis: 'estimated',
  },
  executive_assessment: {
    short_summary:
      'Сайт технически работоспособен, но по проверенным запросам его не находят, а страницы раскрывают меньше информации, чем страницы из топа.',
    readiness: 'early',
    main_constraint: 'Страницы не отвечают на коммерческие вопросы, которые закрывают конкуренты',
  },
  root_causes: [
    {
      id: 'rc_commercial',
      title: 'Страницы раскрывают меньше коммерческой информации, чем страницы из топа',
      explanation:
        'На прочитанных страницах конкурентов есть цена и условия, на целевой странице сайта их нет. Это наблюдение о содержании страниц, а не доказанная причина позиций.',
      confidence: 'medium',
      inference_type: 'comparative_observation',
      evidence_refs: [
        {
          kind: 'gap',
          ref: 'c_aaaaaaaaaaaa:commercial:public_pricing',
          label: 'c_aaaaaaaaaaaa:commercial:public_pricing',
        },
        { kind: 'competitor', ref: 'alpha.example', label: 'alpha.example' },
      ],
      affected_areas: ['commercial', 'competitive'],
    },
    {
      id: 'rc_landing',
      title: 'У подтверждённого спроса нет однозначной посадочной страницы',
      explanation:
        'Кластер спроса не сопоставлен уверенно ни с одной страницей сайта, поэтому непонятно, какая страница должна отвечать на этот запрос.',
      confidence: 'high',
      inference_type: 'observed_fact',
      evidence_refs: [
        { kind: 'cluster', ref: 'c_aaaaaaaaaaaa', label: 'c_aaaaaaaaaaaa' },
        { kind: 'opportunity', ref: 'op_001', label: 'op_001' },
      ],
      affected_areas: ['landing_mapping', 'search_demand'],
    },
  ],
  priorities: [
    {
      rank: 1,
      title: 'Раскрыть цену и условия на целевой странице',
      action:
        'Добавить на страницу блок со стоимостью и условиями оказания услуги в том же объёме, в каком его дают прочитанные страницы конкурентов.',
      why_now:
        'Это единственное отличие от топа, которое аудит измерил на всех прочитанных страницах конкурентов.',
      expected_direction: 'improves_comparability',
      effort: 'low',
      confidence: 'medium',
      evidence_refs: [
        {
          kind: 'gap',
          ref: 'c_aaaaaaaaaaaa:commercial:public_pricing',
          label: 'c_aaaaaaaaaaaa:commercial:public_pricing',
        },
      ],
      dependencies: [],
      root_cause_ids: ['rc_commercial'],
      affected_urls: ['https://demo.example/ru/ai-fotosessiya'],
      affected_clusters: ['c_aaaaaaaaaaaa'],
      group_id: null,
      contradicted_claim_codes: [],
      action_fallback_code: null,
    },
    {
      rank: 2,
      title: 'Назначить одну посадочную страницу под подтверждённый кластер',
      action:
        'Выбрать страницу, которая должна отвечать на этот запрос, и сделать её тему однозначной в заголовке и тексте.',
      why_now: 'Пока страница не выбрана, любая работа над содержанием распыляется.',
      expected_direction: 'improves_landing_clarity',
      effort: 'medium',
      confidence: 'high',
      evidence_refs: [{ kind: 'cluster', ref: 'c_aaaaaaaaaaaa', label: 'c_aaaaaaaaaaaa' }],
      dependencies: ['rc_landing'],
      root_cause_ids: ['rc_landing'],
      affected_urls: [],
      affected_clusters: ['c_aaaaaaaaaaaa'],
      group_id: null,
      contradicted_claim_codes: [],
      action_fallback_code: null,
    },
  ],
  secondary_observations: [
    {
      text: 'Часть доменов из выдачи прочитать не удалось, поэтому сравнение опирается на меньшее число страниц.',
      inference_type: 'observed_fact',
      evidence_refs: [],
    },
  ],
  uncertainties: [
    {
      text: 'Каннибализация не наблюдалась — измерялся только риск пересечения посадочных.',
      code: 'insufficient_evidence',
    },
    {
      text: 'Часть выдачи не проверялась: проверен ограниченный набор запросов.',
      code: 'not_checked',
    },
  ],
  do_not_conclude: [
    'Что наличие цены у конкурентов является фактором ранжирования.',
    'Что сайт отсутствует в индексе — проверялась только выдача по нескольким запросам.',
  ],
  validation: { status: 'ok', repair_attempts: 0, dropped: [], loss: null, repair: null },
});

/** A CP4 audit with the CP5 section filled in. */
export const cp5AuditResult = (): AuditResult => {
  const base = cp4AuditResult();
  return {
    ...base,
    strategic_analysis: {
      status: 'ok',
      data: strategicAnalysisFixture(),
      stage: 'AI_ANALYST',
      completed_at: '2026-09-08T09:12:00.000Z',
    },
    llm_usage: [
      ...base.llm_usage,
      {
        stage: 'AI_ANALYST',
        skill: 'ai-analyst',
        prompt_version: 'ai-analyst@2',
        provider: 'openrouter',
        model_class: 'strong',
        model_id: 'claude-sonnet-5',
        request_count: 1,
        input_tokens: 6400,
        output_tokens: 1100,
        cached_input_tokens: null,
        credits_reported: null,
        cost_usd: 0.0476,
        cost_basis: 'estimated',
        pricing_snapshot_version: 'openrouter-pricing@none',
        occurred_at: '2026-09-08T09:12:00.000Z',
        outcome: 'completed',
        error_code: null,
        attempt: 'initial',
      },
    ],
  };
};
