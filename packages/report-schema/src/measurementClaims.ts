import type { AuditResult } from './auditResult.js';
import { ownSiteStateOf } from './ownSiteState.js';

/**
 * What the model may say about things the audit measured.
 *
 * The analysis is prose, and prose is where a recommendation can quietly assert a cause the
 * audit never observed: «задайте изображениям фиксированные размеры» next to «Без width/height
 * — 0», «опубликуйте реквизиты» next to «Реквизиты — обнаружено», «подтверждённый разрыв с
 * конкурентами» next to `gaps_total: 0`. Each of those is one sentence claiming an absence the
 * measurements refute, and none of them is catchable by checking ids or numbers, which is what
 * the existing analyst guard does.
 *
 * So each claim here is a pair: a shape the sentence has to have, and a probe that asks the
 * stored audit whether the thing is actually there. A sentence whose claim the probe refutes
 * is removed — not softened, because a hedged sentence keeps the same instruction behind
 * gentler words. Where the audit confirms the *problem* but not the *cause* (a layout shift on
 * pages whose images are already sized), the item falls back to a diagnostic: measure first,
 * then fix what the measurement names.
 *
 * `unknown` admits the sentence. The guard refuses claims the audit contradicts; it does not
 * require the audit to have checked everything the analysis mentions — except for a `strict`
 * claim, an absence the site's own detectors exist to confirm. «Счётчиков нет» on an SPA whose
 * bundle was never read is not a reading the audit made, so it is withheld until it is one.
 */
export type ClaimMeasurementState = 'present' | 'absent' | 'unknown';

export type MeasurementClaim = {
  code: string;
  /**
   * `absence` — the sentence says the thing is missing, or tells somebody to add it. It is
   * refuted when the audit found the thing present.
   * `presence` — the sentence states the thing was measured. It is refuted when the audit
   * measured its absence.
   */
  kind: 'absence' | 'presence';
  /** The sentence shape. Matched on a case-folded, `ё`-normalized sentence. */
  pattern: RegExp;
  probe: (result: AuditResult) => ClaimMeasurementState;
  /** An `absence` claim withheld unless the probe confirms the absence, not only when refuted. */
  strict?: boolean;
  /**
   * i18n code for the diagnostic that replaces the item's action when the guard emptied it.
   * `null` where there is nothing useful to say in place of the removed sentence.
   */
  fallbackCode: string | null;
};

const fold = (value: string): string => value.toLowerCase().replace(/ё/g, 'е');

/** Verbs and shapes a Russian recommendation uses to ask for something that is not there. */
const ADD = String.raw`(?:добав|установ|задат|задай|простав|указат|укажит|пропиш|прописат|разместит|размест|опубликова|опублику|внедрит|внедри|настрои|настрой|поставит|постав|реализова|сдела|подключ|создат|создай|верн|восстанов)`;
const MISSING = String.raw`(?:отсутств|не\s+указан|не\s+задан|не\s+проставл|нет\s+|без\s+|не\s+хватает|не\s+найден|не\s+обнаружен|не\s+реализован|не\s+настроен|не\s+подключен)`;

/** `add X` or `X is missing`, in either order, inside one sentence. */
const claimPattern = (subject: string): RegExp =>
  new RegExp(
    `(?:${ADD}[\\p{L}]*[^.;]{0,80}?${subject})|(?:${subject}[^.;]{0,80}?(?:${ADD}|${MISSING})[\\p{L}]*)`,
    'iu',
  );

const countOf = (value: number | null | undefined): number | null =>
  typeof value === 'number' ? value : null;

/** `present` only when something was actually checked; nothing checked is `unknown`, not `absent`. */
const fromCounts = (checked: number | null, missing: number | null): ClaimMeasurementState => {
  if (checked === null || checked === 0 || missing === null) return 'unknown';
  return missing === 0 ? 'present' : 'absent';
};

const signalState = (state: string | undefined): ClaimMeasurementState =>
  state === undefined || state === 'not_checked'
    ? 'unknown'
    : state === 'detected'
      ? 'present'
      : 'absent';

