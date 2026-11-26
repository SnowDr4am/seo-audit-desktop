import {
  clusterRelevancePolicy,
  contentPolicy,
  cwvSystemicPolicy,
  cwvThresholds,
  gapThresholds,
  intentDocumentTypes,
  landingMappingPolicy,
  normalizationPolicy,
  opportunityPolicy,
  relevancePolicy,
  semanticGuardPolicy,
  serpIntentPolicy,
  type OpportunityType,
} from '@scanner/config';
import type { AuditResult } from './auditResult.js';
import { withholdContradictedClaims } from './measurementClaims.js';
import type {
  CompetitiveGap,
  CompetitorIntelligenceData,
  CompetitorPageProfile,
} from './competitorIntelligence.js';
import { isUnsupportedCluster, withholdPageRetargeting } from './pageRetargeting.js';
import type { LabRun, PerformanceMetricCode } from './performance.js';
import type {
  KeywordCluster,
  SearchIntelligenceData,
  SearchOpportunity,
  SerpIntentRelation,
  SerpQueryRecord,
} from './searchIntelligence.js';

/**
 * The deterministic last word on what may reach a client. The pipeline asks a rule first and a
 * model when the rule is unsure, and both can be wrong; these predicates are the third layer —
 * the same checks run upstream as guards, in the quality gates as detectors, and in
 * `withholdUnsafeRecommendations` as the filter in front of the report.
 */

const FUNCTION_WORDS = new Set(semanticGuardPolicy.functionWords);
const VERB_WORDS = new Set(semanticGuardPolicy.genericVerbWords);
const QUALIFIERS = new Set(semanticGuardPolicy.qualifierWords);
const STOP_WORDS = new Set(normalizationPolicy.stopWords);
const FUNCTION_MODIFIERS = new Set(normalizationPolicy.functionModifiers);
const URL_TOKENS = new Set(semanticGuardPolicy.urlTokens);
const KNOWN_FOREIGN_BRANDS = new Set(semanticGuardPolicy.knownForeignBrands);

export const wordsOf = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token !== '');

export const isGenericVerb = (token: string): boolean =>
  VERB_WORDS.has(token) ||
  semanticGuardPolicy.genericVerbStems.some((stem) => token.startsWith(stem));

/** A word that can sit in a phrase without naming anything the phrase is about. */
export const isWeakSemanticToken = (token: string): boolean =>
  FUNCTION_WORDS.has(token) || QUALIFIERS.has(token) || isGenericVerb(token);

/** What a phrase names: everything left once grammar, qualifiers, generic verbs and digits go. */
export const subjectWordsOf = (text: string): string[] =>
  wordsOf(text).filter(
    (token) =>
      token.length >= 2 &&
      !/^\d+$/.test(token) &&
      !STOP_WORDS.has(token) &&
      !FUNCTION_MODIFIERS.has(token) &&
      !isWeakSemanticToken(token),
  );

const DOMAIN_LIKE = new RegExp(
  `[\\p{L}\\p{N}-]+\\.(?:${semanticGuardPolicy.domainSuffixes.join('|')})(?![\\p{L}\\p{N}])`,
  'iu',
);
const PATH_LIKE = /(?:^|\s)\/[\p{L}\p{N}_-]+/u;

/** `https`, `www`, `example.com`, `/app/create` — a pasted address, never a subject. */
export function urlFragmentIn(text: string): boolean {
  if (text.includes('://') || DOMAIN_LIKE.test(text) || PATH_LIKE.test(text)) return true;
  return wordsOf(text).some((token) => URL_TOKENS.has(token));
}

const SECOND_LEVEL = new Set(['com', 'co', 'net', 'org', 'gov', 'edu', 'ac']);

export function registrableDomainOf(domain: string): string {
  const labels = domain
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '')
    .split('.');
  if (labels.length <= 2) return labels.join('.');
  const keep = SECOND_LEVEL.has(labels[labels.length - 2]!) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

/** The name a domain goes by in a query: `apps.apple.com` → `apple`, `fotor.com` → `fotor`. */
export function domainBrandLabel(domain: string): string | null {
  const label = registrableDomainOf(domain).split('.')[0] ?? '';
  return label.length >= 4 ? label : null;
}

export type BrandContext = {
  /** Brand labels of competitor domains the audit actually saw. */
  foreignBrands?: Iterable<string>;
  /** The audited site's own name(s); never foreign. */
  ownBrands?: Iterable<string>;
};

export function foreignBrandsIn(text: string, context: BrandContext = {}): string[] {
  const own = new Set(context.ownBrands ?? []);
  const foreign = new Set([...KNOWN_FOREIGN_BRANDS, ...(context.foreignBrands ?? [])]);
  return [...new Set(wordsOf(text).filter((token) => foreign.has(token) && !own.has(token)))];
}

/** Why a proposed Title or H1 must not be shown; empty when it may. */
export function unsafeWordingReasons(text: string, context: BrandContext = {}): string[] {
  const reasons: string[] = [];
  if (urlFragmentIn(text)) reasons.push('url_fragment');
  if (foreignBrandsIn(text, context).length > 0) reasons.push('foreign_brand');
  return reasons;
}

/**
 * Why a heading is a widget label and not a subtopic worth a block of text. «Аналитика»,
 * «Результат:», «Не хватает 0», «Загрузить фото» and «Что вы получаете» all fail here, and
 * «Доставка и оплата» or «Как выбрать размер рамки» do not.
 */
export function subtopicLabelRejections(text: string): string[] {
  const trimmed = text.trim();
  const words = wordsOf(trimmed);
  const subject = subjectWordsOf(trimmed);
  const reasons: string[] = [];
  if (/[:：]\s*$/.test(trimmed)) reasons.push('ends_with_colon');
  // «3. Передача третьим лицам» is a clause of a legal document, not a section a page lacks.
  if (/^\d+[.)]\s/.test(trimmed)) reasons.push('numbered_section');
  if (words.length <= 1) reasons.push('single_word');
  if (words.some((token) => /\d/.test(token)) && subject.length < 3)
    reasons.push('contains_number');
  if (subject.length === 0) reasons.push('no_subject_terms');
  else if (words.length <= 2 && subject.length < 2) reasons.push('generic_short_phrase');
  if (words.length <= 3 && words[0] !== undefined && isGenericVerb(words[0])) {
    reasons.push('action_label');
  }
  return [...new Set(reasons)];
}

const QUESTION_OPENERS = [
  'что такое',
  'что делать',
  'можно ли',
  'нужно ли',
  'надо ли',
  'стоит ли',
  'есть ли',
  'правда ли',
  'как',
  'почему',
  'зачем',
  'сколько',
  'какой',
  'какая',
  'какое',
  'какие',
  'каких',
  'какую',
  'где',
  'когда',
  'how',
  'why',
  'what is',
  'what are',
  'which',
  'can',
  'does',
  'is',
  'are',
  'should',
];

/**
 * A heading a page can answer. A question mark, or an opener that only a question starts with —
 * «что» is left out on its own because «Что вы получаете» and «Что входит» are section labels —
 * and in both cases something the question is about.
 */
