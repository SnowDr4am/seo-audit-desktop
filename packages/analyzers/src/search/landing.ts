import {
  intentDocumentTypes,
  landingMappingPolicy,
  relevancePolicy,
  type SearchIntent,
} from '@scanner/config';
import type { LandingMapping, PageRecord } from '@scanner/report-schema';
import {
  containmentExpanded,
  contentTokens,
  expandedIndex,
  matchPartsOf,
  normalizeQuery,
  subjectTokens,
} from './normalize.js';
import { stableSnapshotOf } from './snapshot.js';

/**
 * Which page of the site answers a cluster. Deterministic scoring over the signals the crawl
 * already measured, with one exception that outranks all of them: a URL the search engine
 * itself ranks for the query is not a guess about relevance, it is an observation of it
 * (CP3 § 24).
 *
 * landing_map@2 adds the check @1 had no notion of. @1 was pure lexical containment, so two
 * pages that share the query's common word scored alike and the tie was broken by rounding —
 * "нейросеть для видео" was answered with a page about photo, and "фото с помощью нейросети"
 * with a page about video, on the strength of the word they all share. Overlap on a word the
 * site uses everywhere cannot outvote a disagreement about the subject, so the score is now
 * multiplied by a compatibility factor derived from the site's own vocabulary: which words
 * actually tell this site's pages apart is measured from the crawl, never listed by hand.
 */
export const LANDING_MAPPING_VERSION = landingMappingPolicy.version;

export const INTENT_PAGE_TYPES: Record<SearchIntent, readonly string[]> = intentDocumentTypes;

const slugTokens = (url: string): string[] => {
  try {
    const { pathname } = new URL(url);
    return contentTokens(normalizeQuery(decodeURIComponent(pathname).replace(/[/_.-]+/g, ' ')));
  } catch {
    return [];
  }
};