/**
 * A strict claim also in its «нет X» shape: «Нет бесплатного пробного периода» names the absence
 * before the subject, which the shared shape only accepts after it.
 */
const strictClaimPattern = (subject: string, extra = ''): RegExp =>
  new RegExp(
    `${claimPattern(subject).source}|(?:^|[^\\p{L}])(?:нет|без|отсутству\\p{L}*|не\\s+(?:найден|обнаружен)\\p{L}*)\\s[^.;]{0,40}?${subject}${extra}`,
    'iu',
  );

const TRIAL_SUBJECT = String.raw`(?:бесплатн\p{L}*\s+(?:проб\p{L}*|период\p{L}*|доступ\p{L}*|тариф\p{L}*|верси\p{L}*|генераци\p{L}*|токен\p{L}*)|пробн\p{L}*\s+(?:период\p{L}*|доступ\p{L}*|верси\p{L}*)|демо-?\s?(?:доступ\p{L}*|верси\p{L}*|режим\p{L}*|период\p{L}*)|попробовать\s+(?:до\s+оплаты|бесплатно)|free\s+trial|\btrial\b)`;

/** «Дать возможность попробовать до оплаты» asks for a trial with a verb the shared list lacks. */
const trialClaimPattern = strictClaimPattern(
  TRIAL_SUBJECT,
  `|(?:дат|дайт|предостав|предлож|ввест|введит)\\p{L}*[^.;]{0,80}?${TRIAL_SUBJECT}`,
);

const PRICING_SUBJECT = String.raw`(?:(?:услови\p{L}*|способ\p{L}*)\s+оплат\p{L}*|цен(?:а|ы|у|ах)?(?![\p{L}])|стоимост\p{L}*|тариф\p{L}*)`;

/** «Не представлены условия оплаты» names the absence before the subject, in a passive the shared shape lacks. */
const pricingClaimPattern = new RegExp(
  `${claimPattern(PRICING_SUBJECT).source}|(?:не\\s+представлен|отсутству|нет\\s|без\\s|не\\s+указан|не\\s+найден|не\\s+обнаружен)\\p{L}*\\s[^.;]{0,40}?${PRICING_SUBJECT}`,
  'iu',
);