export function isAnswerableQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (subjectWordsOf(trimmed).length === 0) return false;
  if (/[?？]\s*["»”)]*$/.test(trimmed)) return true;
  const joined = ` ${wordsOf(trimmed).join(' ')} `;
  return QUESTION_OPENERS.some((opener) => joined.startsWith(` ${opener} `));
}

// ── create_new_landing ─────────────────────────────────────────────────────────

type BlockerCluster = Pick<
  KeywordCluster,
  'cluster_id' | 'landing' | 'cannibalization' | 'coverage'
>;

const CANDIDATE_STATUSES = new Set(['primary', 'secondary_only', 'ambiguous']);
const CANDIDATE_COVERAGE = new Set(['covered_strong', 'covered_weak', 'wrong_landing']);
const OVERLAP_COVERAGE = new Set(['cannibalization_risk', 'observed_cannibalization']);

const hasCandidateLanding = (cluster: BlockerCluster): boolean =>
  (cluster.landing !== null && CANDIDATE_STATUSES.has(cluster.landing.status)) ||
  CANDIDATE_COVERAGE.has(cluster.coverage);

/**
 * Why a new page for this cluster would contradict the audit itself. Any one is enough: keep
 * and improve the page that exists, untangle the overlap, or answer the shared demand on the
 * page that already serves it — a new page comes only after all three are ruled out.
 */
export function newLandingBlockersOf(
  cluster: BlockerCluster,
  relations: Pick<SerpIntentRelation, 'cluster_a_id' | 'cluster_b_id' | 'status'>[],
  clustersById: Map<string, BlockerCluster>,
): string[] {
  const reasons: string[] = [];
  if (hasCandidateLanding(cluster)) reasons.push('candidate_landing');
  if (cluster.cannibalization !== null || OVERLAP_COVERAGE.has(cluster.coverage)) {
    reasons.push('overlap_risk');
  }
  const partners = relations
    .filter((relation) => relation.status === 'shared_intent')
    .flatMap((relation) =>
      relation.cluster_a_id === cluster.cluster_id
        ? [relation.cluster_b_id]
        : relation.cluster_b_id === cluster.cluster_id
          ? [relation.cluster_a_id]
          : [],
    );
  if (partners.length > 0) reasons.push('shared_intent');
  if (
    partners.some((id) => {
      const partner = clustersById.get(id);
      return partner !== undefined && hasCandidateLanding(partner);
    })
  ) {
    reasons.push('same_intent_as_existing_landing');
  }
  return reasons;
}

const NEW_PAGE_OPPORTUNITIES = new Set(['create_landing', 'expand_topic']);

export const isNewLandingGap = (gap: CompetitiveGap): boolean =>
  gap.dimension === 'intent' && gap.factor === 'dedicated_landing' && gap.target_state === 'absent';

export type NewLandingContradiction = {
  kind: 'gap' | 'opportunity';
  id: string;
  reasons: string[];
};

/** Every "build a new page" the result states that its own search data argues against. */
export function newLandingContradictions(input: {
  clusters: BlockerCluster[];
  relations: Pick<SerpIntentRelation, 'cluster_a_id' | 'cluster_b_id' | 'status'>[];
  gaps: CompetitiveGap[];
  opportunities: SearchOpportunity[];
}): NewLandingContradiction[] {
  const byId = new Map(input.clusters.map((cluster) => [cluster.cluster_id, cluster] as const));
  const blockersOf = (ids: string[]): string[] => [
    ...new Set(
      ids.flatMap((id) => {
        const cluster = byId.get(id);
        return cluster === undefined ? [] : newLandingBlockersOf(cluster, input.relations, byId);
      }),
    ),
  ];
  return [
    ...input.gaps.filter(isNewLandingGap).flatMap((gap) => {
      const reasons = blockersOf(
        gap.cluster_ids.length > 0
          ? gap.cluster_ids
          : gap.cluster_id === null
            ? []
            : [gap.cluster_id],
      );
      return reasons.length === 0 ? [] : [{ kind: 'gap' as const, id: gap.id, reasons }];
    }),
    ...input.opportunities
      .filter((opportunity) => NEW_PAGE_OPPORTUNITIES.has(opportunity.type))
      .flatMap((opportunity) => {
        const reasons = blockersOf([opportunity.cluster_id]);
        return reasons.length === 0
          ? []
          : [{ kind: 'opportunity' as const, id: opportunity.id, reasons }];
      }),
  ];
}

export type NewLandingScope = {
  search: SearchIntelligenceData | null;
  competitors: CompetitorIntelligenceData | null;
  opportunities: SearchOpportunity[];
};

/** The same data without the contradicted "new page" gaps and opportunities, counts restated. */
export function dropNewLandingContradictions(
  scope: NewLandingScope,
): NewLandingScope & { dropped: NewLandingContradiction[] } {
  const dropped = newLandingContradictions({
    clusters: scope.search?.clusters ?? [],
    relations: scope.search?.intent_relations ?? [],
    gaps: scope.competitors?.gaps ?? [],
    opportunities: scope.opportunities,
  });
  if (dropped.length === 0) return { ...scope, dropped };

  const gapIds = new Set(dropped.filter((entry) => entry.kind === 'gap').map((entry) => entry.id));
  const opportunityIds = new Set(
    dropped.filter((entry) => entry.kind === 'opportunity').map((entry) => entry.id),
  );
  const keep = (opportunity: SearchOpportunity): boolean => !opportunityIds.has(opportunity.id);

  const search =
    scope.search === null
      ? null
      : (() => {
          const opportunities = scope.search.opportunities.filter(keep);
          return {
            ...scope.search,
            opportunities,
            clusters: scope.search.clusters.map((cluster) =>
              cluster.opportunity_id !== null && opportunityIds.has(cluster.opportunity_id)
                ? { ...cluster, opportunity_id: null }
                : cluster,
            ),
            summary: {
              ...scope.search.summary,
              opportunities_high: opportunities.filter(
                (opportunity) => opportunity.level === 'high' || opportunity.level === 'very_high',
              ).length,
            },
          };
        })();

  const competitors =
    scope.competitors === null
      ? null
      : (() => {
          const gaps = scope.competitors.gaps.filter((gap) => !gapIds.has(gap.id));
          return {
            ...scope.competitors,
            gaps,
            summary: {
              ...scope.competitors.summary,
              gaps_total: gaps.length,
              gaps_high: gaps.filter((gap) => gap.severity === 'high').length,
            },
          };
        })();

  return { search, competitors, opportunities: scope.opportunities.filter(keep), dropped };
}

// ── Core Web Vitals spread ─────────────────────────────────────────────────────

// ── Excluded verticals ─────────────────────────────────────────────────────────

/**
 * The excluded vertical a phrase belongs to, or `null`. Matched per token, so "nudge" is not
 * "nude", and on word starts, so every form of «порнография» is one entry.
 */
export function excludedVerticalOf(text: string): string | null {
  const words = wordsOf(text);
  if (words.length === 0) return null;
  const joined = ` ${words.join(' ')} `;
  for (const vertical of semanticGuardPolicy.excludedVerticals) {
    const byWord = words.some(
      (word) =>
        vertical.words.includes(word) || vertical.stems.some((stem) => word.startsWith(stem)),
    );
    const byPhrase = vertical.phrases.some((phrase) =>
      joined.includes(` ${wordsOf(phrase).join(' ')} `),
    );
    if (byWord || byPhrase) return vertical.id;
  }
  return null;
}

// ── The site's own words ───────────────────────────────────────────────────────

const PREFIX = relevancePolicy.inflectionPrefixLength;

/** Whether a token is one of the site's own words, folded over inflections as relevance folds them. */
export function siteWordPredicate(words: Iterable<string>): (token: string) => boolean {
  const exact = new Set<string>();
  const prefixes = new Set<string>();
  for (const word of words) {
    const folded = word.toLowerCase().replace(/ё/g, 'е');
    exact.add(folded);
    if (folded.length >= PREFIX) prefixes.add(folded.slice(0, PREFIX));
  }
  return (token) =>
    exact.has(token) || (token.length >= PREFIX && prefixes.has(token.slice(0, PREFIX)));
}

/** The words the stored result shows the site using: its stated topics and its page leads. */
export function siteWordsOfResult(result: AuditResult): string[] {
  const topics = result.search_intelligence.data?.topics ?? [];
  const leads = result.page_inventory.pages.flatMap((page) => {
    const snapshot = page.rendered ?? page.raw;
    return snapshot === null ? [] : [snapshot.title ?? '', snapshot.h1 ?? '', ...snapshot.h1s];
  });
  return [...topics.flatMap((topic) => topic.terms), ...leads.flatMap(wordsOf)];
}

// ── Foreign brands seen in result pages ────────────────────────────────────────

type BrandSerpRecord = Pick<SerpQueryRecord, 'cluster_id'> & {
  results: Pick<SerpQueryRecord['results'][number], 'domain' | 'title' | 'is_target'>[];
};

export type SerpBrandLexicon = {
  /** Registrable domain → the label it goes by and the labels of the hosts under it. */
  domains: Map<string, { label: string; hostLabels: Set<string> }>;
  /** Title word → registrable domain → results of that domain using the word in a title. */
  titleWords: Map<string, Map<string, number>>;
  /** The same, counting only uses written as a name: capitalised inside a title, or quoted. */
  nameWords: Map<string, Map<string, number>>;
  domainCount: number;
};

const SEGMENT_BREAK = /[—–|:·•/\\(),.!?]+|\s-\s/u;
const QUOTED = /[«"“„]([^«»"“”„]{2,40})[»"”]/gu;
const UPPER_START = /^\p{Lu}/u;

/**
 * Words a title writes as a name. A common word is capitalised only where a title or a clause
 * starts («Замена лица на фото»); a name is capitalised wherever it stands («с Алисой AI») or is
 * put in quotes («Алиса» теперь…).
 */
function nameWordsOf(title: string): string[] {
  const names = new Set<string>();
  for (const match of title.matchAll(QUOTED)) {
    // «Алиса» is a name in quotes; «ReShoot: ИИ фоторедактор» is an app title with words in it.
    const quoted = wordsOf(match[1] ?? '');
    if (quoted.length <= 2) for (const word of quoted) names.add(word);
  }
  for (const segment of title.normalize('NFKC').split(SEGMENT_BREAK)) {
    const words = segment.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
    for (const word of words.slice(1)) {
      if (UPPER_START.test(word)) names.add(word.toLowerCase().replace(/ё/g, 'е'));
    }
  }
  return [...names];
}

const HOST_NOISE = new Set(['www', 'm', 'ru', 'en', 'amp', 'mobile']);
const CYRILLIC = /\p{Script=Cyrillic}/u;

/** Russian brand names decline («Алиса», «Алисой»), so Cyrillic title words meet on a four-letter start. */
const titleKey = (token: string): string =>
  CYRILLIC.test(token) && token.length >= 5 ? token.slice(0, 4) : token;

export function buildSerpBrandLexicon(
  records: readonly BrandSerpRecord[],
  own: { domains?: Iterable<string> } = {},
): SerpBrandLexicon {
  const ownDomains = new Set([...(own.domains ?? [])].map(registrableDomainOf));
  const domains: SerpBrandLexicon['domains'] = new Map();
  const titleWords: SerpBrandLexicon['titleWords'] = new Map();
  const nameWords: SerpBrandLexicon['nameWords'] = new Map();
  const count = (map: Map<string, Map<string, number>>, key: string, domain: string): void => {
    const byDomain = map.get(key) ?? new Map<string, number>();
    byDomain.set(domain, (byDomain.get(domain) ?? 0) + 1);
    map.set(key, byDomain);
  };

  for (const record of records) {
    for (const result of record.results) {
      const host = result.domain.toLowerCase().replace(/^www\./, '');
      const registrable = registrableDomainOf(host);
      if (result.is_target || ownDomains.has(registrable)) continue;

      const entry = domains.get(registrable) ?? {
        label: registrable.split('.')[0] ?? '',
        hostLabels: new Set<string>(),
      };
      for (const label of host.split('.').slice(0, -registrable.split('.').length)) {
        if (!HOST_NOISE.has(label)) entry.hostLabels.add(label);
      }
      domains.set(registrable, entry);

      for (const key of new Set(wordsOf(result.title ?? '').map(titleKey))) {
        count(titleWords, key, registrable);
      }
      for (const key of new Set(nameWordsOf(result.title ?? '').map(titleKey))) {
        count(nameWords, key, registrable);
      }
    }
  }
  return { domains, titleWords, nameWords, domainCount: domains.size };
}

export type ForeignBrandEvidence = {
  token: string;
  kind: 'serp_domain' | 'serp_title_concentration';
  domain: string;
};

function brandIn(
  lexicon: SerpBrandLexicon,
  token: string,
  next: string | undefined,
): Omit<ForeignBrandEvidence, 'token'> | null {
  const policy = semanticGuardPolicy.serpBrandEvidence;
  const titled = lexicon.titleWords.get(titleKey(token));
  const genericShare = (titled?.size ?? 0) / Math.max(1, lexicon.domainCount);

  // A word most of the market puts in its titles is the market's word, whoever's domain it is.
  if (genericShare <= policy.maxGenericDomainShare) {
    for (const [domain, entry] of lexicon.domains) {
      // The name, the name spelled as one word, or the name plus what product domains add to it.
      // Not the name plus other words of the query: `imageeditor.ai` describes, it does not name.
      const named =
        entry.label === token ||
        (next !== undefined && entry.label === `${token}${next}`) ||
        (entry.label.startsWith(token) &&
          policy.brandSuffixes.includes(entry.label.slice(token.length)));
      const hostNamed = entry.hostLabels.has(token);
      if (!named && !hostNamed) continue;
      // The site uses the word in its own titles, or almost nobody else does: "evoto" beside
      // evoto.ai is its name; a word half the result page titles with is not one site's.
      const ownTitles = titled?.has(domain) ?? false;
      const elsewhere = (titled?.size ?? 0) - (ownTitles ? 1 : 0);
      if (ownTitles || (named && elsewhere <= policy.maxOtherTitleDomains)) {
        return { kind: 'serp_domain', domain };
      }
    }
  }

  // «Алиса» never spells a domain; one site holding most of the titles that write it as a name,
  // and going by the same name in Latin letters (alice.yandex.ru), does. The transliteration is
  // what the result page itself confirms — a store or a video host concentrates app titles too.
  // Latin names are left to the domain rule: English titles capitalise every word.
  const named = lexicon.nameWords.get(titleKey(token));
  if (named !== undefined && CYRILLIC.test(token)) {
    const counts = [...named.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const total = counts.reduce((sum, [, value]) => sum + value, 0);
    const [domain, top] = counts[0]!;
    const entry = lexicon.domains.get(domain);
    const latin = transliterate(token);
    const spelled =
      entry !== undefined &&
      [entry.label, ...entry.hostLabels].some((label) => spelledAlike(latin, label));
    if (spelled && total >= policy.minTitleMentions && top / total >= policy.dominantDomainShare) {
      return { kind: 'serp_title_concentration', domain };
    }
  }
  return null;
}

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

const transliterate = (token: string): string =>
  [...token].map((letter) => TRANSLIT[letter] ?? letter).join('');

const editDistance = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
};

/** "alisa" and "alice", "yandeks" and "yandex": one name in two alphabets, not two words. */
const spelledAlike = (latin: string, label: string): boolean =>
  latin.length >= 3 &&
  label.length >= 3 &&
  latin[0] === label[0] &&
  editDistance(latin, label) / Math.max(latin.length, label.length) <= 0.4;

/**
 * Consonants only, with the letters a transliteration swaps for one another folded together.
 * A Latin brand is read in Russian by its sound, not its letters — «Люми» for `lumee` shares
 * two letters with it but every consonant — and vowels are what the two spellings disagree on.
 */
const consonantSkeleton = (latin: string): string =>
  latin
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/w/g, 'v')
    .replace(/[cq]/g, 'k')
    .replace(/[aeiouy]/g, '')
    .replace(/(.)\1+/g, '$1');