const sameUrl = (a: string, b: string): boolean => {
  const strip = (value: string): string => value.replace(/\/+$/, '').replace(/^https?:\/\//, '');
  return strip(a).toLowerCase() === strip(b).toLowerCase();
};

/** Same five-character inflection fold the relevance model uses. */
const sharesRoot = (a: string, b: string): boolean => {
  if (a === b) return true;
  const length = Math.min(5, a.length, b.length);
  return length >= 5 && a.slice(0, length) === b.slice(0, length);
};

const containsRoot = (token: string, haystack: Iterable<string>): boolean => {
  for (const candidate of haystack) if (sharesRoot(token, candidate)) return true;
  return expandedIndex(haystack)(token);
};

export type LandingCandidateInput = {
  clusterId: string;
  /**
   * Content tokens of the cluster's HEAD query. Deliberately not the union over its
   * representative queries: the alternatives between them name subjects no single page could
   * cover, so scoring against the union both rejects every page on the gap check and pulls
   * the winner towards whichever alternative happens to carry the rarest words. The landing
   * answers the query the cluster is named after.
   */
  clusterTokens: string[];
  intent: SearchIntent;
  pages: PageRecord[];
  /** URLs of the audited site that actually ranked for this cluster's checked queries. */
  rankingUrls: string[];
  /** Language of the result pages checked; a ranking page in another language is not proof. */
  searchLanguage?: string | null;
};

const CYRILLIC_LANGUAGES = new Set(['ru', 'uk', 'be', 'bg', 'sr', 'mk', 'kk', 'ky', 'tg', 'mn']);
const CYRILLIC_TEXT = /\p{Script=Cyrillic}/u;
const LATIN_TEXT = /\p{Script=Latin}/u;

type Script = 'cyrillic' | 'latin';

/** Script rather than language: a German and an English page are not a mismatch to a query. */
const scriptOfTokens = (tokens: readonly string[]): Script | null => {
  const text = tokens.join(' ');
  if (CYRILLIC_TEXT.test(text)) return 'cyrillic';
  return LATIN_TEXT.test(text) ? 'latin' : null;
};

const scriptOfLanguage = (language: string | null | undefined): Script | null => {
  if (typeof language !== 'string' || language.trim() === '') return null;
  return CYRILLIC_LANGUAGES.has(language.trim().slice(0, 2).toLowerCase()) ? 'cyrillic' : 'latin';
};

const pageScriptOf = (page: PageRecord): Script | null => {
  const declared = scriptOfLanguage(snapshotOf(page)?.lang);
  if (declared !== null) return declared;
  try {
    const first = new URL(page.normalized_url).pathname.split('/').filter(Boolean)[0];
    return first === undefined ? null : scriptOfLanguage(first.length === 2 ? first : null);
  } catch {
    return null;
  }
};

type ScoreContext = {
  queryScript: Script | null;
  /** A candidate in the query's script exists, so a page in the other one is a worse answer. */
  sameScriptExists: boolean;
  searchScript: Script | null;
  /** Page count and the words most of its pages share, per template id. */
  templates: Map<string, { size: number; common: Set<string> }>;
};

const scoreContextOf = (input: LandingCandidateInput): ScoreContext => {
  const queryScript = scriptOfTokens(input.clusterTokens);
  const byTemplate = new Map<string, PageRecord[]>();
  for (const page of input.pages) {
    if (page.template_id === null) continue;
    byTemplate.set(page.template_id, [...(byTemplate.get(page.template_id) ?? []), page]);
  }
  const templates = new Map<string, { size: number; common: Set<string> }>();
  for (const [id, members] of byTemplate) {
    if (members.length < landingMappingPolicy.itemTemplateMinPages) continue;
    const frequency = new Map<string, number>();
    for (const member of members) {
      for (const token of new Set(contentTokens(normalizeQuery(pageLead(member))))) {
        frequency.set(token, (frequency.get(token) ?? 0) + 1);
      }
    }
    const common = new Set(
      [...frequency.entries()]
        .filter(([, count]) => count / members.length >= 0.5)
        .map(([token]) => token),
    );
    templates.set(id, { size: members.length, common });
  }
  return {
    queryScript,
    sameScriptExists:
      queryScript !== null && input.pages.some((page) => pageScriptOf(page) === queryScript),
    searchScript: scriptOfLanguage(input.searchLanguage ?? null),
    templates,
  };
};

/**
 * One card of a large set — a preset, a product, a listing entry — is named after itself: the
 * words it does not share with its siblings. A query that does not name those words is not asking
 * for this card, however well its generic half matches («сделать картинку нейросеть» against the
 * preset «На большой картине»).
 */
const isUnnamedItemPage = (
  page: PageRecord,
  clusterTokens: string[],
  context: ScoreContext,
): boolean => {
  if (page.template_id === null) return false;
  if (!landingMappingPolicy.itemPageTypes.includes(page.page_type)) return false;
  const template = context.templates.get(page.template_id);
  if (template === undefined) return false;
  const own = subjectTokens(normalizeQuery(pageLead(page))).filter(
    (token) => !template.common.has(token),
  );
  if (own.length === 0) return false;
  const inQuery = expandedIndex(clusterTokens);
  return !own.every((token) => inQuery(token));
};

type Scored = {
  url: string;
  score: number;
  rawScore: number;
  compatibility: number;
  /** Query subjects the page never mentions. */
  missingSubjects: string[];
  /** Subjects the page leads with that the query never mentions. */
  foreignSubjects: string[];
  conflict: boolean;
  /** The engine ranked this page for the query in the page's own language. */
  rankedByEngine: boolean;
  signals: LandingMapping['signals'];
  page: PageRecord;
};

const snapshotOf = stableSnapshotOf;

const pageLead = (page: PageRecord): string => {
  const snapshot = snapshotOf(page);
  if (snapshot === null) return '';
  return [snapshot.title ?? '', snapshot.h1 ?? '', ...snapshot.h1s].join(' ');
};

/**
 * Which words tell this site's own pages apart. A term on three quarters of the pages cannot
 * choose between them; a term on one or two can. Measured from the candidate pages
 * themselves so the rule needs no configuration per site and works on a site whose
 * distinguishing vocabulary we have never seen.
 */
export type SubjectIndex = {
  /** Terms that can tell the site's pages apart at all — used to spot a gap in a page. */
  discriminating: Set<string>;
  /**
   * The subset the site organises more than one page around. Only these may argue that a
   * page is about something *else*: one incidental adjective in one title must not.
   */
  characteristic: Set<string>;
  documentCount: number;
};

export function buildSubjectIndex(pages: PageRecord[]): SubjectIndex {
  const frequency = new Map<string, number>();
  let documentCount = 0;

  for (const page of pages) {
    const lead = pageLead(page);
    const tokens = new Set(subjectTokens(normalizeQuery(lead)));
    if (tokens.size === 0) continue;
    documentCount += 1;
    for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }

  const discriminating = new Set<string>();
  const characteristic = new Set<string>();
  if (documentCount === 0) return { discriminating, characteristic, documentCount };

  // Words the site repeats everywhere, and their inflections. "фото" on a photo product
  // discriminates nothing, and neither does "фотографий" — folding the two is what stops a
  // page's own head word from reading as evidence that it is about something else.
  const headTokens = [...frequency.entries()]
    .filter(([, count]) => count / documentCount >= relevancePolicy.headTermPageShare)
    .map(([token]) => token);

  for (const [token, count] of frequency) {
    if (count / documentCount > landingMappingPolicy.discriminatingPageShare) continue;
    if (headTokens.some((head) => sharesRoot(token, head) || token.startsWith(head))) continue;
    discriminating.add(token);
    if (count >= landingMappingPolicy.foreignSubjectMinPages) characteristic.add(token);
  }
  return { discriminating, characteristic, documentCount };
}

function scorePage(
  page: PageRecord,
  clusterTokens: string[],
  intent: SearchIntent,
  rankingUrls: string[],
  subjects: SubjectIndex,
  context: ScoreContext,
): Scored | null {
  const snapshot = snapshotOf(page);
  if (snapshot === null) return null;
  if (page.error_code !== null) return null;
  if (landingMappingPolicy.neverLandingPageTypes.includes(page.page_type)) return null;
  if (!ranksFor(page, rankingUrls) && isUnnamedItemPage(page, clusterTokens, context)) return null;

  const weights = landingMappingPolicy.weights;
  const signals: LandingMapping['signals'] = [];
  let total = 0;
  let maximum = 0;
  let bonus = 0;

  /**
   * Textual and structural signals share one denominator; the SERP signal does not. Folding
   * a weight of 10 that only a SERP call can supply into the denominator would put every
   * threshold out of reach of a page the crawl can see on its own, so a ranking URL is a
   * bonus on top of the normalized score rather than part of it.
   */
  const add = (code: string, weight: number, value: number, detail: string | null): void => {
    maximum += weight;
    const contribution = weight * value;
    total += contribution;
    if (value > 0) {
      signals.push({
        code,
        weight,
        contribution: Number(contribution.toFixed(3)),
        detail,
      });
    }
  };

  const addBonus = (code: string, weight: number, value: number, detail: string | null): void => {
    if (value <= 0) return;
    bonus += value;
    signals.push({ code, weight, contribution: Number(value.toFixed(3)), detail });
  };

  const titleTokens = contentTokens(normalizeQuery(snapshot.title ?? ''));
  const h1Tokens = contentTokens(normalizeQuery(snapshot.h1s.join(' ') || (snapshot.h1 ?? '')));
  const descriptionTokens = contentTokens(normalizeQuery(snapshot.meta_description ?? ''));
  const headingTokens = contentTokens(
    normalizeQuery(
      snapshot.headings
        .filter((heading) => heading.level === 2 || heading.level === 3)
        .map((heading) => heading.text)
        .join(' '),
    ),
  );

  add('title', weights.title, containmentExpanded(clusterTokens, titleTokens), snapshot.title);
  add('h1', weights.h1, containmentExpanded(clusterTokens, h1Tokens), snapshot.h1);
  add(
    'url_slug',
    weights.urlSlug,
    containmentExpanded(clusterTokens, slugTokens(page.normalized_url)),
    null,
  );
  add(
    'description',
    weights.description,
    containmentExpanded(clusterTokens, descriptionTokens),
    null,
  );
  add('headings', weights.headings, containmentExpanded(clusterTokens, headingTokens), null);
  add(
    'page_type_intent',
    weights.pageTypeIntent,
    INTENT_PAGE_TYPES[intent].includes(page.page_type) ? 1 : 0,
    page.page_type,
  );

  const ranks = rankingUrls.some(
    (url) => sameUrl(url, page.normalized_url) || sameUrl(url, page.final_url),
  );
  const pageScript = pageScriptOf(page);
  // A position in result pages asked in another language than the page is written in proves
  // little about the page: it is recorded, and neither overrides the wording nor adds to it.
  const crossLanguage =
    ranks &&
    context.searchScript !== null &&
    pageScript !== null &&
    pageScript !== context.searchScript;
  addBonus(
    'serp_ranking_url',
    weights.serpRankingUrl,
    ranks && !crossLanguage ? 1 : 0,
    ranks ? page.normalized_url : null,
  );

  /**
   * Subject compatibility, the check that keeps a shared generic word from deciding the
   * mapping. Two independent questions, each answered once:
   *
   *   gap     — the query names a word that tells this site's pages apart, and this page
   *             never says it. "нейросеть для видео" against a page with no "видео" on it.
   *   foreign — the page leads with such a word and the query never says it. A video page
   *             answering a photo query.
   *
   * Each costs its penalty once however many terms are involved: the point is that the page
   * is about something else, and saying it twice as loudly does not make it more so.
   */
  const querySubjects = [...new Set(subjectTokens(clusterTokens.join(' ')))];
  // Title, H1 and slug only. A landing that cross-links the catalogue mentions every subject
  // the site sells somewhere in its description, and counting those as coverage puts every
  // page back on an equal footing — the tie landing_map@2 exists to break.
  const leadTokens = new Set([
    ...contentTokens(normalizeQuery(pageLead(page))),
    ...slugTokens(page.normalized_url),
  ]);
  const leadSubjects = [...new Set(subjectTokens(normalizeQuery(pageLead(page))))];

  // A compound discriminates by its distinctive half: «фоторедактор» is about the editor, and a
  // page that only says «фото» has not answered it.
  const discriminatingSubjects = querySubjects.filter(
    (token) =>
      containsRoot(token, subjects.discriminating) ||
      matchPartsOf(token).some((part) => containsRoot(part, subjects.discriminating)),
  );
  const missingSubjects = discriminatingSubjects.filter(
    (token) => !containsRoot(token, leadTokens),
  );
  const foreignSubjects = leadSubjects.filter(
    (token) => subjects.characteristic.has(token) && !containsRoot(token, new Set(querySubjects)),
  );
  const missingShare =
    discriminatingSubjects.length === 0
      ? 0
      : missingSubjects.length / discriminatingSubjects.length;

  // A page is not penalised for saying *more* than the query asked; only for not saying what
  // it asked, and in proportion to how much of it. Leading with a different subject turns a gap
  // into a contradiction only when the page misses the query's subject rather than one word of
  // it: every landing leads with some subject of its own, so under landing_map@2 a single
  // unmatched inflection ("фотографий" against «фото») zeroed every page of the site.
  const conflict =
    missingSubjects.length > 0 &&
    missingShare >= landingMappingPolicy.conflictMissingShare &&
    foreignSubjects.length > 0;
  const penalty =
    landingMappingPolicy.subjectGapPenalty * missingShare +
    (conflict ? landingMappingPolicy.foreignSubjectPenalty : 0);
  const compatibility = Math.max(0, 1 - penalty);

  // The document the intent is answered by, and the language it is asked in. Neither is a
  // veto: a listing still answers when nothing else does, and a page in another script is still
  // a page when the site has no other.
  const offIntent =
    intent !== 'unknown' &&
    intent !== 'mixed' &&
    !INTENT_PAGE_TYPES[intent].includes(page.page_type) &&
    landingMappingPolicy.offIntentDocumentTypes.includes(page.page_type);
  const languageMismatch =
    context.sameScriptExists &&
    context.queryScript !== null &&
    pageScript !== null &&
    pageScript !== context.queryScript;
  if (offIntent) {
    signals.push({
      code: 'off_intent_document',
      weight: landingMappingPolicy.offIntentDocumentFactor,
      contribution: 0,
      detail: page.page_type,
    });
  }
  if (languageMismatch) {
    signals.push({
      code: 'language_mismatch',
      weight: landingMappingPolicy.languageMismatchFactor,
      contribution: 0,
      detail: pageScript,
    });
  }
  const documentFactor =
    (offIntent ? landingMappingPolicy.offIntentDocumentFactor : 1) *
    (languageMismatch ? landingMappingPolicy.languageMismatchFactor : 1);

  if (missingSubjects.length > 0) {
    signals.push({
      code: 'subject_gap',
      weight: landingMappingPolicy.subjectGapPenalty,
      contribution: -landingMappingPolicy.subjectGapPenalty,
      detail: missingSubjects.join(', '),
    });
  }
  if (conflict) {
    signals.push({
      code: 'foreign_subject',
      weight: landingMappingPolicy.foreignSubjectPenalty,
      contribution: -landingMappingPolicy.foreignSubjectPenalty,
      detail: foreignSubjects.join(', '),
    });
  }
  if (conflict) {
    signals.push({
      code: 'subject_conflict',
      weight: 0,
      contribution: 0,
      detail: `${missingSubjects.join(', ')} ↔ ${foreignSubjects.join(', ')}`,
    });
  }

  const normalized = maximum === 0 ? 0 : total / maximum;
  const rawScore = Math.min(1, normalized + bonus);
  // A URL the engine itself ranks for the query is an observation, not a guess, and is not
  // second-guessed by our reading of its wording — unless it ranked in another language.
  const rankedByEngine = ranks && !crossLanguage;
  if (crossLanguage) {
    signals.push({
      code: 'cross_language_ranking',
      weight: 0,
      contribution: 0,
      detail: pageScript,
    });
  }
  const score = rankedByEngine ? rawScore : rawScore * compatibility * documentFactor;

  return {
    url: page.normalized_url,
    score: Number(score.toFixed(4)),
    rawScore: Number(rawScore.toFixed(4)),
    compatibility: Number(compatibility.toFixed(3)),
    missingSubjects,
    foreignSubjects,
    conflict: rankedByEngine ? false : conflict,
    rankedByEngine,
    signals,
    page,
  };
}

const ranksFor = (page: PageRecord, rankingUrls: string[]): boolean =>
  rankingUrls.some((url) => sameUrl(url, page.normalized_url) || sameUrl(url, page.final_url));

const indexabilityBlockOf = (page: PageRecord): string | null => {
  if (page.indexable.value) return null;
  const blocked = page.indexable.blocked_by;
  if (blocked.includes('robots')) return 'robots_disallow';
  if (blocked.includes('meta')) return 'meta_noindex';
  if (blocked.includes('header')) return 'x_robots_noindex';
  if (blocked.includes('canonical')) return 'canonical_elsewhere';
  return 'not_indexable';
};

export function mapClusterToLanding(input: LandingCandidateInput): LandingMapping {
  const subjects = buildSubjectIndex(input.pages);
  const context = scoreContextOf(input);
  const scored = input.pages
    .map((page) =>
      scorePage(page, input.clusterTokens, input.intent, input.rankingUrls, subjects, context),
    )
    .filter((entry): entry is Scored => entry !== null)
    // A page the engine may not index cannot be the answer when an indexable page scores the
    // same, so indexability breaks a tie before the URL alphabet does.
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.page.indexable.value) - Number(a.page.indexable.value) ||
        (a.url < b.url ? -1 : 1),
    );

  const best = scored[0];
  const runnerUp = scored[1];

  const empty: LandingMapping = {
    cluster_id: input.clusterId,
    status: 'none',
    primary_url: null,
    secondary_urls: [],
    score: 0,
    runner_up_url: null,
    runner_up_score: null,
    confidence: 0,
    source: 'rule',
    signals: [],
    indexability_block: null,
    subject_conflict: false,
    conflict_terms: [],
    state: 'no_landing',
    candidate_urls: [],
  };

  if (best === undefined || best.score < landingMappingPolicy.secondaryThreshold) return empty;

  const secondary = scored
    .slice(1)
    .filter((entry) => entry.score >= landingMappingPolicy.secondaryThreshold)
    .slice(0, landingMappingPolicy.maxSecondaryLandings)
    .map((entry) => entry.url);

  const gap = runnerUp === undefined ? best.score : best.score - runnerUp.score;
  const rankedByEngine = best.rankedByEngine;

  // A close runner-up is not a tie to break by rounding: it is the site offering two answers
  // to one question, which is also the landing-overlap signal (CP3 § 26).
  const ambiguous =
    !rankedByEngine &&
    runnerUp !== undefined &&
    gap < landingMappingPolicy.ambiguityDelta &&
    runnerUp.score >= landingMappingPolicy.secondaryThreshold;

  const blockedByConflict =
    landingMappingPolicy.blockPrimaryOnSubjectConflict && best.conflict && !rankedByEngine;
  const belowConfidence = !rankedByEngine && best.score < landingMappingPolicy.minConfidentScore;

  /**
   * Saying nothing beats saying the wrong page. When the winner contradicts the query's
   * subject, or simply is not a confident answer, the mapping states that rather than
   * promoting the best of a bad field to "the landing page for this query".
   */
  const status: LandingMapping['status'] = blockedByConflict
    ? 'no_confident_landing'
    : ambiguous
      ? 'ambiguous'
      : belowConfidence
        ? 'no_confident_landing'
        : best.score >= landingMappingPolicy.primaryThreshold
          ? 'primary'
          : 'secondary_only';

  const confidence = rankedByEngine
    ? 1
    : Number(Math.min(1, Math.max(0, best.score) * 0.6 + gap * 2).toFixed(2));

  const secondaryUrls = status === 'primary' ? secondary : [best.url, ...secondary];
  const candidates = status === 'primary' ? [best.url, ...secondary] : secondaryUrls;
  return {
    cluster_id: input.clusterId,
    status,
    state:
      status === 'primary' || status === 'secondary_only'
        ? 'mapped'
        : status === 'ambiguous'
          ? 'ambiguous'
          : 'needs_manual_review',
    candidate_urls: candidates,
    primary_url: status === 'primary' ? best.url : null,
    secondary_urls: secondaryUrls,
    score: best.score,
    runner_up_url: runnerUp?.url ?? null,
    runner_up_score: runnerUp?.score ?? null,
    confidence: status === 'no_confident_landing' ? Math.min(confidence, 0.3) : confidence,
    source: rankedByEngine ? 'serp' : 'rule',
    signals: best.signals,
    indexability_block: indexabilityBlockOf(best.page),
    subject_conflict: best.conflict,
    conflict_terms: [...best.missingSubjects, ...best.foreignSubjects],
  };
}

/** Pages whose mapping scores are close enough that the site is competing with itself. */
export function scoreAllPages(input: LandingCandidateInput): { url: string; score: number }[] {
  const subjects = buildSubjectIndex(input.pages);
  const context = scoreContextOf(input);
  return (
    input.pages
      .map((page) =>
        scorePage(page, input.clusterTokens, input.intent, input.rankingUrls, subjects, context),
      )
      .filter((entry): entry is Scored => entry !== null)
      // A page that contradicts the query is not a competing answer to it, so it must not be
      // counted as one half of a landing overlap either.
      .filter((entry) => !entry.conflict)
      .map((entry) => ({ url: entry.url, score: entry.score }))
      .sort((a, b) => b.score - a.score || (a.url < b.url ? -1 : 1))
  );
}
