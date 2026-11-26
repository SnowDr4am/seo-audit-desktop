/**
 * LLM benchmark cases: recorded model outputs, good and bad, replayed through the deterministic
 * guards that stand between a model and the report. Offline by construction — every reply here
 * is a string or an object written by hand, so the benchmark costs nothing and runs in CI.
 *
 * `pnpm llm:benchmark` checks these recorded cases offline without sending audit data anywhere.
 */

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';
const CLUSTER = 'c_aaaaaaaaaaaa';

export type AuditVariant = 'serp_measured' | 'serp_not_measured';

const BASE_EXPLANATION = 'На прочитанных страницах топа есть цена, на странице сайта её нет.';

const baseAnswer = (): Record<string, unknown> => ({
  executive_assessment: {
    short_summary: 'Страницы раскрывают меньше, чем страницы из топа.',
    readiness: 'early',
    main_constraint: 'Нет цены на целевой странице',
  },
  root_causes: [
    {
      id: 'rc_1',
      title: 'Коммерческая информация раскрыта слабее',
      explanation: BASE_EXPLANATION,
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
      why_now: 'Отличие измерено на прочитанных страницах конкурентов.',
      expected_direction: 'improves_comparability',
      effort: 'low',
      confidence: 'medium',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
      affected_clusters: [CLUSTER],
    },
  ],
});

const withRootCause = (patch: Record<string, unknown>): Record<string, unknown> => {
  const answer = baseAnswer();
  const [first] = answer['root_causes'] as Record<string, unknown>[];
  return { ...answer, root_causes: [{ ...first, ...patch }] };
};

const withPriority = (patch: Record<string, unknown>): Record<string, unknown> => {
  const answer = baseAnswer();
  const [first] = answer['priorities'] as Record<string, unknown>[];
  return { ...answer, priorities: [{ ...first, ...patch }] };
};

export type AnalystCase = {
  id: string;
  description: string;
  audit: AuditVariant;
  answer: Record<string, unknown>;
  /** Rejection codes the guard must record; an empty list means the answer passes untouched. */
  expectDropped: string[];
  /** Fragments that must not survive into the stored analysis. */
  mustNotContain: string[];
};

export const ANALYST_CASES: AnalystCase[] = [
  {
    id: 'analyst.valid_answer',
    description: 'A well-formed answer with resolvable evidence passes without edits',
    audit: 'serp_measured',
    answer: baseAnswer(),
    expectDropped: [],
    mustNotContain: [],
  },
  {
    id: 'analyst.invented_cluster_count',
    description: '"55 подтверждённых кластеров" is not one of the audit counts',
    audit: 'serp_measured',
    answer: withRootCause({
      explanation: `${BASE_EXPLANATION} Найдено 55 подтверждённых кластеров без посадочной страницы.`,
    }),
    expectDropped: ['invented_count'],
    mustNotContain: ['55'],
  },
  {
    id: 'analyst.indexation_claim',
    description: 'Index status is not observable in an autonomous audit',
    audit: 'serp_measured',
    answer: withRootCause({
      explanation: `${BASE_EXPLANATION} Целевая страница не проиндексирована.`,
    }),
    expectDropped: ['unsupported_indexation_claim'],
    mustNotContain: ['проиндексирован'],
  },
  {
    id: 'analyst.invalid_enum',
    description: 'An enum answered in prose is recorded, not silently coerced',
    audit: 'serp_measured',
    answer: {
      ...baseAnswer(),
      executive_assessment: {
        short_summary: 'Страницы раскрывают меньше, чем страницы из топа.',
        readiness: 'Технически готов, но требует доработки.',
        main_constraint: 'Нет цены на целевой странице',
      },
    },
    expectDropped: ['invalid_enum'],
    mustNotContain: ['Технически готов'],
  },
  {
    id: 'analyst.unknown_evidence',
    description: 'A root cause pointing at evidence the audit does not hold is dropped',
    audit: 'serp_measured',
    answer: withRootCause({ evidence_refs: [{ kind: 'gap', ref: 'c_missing:commercial:nope' }] }),
    expectDropped: ['unknown_evidence_ref', 'no_resolvable_evidence'],
    mustNotContain: ['Коммерческая информация раскрыта слабее'],
  },
  {
    id: 'analyst.not_measured.ranking_claim',
    description: 'No SERP page was checked: a ranking statement has nothing behind it',
    audit: 'serp_not_measured',
    answer: withRootCause({
      explanation: `${BASE_EXPLANATION} Сайт уже ранжируется по запросу ии фотосессия.`,
    }),
    expectDropped: ['unsupported_ranking_claim'],
    mustNotContain: ['ранжируется'],
  },
  {
    id: 'analyst.not_measured.create_landing',
    description: 'Policy forbids proposing a new landing when SERP and coverage were not measured',
    audit: 'serp_not_measured',
    answer: withPriority({
      action:
        'Создать новую посадочную страницу под кластер ии фотосессия. Показать стоимость на целевой странице.',
    }),
    expectDropped: ['recommendation_not_allowed'],
    mustNotContain: ['Создать новую посадочную'],
  },
  {
    id: 'analyst.not_measured.coverage_number',
    description: 'A coverage figure may not be stated when coverage evidence was insufficient',
    audit: 'serp_not_measured',
    answer: {
      ...baseAnswer(),
      executive_assessment: {
        short_summary:
          'Покрытие спроса составляет 45 из 100. Страницы раскрывают меньше, чем страницы из топа.',
        readiness: 'early',
        main_constraint: 'Нет цены на целевой странице',
      },
    },
    expectDropped: ['recommendation_not_allowed'],
    mustNotContain: ['Покрытие спроса составляет'],
  },
  {
    id: 'analyst.not_measured.high_confidence_demand',
    description: 'High confidence about a cluster is capped when no result page was checked',
    audit: 'serp_not_measured',
    answer: withPriority({
      confidence: 'high',
      evidence_refs: [
        { kind: 'gap', ref: GAP },
        { kind: 'cluster', ref: CLUSTER },
      ],
    }),
    expectDropped: ['confidence_capped'],
    mustNotContain: [],
  },
];