/**
 * The Cyrillic spelling of a Latin brand, as the site's own Title writes it: «Люми — ИИ
 * фотосессия» on `lumee.example` gives «люми». `null` when no word of the Title reads as the name.
 */
export function cyrillicBrandIn(title: string | null, latinLabel: string): string | null {
  if (title === null) return null;
  const label = latinLabel.toLowerCase();
  const skeleton = consonantSkeleton(label);
  for (const word of wordsOf(title)) {
    if (word.length < 3 || ![...word].every((letter) => CYRILLIC.test(letter))) continue;
    const latin = transliterate(word);
    if (spelledAlike(latin, label)) return word;
    // Two shared consonants alone match ordinary words; a transliterated brand also keeps
    // roughly the length of its Latin spelling.
    if (
      skeleton.length >= 2 &&
      consonantSkeleton(latin) === skeleton &&
      Math.abs(latin.length - label.length) <= 2
    ) {
      return word;
    }
  }
  return null;
}

/**
 * The tokens of a query the result pages show to be somebody else's product. A word the site
 * itself uses, a grammatical or qualifier word, and an unknown word nobody in the results goes
 * by are never evidence: the guard needs the engine to show the site behind the name.
 */
export function foreignBrandEvidenceOf(
  query: string,
  lexicons: readonly SerpBrandLexicon[],
  options: { isSiteWord: (token: string) => boolean; ownBrands?: Iterable<string> },
): ForeignBrandEvidence[] {
  const policy = semanticGuardPolicy.serpBrandEvidence;
  const tokens = wordsOf(query);
  const own = new Set(options.ownBrands ?? []);
  const evidence: ForeignBrandEvidence[] = [];

  tokens.forEach((token, index) => {
    if (
      token.length < policy.minTokenLength ||
      /\d/.test(token) ||
      own.has(token) ||
      URL_TOKENS.has(token) ||
      STOP_WORDS.has(token) ||
      FUNCTION_MODIFIERS.has(token) ||
      isWeakSemanticToken(token) ||
      options.isSiteWord(token)
    ) {
      return;
    }
    for (const lexicon of lexicons) {
      const found = brandIn(lexicon, token, tokens[index + 1]);
      if (found !== null) {
        evidence.push({ token, ...found });
        return;
      }
    }
  });
  return evidence;
}

