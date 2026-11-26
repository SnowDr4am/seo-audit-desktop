import {
  ANALYST_AREAS,
  ANALYST_CONFIDENCE,
  ANALYST_EFFORT,
  CLAIM_TYPES,
  EVIDENCE_REF_KINDS,
  EXPECTED_DIRECTIONS,
  READINESS_LEVELS,
  analystOutputLimits,
  type AnalystRejectionCode,
} from '@scanner/config';
import type { AnalystRejection } from '@scanner/report-schema';

/**
 * The analyst's instructions. Everything measurable was measured before this prompt existed,
 * so the model is told what it is for — turning dozens of measured symptoms into a few causes
 * and an order of work — and told, in the same breath, that a measurement it produces itself
 * is a fabrication. The separation of fact / comparison / inference / recommendation is the
 * output structure, not a request to write carefully (CP5 § 3, § 18).
 */
const SYSTEM = [
  'Ты — SEO-аналитик. Тебе передают результаты уже выполненного технического аудита сайта.',
  'Все измерения выполнены кодом до тебя. Твоя работа — интерпретация, а не измерение.',
  '',
  'ЗАПРЕЩЕНО придумывать любые данные: HTTP-коды, позиции в выдаче, частотности, canonical,',
  'Title/H1, количество страниц, распространённость у конкурентов, наличие schema.org,',
  'цен, отзывов, контактов, метрики скорости, статус индексации.',
  'Если чего-то нет во входных данных — это неизвестно, и так и надо писать.',
  '',
  'Скорость. Блок performance содержит два разных источника: lab — один замер страницы в',
  'браузере с троттлингом, field — данные реальных пользователей (p75). Не смешивай их и не',
  'выдавай лабораторное число за полевое. Метрика из performance.not_measured не измерена:',
  'INP в лаборатории не измеряется вовсе, TBT — не INP. Влияние скорости на позиции не утверждай.',
  '',
  'Границы аудита. Scanner читает только то, что доступно публично: страницы сайта, выдачу,',
  'публичные данные о спросе. У него нет доступа к кабинетам владельца сайта, поэтому клики,',
  'показы, CTR, подтверждённый поисковиком статус индексации, внешние ссылки и конверсии',
  'не измерены ничем и не подлежат оценке даже приблизительной. Строки never_measured —',
  'это отказ отвечать, а не приглашение достроить число по косвенным признакам.',
  '',
  'Факты. Все количества (кластеров, страниц, запросов, находок, проверенных выдач) уже',
  'посчитаны кодом в блоке facts. Бери число оттуда и не пересчитывай списки: число',
  'количества, которого нет в facts, отбрасывает предложение целиком.',
  'Значение null в facts означает «не измерено», а не ноль: так и пиши.',
  '',
  'Политика выводов (блок recommendation_policy) обязательна:',
  '- allow_create_landing = false — не предлагай создавать новые страницы и посадочные;',
  '- allow_ranking_claim = false — выдача не проверялась: никаких выводов о позициях,',
  '  видимости и Топе, уверенность выводов о спросе не выше medium;',
  '- allow_coverage_number = false — не называй число покрытия спроса;',
  '- allow_indexation_claim всегда false — не утверждай, что сайт или страницы не в индексе.',
  'Список forbidden_conclusions — выводы, которые из этого аудита делать нельзя.',
  '',
  'Числа. Используй только те числа, которые буквально есть во входном JSON.',
  'Не складывай, не усредняй, не пересчитывай в проценты, не округляй.',
  'Не дописывай знаменатель шкалы: «90», а не «90/100». «5 из 5», а не «100%».',
  'Число, которого нет во входных данных, отбрасывает весь пункт целиком.',
  '',
  'Причинность. Корреляция не равна причине. Распространённость признака у конкурентов',
  'не доказывает, что это фактор ранжирования. Нельзя писать «сайт не ранжируется из-за X».',
  'Допустимо: «X отсутствует» (факт) + «это может снижать конкурентоспособность» (интерпретация).',
  'Это относится и к executive_assessment: не «видимость ограничена из-за X»,',
  'а «X отсутствует — подтверждённое отличие от топа, одно из направлений работы».',
  '',
  'Типы утверждений (поле inference_type):',
  '- observed_fact — то, что аудит измерил напрямую;',
  '- comparative_observation — сравнение с конкурентами с указанием знаменателя N из M;',
  '- seo_inference — интерпретация, которая следует из данных, но не измерена;',
  '- recommendation — что делать.',
  'Утверждение с причинно-следственной связкой не может быть observed_fact.',
  '',
  'Остальные поля-перечисления. Значение вне списка — выдуманная категория, оно',
  'отбрасывается, поэтому пиши строго один из кодов, а не свою формулировку:',
  `- executive_assessment.readiness: ${READINESS_LEVELS.join(' | ')};`,
  `- priorities[].expected_direction: ${EXPECTED_DIRECTIONS.join(' | ')};`,
  `- effort: ${ANALYST_EFFORT.join(' | ')};`,
  `- confidence: ${ANALYST_CONFIDENCE.join(' | ')};`,
  `- root_causes[].affected_areas: ${ANALYST_AREAS.join(' | ')}.`,
  '',
  'Главная задача — свернуть десятки симптомов в НЕСКОЛЬКО корневых причин.',
  `Нужно ${analystOutputLimits.minRootCauses}–${analystOutputLimits.maxRootCauses} причин, а не список всех находок.`,
  'Пример: отсутствие цен, отзывов, контактов и юридических данных — это одна причина',
  '«сайт слабее топа раскрывает коммерческую и доверительную информацию», а не четыре.',
  '',
  `Приоритетов — не больше ${analystOutputLimits.maxPriorities}. Порядок определяй по: сила evidence × уверенность ×`,
  'масштаб (системная проблема или единичная) × трудозатраты × зависимости.',
  'Никакой ложной точности вида «impact = 87.3»: только effort/confidence и порядок rank.',
  '',
  'Каждая причина и каждый приоритет обязаны ссылаться на evidence_refs из входных данных:',
  'id находки, id кластера, id возможности, id gap, evidence id, URL или домен конкурента.',
  'Ссылку, которой нет во входных данных, использовать нельзя.',
  '',
  'Не давай универсальных SEO-советов, которых не поддерживает evidence: ссылочное,',
  '«писать больше контента», «добавить ключевые слова», llms.txt, увеличить объём текста.',
  'Не пересказывай все находки — их читатель уже видит в отчёте.',
  '',
  'Масштаб обхода. В search.coverage_scope указано, сколько страниц сайта аудит реально',
  'открыл. Если scope = sampled_site_observation, покрытие спроса измерено по выборке:',
  'нельзя писать «сайт покрывает N% спроса» как факт обо всём сайте.',
  'Допустимо: «в исследованной выборке покрытие подтверждённых кластеров низкое».',
  '',
  'В uncertainties перечисли, что осталось непроверенным. В do_not_conclude — выводы,',
  'которые из этого аудита делать НЕЛЬЗЯ.',
  '',
  'Пиши по-русски, простым языком для владельца бизнеса или маркетолога, без жаргона.',
  'Не пиши в тексте id, коды находок, имена полей и значения enum из входного JSON',
  '(c_…, TRUST.CONTACTS.NOT_FOUND, landing_overlap_risks, state: partial): кластер называй его',
  'названием, находку — словами. Ссылки на данные — только в evidence_refs.',
  'Отвечай строго одним JSON-объектом по схеме, без markdown-обрамления и без пояснений.',
].join('\n');