export const MEASUREMENT_CLAIMS: readonly MeasurementClaim[] = [
  {
    code: 'image_dimensions',
    kind: 'absence',
    pattern: claimPattern(
      String.raw`(?:(?:фиксированн\p{L}*\s+|явн\p{L}*\s+)?(?:размер\p{L}*|width|height|ширин\p{L}*|высот\p{L}*)[^.;]{0,40}?(?:изображени\p{L}*|картинк\p{L}*|медиа|img|фото)|(?:изображени\p{L}*|картинк\p{L}*|медиафайл\p{L}*|img)[^.;]{0,40}?(?:размер\p{L}*|width|height))`,
    ),
    probe: (result) => {
      const images = result.technical.data?.images ?? null;
      if (images === null) return 'unknown';
      return fromCounts(images.pages_checked, images.without_dimensions);
    },
    fallbackCode: 'analyst.fallback.layout_shift_profiling',
  },
  {
    code: 'image_alt',
    kind: 'absence',
    pattern: claimPattern(String.raw`(?:alt\b|альт\p{L}*\s+текст\p{L}*)`),
    probe: (result) => {
      const images = result.technical.data?.images ?? null;
      if (images === null) return 'unknown';
      return fromCounts(images.pages_checked, images.alt_missing);
    },
    fallbackCode: null,
  },
  {
    code: 'legal_requisites',
    kind: 'absence',
    pattern: claimPattern(
      String.raw`(?:реквизит\p{L}*|инн\b|огрн\p{L}*|юридическ\p{L}*\s+(?:данн\p{L}*|информаци\p{L}*|адрес\p{L}*)|сведени\p{L}*\s+о\s+компании)`,
    ),
    // «Реквизиты» is a registration number. A company form mentioned in a sentence is
    // `legal_details`, and is not what a recommendation to publish requisites is about.
    probe: (result) => ownSiteStateOf(result, 'requisites'),
    fallbackCode: null,
  },
  {
    code: 'contact_methods',
    kind: 'absence',
    pattern: strictClaimPattern(
      String.raw`(?:контакт\p{L}*|способ\p{L}*\s+связи|телефон\p{L}*|электронн\p{L}*\s+почт\p{L}*|e-?mail|мессенджер\p{L}*)`,
    ),
    probe: (result) => ownSiteStateOf(result, 'contacts'),
    strict: true,
    fallbackCode: null,
  },
  {
    /** «Не представлены условия оплаты» next to a price the audit read on the pricing pages. */
    code: 'pricing_terms',
    kind: 'absence',
    pattern: pricingClaimPattern,
    probe: (result) => signalState(result.commercial_factors.data?.commercial.price_state),
    fallbackCode: null,
  },
  {
    code: 'social_proof',
    kind: 'absence',
    pattern: claimPattern(
      String.raw`(?:отзыв\p{L}*|социальн\p{L}*\s+доказательств\p{L}*|кейс\p{L}*\s+клиент\p{L}*|рейтинг\p{L}*)`,
    ),
    probe: (result) => signalState(result.commercial_factors.data?.trust.social_proof.state),
    fallbackCode: null,
  },
  {
    code: 'analytics_tags',
    kind: 'absence',
    pattern: strictClaimPattern(
      String.raw`(?:счетчик\p{L}*|аналитик\p{L}*|метрик[аиу]\b|яндекс\.?\s?метрик\p{L}*|google\s+analytics|gtm\b|веб-?аналитик\p{L}*)`,
    ),
    probe: (result) => ownSiteStateOf(result, 'analytics'),
    strict: true,
    fallbackCode: null,
  },
  {
    /** «Нет бесплатной пробы» on a site that gives signup credits is the same false absence. */
    code: 'demo_or_trial',
    kind: 'absence',
    pattern: trialClaimPattern,
    probe: (result) => ownSiteStateOf(result, 'free_access'),
    strict: true,
    fallbackCode: null,
  },
  {
    code: 'page_title',
    kind: 'absence',
    pattern: claimPattern(String.raw`(?:title\b|тайтл\p{L}*|мета-?заголов\p{L}*)`),
    probe: (result) => {
      const onPage = result.technical.data?.on_page ?? null;
      if (onPage === null) return 'unknown';
      return fromCounts(result.crawl_summary.pages_fetched, onPage.titles_missing);
    },
    fallbackCode: null,
  },
  {
    code: 'page_h1',
    kind: 'absence',
    pattern: claimPattern(String.raw`h1\b`),
    probe: (result) => {
      const onPage = result.technical.data?.on_page ?? null;
      if (onPage === null) return 'unknown';
      return fromCounts(result.crawl_summary.pages_fetched, onPage.h1_missing);
    },
    fallbackCode: null,
  },
  {
    code: 'meta_description',
    kind: 'absence',
    pattern: claimPattern(String.raw`(?:description\b|мета-?описани\p{L}*|дескрипшн\p{L}*)`),
    probe: (result) => {
      const onPage = result.technical.data?.on_page ?? null;
      if (onPage === null) return 'unknown';
      return fromCounts(result.crawl_summary.pages_fetched, onPage.descriptions_missing);
    },
    fallbackCode: null,
  },
  {
    code: 'canonical',
    kind: 'absence',
    pattern: claimPattern(String.raw`canonical\b|канонич\p{L}*`),
    probe: (result) => {
      const canonical = result.technical.data?.canonical ?? null;
      if (canonical === null) return 'unknown';
      const checked = canonical.self + canonical.other + canonical.missing + canonical.invalid;
      return fromCounts(checked, canonical.missing);
    },
    fallbackCode: null,
  },
  {
    code: 'structured_data',
    kind: 'absence',
    pattern: claimPattern(
      String.raw`(?:микроразметк\p{L}*|структурированн\p{L}*\s+данн\p{L}*|schema\.org|json-?ld)`,
    ),
    probe: (result) => {
      const onPage = result.technical.data?.on_page ?? null;
      const fetched = countOf(result.crawl_summary.pages_fetched);
      if (onPage === null || fetched === null || fetched === 0) return 'unknown';
      // A claim that the site has no structured data at all; partial coverage stays admissible.
      return onPage.structured_data_pages >= fetched ? 'present' : 'unknown';
    },
    fallbackCode: null,
  },
  {
    code: 'sitemap',
    kind: 'absence',
    pattern: claimPattern(String.raw`(?:sitemap|карт[аыу]\s+сайта)`),
    probe: (result) => {
      const sitemaps = result.technical.data?.sitemaps ?? null;
      if (sitemaps === null) return 'unknown';
      return sitemaps.total_urls > 0 ? 'present' : 'unknown';
    },
    fallbackCode: null,
  },
  {
    code: 'robots_txt',
    kind: 'absence',
    pattern: claimPattern(String.raw`robots\.txt`),
    probe: (result) => {
      const robots = result.technical.data?.robots ?? null;
      if (robots === null) return 'unknown';
      return robots.available ? 'present' : 'absent';
    },
    fallbackCode: null,
  },
  {
    code: 'internal_links',
    kind: 'absence',
    pattern: claimPattern(String.raw`внутренн\p{L}*\s+(?:ссыл\p{L}*|перелинков\p{L}*)`),
    probe: (result) => {
      const graph = result.technical.data?.link_graph ?? null;
      if (graph === null) return 'unknown';
      return graph.internal_links_total > 0 ? 'present' : 'absent';
    },
    fallbackCode: null,
  },
  {
    /**
     * «Прямых ответов нет» on a site where two thirds of the questions are answered directly.
     * The finding counts pages holding at least one unanswered question; stated as an absolute
     * it becomes a different claim, and a false one (review § 5.3).
     */
    code: 'direct_answers',
    kind: 'absence',
    pattern:
      /(?:отсутств\p{L}*|\bнет\b|не\s+хватает|\bбез\b)[^.;]{0,50}?прям\p{L}*\s+ответ\p{L}*|прям\p{L}*\s+ответ\p{L}*[^.;]{0,50}?(?:отсутств\p{L}*|\bнет\b|не\s+дан\p{L}*)/iu,
    probe: (result) => {
      const geo = result.geo_aeo.data ?? null;
      if (geo === null || geo.summary.questions_total === 0) return 'unknown';
      return geo.summary.questions_direct > 0 ? 'present' : 'absent';
    },
    fallbackCode: null,
  },
  {
    /**
     * The other direction: a sentence that calls a difference from the Top *measured* when the
     * deterministic gap layer produced none. The observation may still be worth making — it is
     * the word «подтверждённый» that the audit cannot back (review § 4.4).
     */
    code: 'confirmed_competitor_gap',
    kind: 'presence',
    pattern:
      /(?:подтвержденн\p{L}*|доказанн\p{L}*|измеренн\p{L}*|зафиксированн\p{L}*)\s+(?:разрыв\p{L}*|отстава\p{L}*|отличи\p{L}*)|разрыв\p{L}*[^.;]{0,30}?(?:подтвержден|доказан|измерен)|доказанн\p{L}*\s+отстава\p{L}*/iu,
    probe: (result) => {
      const competitors = result.competitor_intelligence.data ?? null;
      if (competitors === null) return 'unknown';
      return competitors.gaps.length > 0 ? 'present' : 'absent';
    },
    fallbackCode: null,
  },
];