// ── Unsafe semantics in what the client reads ──────────────────────────────────

/** Clusters the report acts on: eligible ones and any an opportunity, gap or page plan names. */
export function clientClusterIdsOf(result: AuditResult): Set<string> {
  const search = result.search_intelligence.data;
  const planned = new Set(
    (result.content.data?.pages ?? []).flatMap((page) => [
      ...(page.plan?.title?.clusters ?? []),
      ...(page.plan?.h1?.clusters ?? []),
    ]),
  );
  return new Set([
    ...(search?.clusters ?? [])
      .filter((cluster) => cluster.relevance.recommendation_eligible || planned.has(cluster.label))
      .map((cluster) => cluster.cluster_id),
    ...result.opportunities.map((opportunity) => opportunity.cluster_id),
    ...(result.competitor_intelligence.data?.gaps ?? []).flatMap((gap) => gap.cluster_ids),
  ]);
}

export type UnsafeClientSemantics = {
  /** Clusters whose head query may not be acted on, with the reasons. */
  heads: Map<string, string[]>;
  /** Member queries (normalized) that may not stay in a client cluster. */
  members: Map<string, string[]>;
  brandViolations: string[];
  verticalViolations: string[];
};

/**
 * Foreign brands the result pages confirm and excluded-vertical demand, wherever they still
 * sit in a cluster the report acts on. The pipeline removes both before clustering and after
 * the SERP wave; this is the record of anything that got past, for the gates and the filter.
 */
export function unsafeClientSemanticsOf(result: AuditResult): UnsafeClientSemantics {
  const out: UnsafeClientSemantics = {
    heads: new Map(),
    members: new Map(),
    brandViolations: [],
    verticalViolations: [],
  };
  const search = result.search_intelligence.data;
  if (search === null) return out;

  const client = clientClusterIdsOf(result);
  const own = domainBrandLabel(result.target.host);
  const options = {
    isSiteWord: siteWordPredicate(siteWordsOfResult(result)),
    ownBrands: own === null ? [] : [own],
  };
  const ownDomains = [result.target.host];
  const global = buildSerpBrandLexicon(search.serp, { domains: ownDomains });
  const note = (map: Map<string, string[]>, key: string, value: string): void => {
    map.set(key, [...new Set([...(map.get(key) ?? []), value])]);
  };

  for (const cluster of search.clusters) {
    if (!client.has(cluster.cluster_id)) continue;
    const lexicons = [
      buildSerpBrandLexicon(
        search.serp.filter((record) => record.cluster_id === cluster.cluster_id),
        { domains: ownDomains },
      ),
      global,
    ];
    const head = wordsOf(cluster.primary_keyword).join(' ');
    for (const query of new Set([head, ...cluster.keywords.map((k) => wordsOf(k).join(' '))])) {
      const vertical = excludedVerticalOf(query);
      const brand = foreignBrandEvidenceOf(query, lexicons, options)[0];
      if (vertical === null && brand === undefined) continue;
      if (vertical !== null) out.verticalViolations.push(`${cluster.cluster_id}:${query}`);
      if (brand !== undefined) {
        out.brandViolations.push(`${cluster.cluster_id}:${query}:${brand.token}@${brand.domain}`);
      }
      const reason =
        vertical !== null ? 'head_query_excluded_vertical' : 'head_query_names_a_competitor';
      if (query === head) note(out.heads, cluster.cluster_id, reason);
      else note(out.members, cluster.cluster_id, query);
    }
  }
  return out;
}