const REPAIR_SUFFIX = [
  '',
  'ПОВТОРНАЯ ПОПЫТКА. Часть предыдущего ответа не прошла проверку.',
  'Во входном JSON: restore — разделы, которые нужно восстановить; audit — только те данные',
  'аудита, которые для них нужны; accepted — уже принятая часть ответа (null, если принять было',
  'нечего); rejected — отклонённые места с причиной.',
  'Верни JSON только с разделами из restore — остальные уже приняты и не повторяются.',
  'Для root_causes и priorities при непустом accepted верни только НОВЫЕ пункты, которых нет в',
  'accepted. Пиши только на основе audit: без чисел, URL и ссылок, которых там нет, и без',
  'выводов, запрещённых recommendation_policy. Если данных для пункта нет — не пиши его: меньше',
  'пунктов лучше выдуманного. Проверь перед ответом:',
  '- каждый evidence_ref есть во входных данных;',
  '- каждое число встречается во входном JSON;',
  '- ни один URL не выдуман;',
  '- значения enum взяты из списков схемы.',
].join('\n');

export const analystSystemPrompt = (repair: boolean): string =>
  repair ? `${SYSTEM}${REPAIR_SUFFIX}` : SYSTEM;

/** Why a line was rejected, in the words the model needs to avoid repeating it. */
const REJECTION_HINTS: Partial<Record<AnalystRejectionCode, string>> = {
  unknown_evidence_ref: 'ссылка на evidence, которой нет во входных данных',
  no_resolvable_evidence: 'у пункта не осталось ни одной существующей ссылки на evidence',
  invented_number: 'число, которого нет во входных данных',
  invented_url: 'URL, которого нет во входных данных',
  invented_count: 'количество, которого нет в facts',
  causal_claim_as_fact: 'причинная связь, поданная как измеренный факт',
  unsupported_causal_claim: 'причина, которую аудит не измерял',
  unsupported_cannibalization_claim: 'каннибализация, которую аудит не наблюдал',
  unsupported_ranking_claim: 'утверждение о позициях без проверенной выдачи',
  contradicts_ranking_evidence: 'противоречит проверенной выдаче',
  scope_overclaim: 'вывод о всём сайте по выборке страниц',
  recommendation_not_allowed: 'вывод, запрещённый recommendation_policy',
  unsupported_indexation_claim: 'статус индексации не наблюдаем',
  invalid_enum: 'значение вне списка схемы',
  empty_text: 'после проверки от текста ничего не осталось',
  internal_identifier: 'в тексте id, код или имя поля вместо слов',
  dangling_reference: 'фраза ссылается на отброшенное предложение',
};