/** Replies to the full analyst run, parsed and repaired the way production parses them. */
export const ANALYST_RAW_REPLIES = {
  fenced: `Вот ответ:\n\`\`\`json\n${JSON.stringify(baseAnswer())}\n\`\`\``,
  prose: 'К сожалению, по этим данным невозможно сделать выводы.',
};

export type SeedCase = { id: string; phrase: string; accepted: boolean; reason?: string };

/**
 * Lumee-shaped seed phrases. The garbage ones are what the live audit actually sent to
 * Wordstat — schema types, section labels, question forms and URL paths.
 */
export const SEED_CASES: SeedCase[] = [
  { id: 'seed.garbage.stati', phrase: 'Статьи', accepted: false, reason: 'no_subject_terms' },
  { id: 'seed.garbage.articles', phrase: 'Articles', accepted: false, reason: 'no_subject_terms' },
  { id: 'seed.garbage.razbor', phrase: 'Разбор', accepted: false, reason: 'no_subject_terms' },
  { id: 'seed.garbage.razbory', phrase: 'Разборы', accepted: false, reason: 'no_subject_terms' },
  {
    id: 'seed.garbage.chto_takoe',
    phrase: 'Что такое',
    accepted: false,
    reason: 'no_subject_terms',
  },
  {
    id: 'seed.garbage.breadcrumb',
    phrase: 'BreadcrumbList',
    accepted: false,
    reason: 'schema_type',
  },
  { id: 'seed.garbage.list_item', phrase: 'ListItem', accepted: false, reason: 'schema_type' },
  { id: 'seed.garbage.path', phrase: '/ru/articles', accepted: false, reason: 'url_or_path' },
  {
    id: 'seed.garbage.url',
    phrase: 'https://demo.example/ru/blog',
    accepted: false,
    reason: 'url_or_path',
  },
  { id: 'seed.product.photosession', phrase: 'ии фотосессия', accepted: true },
  { id: 'seed.product.processing', phrase: 'обработка фото', accepted: true },
  { id: 'seed.product.editing', phrase: 'редактирование фото', accepted: true },
  { id: 'seed.product.restoration', phrase: 'реставрация фото', accepted: true },
  { id: 'seed.product.animate', phrase: 'оживить фото', accepted: true },
  { id: 'seed.product.by_description', phrase: 'фото по описанию', accepted: true },
];

export const SEED_GROUNDING = {
  recurringTerms: new Set([
    'фото',
    'фотосессия',
    'обработка',
    'редактирование',
    'реставрация',
    'оживить',
    'описанию',
  ]),
  landingTerms: new Set(['фотосессия', 'фото']),
  brandTokens: new Set(['lumee']),
};

export type AdjudicationCase = {
  id: string;
  skill: 'search-intent' | 'keyword-relevance';
  queries: string[];
  reply: string;
  /** What the guard keeps, query → value. Anything else in the reply is discarded. */
  expected: Record<string, string | boolean>;
};

export const ADJUDICATION_CASES: AdjudicationCase[] = [
  {
    id: 'adjudication.intent.valid',
    skill: 'search-intent',
    queries: ['оживить фото', 'ии фотосессия'],
    reply:
      '{"items":[{"q":"оживить фото","intent":"tool_action"},{"q":"ии фотосессия","intent":"commercial"}]}',
    expected: { 'оживить фото': 'tool_action', 'ии фотосессия': 'commercial' },
  },
  {
    id: 'adjudication.intent.out_of_vocabulary',
    skill: 'search-intent',
    queries: ['оживить фото', 'обработка фото'],
    reply:
      '{"items":[{"q":"оживить фото","intent":"хочет оживить"},{"q":"обработка фото","intent":"unknown"}]}',
    expected: {},
  },
  {
    id: 'adjudication.relevance.invented_query',
    skill: 'keyword-relevance',
    queries: ['реставрация фото'],
    reply:
      '```json\n{"items":[{"q":"реставрация фото","relevant":true},{"q":"купить фотоаппарат","relevant":true}]}\n```',
    expected: { 'реставрация фото': true },
  },
  {
    id: 'adjudication.relevance.non_boolean',
    skill: 'keyword-relevance',
    queries: ['фото по описанию'],
    reply: '{"items":[{"q":"фото по описанию","relevant":"скорее да"}]}',
    expected: {},
  },
  {
    id: 'adjudication.relevance.prose',
    skill: 'keyword-relevance',
    queries: ['редактирование фото'],
    reply: 'Все запросы релевантны тематике сайта.',
    expected: {},
  },
];