// ── Eligibility sanity ─────────────────────────────────────────────────────────

const LOUD_LEVELS = new Set(['high', 'very_high']);

/**
 * A loud opportunity on a phrase the wording rules themselves found odd, while an obviously
 * relevant short category query sat out on the single-family blocker alone. Not proof the
 * ranking is wrong — frequency is not quality — but the shape the eligibility skew took.
 */
export function eligibilityInconsistenciesOf(result: AuditResult): string[] {
  const search = result.search_intelligence.data;
  if (search === null) return [];
  const keywordOf = new Map(
    search.keywords.flatMap((keyword) => [
      [keyword.normalized, keyword] as const,
      [keyword.query.toLowerCase(), keyword] as const,
    ]),
  );
  const clusterOf = new Map(search.clusters.map((cluster) => [cluster.cluster_id, cluster]));

  const odd = result.opportunities.filter((opportunity) => {
    if (!LOUD_LEVELS.has(opportunity.level)) return false;
    const head = keywordOf.get(opportunity.primary_keyword.toLowerCase());
    return (
      subjectWordsOf(opportunity.primary_keyword).length >=
        clusterRelevancePolicy.longHeadSubjectTerms &&
      (head?.relevance_reasons.includes('partial_overlap') ?? false)
    );
  });
  if (odd.length === 0) return [];

  const sidelined = search.clusters.filter((cluster) => {
    if (cluster.relevance.status !== 'confirmed' || cluster.relevance.recommendation_eligible) {
      return false;
    }
    const blockers = cluster.relevance.recommendation_blockers;
    const head = keywordOf.get(cluster.primary_keyword.toLowerCase());
    return (
      blockers.length === 1 &&
      blockers[0] === 'single_strong_signal' &&
      subjectWordsOf(cluster.primary_keyword).length <= 3 &&
      head?.relevance === 'relevant'
    );
  });

  return odd.flatMap((opportunity) => {
    const demand = clusterOf.get(opportunity.cluster_id)?.demand.primary_query_frequency ?? 0;
    return sidelined
      .filter((cluster) => cluster.demand.primary_query_frequency >= demand)
      .slice(0, 2)
      .map(
        (cluster) =>
          `${opportunity.id}:${opportunity.primary_keyword} > ${cluster.primary_keyword}`,
      );
  });
}

// ── Intent and the landing action ──────────────────────────────────────────────

export type IntentPartners = { shared: Set<string>; separate: Set<string> };

export function intentPartnersOf(
  relations: (Pick<SerpIntentRelation, 'cluster_a_id' | 'cluster_b_id' | 'status'> & {
    confidence?: number;
  })[],
  minConfidence: { shared: number; separate: number } = { shared: 0, separate: 0 },
): Map<string, IntentPartners> {
  const out = new Map<string, IntentPartners>();
  for (const relation of relations) {
    if (relation.status === 'insufficient_serp_evidence') continue;
    const key = relation.status === 'shared_intent' ? 'shared' : 'separate';
    if ((relation.confidence ?? 1) < minConfidence[key]) continue;
    for (const [self, other] of [
      [relation.cluster_a_id, relation.cluster_b_id],
      [relation.cluster_b_id, relation.cluster_a_id],
    ] as const) {
      const entry = out.get(self) ?? { shared: new Set<string>(), separate: new Set<string>() };
      entry[key].add(other);
      out.set(self, entry);
    }
  }
  return out;
}

/** Actions that answer one demand with more pages than one. */
export const SPLITTING_OPPORTUNITY_TYPES: ReadonlySet<string> = new Set([
  'separate_landing_intents',
  'resolve_cannibalization',
  'create_landing',
  'expand_topic',
]);

const SPLIT_WORDING = [
  /развест|разведит|разнест|разнесит|разделит|разграничит/iu,
  /отдельн\p{L}*\s+(посадочн|страниц|лендинг)/iu,
  /(^|[^\p{L}])(separate|split)([^\p{L}]|$)/iu,
];

/** A sentence that tells the site to answer one demand on different pages. */
export const proposesSplit = (text: string): boolean =>
  SPLIT_WORDING.some((pattern) => pattern.test(text));

export type IntentActionChange = { id: string; cluster_id: string; from: string; to: string };

const withType = (opportunity: SearchOpportunity, type: OpportunityType): SearchOpportunity => ({
  ...opportunity,
  type,
  effort: opportunityPolicy.effort[type],
  components: opportunity.components.map((component) =>
    component.code === 'effort'
      ? { ...component, label: opportunityPolicy.effort[type] }
      : component,
  ),
});

/**
 * An overlap becomes an action only after the SERP intent layer has spoken, and only the
 * action that layer allows: one intent — keep one page and fold the other in; two intents —
 * the pages may be told apart; nothing settled — say which page answers, move nothing. An
 * observed cannibalization keeps its own action unless the engine answers both as one.
 *
 * Merging or splitting pages is only stated on a verdict held above the intent policy's action
 * bars; below them the same overlap asks which page answers, which moves nothing.
 */
export function reconcileIntentActions(scope: {
  search: SearchIntelligenceData | null;
  opportunities: SearchOpportunity[];
}): {
  search: SearchIntelligenceData | null;
  opportunities: SearchOpportunity[];
  changes: IntentActionChange[];
} {
  const { search } = scope;
  if (search === null || search.versions.serp_intent === '') return { ...scope, changes: [] };
  const any = intentPartnersOf(search.intent_relations);
  const actionable = intentPartnersOf(search.intent_relations, {
    shared: serpIntentPolicy.actionableConfidence,
    separate: serpIntentPolicy.separationConfidence,
  });
  const changes: IntentActionChange[] = [];

  const reconcile = (opportunity: SearchOpportunity): SearchOpportunity => {
    if (
      opportunity.type !== 'separate_landing_intents' &&
      opportunity.type !== 'resolve_cannibalization'
    ) {
      return opportunity;
    }
    const strong = actionable.get(opportunity.cluster_id);
    const weak = any.get(opportunity.cluster_id);
    const to: OpportunityType | null =
      (strong?.shared.size ?? 0) > 0
        ? 'consolidate_landing'
        : opportunity.type === 'resolve_cannibalization'
          ? null
          : (weak?.shared.size ?? 0) === 0 && (strong?.separate.size ?? 0) > 0
            ? null
            : 'clarify_landing_targeting';
    if (to === null) return opportunity;
    return withType(opportunity, to);
  };

  const opportunities = scope.opportunities.map((opportunity) => {
    const next = reconcile(opportunity);
    if (next !== opportunity) {
      changes.push({
        id: opportunity.id,
        cluster_id: opportunity.cluster_id,
        from: opportunity.type,
        to: next.type,
      });
    }
    return next;
  });
  if (changes.length === 0) return { search, opportunities, changes };
  return {
    search: { ...search, opportunities: search.opportunities.map(reconcile) },
    opportunities,
    changes,
  };
}