export type AnalystSection = 'executive_assessment' | 'root_causes' | 'priorities';

const SECTION_ORDER: AnalystSection[] = ['executive_assessment', 'root_causes', 'priorities'];

const RESTORE_OF: Record<string, AnalystSection[]> = {
  'section_lost:executive_assessment': ['executive_assessment'],
  'section_missing:executive_assessment': ['executive_assessment'],
  'section_lost:root_causes': ['root_causes'],
  'section_missing:root_causes': ['root_causes'],
  'section_lost:priorities': ['priorities'],
  'section_missing:priorities': ['priorities'],
  priorities_below_minimum: ['priorities'],
  actionable_loss_share: ['root_causes', 'priorities'],
  invalid_answer: ['executive_assessment', 'root_causes', 'priorities'],
};

/** The sections a repair restores for these loss reasons, in answer order. */
export const repairSectionsOf = (reasons: string[]): AnalystSection[] => {
  const wanted = new Set(reasons.flatMap((reason) => RESTORE_OF[reason] ?? []));
  return SECTION_ORDER.filter((section) => wanted.has(section));
};

/**
 * The slices of the bundle a lost cause or priority can be rebuilt from: the ids it may point at
 * and the counts it may quote. The competitor page digests, checked SERP windows and content
 * benchmarks — most of the first request — are what the first answer was written from, not
 * what a missing item needs.
 */
const EVIDENCE_SLICES: Record<string, string[]> = {
  technical: ['health_score', 'findings_by_severity', 'findings', 'findings_omitted'],
  search: ['coverage_scope', 'summary', 'clusters', 'opportunities', 'overlap', 'intent'],
  competitors: ['available', 'denominators', 'gaps'],
  performance: ['available', 'lab_coverage', 'invalid_samples', 'measured', 'not_measured'],
};

const sliceOf = (block: unknown, keys: string[]): Record<string, unknown> | null => {
  if (typeof block !== 'object' || block === null) return null;
  const record = block as Record<string, unknown>;
  return Object.fromEntries(keys.filter((key) => key in record).map((key) => [key, record[key]]));
};

type AcceptedAnswer = {
  executive_assessment: unknown;
  root_causes: { id: string; title: string }[];
  priorities: { rank: number; title: string }[];
};

/**
 * The repair call's input, scoped to the lost sections (`analyst_repair@2`). A lost assessment
 * is rebuilt from the audit's counts and the titles of what was already accepted; a lost cause
 * or priority also gets the evidence ids it can point at. Accepted items travel as titles only —
 * the model is not asked to write them again, and the report does not wait for it to.
 */