export type ClaimVerdict = {
  claim: MeasurementClaim;
  sentence: string;
  /** `refuted` — the audit measured the opposite; `unconfirmed` — a strict claim it could not back. */
  reason: 'refuted' | 'unconfirmed';
};

/** The code a withheld sentence is recorded under; an unconfirmed one names why separately. */
export const verdictCodeOf = (verdict: ClaimVerdict): string =>
  verdict.reason === 'unconfirmed' ? `${verdict.claim.code}_unconfirmed` : verdict.claim.code;

const SENTENCE_SPLIT = /(?<=[.!?])\s+/u;

/** Sentences of one piece of analyst prose whose claim the measurements refute. */
export function contradictedSentencesOf(text: string, result: AuditResult): ClaimVerdict[] {
  const out: ClaimVerdict[] = [];
  for (const sentence of text.split(SENTENCE_SPLIT)) {
    const folded = fold(sentence);
    for (const claim of MEASUREMENT_CLAIMS) {
      if (!claim.pattern.test(folded)) continue;
      const state = claim.probe(result);
      const refuted = claim.kind === 'absence' ? state === 'present' : state === 'absent';
      if (refuted) out.push({ claim, sentence, reason: 'refuted' });
      else if (claim.kind === 'absence' && claim.strict === true && state === 'unknown') {
        out.push({ claim, sentence, reason: 'unconfirmed' });
      }
    }
  }
  return out;
}