const foldPhrase = (phrase: string): string => phrase.toLowerCase().replace(/ё/g, 'е').trim();

/** Every "split this demand" the report states about demand the SERP answers as one intent. */
export function intentActionContradictionsOf(result: AuditResult): string[] {
  const search = result.search_intelligence.data;
  if (search === null || search.versions.serp_intent === '') return [];
  const partners = intentPartnersOf(search.intent_relations);
  const shared = new Set(
    [...partners].filter(([, entry]) => entry.shared.size > 0).map(([id]) => id),
  );
  const phrases = search.clusters
    .filter((cluster) => shared.has(cluster.cluster_id))
    .flatMap((cluster) => [cluster.label, cluster.primary_keyword])
    .map(foldPhrase)
    .filter((phrase) => phrase.length >= 4);

  const out: string[] = [];
  for (const opportunity of result.opportunities) {
    if (SPLITTING_OPPORTUNITY_TYPES.has(opportunity.type) && shared.has(opportunity.cluster_id)) {
      out.push(`opportunity:${opportunity.id}:${opportunity.type}+shared_intent`);
    } else if (
      opportunity.type === 'separate_landing_intents' &&
      (partners.get(opportunity.cluster_id)?.separate.size ?? 0) === 0
    ) {
      out.push(`opportunity:${opportunity.id}:separate_without_separate_intent`);
    }
  }
  for (const priority of result.strategic_analysis.data?.priorities ?? []) {
    const text = `${priority.title} ${priority.action}`;
    if (!proposesSplit(text)) continue;
    const ids = [
      ...priority.affected_clusters,
      ...priority.evidence_refs.filter((ref) => ref.kind === 'cluster').map((ref) => ref.ref),
    ];
    const folded = foldPhrase(text);
    if (ids.some((id) => shared.has(id)) || phrases.some((phrase) => folded.includes(phrase))) {
      out.push(`priority:${priority.rank}:split+shared_intent`);
    }
  }
  return out;
}

// ── Independent evidence ───────────────────────────────────────────────────────

type ScreenProfile = Pick<CompetitorPageProfile, 'url' | 'form_count' | 'content_word_count'>;

const APP_SEGMENTS = new Set(contentPolicy.appPathSegments);

const pathSegmentsOf = (url: string): string[] => {
  try {
    return new URL(url).pathname.toLowerCase().split('/').filter(Boolean);
  } catch {
    return [];
  }
};

/** An application screen by its address alone: `/app/…`, `/editor/…`. */
export const isApplicationScreenUrl = (url: string): boolean =>
  pathSegmentsOf(url).some((segment) => APP_SEGMENTS.has(segment));

/**
 * A generator, editor or dashboard screen rather than a document with a body. A body count of
 * zero is a profile that never measured one, not a screen with no text.
 */
export const isApplicationScreen = (profile: ScreenProfile): boolean =>
  isApplicationScreenUrl(profile.url) ||
  (profile.form_count > 0 &&
    profile.content_word_count > 0 &&
    profile.content_word_count < contentPolicy.appMaxContentWords);

/**
 * Registrable domain → the family it speaks for. Two domains whose headings are largely the
 * same (normalized H2/H3 text) are one site's template on two addresses — sister
 * products on one UI kit share their legal pages word for word — and count once in any
 * cross-domain consensus. The family is named after its alphabetically first domain.
 */
export function evidenceFamiliesOf(
  profiles: readonly Pick<CompetitorPageProfile, 'domain' | 'headings' | 'is_target'>[],
): Map<string, string> {
  const headings = new Map<string, Set<string>>();
  for (const profile of profiles) {
    if (profile.is_target) continue;
    const domain = registrableDomainOf(profile.domain);
    const set = headings.get(domain) ?? new Set<string>();
    for (const heading of profile.headings) {
      if (heading.level !== 2 && heading.level !== 3) continue;
      if (subjectWordsOf(heading.text).length < contentPolicy.evidenceFamilyMinHeadingWords) {
        continue;
      }
      set.add(wordsOf(heading.text).join(' '));
    }
    headings.set(domain, set);
  }

  const domains = [...headings.keys()].sort();
  const parent = new Map(domains.map((domain) => [domain, domain] as const));
  const root = (domain: string): string => {
    let current = domain;
    while (parent.get(current) !== current) current = parent.get(current)!;
    return current;
  };
  for (const [index, a] of domains.entries()) {
    for (const b of domains.slice(index + 1)) {
      const left = headings.get(a)!;
      const right = headings.get(b)!;
      const shared = [...left].filter((text) => right.has(text)).length;
      // Overlap over the smaller set: a domain read on more pages is not less of a twin.
      const smaller = Math.min(left.size, right.size);
      if (
        shared >= contentPolicy.evidenceFamilyMinSharedHeadings &&
        smaller > 0 &&
        shared / smaller >= contentPolicy.evidenceFamilyHeadingOverlap
      ) {
        const [first, second] = [root(a), root(b)].sort();
        if (first !== second) parent.set(second!, first!);
      }
    }
  }
  return new Map(domains.map((domain) => [domain, root(domain)] as const));
}