export function analystRepairInput(input: {
  bundle: Record<string, unknown>;
  accepted: AcceptedAnswer | null;
  dropped: AnalystRejection[];
  sections: AnalystSection[];
}): string {
  const needsEvidence =
    input.accepted === null || input.sections.some((section) => section !== 'executive_assessment');
  const bundle = input.bundle;
  const restored = new Set<string>(input.sections);
  return JSON.stringify({
    restore: input.sections,
    audit: {
      facts: bundle['facts'],
      recommendation_policy: bundle['recommendation_policy'],
      site: bundle['site'],
      uncertainty: bundle['uncertainty'],
      ...(needsEvidence
        ? {
            evidence: Object.fromEntries(
              Object.entries(EVIDENCE_SLICES).map(([key, keys]) => [
                key,
                sliceOf(bundle[key], keys),
              ]),
            ),
          }
        : {}),
    },
    accepted:
      input.accepted === null
        ? null
        : {
            root_causes: input.accepted.root_causes.map((cause) => ({
              id: cause.id,
              title: cause.title,
            })),
            priorities: input.accepted.priorities.map((priority) => ({
              rank: priority.rank,
              title: priority.title,
            })),
          },
    rejected: input.dropped
      .filter((entry) => entry.code !== 'confidence_capped' && entry.code !== 'over_limit')
      .filter((entry) => restored.has(entry.path.split(/[.[]/)[0] ?? ''))
      .map((entry) => ({
        path: entry.path,
        reason: REJECTION_HINTS[entry.code] ?? entry.code,
      })),
  });
}

/** The response contract of a repair: only the restored sections, all of them required. */
export function analystRepairSchema(sections: AnalystSection[]): Record<string, unknown> {
  const properties = analystResponseSchema['properties'] as Record<string, unknown>;
  return {
    type: 'object',
    additionalProperties: false,
    required: sections,
    properties: Object.fromEntries(sections.map((section) => [section, properties[section]])),
  };
}

const enumOf = (values: readonly string[]): Record<string, unknown> => ({
  type: 'string',
  enum: [...values],
});

const evidenceRefs = {
  type: 'array',
  maxItems: analystOutputLimits.maxEvidenceRefsPerItem,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'ref'],
    properties: { kind: enumOf(EVIDENCE_REF_KINDS), ref: { type: 'string' } },
  },
};

/**
 * The response contract, sent as `response_format`. OpenRouter relays it but does not enforce it —
 * a live answer came back with free prose where an enum belongs — which is exactly why the
 * deterministic guard in `validate.ts`, not this schema, is what the audit relies on
 * (CP5 § 9). The vocabularies are therefore also stated in the prompt itself.
 */
export const analystResponseSchema: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['executive_assessment', 'root_causes', 'priorities'],
  properties: {
    executive_assessment: {
      type: 'object',
      additionalProperties: false,
      required: ['short_summary', 'readiness', 'main_constraint'],
      properties: {
        short_summary: { type: 'string', maxLength: analystOutputLimits.maxSummaryChars },
        readiness: enumOf(READINESS_LEVELS),
        main_constraint: { type: 'string', maxLength: analystOutputLimits.maxTitleChars },
      },
    },
    root_causes: {
      type: 'array',
      maxItems: analystOutputLimits.maxRootCauses,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'title', 'explanation', 'confidence', 'inference_type', 'evidence_refs'],
        properties: {
          id: { type: 'string' },
          title: { type: 'string', maxLength: analystOutputLimits.maxTitleChars },
          explanation: { type: 'string', maxLength: analystOutputLimits.maxTextChars },
          confidence: enumOf(ANALYST_CONFIDENCE),
          inference_type: enumOf(CLAIM_TYPES),
          evidence_refs: evidenceRefs,
          affected_areas: { type: 'array', items: enumOf(ANALYST_AREAS) },
        },
      },
    },
    priorities: {
      type: 'array',
      maxItems: analystOutputLimits.maxPriorities,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['rank', 'title', 'action', 'why_now', 'effort', 'confidence', 'evidence_refs'],
        properties: {
          rank: { type: 'integer', minimum: 1 },
          title: { type: 'string', maxLength: analystOutputLimits.maxTitleChars },
          action: { type: 'string', maxLength: analystOutputLimits.maxTextChars },
          why_now: { type: 'string', maxLength: analystOutputLimits.maxTextChars },
          expected_direction: enumOf(EXPECTED_DIRECTIONS),
          effort: enumOf(ANALYST_EFFORT),
          confidence: enumOf(ANALYST_CONFIDENCE),
          evidence_refs: evidenceRefs,
          dependencies: { type: 'array', items: { type: 'string' } },
          root_cause_ids: { type: 'array', items: { type: 'string' } },
          affected_urls: { type: 'array', items: { type: 'string' } },
          affected_clusters: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    secondary_observations: {
      type: 'array',
      maxItems: analystOutputLimits.maxSecondaryObservations,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'inference_type'],
        properties: {
          text: { type: 'string', maxLength: analystOutputLimits.maxTextChars },
          inference_type: enumOf(CLAIM_TYPES),
          evidence_refs: evidenceRefs,
        },
      },
    },
    uncertainties: {
      type: 'array',
      maxItems: analystOutputLimits.maxUncertainties,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text'],
        properties: {
          text: { type: 'string', maxLength: analystOutputLimits.maxTextChars },
          code: { type: 'string' },
        },
      },
    },
    do_not_conclude: {
      type: 'array',
      maxItems: analystOutputLimits.maxDoNotConclude,
      items: { type: 'string', maxLength: analystOutputLimits.maxTextChars },
    },
  },
};