export type RedactedText = {
  text: string;
  removed: string[];
  fallbackCode: string | null;
};

/**
 * The prose with every refuted sentence taken out. When nothing survives, the caller is handed
 * the diagnostic code of the first claim that had one, so the item can still say what to do —
 * measure the thing — instead of going blank.
 */
export function redactContradictedClaims(text: string, result: AuditResult): RedactedText {
  const verdicts = contradictedSentencesOf(text, result);
  if (verdicts.length === 0) return { text, removed: [], fallbackCode: null };
  const refuted = new Set(verdicts.map((entry) => entry.sentence));
  const kept = text
    .split(SENTENCE_SPLIT)
    .filter((sentence) => !refuted.has(sentence))
    .join(' ')
    .trim();
  const removed = [...new Set(verdicts.map(verdictCodeOf))].sort();
  return {
    text: kept,
    removed,
    fallbackCode:
      kept === ''
        ? (verdicts.find((entry) => entry.claim.fallbackCode !== null)?.claim.fallbackCode ?? null)
        : null,
  };
}

/**
 * `llm_text_matches_measurements`. The gate over what survived: after the guard has run, no
 * client-facing sentence of the analysis may still assert something the audit measured
 * otherwise.
 */
export function measurementContradictionsOf(result: AuditResult): string[] {
  const analysis = result.strategic_analysis.data;
  if (analysis === null || analysis === undefined) return [];
  const check = (path: string, text: string | null | undefined): string[] =>
    typeof text !== 'string'
      ? []
      : contradictedSentencesOf(text, result).map((entry) => `${path}:${verdictCodeOf(entry)}`);
  return [
    ...(analysis.executive_assessment === null || analysis.executive_assessment === undefined
      ? []
      : [
          ...check('assessment.summary', analysis.executive_assessment.short_summary),
          ...check('assessment.constraint', analysis.executive_assessment.main_constraint),
        ]),
    ...(analysis.root_causes ?? []).flatMap((cause, index) => [
      ...check(`root_causes[${index}].title`, cause.title),
      ...check(`root_causes[${index}].explanation`, cause.explanation),
    ]),
    ...(analysis.priorities ?? []).flatMap((priority) => [
      ...check(`priorities[${priority.rank}].title`, priority.title),
      ...check(`priorities[${priority.rank}].action`, priority.action),
      ...check(`priorities[${priority.rank}].why_now`, priority.why_now),
    ]),
    ...(analysis.secondary_observations ?? []).flatMap((observation, index) =>
      check(`observations[${index}]`, observation.text),
    ),
  ];
}

/**
 * The guard as the report applies it: every piece of analyst prose a client section prints,
 * with its refuted sentences removed and what was removed written down.
 */
const firstSentenceOf = (text: string): string => {
  const sentence = (text.split(/(?<=[.!?])\s+/)[0] ?? text).trim();
  return sentence.replace(/[.!?]+$/, '');
};