export const familyOfDomain = (families: Map<string, string>, domain: string): string => {
  const registrable = registrableDomainOf(domain);
  return families.get(registrable) ?? registrable;
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

/**
 * Why a content gap may not be acted on: every page behind it is an application screen, the
 * pages behind it are fewer independent sources than a gap needs, or the page it would change
 * is a document of a kind the block does not belong on.
 */
export function contentGapProblems(
  gap: CompetitiveGap,
  context: {
    targetPageType: string | null;
    profileByUrl: Map<string, ScreenProfile>;
    families: Map<string, string>;
  },
): string[] {
  if (gap.provenance.scope !== 'ranking_page') return [];
  if (gap.dimension !== 'content' && gap.dimension !== 'structure') return [];

  const problems: string[] = [];
  if (
    gap.dimension === 'content' &&
    context.targetPageType !== null &&
    context.targetPageType !== 'unknown' &&
    !(contentPolicy.contentGapTargetTypes as readonly string[]).includes(context.targetPageType)
  ) {
    problems.push('target_type_not_actionable');
  }
  // The evidence list is judged only when it is the whole of what was counted; a stored gap
  // keeps at most eight URLs, and a sample says nothing about the pages left out of it.
  const complete = gap.evidence_urls.length >= Math.min(gap.competitor_present, 8);
  if (!complete) return problems;
  const documents = gap.evidence_urls.filter((url) => {
    const profile = context.profileByUrl.get(url);
    return profile === undefined ? !isApplicationScreenUrl(url) : !isApplicationScreen(profile);
  });
  if (gap.evidence_urls.length > 0 && documents.length === 0) {
    problems.push('app_screen_evidence_only');
  }
  const families = new Set(documents.map((url) => familyOfDomain(context.families, hostOf(url))));
  if (families.size < gapThresholds.minCompetitorsPresent) {
    problems.push('too_few_independent_sources');
  }
  return problems;
}

/** Every stored content gap with the reasons it may not be acted on. */
export function contentGapInvaliditiesOf(
  result: AuditResult,
): { gap: CompetitiveGap; problems: string[] }[] {
  const competitors = result.competitor_intelligence.data;
  if (competitors === null) return [];
  const profiles = competitors.competitor_profiles;
  const context = {
    profileByUrl: new Map(profiles.map((profile) => [profile.url, profile] as const)),
    families: evidenceFamiliesOf(profiles),
  };
  // The crawl's classification wins over the profile's; an unknown type is no reading at all.
  const typeOf = new Map<string, string>(
    [
      ...competitors.target_profiles.map((profile) => [profile.url, profile.page_type] as const),
      ...result.page_inventory.pages.map((page) => [page.normalized_url, page.page_type] as const),
    ].filter(([, type]) => type !== 'unknown'),
  );
  return competitors.gaps.flatMap((gap) => {
    const problems = contentGapProblems(gap, {
      ...context,
      targetPageType: gap.target_url === null ? null : (typeOf.get(gap.target_url) ?? null),
    });
    return problems.length === 0 ? [] : [{ gap, problems }];
  });
}

// ── Landing mapping ────────────────────────────────────────────────────────────

const pathLabel = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

/**
 * A client cluster mapped to a document its intent is not answered by — a blog listing for a
 * tool query — while a candidate of the right kind stood next to it, and the mapping never
 * weighed the document type (`off_intent_document` absent). That is the stronger existing
 * page ignored for a weaker target.
 */
export function landingMappingInconsistenciesOf(result: AuditResult): string[] {
  const search = result.search_intelligence.data;
  if (search === null) return [];
  const client = clientClusterIdsOf(result);
  const typeOf = new Map(
    result.page_inventory.pages.map((page) => [page.normalized_url, page.page_type] as const),
  );
  const answers = (intent: KeywordCluster['intent'], url: string | null): boolean =>
    url !== null && intentDocumentTypes[intent].includes(typeOf.get(url) ?? 'unknown');

  return search.clusters.flatMap((cluster) => {
    const landing = cluster.landing;
    if (landing === null || !client.has(cluster.cluster_id)) return [];
    if (cluster.intent === 'unknown' || cluster.intent === 'mixed') return [];
    const target =
      landing.status === 'primary'
        ? landing.primary_url
        : landing.status === 'secondary_only'
          ? (landing.secondary_urls[0] ?? null)
          : null;
    if (target === null || answers(cluster.intent, target)) return [];
    if (!landingMappingPolicy.offIntentDocumentTypes.includes(typeOf.get(target) ?? '')) return [];
    if (landing.signals.some((signal) => signal.code === 'off_intent_document')) return [];
    const alternative = [landing.runner_up_url, ...landing.secondary_urls].find(
      (url) => url !== target && answers(cluster.intent, url),
    );
    return alternative === undefined || alternative === null
      ? []
      : [`${cluster.cluster_id}:${pathLabel(target)}<${pathLabel(alternative)}`];
  });
}

// ── Core Web Vitals spread ─────────────────────────────────────────────────────

export type CwvSpread = {
  code: PerformanceMetricCode;
  measured: number;
  poor: number;
  /** Distinct templates the measured pages belong to. */
  templatesMeasured: number;
  /** Templates whose every measured page (at least `minTemplatePages`) was poor. */
  poorTemplates: string[];
  /** Poor on (almost) every measured page, or on every measured page of one template. */
  systemic: boolean;
  scope: 'site' | 'template' | 'isolated';
};

/** How far a poor lab value reaches across the measured sample. */
export function cwvSpreadOf(runs: LabRun[], code: 'lcp' | 'cls'): CwvSpread {
  const rows = runs
    .filter((run) => run.status === 'measured')
    .flatMap((run) => {
      const metric = run.metrics.find(
        (entry) => entry.code === code && entry.status === 'measured' && entry.value !== null,
      );
      return metric === undefined ? [] : [{ run, poor: metric.value! > cwvThresholds[code].poor }];
    });
  const poor = rows.filter((row) => row.poor).length;

  const byTemplate = new Map<string, { measured: number; poor: number }>();
  for (const row of rows) {
    if (row.run.template_id === null) continue;
    const entry = byTemplate.get(row.run.template_id) ?? { measured: 0, poor: 0 };
    entry.measured += 1;
    if (row.poor) entry.poor += 1;
    byTemplate.set(row.run.template_id, entry);
  }
  const poorTemplates = [...byTemplate.entries()]
    .filter(
      ([, entry]) =>
        entry.measured >= cwvSystemicPolicy.minTemplatePages && entry.poor === entry.measured,
    )
    .map(([id]) => id)
    .sort();

  const templatesMeasured = new Set(
    rows.map((row) => row.run.template_id).filter((id): id is string => id !== null),
  ).size;
  const siteWide =
    rows.length >= cwvSystemicPolicy.minMeasuredPages &&
    poor / rows.length >= cwvSystemicPolicy.minPoorShare &&
    templatesMeasured >= cwvSystemicPolicy.minTemplatesForSite;
  const scope = siteWide ? 'site' : poorTemplates.length > 0 ? 'template' : 'isolated';
  return {
    code,
    measured: rows.length,
    poor,
    templatesMeasured,
    poorTemplates,
    systemic: scope !== 'isolated',
    scope,
  };
}

// ── Final filter ───────────────────────────────────────────────────────────────

const ownBrandsOf = (result: AuditResult): string[] => {
  const label = domainBrandLabel(result.target.host);
  return label === null ? [] : [label];
};

export const foreignBrandsOfResult = (result: AuditResult): string[] => {
  const own = new Set(ownBrandsOf(result));
  const domains = [
    ...(result.competitor_intelligence.data?.candidates ?? []).map((entry) => entry.domain),
    ...(result.competitor_intelligence.data?.competitor_profiles ?? [])
      .filter((profile) => !profile.is_target)
      .map((profile) => profile.domain),
  ];
  return [
    ...new Set(
      domains
        .map(domainBrandLabel)
        .filter((label): label is string => label !== null && !own.has(label)),
    ),
  ];
};

export const brandContextOf = (result: AuditResult): BrandContext => ({
  foreignBrands: foreignBrandsOfResult(result),
  ownBrands: ownBrandsOf(result),
});

const CWV_FINDING_CODES = { lcp: 'PERFORMANCE.LCP.SLOW', cls: 'PERFORMANCE.CLS.HIGH' } as const;

/** A lab-only CWV finding stated for the site when every poor page it measured is one template. */
export function cwvScopeOverclaimsOf(
  result: AuditResult,
): { findingId: string; code: 'lcp' | 'cls'; templateId: string | null }[] {
  const runs = result.performance.data?.lab.runs ?? [];
  return (['lcp', 'cls'] as const).flatMap((code) => {
    const finding = result.findings.find((entry) => entry.code === CWV_FINDING_CODES[code]);
    if (finding === undefined || finding.scope.type !== 'site') return [];
    if (finding.facts.some((fact) => fact.code.startsWith('performance.field_'))) return [];
    const spread = cwvSpreadOf(runs, code);
    if (spread.scope === 'site' || spread.poor < cwvSystemicPolicy.minMeasuredPages) return [];
    const poorTemplates = new Set(
      runs
        .filter((run) =>
          run.metrics.some(
            (metric) =>
              metric.code === code &&
              metric.value !== null &&
              metric.value > cwvThresholds[code].poor,
          ),
        )
        .map((run) => run.template_id),
    );
    if (poorTemplates.size !== 1) return [];
    return [{ findingId: finding.id, code, templateId: [...poorTemplates][0] ?? null }];
  });
}

/**
 * Whatever the gates flag is also taken out of what the renderer will print: a Title with
 * `https` in it becomes "refine, no wording", a UI label stops being a block, a non-question
 * stops being a question, a "new page" or "split" the search data contradicts is not stated,
 * a foreign brand or excluded-vertical query stops being a client's target, a content gap with
 * no independent document behind it is not commissioned, and a CWV problem proven on one
 * template is not called site-wide. The gate result keeps the record of what was caught.
 */
export function withholdUnsafeRecommendations(input: AuditResult): AuditResult {
  // The measurement guard runs first: everything below reasons over the analysis text, and a
  // sentence the measurements refute must not be there to reason over.
  const result = withholdContradictedClaims(input);
  const brands = brandContextOf(result);
  const unsafe = unsafeClientSemanticsOf(result);
  const intent = reconcileIntentActions({
    search: result.search_intelligence.data,
    opportunities: result.opportunities,
  });
  const reconciled = dropNewLandingContradictions({
    search: intent.search,
    competitors: result.competitor_intelligence.data,
    opportunities: intent.opportunities,
  });
  const invalidGaps = new Set(contentGapInvaliditiesOf(result).map((entry) => entry.gap.id));
  const clusterOf = new Map(
    (result.search_intelligence.data?.clusters ?? []).map((cluster) => [
      cluster.cluster_id,
      cluster,
    ]),
  );
  // An opportunity outlives its cluster's verdict only in an audit written before the verdict
  // existed; on anything newer a rejected or non-actionable head is not an opportunity.
  const keepOpportunity = (opportunity: SearchOpportunity): boolean =>
    !unsafe.heads.has(opportunity.cluster_id) &&
    !isUnsupportedCluster(clusterOf.get(opportunity.cluster_id));
  const keepGap = (gap: CompetitiveGap): boolean =>
    !invalidGaps.has(gap.id) &&
    !(gap.cluster_ids.length > 0 && gap.cluster_ids.every((id) => unsafe.heads.has(id)));

  const landing = {
    opportunities: reconciled.opportunities.filter(keepOpportunity),
    search:
      reconciled.search === null
        ? null
        : (() => {
            const opportunities = reconciled.search.opportunities.filter(keepOpportunity);
            const clusters = reconciled.search.clusters.map((cluster) => {
              const heads = unsafe.heads.get(cluster.cluster_id);
              const members = new Set(unsafe.members.get(cluster.cluster_id) ?? []);
              if (heads === undefined && members.size === 0) return cluster;
              return {
                ...cluster,
                keywords: cluster.keywords.filter((k) => !members.has(wordsOf(k).join(' '))),
                representative_queries: cluster.representative_queries.filter(
                  (query) => !members.has(wordsOf(query).join(' ')),
                ),
                ...(heads === undefined
                  ? {}
                  : {
                      opportunity_id: null,
                      relevance: {
                        ...cluster.relevance,
                        recommendation_eligible: false,
                        recommendation_blockers: [
                          ...new Set([...cluster.relevance.recommendation_blockers, ...heads]),
                        ],
                      },
                    }),
              };
            });
            return {
              ...reconciled.search,
              opportunities,
              clusters,
              summary: {
                ...reconciled.search.summary,
                clusters_recommendation_eligible: clusters.filter(
                  (cluster) => cluster.relevance.recommendation_eligible,
                ).length,
                opportunities_high: opportunities.filter((opportunity) =>
                  LOUD_LEVELS.has(opportunity.level),
                ).length,
              },
            };
          })(),
    competitors:
      reconciled.competitors === null
        ? null
        : (() => {
            const gaps = reconciled.competitors.gaps.filter(keepGap);
            return {
              ...reconciled.competitors,
              gaps,
              summary: {
                ...reconciled.competitors.summary,
                gaps_total: gaps.length,
                gaps_high: gaps.filter((gap) => gap.severity === 'high').length,
              },
            };
          })(),
  };

  const contradictedRanks = new Set(
    intentActionContradictionsOf({
      ...result,
      search_intelligence: { ...result.search_intelligence, data: landing.search },
      opportunities: landing.opportunities,
    })
      .filter((entry) => entry.startsWith('priority:'))
      .map((entry) => Number(entry.split(':')[1])),
  );
  const analysis = result.strategic_analysis.data;
  const strategic =
    analysis === null || contradictedRanks.size === 0
      ? result.strategic_analysis
      : {
          ...result.strategic_analysis,
          data: {
            ...analysis,
            priorities: analysis.priorities.filter(
              (priority) => !contradictedRanks.has(priority.rank),
            ),
          },
        };

  const narrowed = new Map(
    cwvScopeOverclaimsOf(result).map((entry) => [entry.findingId, entry.templateId] as const),
  );
  const findings =
    narrowed.size === 0
      ? result.findings
      : result.findings.map((finding) => {
          if (!narrowed.has(finding.id)) return finding;
          const templateId = narrowed.get(finding.id) ?? null;
          return {
            ...finding,
            scope: {
              ...finding.scope,
              type: templateId === null ? ('url' as const) : ('template' as const),
              ...(templateId === null ? {} : { template_id: templateId }),
            },
          };
        });

  const content = result.content.data;
  const pages = (content?.pages ?? []).map((page) => {
    if (page.plan === null) return page;
    const withhold = <T extends NonNullable<typeof page.plan>['title']>(entry: T): T =>
      entry === null ||
      entry.action !== 'replace' ||
      entry.value === null ||
      unsafeWordingReasons(entry.value, brands).length === 0
        ? entry
        : {
            ...entry,
            action: 'refine',
            value: null,
            source_codes: [],
            reason_code: 'evidence_insufficient_for_wording',
            risk_codes: [...entry.risk_codes, 'proposed_wording_unsafe'],
          };
    // Unsafe wording is judged on the string that was proposed; retargeting then judges what the
    // entry asks of the page, so a page is never renamed after demand of another intent.
    const worded = {
      ...page,
      plan: { ...page.plan, title: withhold(page.plan.title), h1: withhold(page.plan.h1) },
    };
    const retargeted = withholdPageRetargeting(result, worded) ?? worded.plan;
    return {
      ...page,
      plan: {
        ...retargeted,
        blocks_to_add: page.plan.blocks_to_add.filter(
          (block) =>
            block.present_on >= contentPolicy.minSubtopicDomains &&
            subtopicLabelRejections(block.topic).length === 0,
        ),
        questions_to_answer: page.plan.questions_to_answer.filter((question) =>
          isAnswerableQuestion(question.text),
        ),
      },
    };
  });

  return {
    ...result,
    findings,
    opportunities: landing.opportunities,
    search_intelligence: { ...result.search_intelligence, data: landing.search },
    competitor_intelligence: { ...result.competitor_intelligence, data: landing.competitors },
    strategic_analysis: strategic,
    content: content === null ? result.content : { ...result.content, data: { ...content, pages } },
  };
}
