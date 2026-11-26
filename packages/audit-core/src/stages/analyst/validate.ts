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
import {
  internalIdentifiersIn,
  proposesSplit,
  stripInternalReferences,
  type AnalystEvidenceRef,
  type AnalystObservation,
  type AnalystPriority,
  type AnalystRejection,
  type AnalystRootCause,
  type AnalystValidationLoss,
  type StrategicAnalysisData,
} from '@scanner/report-schema';
import type { AnalystClaimContext, AnalystRefIndex } from './input.js';

const O = analystOutputLimits;

export type AnalystAnswer = {
  executive_assessment: StrategicAnalysisData['executive_assessment'];
  root_causes: AnalystRootCause[];
  priorities: AnalystPriority[];
  secondary_observations: AnalystObservation[];
  uncertainties: StrategicAnalysisData['uncertainties'];
  do_not_conclude: string[];
};

export type ValidationResult =
  | { ok: true; answer: AnalystAnswer; dropped: AnalystRejection[]; loss: AnalystValidationLoss }
  | { ok: false; reason: string; dropped: AnalystRejection[]; loss: AnalystValidationLoss };

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * A hard character cut lands mid-word and reads in the report as though the sentence were
 * lost rather than shortened, so the limit is applied at the last word that fits.
 */
const clipToWord = (value: string, limit: number): string => {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

const text = (value: unknown, limit: number): string =>
  typeof value === 'string' ? clipToWord(value.trim(), limit) : '';

/** Ids and codes are matched, not read: an ellipsis in one would be a different id. */
const token = (value: unknown, limit: number): string =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

const oneOf = <T extends string>(value: unknown, values: readonly T[], fallback: T): T =>
  typeof value === 'string' && (values as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

/**
 * The same choice, but written down when the model answered outside the vocabulary. OpenRouter's
 * endpoint does not enforce the response schema, so an enum arrives as free prose often
 * enough that coercing it silently would hide how much of the answer was actually usable.
 */
const enumField = <T extends string>(
  value: unknown,
  values: readonly T[],
  fallback: T,
  path: string,
  dropped: AnalystRejection[],
): T => {
  if (typeof value === 'string' && (values as readonly string[]).includes(value)) return value as T;
  if (typeof value === 'string' && value.trim() !== '') {
    dropped.push({ code: 'invalid_enum', path, detail: value.trim().slice(0, 80) });
  }
  return fallback;
};

/**
 * Models wrap JSON in a fence even when told not to, and some add a sentence before it. The
 * payload is what counts, so the outermost object is extracted rather than the whole reply
 * being rejected over its packaging.
 */
export function parseAnalystJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^\s*```(?:json)?/m, '')
    .replace(/```\s*$/m, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const NUMBER_PATTERN = /-?\d+(?:[.,]\d+)?/g;
const URL_PATTERN = /https?:\/\/[^\s"'<>()\][,;]+/g;

/**
 * Causal connectives. A line that says one thing happened *because of* another is an
 * interpretation, whatever the model labelled it — competitor prevalence is not a proven
 * ranking factor, and a measured fact never contains a "because" the audit did not measure
 * (CP5 § 3, § 10).
 */
const CAUSAL_MARKERS = [
  'из-за',
  'изза',
  'потому что',
  'поэтому',
  'вследствие',
  'в результате',
  'благодаря',
  'обусловлен',
  'вызвано',
  'вызывает',
  'причина',
  'причиной',
  'приводит к',
  'приводят к',
  'привело к',
  'привели к',
  'ведёт к',
  'ведет к',
  'ведут к',
  '因为',
  'because',
  'caused by',
  'causes',
  'leads to',
  'led to',
  'results in',
  'due to',
];

const causalMarkerIn = (value: string): string | null => {
  const lowered = value.toLowerCase();
  return CAUSAL_MARKERS.find((marker) => lowered.includes(marker)) ?? null;
};

/**
 * Sentence boundaries, not clause boundaries: a comma can join a cause to a fact, and cutting
 * there would leave a fragment that reads as though the report lost a word.
 */
const SENTENCE_BOUNDARY = /(?<=[.!?…])\s+/;

const sentencesOf = (value: string): string[] =>
  value
    .split(/\r?\n+/)
    .flatMap((line) => line.split(SENTENCE_BOUNDARY))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '');

/**
 * Sentence-level filtering. A line that overstates what the audit saw is removed and the
 * surrounding descriptive text is kept; it is deliberately never rewritten, because turning
 * "из-за X" into "может быть связано с X", or "каннибализация" into "риск каннибализации",
 * keeps the same unproven attribution behind softer words (CP5 § 3, § 10; polish § 9).
 */
const filterSentences = (
  value: string,
  limit: number,
  path: string,
  dropped: AnalystRejection[],
  verdict: (sentence: string) => ClaimVerdict,
): string => {
  if (value === '') return '';

  const kept: string[] = [];
  let previousDropped = false;
  for (const raw of sentencesOf(value)) {
    // An identifier in parentheses repeats in code what the sentence already says in words, so
    // only the parenthetical goes; one the sentence cannot lose takes the sentence with it.
    const { text: sentence, removed } = stripInternalReferences(raw);
    if (removed.length > 0) {
      dropped.push({
        code: 'internal_identifier',
        path,
        detail: `parenthetical:${removed.length}`,
      });
    }
    // The marker, never the sentence: the rejection is stored and shipped with the audit, and
    // repeating the claim there would put it back into the file it was removed from.
    const rejection: ClaimVerdict =
      internalIdentifiersIn(sentence).length > 0
        ? { code: 'internal_identifier', detail: 'in_sentence' }
        : // Only when nothing before it survived: after a kept sentence, «Это…» still has one.
          previousDropped && kept.length === 0 && DANGLING_OPENING.test(sentence)
          ? { code: 'dangling_reference', detail: '' }
          : verdict(sentence);
    if (rejection === null) {
      kept.push(sentence.trim());
      previousDropped = false;
      continue;
    }
    dropped.push({ code: rejection.code, path, detail: rejection.detail });
    previousDropped = true;
  }

  return kept.length === 0 ? '' : clipToWord(kept.join(' '), limit);
};

/** A sentence that only means something next to the one before it. */
const DANGLING_OPENING = /^(это|эта|этот|эти|такое|такая|такой|такие|поэтому)(?![\p{L}])/iu;

/**
 * The executive copy is the only free prose in the answer with no `evidence_refs` behind it,
 * and an AuditResult measures state, never mechanism — it can show that landing pages are
 * missing and that visibility is low, and nothing in it establishes that the first caused the
 * second. So it carries the causal check on top of the factual one.
 */
const sanitizeExecutiveText = (
  raw: unknown,
  limit: number,
  path: string,
  dropped: AnalystRejection[],
  claims: AnalystClaimContext,
): string =>
  filterSentences(typeof raw === 'string' ? raw.trim() : '', limit, path, dropped, (sentence) => {
    const marker = causalMarkerIn(sentence);
    if (marker !== null) return { code: 'unsupported_causal_claim', detail: marker };
    return claimViolation(sentence, claims, []);
  });

/** Everything else the model writes, checked against the same observations. */
const sanitizeClaimText = (
  value: string,
  limit: number,
  path: string,
  dropped: AnalystRejection[],
  claims: AnalystClaimContext,
  scopeUrls: string[] = [],
): string =>
  filterSentences(value, limit, path, dropped, (sentence) =>
    claimViolation(sentence, claims, [...scopeUrls, ...(sentence.match(URL_PATTERN) ?? [])]),
  );

/**
 * Hedges. "Риск каннибализации" describes a possibility the audit did measure — several of
 * the site's own pages answering one cluster — while "каннибализация" flat states a
 * phenomenon that needs two of those pages seen ranking together. The word is not banned,
 * the assertion is (polish § 1).
 */
const HEDGE_MARKERS = [
  'риск',
  'угроз',
  'потенциальн',
  'возможн',
  'может',
  'могут',
  'вероятн',
  'предположительно',
];

/** An explicit denial. The sentence says the thing is *not* established, which is the truth. */
const DENIAL_MARKERS = [
  'нельзя утверждать',
  'нельзя делать вывод',
  'не подтвержд',
  'не доказан',
  'не зафиксирован',
  'не наблюдает',
  'не установлен',
  'не найден',
  'не обнаружен',
  'не входит',
  'не входят',
  'не ранжируется',
  'не ранжируются',
  'а не фактическ',
  'только риск',
  'cannot claim',
  'not found',
  'does not rank',
  'do not rank',
];

const hasMarker = (lowered: string, markers: string[]): boolean =>
  markers.some((marker) => lowered.includes(marker));

/**
 * `\w` is ASCII-only in JavaScript and every pattern below is Russian, so the classes are
 * spelled out with Unicode properties and the `u` flag rather than left silently non-matching.
 */
const W = String.raw`[\p{L}\p{N}_]`;
const re = (source: string): RegExp => new RegExp(source, 'iu');

/**
 * "Каннибализация трафика" is not a hedged reading of an overlap under any wording: traffic
 * moving between the site's own pages is a ranking observation, and the audit either saw
 * both pages in one result window or it did not (polish § 1).
 */
const TRAFFIC_CANNIBALIZATION = [
  re(`каннибализ${W}*\\s+трафик${W}*`),
  re(`трафик${W}*[^.!?]{0,20}каннибализ${W}*`),
  re(`трафик${W}*\\s+между[^.!?]{0,40}страниц${W}*`),
  re(`(traffic\\s+cannibaliz|cannibaliz${W}*\\s+(of\\s+)?traffic)`),
];

const CANNIBALIZATION_WORD = re(`каннибализ${W}*|cannibaliz${W}*`);

/** The sentence is talking about the site's own pages answering the same demand. */
const OVERLAP_CONTEXT = re(
  `каннибализ|cannibaliz|конкурир|конкуренци|пересека|пересечен|наложени|одни и те же|один и тот же кластер|дублиру|нескольк${W}+ страниц|похож${W}+ посадочн`,
);

/**
 * Effects that only a ranking observation could establish. They stay forbidden even when
 * hedged: "может мешать ранжированию" still attributes a ranking outcome to an overlap the
 * audit never saw compete (polish § 1).
 */
const OVERLAP_EFFECT = [
  re(`страниц${W}*[^.!?]{0,40}конкурир${W}+`),
  re(`конкурир${W}+[^.!?]{0,20}(за|друг с другом)`),
  re(`конкурирующ${W}+\\s+страниц${W}*`),
  re(`размыва${W}+[^.!?]{0,30}релевантност${W}*`),
  re(`релевантност${W}*[^.!?]{0,30}размыва${W}+`),
  re(`меша${W}+[^.!?]{0,30}ранжировани${W}*`),
  re(`ранжировани${W}*[^.!?]{0,30}меша${W}+`),
  re(`вреди${W}+[^.!?]{0,30}ранжировани${W}*`),
  re(`внутренн${W}+\\s+конкуренци${W}*`),
  re(`взаимн${W}+\\s+конкуренци${W}*`),
  re(`конкуренци${W}*[^.!?]{0,40}страниц${W}*`),
  re(`размыти${W}*[^.!?]{0,30}(интент${W}*|релевантност${W}*)`),
  re(`конкуренци${W}*[^.!?]{0,30}(собственн${W}+|своих)\\s+страниц${W}*`),
  re(`распредел${W}+[^.!?]{0,40}между\\s+(ними|страниц${W}*|несколькими)`),
  re(`dilut${W}*[^.!?]{0,30}relevance`),
  re(`(hurt|harm)${W}*[^.!?]{0,30}rank`),
];

/** A statement that something currently holds a position in the results. */
const RANKING_ASSERTION = [
  re(`ранжиру${W}+`),
  re(`занима${W}+[^.!?]{0,20}(позици${W}+|мест${W}+)`),
  re(`(находит${W}*|находят${W}*|вход${W}+)[^.!?]{0,15}в\\s+топ`),
  re(`(присутству${W}+|видн${W}+|виден)[^.!?]{0,20}в\\s+выдаче`),
  re(`(имеет|есть)\\s+позици${W}+`),
  re(`(is|are)\\s+ranking`),
  re(`already\\s+ranks?`),
  re(`ranks?\\s+for`),
];

/**
 * The opposite overstatement: declaring the audit blind to positions when part of the demand
 * was in fact checked. A partial window is a partial answer, not an absent one (polish § 3).
 */
const RANKING_ABSENT = [
  re(
    `данн${W}*\\s+о\\s+(ранжировани${W}*|позици${W}*|видимост${W}*)[^.!?]{0,40}(отсутству${W}+|нет\\b|не\\s+собра${W}+)`,
  ),
  re(`(отсутству${W}+|нет)\\s+данн${W}*\\s+о\\s+(ранжировани${W}*|позици${W}*|видимост${W}*)`),
  re(
    `(позици${W}*|ранжировани${W}*|выдач${W}*)[^.!?]{0,30}не\\s+(проверял${W}*|измерял${W}*|собирал${W}*)`,
  ),
  re(`no\\s+ranking\\s+data`),
  re(`ranking\\s+data\\s+(is\\s+)?(absent|missing|unavailable)`),
];

/**
 * A sentence that turns a coverage figure into a statement about the site as a whole. It is
 * two conditions, not a keyword list: the sentence has to be *about* coverage and it has to
 * quantify the *site*. "Сайт покрывает только 7 % спроса" is the claim; "в исследованной
 * выборке покрытие подтверждённых кластеров низкое" is the same evidence stated honestly,
 * and passes.
 */
const COVERAGE_SUBJECT = re(`покрыт${W}*|coverage|покрыва${W}+|covers?\\b`);

const WHOLE_SITE_SUBJECT = [
  re(`(весь|всего|всём|всем)\\s+сайт${W}*`),
  re(`сайт\\s+(в\\s+целом|полностью|целиком)`),
  re(`(^|[^\\p{L}])сайт${W}*\\s+(покрыва${W}+|охватыва${W}+)`),
  re(`(whole|entire)\\s+site`),
  re(`the\\s+site\\s+(covers?|only\\s+covers?)`),
];

/** Wording that already limits the claim to what was actually opened. */
const SAMPLE_SCOPE_MARKERS = [
  'выборк',
  'исследованн',
  'проверенн',
  'среди проверенных',
  'из проверенных',
  'на изученных',
  'sample',
  'sampled',
];

const matches = (patterns: RegExp[], value: string): boolean =>
  patterns.some((pattern) => pattern.test(value));

type ClaimVerdict = { code: AnalystRejectionCode; detail: string } | null;

/**
 * A count stated about one of the nouns the audit counts. The number has to be one of the
 * facts for that noun; "55 подтверждённых кластеров" survived the older guard because 55
 * appeared somewhere in the bundle as a frequency.
 */
const COUNT_CLAIMS: { noun: keyof AnalystClaimContext['counts']; pattern: RegExp }[] = [
  {
    noun: 'clusters',
    pattern: re(`(\\d[\\d\\s\\u00a0]*)\\s+(?:${W}+\\s+){0,2}(?:кластер${W}*|clusters?)`),
  },
  {
    noun: 'pages',
    pattern: re(
      `(\\d[\\d\\s\\u00a0]*)\\s+(?:${W}+\\s+){0,2}(?:страниц${W}*|посадочн${W}*|url|pages?)`,
    ),
  },
  // «26 рисков наложения посадочных» is a count of overlapping clusters whatever noun the model
  // chose for it, and it is checked against the same facts.
  {
    noun: 'clusters',
    pattern: re(
      `(\\d[\\d\\s\\u00a0]*)\\s+(?:${W}+\\s+){0,2}(?:риск${W}*\\s+(?:наложени|пересечени|каннибализ)${W}*|пересечени${W}*\\s+посадочн${W}*)`,
    ),
  },
  {
    noun: 'queries',
    pattern: re(`(\\d[\\d\\s\\u00a0]*)\\s+(?:${W}+\\s+){0,2}(?:запрос${W}*|queries|query)`),
  },
  {
    noun: 'findings',
    pattern: re(`(\\d[\\d\\s\\u00a0]*)\\s+(?:${W}+\\s+){0,2}(?:находк${W}*|findings?)`),
  },
];

const NEW_PAGE_PROPOSAL = [
  re(
    `(созда${W}*|сдела${W}*|завест${W}*|запусти${W}*|добав${W}*)\\s+(?:${W}+\\s+){0,2}(посадочн${W}*|лендинг${W}*|страниц${W}*)`,
  ),
  re(`нов${W}+\\s+(посадочн${W}*|лендинг${W}*|страниц${W}*)`),
  re(`(create|build|launch)\\s+(a\\s+)?(new\\s+)?(landing|page)`),
];

/**
 * A layout shift or a late paint named together with what supposedly causes it. The lab
 * measures the metric, the pages it was poor on and the files that blocked rendering; it never
 * measures that fonts, banners or inserted blocks moved the layout, so naming one as the fix
 * states a cause nobody observed. Missing image dimensions are the one cause the crawl counts.
 */
const PERFORMANCE_SUBJECT = re(
  `(^|[^\\p{L}])(cls|lcp)([^\\p{L}]|$)|сдвиг${W}*|скачк${W}*|layout|вёрстк${W}*|верстк${W}*|макет${W}*|отрисовк${W}*|первого\\s+экрана`,
);

const PERFORMANCE_CAUSES: {
  detail: string;
  pattern: RegExp;
  measured?: (claims: AnalystClaimContext) => boolean;
}[] = [
  { detail: 'fonts', pattern: re(`шрифт${W}*|(^|[^\\p{L}])fonts?([^\\p{L}]|$)`) },
  {
    detail: 'banners_ads',
    pattern: re(`баннер${W}*|реклам${W}*|(^|[^\\p{L}])(banners?|ads)([^\\p{L}]|$)`),
  },
  {
    detail: 'image_dimensions',
    pattern: re(
      `размер${W}*\\s+(у\\s+)?(изображени|картин|фото|медиа)${W}*|(^|[^\\p{L}])(width|height)([^\\p{L}]|$)|без\\s+размер${W}*`,
    ),
    measured: (claims) => (claims.imagesWithoutDimensions ?? 0) > 0,
  },
  {
    detail: 'dynamic_inserts',
    pattern: re(`динамическ${W}*\\s+(вставк|блок|контент|элемент)${W}*|iframe`),
  },
];

function performanceCauseViolation(sentence: string, claims: AnalystClaimContext): ClaimVerdict {
  if (!PERFORMANCE_SUBJECT.test(sentence)) return null;
  const cause = PERFORMANCE_CAUSES.find(
    (entry) => entry.pattern.test(sentence) && !(entry.measured?.(claims) ?? false),
  );
  return cause === undefined
    ? null
    : {
        code: 'unsupported_causal_claim',
        detail: `performance_cause_not_measured:${cause.detail}`,
      };
}

const INDEXATION_CLAIM = [
  re(`не\\s+проиндексир${W}*`),
  re(`(нет|отсутству${W}*)\\s+в\\s+индекс${W}*`),
  re(`не\\s+(находит${W}*\\s+)?в\\s+индекс${W}*`),
  re(`выпал${W}*\\s+из\\s+индекс${W}*`),
  re(`not\\s+indexed`),
];

// Competitor page counts are not site facts; the bundle-wide number guard still covers them.
const COMPETITOR_SUBJECT = re(`конкурент${W}*|competitors?`);

function countViolation(sentence: string, claims: AnalystClaimContext): ClaimVerdict {
  const aboutCompetitors = COMPETITOR_SUBJECT.test(sentence);
  for (const claim of COUNT_CLAIMS) {
    if (aboutCompetitors && claim.noun === 'pages') continue;
    const match = claim.pattern.exec(sentence);
    if (match === null) continue;
    const value = (match[1] ?? '').replace(/[\s\u00a0]/g, '');
    if (value !== '' && !claims.counts[claim.noun].has(value)) {
      return { code: 'invented_count', detail: `${claim.noun}:${value}` };
    }
  }
  return null;
}

/**
 * One sentence against what the audit actually observed. It answers a single question —
 * would this line still be true if the reader opened the stored SERP windows — and never
 * edits the sentence: a claim rewritten into a hedge keeps the same unproven attribution
 * behind softer words, so the sentence is dropped instead (polish § 9).
 */
function claimViolation(
  sentence: string,
  claims: AnalystClaimContext,
  scopeUrls: string[],
): ClaimVerdict {
  const lowered = sentence.toLowerCase();

  const count = countViolation(sentence, claims);
  if (count !== null) return count;

  if (matches(INDEXATION_CLAIM, sentence)) {
    return { code: 'unsupported_indexation_claim', detail: 'index_status_not_observable' };
  }

  if (
    !claims.policy.allow_coverage_number &&
    COVERAGE_SUBJECT.test(sentence) &&
    /\d/.test(sentence)
  ) {
    return { code: 'recommendation_not_allowed', detail: 'search_coverage_number' };
  }

  if (matches(NEW_PAGE_PROPOSAL, sentence)) {
    if (!claims.policy.allow_create_landing) {
      return { code: 'recommendation_not_allowed', detail: 'create_new_landing' };
    }
    // Allowed for the audit is not allowed for this demand: the site may already hold its page.
    const folded = lowered.replace(/ё/g, 'е');
    if ((claims.newLandingBlocked?.phrases ?? []).some((phrase) => folded.includes(phrase))) {
      return { code: 'recommendation_not_allowed', detail: 'create_new_landing_contradicts_audit' };
    }
  }

  // The SERP answers this demand as one intent; "split it across pages" contradicts the audit.
  if (proposesSplit(sentence)) {
    const folded = lowered.replace(/ё/g, 'е');
    if ((claims.sharedIntent?.phrases ?? []).some((phrase) => folded.includes(phrase))) {
      return { code: 'recommendation_not_allowed', detail: 'split_contradicts_shared_intent' };
    }
  }

  const cause = performanceCauseViolation(sentence, claims);
  if (cause !== null) return cause;

  if (claims.serpQueriesChecked > 0 && matches(RANKING_ABSENT, sentence)) {
    return { code: 'contradicts_ranking_evidence', detail: 'serp_windows_checked' };
  }

  if (claims.observedCannibalization === 0) {
    const denied = hasMarker(lowered, DENIAL_MARKERS);
    if (!denied) {
      if (matches(TRAFFIC_CANNIBALIZATION, sentence)) {
        return { code: 'unsupported_cannibalization_claim', detail: 'traffic_cannibalization' };
      }
      if (OVERLAP_CONTEXT.test(sentence) && matches(OVERLAP_EFFECT, sentence)) {
        return { code: 'unsupported_cannibalization_claim', detail: 'ranking_effect_of_overlap' };
      }
      if (CANNIBALIZATION_WORD.test(sentence) && !hasMarker(lowered, HEDGE_MARKERS)) {
        return { code: 'unsupported_cannibalization_claim', detail: 'stated_as_observed' };
      }
    }
  }

  if (
    claims.coverageSampled &&
    COVERAGE_SUBJECT.test(sentence) &&
    matches(WHOLE_SITE_SUBJECT, sentence) &&
    !hasMarker(lowered, SAMPLE_SCOPE_MARKERS)
  ) {
    return { code: 'scope_overclaim', detail: 'coverage_measured_on_sample' };
  }

  if (matches(RANKING_ASSERTION, sentence) && !hasMarker(lowered, DENIAL_MARKERS)) {
    if (!claims.rankingObserved) {
      return { code: 'unsupported_ranking_claim', detail: 'no_position_observed' };
    }
    const named = scopeUrls.filter((url) => claims.notFoundUrls.has(url));
    const ranked = scopeUrls.some((url) => claims.rankingUrls.has(url));
    if (named.length > 0 && !ranked) {
      return { code: 'unsupported_ranking_claim', detail: 'url_not_found_in_checked_top' };
    }
  }

  return null;
}

/**
 * The numeric guard. Every number a model writes has to be one the bundle already stated —
 * anything else is a measurement it produced itself, which is precisely what CP5 forbids.
 * Ranks and small ordinals the answer legitimately generates (the position of the item in
 * its own list) are allowed explicitly rather than by loosening the rule (CP5 § 10).
 */
const inventedNumbers = (value: string, allowed: Set<string>, extra: string[]): string[] => {
  const found = value.match(NUMBER_PATTERN) ?? [];
  return found
    .map((token) => token.replace(',', '.'))
    .filter((token) => !allowed.has(token) && !extra.includes(token))
    .filter((token) => {
      // "1." and "2." as list numbering are formatting, not claims.
      const numeric = Number(token);
      return !(Number.isInteger(numeric) && numeric >= 1 && numeric <= O.maxPriorities);
    });
};

const inventedUrls = (value: string, allowed: Set<string>): string[] =>
  (value.match(URL_PATTERN) ?? [])
    .map((url) => url.replace(/[.,)]+$/, ''))
    .filter((url) => !allowed.has(url));

type ItemGuard = {
  path: string;
  texts: string[];
  refs: unknown;
  claim?: string;
  extraNumbers?: string[];
};

type GuardOutcome = { ok: true; refs: AnalystEvidenceRef[]; claim: string | null } | { ok: false };

/**
 * One item, checked against everything the audit actually holds. An item survives only if it
 * points at real evidence and states no number, URL or cause of its own; otherwise it is
 * dropped and the reason is written down, because silently keeping half of an invented claim
 * is worse than losing the whole line (CP5 § 10).
 */
function guardItem(
  item: ItemGuard,
  index: AnalystRefIndex,
  dropped: AnalystRejection[],
  requireRefs: boolean,
): GuardOutcome {
  const joined = item.texts.join(' ');

  const numbers = inventedNumbers(joined, index.numbers, item.extraNumbers ?? []);
  if (numbers.length > 0) {
    dropped.push({
      code: 'invented_number',
      path: item.path,
      detail: numbers.slice(0, 5).join(', '),
    });
    return { ok: false };
  }

  const urls = inventedUrls(joined, index.urls);
  if (urls.length > 0) {
    dropped.push({ code: 'invented_url', path: item.path, detail: urls.slice(0, 3).join(', ') });
    return { ok: false };
  }

  let claim = item.claim ?? null;
  if (claim === 'observed_fact' || claim === 'comparative_observation') {
    if (causalMarkerIn(joined) !== null) {
      // Not dropped: reclassified. The observation may still be true — its label was wrong.
      dropped.push({ code: 'causal_claim_as_fact', path: item.path, detail: claim });
      claim = 'seo_inference';
    }
  }

  const refs: AnalystEvidenceRef[] = [];
  for (const raw of list(item.refs).slice(0, O.maxEvidenceRefsPerItem)) {
    const entry = record(raw);
    const kind = oneOf(entry['kind'], EVIDENCE_REF_KINDS, 'evidence');
    const ref = typeof entry['ref'] === 'string' ? entry['ref'].trim() : '';
    if (ref === '') continue;

    const known =
      (kind === 'evidence' && index.evidenceIds.has(ref)) ||
      (kind === 'finding' && index.findingIds.has(ref)) ||
      (kind === 'cluster' && index.clusterIds.has(ref)) ||
      (kind === 'opportunity' && index.opportunityIds.has(ref)) ||
      (kind === 'gap' && index.gapIds.has(ref)) ||
      (kind === 'url' && index.urls.has(ref)) ||
      (kind === 'competitor' && index.competitors.has(ref));

    if (!known) {
      dropped.push({ code: 'unknown_evidence_ref', path: item.path, detail: `${kind}:${ref}` });
      continue;
    }
    refs.push({ kind, ref, label: ref });
  }

  if (requireRefs && refs.length === 0) {
    dropped.push({ code: 'no_resolvable_evidence', path: item.path, detail: '' });
    return { ok: false };
  }

  return { ok: true, refs, claim };
}

/**
 * "High confidence" about demand, coverage or positions on an audit that checked no result page
 * states a certainty the measurements cannot carry. The item stays; its confidence does not.
 */
function capConfidence(
  confidence: (typeof ANALYST_CONFIDENCE)[number],
  refs: AnalystEvidenceRef[],
  claims: AnalystClaimContext,
  path: string,
  dropped: AnalystRejection[],
): (typeof ANALYST_CONFIDENCE)[number] {
  if (confidence !== 'high' || claims.policy.allow_ranking_claim) return confidence;
  const aboutDemand = refs.some((ref) => ref.kind === 'cluster' || ref.kind === 'opportunity');
  if (!aboutDemand) return confidence;
  dropped.push({ code: 'confidence_capped', path, detail: 'serp_not_measured' });
  return 'medium';
}

/**
 * The deterministic post-validation. Structural, not linguistic: it resolves ids, checks
 * enums and counts, and refuses numbers and addresses the audit never produced. It is not a
 * general-purpose fact checker and does not pretend to be one (CP5 § 10).
 */
export function validateAnalystAnswer(
  raw: Record<string, unknown>,
  index: AnalystRefIndex,
): ValidationResult {
  const dropped: AnalystRejection[] = [];

  const claims = index.claims;

  const assessmentRaw = record(raw['executive_assessment']);
  const summary = sanitizeExecutiveText(
    assessmentRaw['short_summary'],
    O.maxSummaryChars,
    'executive_assessment.short_summary',
    dropped,
    claims,
  );
  const constraint = sanitizeExecutiveText(
    assessmentRaw['main_constraint'],
    O.maxTitleChars,
    'executive_assessment.main_constraint',
    dropped,
    claims,
  );
  // Both fields are required copy, so an assessment whose summary or constraint was entirely
  // causal leaves nothing to show and falls back to the audit's own deterministic executive
  // read — the same path a model that returned no assessment at all already takes. The rest
  // of the analysis is untouched: one removed sentence is not a failed analysis.
  let assessment: StrategicAnalysisData['executive_assessment'] = null;
  if (summary !== '' && constraint !== '') {
    const guarded = guardItem(
      { path: 'executive_assessment', texts: [summary, constraint], refs: [] },
      index,
      dropped,
      false,
    );
    if (guarded.ok) {
      assessment = {
        short_summary: summary,
        readiness: enumField(
          assessmentRaw['readiness'],
          READINESS_LEVELS,
          'unknown',
          'executive_assessment.readiness',
          dropped,
        ),
        main_constraint: constraint,
      };
    }
  }

  const rootCauses: AnalystRootCause[] = [];
  for (const [position, entry] of list(raw['root_causes']).entries()) {
    if (rootCauses.length >= O.maxRootCauses) {
      dropped.push({ code: 'over_limit', path: `root_causes[${position}]`, detail: 'root_causes' });
      break;
    }
    const item = record(entry);
    const path = `root_causes[${position}]`;
    const title = sanitizeClaimText(
      text(item['title'], O.maxTitleChars),
      O.maxTitleChars,
      path,
      dropped,
      claims,
    );
    const explanation = sanitizeClaimText(
      text(item['explanation'], O.maxTextChars),
      O.maxTextChars,
      path,
      dropped,
      claims,
    );
    const id = token(item['id'], 64) || `rc_${position + 1}`;
    if (title === '' || explanation === '') {
      dropped.push({ code: 'empty_text', path: `root_causes[${position}]`, detail: '' });
      continue;
    }

    const guarded = guardItem(
      {
        path: `root_causes[${position}]`,
        texts: [title, explanation],
        refs: item['evidence_refs'],
        claim: typeof item['inference_type'] === 'string' ? item['inference_type'] : undefined,
      },
      index,
      dropped,
      true,
    );
    if (!guarded.ok) continue;

    const areas = list(item['affected_areas'])
      .filter((area): area is string => typeof area === 'string')
      .filter((area) => (ANALYST_AREAS as readonly string[]).includes(area));

    rootCauses.push({
      id,
      title,
      explanation,
      confidence: capConfidence(
        enumField(
          item['confidence'],
          ANALYST_CONFIDENCE,
          'low',
          `root_causes[${position}].confidence`,
          dropped,
        ),
        guarded.refs,
        claims,
        `root_causes[${position}].confidence`,
        dropped,
      ),
      inference_type: oneOf(guarded.claim, CLAIM_TYPES, 'seo_inference'),
      evidence_refs: guarded.refs,
      affected_areas: areas as AnalystRootCause['affected_areas'],
    });
  }

  const knownCauseIds = new Set(rootCauses.map((cause) => cause.id));

  const priorities: AnalystPriority[] = [];
  for (const [position, entry] of list(raw['priorities']).entries()) {
    if (priorities.length >= O.maxPriorities) {
      dropped.push({ code: 'over_limit', path: `priorities[${position}]`, detail: 'priorities' });
      break;
    }
    const item = record(entry);
    const path = `priorities[${position}]`;
    // The URLs the item points at are part of the check: "уже ранжируется" about a page the
    // audit looked for and did not find is a different rejection from the same words about a
    // page nobody checked.
    const scopeUrls = list(item['affected_urls']).filter(
      (url): url is string => typeof url === 'string',
    );
    const title = sanitizeClaimText(
      text(item['title'], O.maxTitleChars),
      O.maxTitleChars,
      path,
      dropped,
      claims,
      scopeUrls,
    );
    const action = sanitizeClaimText(
      text(item['action'], O.maxTextChars),
      O.maxTextChars,
      path,
      dropped,
      claims,
      scopeUrls,
    );
    // `why_now` is presentation, not the plan: when it goes it falls back to the action
    // rather than taking a usable priority down with it.
    const whyNow = sanitizeClaimText(
      text(item['why_now'], O.maxTextChars),
      O.maxTextChars,
      path,
      dropped,
      claims,
      scopeUrls,
    );
    if (title === '' || action === '') {
      dropped.push({ code: 'empty_text', path: `priorities[${position}]`, detail: '' });
      continue;
    }

    const rankRaw = item['rank'];
    const rank =
      typeof rankRaw === 'number' && Number.isFinite(rankRaw) && rankRaw >= 1
        ? Math.trunc(rankRaw)
        : priorities.length + 1;

    const guarded = guardItem(
      {
        path: `priorities[${position}]`,
        texts: [title, action, whyNow],
        refs: item['evidence_refs'],
        extraNumbers: [String(rank)],
      },
      index,
      dropped,
      true,
    );
    if (!guarded.ok) continue;

    const urls = list(item['affected_urls'])
      .filter((url): url is string => typeof url === 'string')
      .filter((url) => {
        if (index.urls.has(url)) return true;
        dropped.push({
          code: 'invented_url',
          path: `priorities[${position}].affected_urls`,
          detail: url,
        });
        return false;
      });

    const clusters = list(item['affected_clusters'])
      .filter((id): id is string => typeof id === 'string')
      .filter((id) => {
        if (index.clusterIds.has(id)) return true;
        dropped.push({
          code: 'unknown_evidence_ref',
          path: `priorities[${position}].affected_clusters`,
          detail: id,
        });
        return false;
      });

    // A new-page priority about a cluster the audit already has a page, an overlap or a shared
    // intent for is dropped whole, whatever cluster names its sentences avoided.
    const blockedClusters = claims.newLandingBlocked?.clusterIds ?? new Set<string>();
    const referenced = [
      ...clusters,
      ...guarded.refs.filter((ref) => ref.kind === 'cluster').map((ref) => ref.ref),
    ];
    if (
      matches(NEW_PAGE_PROPOSAL, `${title} ${action}`) &&
      referenced.some((id) => blockedClusters.has(id))
    ) {
      dropped.push({
        code: 'recommendation_not_allowed',
        path,
        detail: 'create_new_landing_contradicts_audit',
      });
      continue;
    }

    const sharedClusters = claims.sharedIntent?.clusterIds ?? new Set<string>();
    if (proposesSplit(`${title} ${action}`) && referenced.some((id) => sharedClusters.has(id))) {
      dropped.push({
        code: 'recommendation_not_allowed',
        path,
        detail: 'split_contradicts_shared_intent',
      });
      continue;
    }

    priorities.push({
      rank,
      title,
      action,
      /**
       * An empty reason stays empty. Copying the action into it produced an item that printed
       * the same sentence twice under two headings, and the report has a deterministic reason
       * — the task's own severity, findings and reach — to print instead (review § 4.2).
       */
      why_now: whyNow,
      expected_direction: enumField(
        item['expected_direction'],
        EXPECTED_DIRECTIONS,
        'unknown',
        `priorities[${position}].expected_direction`,
        dropped,
      ),
      effort: enumField(
        item['effort'],
        ANALYST_EFFORT,
        'medium',
        `priorities[${position}].effort`,
        dropped,
      ),
      confidence: capConfidence(
        enumField(
          item['confidence'],
          ANALYST_CONFIDENCE,
          'low',
          `priorities[${position}].confidence`,
          dropped,
        ),
        guarded.refs,
        claims,
        `priorities[${position}].confidence`,
        dropped,
      ),
      evidence_refs: guarded.refs,
      dependencies: list(item['dependencies'])
        .filter((id): id is string => typeof id === 'string')
        .slice(0, 4),
      root_cause_ids: list(item['root_cause_ids'])
        .filter((id): id is string => typeof id === 'string')
        .filter((id) => knownCauseIds.has(id)),
      affected_urls: urls.slice(0, 5),
      affected_clusters: clusters.slice(0, 5),
      // Filled in by the deterministic grouping once every finding is in (R13).
      group_id: null,
      contradicted_claim_codes: [],
      action_fallback_code: null,
    });
  }

  // Ranks are re-issued after filtering: a plan that jumps from 1 to 4 because two items were
  // dropped would read as though something is missing from it, which it is not.
  priorities.sort((a, b) => a.rank - b.rank);
  const rankedPriorities = priorities.map((priority, position) => ({
    ...priority,
    rank: position + 1,
  }));

  const observations: AnalystObservation[] = [];
  for (const [position, entry] of list(raw['secondary_observations']).entries()) {
    if (observations.length >= O.maxSecondaryObservations) break;
    const item = record(entry);
    const body = sanitizeClaimText(
      text(item['text'], O.maxTextChars),
      O.maxTextChars,
      `secondary_observations[${position}]`,
      dropped,
      claims,
    );
    if (body === '') continue;
    const guarded = guardItem(
      {
        path: `secondary_observations[${position}]`,
        texts: [body],
        refs: item['evidence_refs'],
        claim: typeof item['inference_type'] === 'string' ? item['inference_type'] : undefined,
      },
      index,
      dropped,
      false,
    );
    if (!guarded.ok) continue;
    observations.push({
      text: body,
      inference_type: oneOf(guarded.claim, CLAIM_TYPES, 'seo_inference'),
      evidence_refs: guarded.refs,
    });
  }

  const uncertainties: StrategicAnalysisData['uncertainties'] = [];
  for (const [position, entry] of list(raw['uncertainties']).entries()) {
    if (uncertainties.length >= O.maxUncertainties) break;
    const item = record(entry);
    const body = sanitizeClaimText(
      text(item['text'], O.maxTextChars),
      O.maxTextChars,
      `uncertainties[${position}]`,
      dropped,
      claims,
    );
    if (body === '') continue;
    const guarded = guardItem(
      { path: `uncertainties[${position}]`, texts: [body], refs: [] },
      index,
      dropped,
      false,
    );
    if (!guarded.ok) continue;
    uncertainties.push({ text: body, code: token(item['code'], 64) || 'unknown' });
  }

  const doNotConclude: string[] = [];
  for (const [position, entry] of list(raw['do_not_conclude']).entries()) {
    if (doNotConclude.length >= O.maxDoNotConclude) break;
    const body = sanitizeClaimText(
      text(entry, O.maxTextChars),
      O.maxTextChars,
      `do_not_conclude[${position}]`,
      dropped,
      claims,
    );
    if (body === '') continue;
    const guarded = guardItem(
      { path: `do_not_conclude[${position}]`, texts: [body], refs: [] },
      index,
      dropped,
      false,
    );
    if (!guarded.ok) continue;
    doNotConclude.push(body);
  }

  const returnedText = (value: unknown): boolean =>
    typeof value === 'string' && value.trim() !== '';
  // Items past the output limit were never going to be kept; they are not a loss.
  const loss: AnalystValidationLoss = {
    raw_root_causes: Math.min(list(raw['root_causes']).length, O.maxRootCauses),
    valid_root_causes: rootCauses.length,
    raw_priorities: Math.min(list(raw['priorities']).length, O.maxPriorities),
    valid_priorities: rankedPriorities.length,
    assessment_returned:
      returnedText(assessmentRaw['short_summary']) ||
      returnedText(assessmentRaw['main_constraint']),
    assessment_valid: assessment !== null,
  };

  // An answer with no cause and no action is not a degraded analysis, it is no analysis: the
  // audit says so and keeps its deterministic summary rather than shipping an empty section.
  if (rootCauses.length < O.minRootCauses && rankedPriorities.length === 0) {
    return { ok: false, reason: 'no_valid_content', dropped, loss };
  }
  if (assessment === null && rootCauses.length === 0) {
    return { ok: false, reason: 'no_valid_content', dropped, loss };
  }

  return {
    ok: true,
    loss,
    answer: {
      executive_assessment: assessment,
      root_causes: rootCauses,
      priorities: rankedPriorities,
      secondary_observations: observations,
      uncertainties,
      do_not_conclude: doNotConclude,
    },
    dropped,
  };
}