export function withholdContradictedClaims(result: AuditResult): AuditResult {
  const analysis = result.strategic_analysis.data;
  // Hand-built results in tests carry only the fields a check needs.
  if (analysis === null || analysis === undefined) return result;
  if (!Array.isArray(analysis.priorities)) return result;

  const redact = (text: string): RedactedText => redactContradictedClaims(text, result);

  const priorities = analysis.priorities.map((priority) => {
    const action = redact(priority.action);
    const why = redact(priority.why_now);
    const title = redact(priority.title);
    const removed = [...new Set([...action.removed, ...why.removed, ...title.removed])].sort();
    if (removed.length === 0) return priority;
    return {
      ...priority,
      // A title the guard emptied is named after what is left of the action; only when nothing is
      // left does it keep its own words, with the removed claim stated next to it.
      title:
        title.text !== ''
          ? title.text
          : action.text !== ''
            ? firstSentenceOf(action.text)
            : priority.title,
      action: action.text,
      why_now: why.text,
      contradicted_claim_codes: removed,
      action_fallback_code: action.fallbackCode,
    };
  });

  const rootCauses = (analysis.root_causes ?? []).map((cause) => {
    const explanation = redact(cause.explanation);
    if (explanation.removed.length === 0) return cause;
    return {
      ...cause,
      explanation: explanation.text === '' ? cause.title : explanation.text,
    };
  });

  const observations = (analysis.secondary_observations ?? [])
    .map((observation) => {
      const text = redact(observation.text);
      return text.removed.length === 0 ? observation : { ...observation, text: text.text };
    })
    .filter((observation) => observation.text.trim() !== '');

  const assessment =
    analysis.executive_assessment === null || analysis.executive_assessment === undefined
      ? null
      : (() => {
          const summary = redact(analysis.executive_assessment.short_summary);
          const constraint = redact(analysis.executive_assessment.main_constraint);
          if (summary.removed.length === 0 && constraint.removed.length === 0) {
            return analysis.executive_assessment;
          }
          // A section the guard emptied is reported as not formed, which the analyst view
          // already knows how to print; a half-emptied one keeps what survived.
          if (summary.text.trim() === '' || constraint.text.trim() === '') return null;
          return {
            ...analysis.executive_assessment,
            short_summary: summary.text,
            main_constraint: constraint.text,
          };
        })();

  /**
   * «Сравнение с конкурентами» is a measurement label, and the measurement behind it is the
   * deterministic gap layer. With no gap measured, an item wearing that label is the model's
   * reading of competitor profiles — worth printing, and an interpretation. A competitor crawl
   * that did not finish lowers what any such reading may claim, whichever label it carries
   * (review § 4.4, § 1.1).
   */
  const gapsMeasured = (result.competitor_intelligence.data?.gaps ?? []).length > 0;
  const competitorCoveragePartial = result.competitor_intelligence.status === 'partial';
  const aboutCompetitors = (refs: readonly { kind: string }[]): boolean =>
    refs.some((ref) => ref.kind === 'gap' || ref.kind === 'competitor');
  const recast = <
    T extends {
      inference_type: string;
      confidence?: string;
      evidence_refs: readonly { kind: string }[];
    },
  >(
    item: T,
  ): T => {
    const comparative = item.inference_type === 'comparative_observation';
    const inference_type = comparative && !gapsMeasured ? 'seo_inference' : item.inference_type;
    const capped =
      competitorCoveragePartial &&
      aboutCompetitors(item.evidence_refs) &&
      item.confidence === 'high'
        ? 'medium'
        : item.confidence;
    if (inference_type === item.inference_type && capped === item.confidence) return item;
    return { ...item, inference_type, ...(capped === undefined ? {} : { confidence: capped }) };
  };

  return {
    ...result,
    strategic_analysis: {
      ...result.strategic_analysis,
      data: {
        ...analysis,
        executive_assessment: assessment,
        root_causes: rootCauses.map(recast),
        priorities: priorities.map((priority) =>
          competitorCoveragePartial &&
          aboutCompetitors(priority.evidence_refs) &&
          priority.confidence === 'high'
            ? { ...priority, confidence: 'medium' as const }
            : priority,
        ),
        secondary_observations: observations.map(recast),
      },
    },
  };
}
