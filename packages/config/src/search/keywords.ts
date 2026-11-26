/**
 * Query processing policy. Normalization deliberately stops short of stemming: "купить"
 * and "бесплатно" separate two different intents, and a stemmer that folds them together
 * destroys the very distinction the audit is about (CP3 § 10).
 */
export const NORMALIZATION_VERSION = 'query_norm@1';
export const RELEVANCE_VERSION = 'query_relevance@5';
export const CLUSTER_RELEVANCE_VERSION = 'cluster_relevance@5';
export const INTENT_VERSION = 'query_intent@1';
export const CLUSTERING_VERSION = 'keyword_cluster@1';

export type NormalizationPolicy = {
  version: string;
  /**
   * Yandex treats `ё` and `е` as the same letter and Wordstat returns both spellings, so the
   * normalized form folds `ё → е`. The original string is kept next to it, never replaced.
   */
  foldYo: boolean;
  /** Latin `c/e/o/p/a/x` inside an otherwise Cyrillic word are folded to their Cyrillic twin. */
  foldLookalikes: boolean;
  minTokenLength: number;
  /** Function words that carry no topic. Modifiers that change intent are NOT in this list. */
  stopWords: string[];
  /** Tokens that must survive normalization because they define the intent of a query. */
  meaningfulModifiers: string[];
  /**
   * The subset of `meaningfulModifiers` that qualifies an offer rather than naming what the
   * offer is about: price, availability, geography, "for beginners". They shape intent, so
   * normalization keeps them, but they never identify a subject — "красивые позы для фото"
   * and "нейросеть для видео" share "для" and are about different things. Every layer that
   * asks "is this the same subject?" must ignore them (query_relevance@2, landing_map@2).
   */
  functionModifiers: string[];
};

export const normalizationPolicy: NormalizationPolicy = {
  version: NORMALIZATION_VERSION,
  foldYo: true,
  foldLookalikes: true,
  minTokenLength: 2,
  stopWords: [
    'и',
    'в',
    'во',
    'на',
    'с',
    'со',
    'о',
    'об',
    'от',
    'до',
    'за',
    'из',
    'к',
    'ко',
    'по',
    'при',
    'у',
    'же',
    'ли',
    'бы',
    'а',
    'но',
    'что',
    'как',
    'это',
    'этот',
    'эта',
    'the',
    'a',
    'an',
    'of',
    'for',
    'to',
    'in',
    'on',
    'and',
    'or',
  ],
  meaningfulModifiers: [
    'купить',
    'заказать',
    'цена',
    'цены',
    'стоимость',
    'сколько',
    'дешево',
    'дешевые',
    'бесплатно',
    'бесплатный',
    'бесплатная',
    'онлайн',
    'скачать',
    'без',
    'регистрации',
    'отзывы',
    'сравнение',
    'лучший',
    'лучшие',
    'топ',
    'рейтинг',
    'какой',
    'какая',
    'для',
    'бизнеса',
    'детей',
    'мужчин',
    'женщин',
    'начинающих',
    'москва',
    'спб',
    'рядом',
    'near',
    'адрес',
    'фото',
    'видео',
    'нейросеть',
    'нейросетью',
    'ии',
    'ai',
    'генератор',
    'генерация',
    'сделать',
    'создать',
    'оживить',
    'сгенерировать',
    'обработать',
    'улучшить',
  ],
  functionModifiers: [
    'купить',
    'заказать',
    'цена',
    'цены',
    'стоимость',
    'сколько',
    'дешево',
    'дешевые',
    'бесплатно',
    'бесплатный',
    'бесплатная',
    'онлайн',
    'скачать',
    'без',
    'регистрации',
    'отзывы',
    'сравнение',
    'лучший',
    'лучшие',
    'топ',
    'рейтинг',
    'какой',
    'какая',
    'для',
    'бизнеса',
    'детей',
    'мужчин',
    'женщин',
    'начинающих',
    'москва',
    'спб',
    'рядом',
    'near',
    'адрес',
  ],
};

export type RelevancePolicy = {
  version: string;
  /**
   * Share of a query's content tokens that must be known site vocabulary to be RELEVANT.
   * Strictly more than half, not exactly half: on a photo product every query contains
   * "фото", and a 0.5 threshold let "очки фото" and "фото красивых девушек" through as
   * relevant — one shared generic word is not a shared subject. Two words out of three still
   * qualifies, which is what an ordinary long-tail query looks like.
   */
  relevantOverlap: number;
  /** Below this the query is IRRELEVANT; between the two it is AMBIGUOUS. */
  irrelevantOverlap: number;
  /**
   * Share of the site's own pages a term must appear on (title/H1) before it counts as a
   * HEAD term — a word this site says everywhere, which therefore discriminates nothing.
   * "фото" is on 76% of a photo product's pages: a query that shares only that word has not
   * been shown to be about the product (query_relevance@2).
   */
  headTermPageShare: number;
  /**
   * Distinct site-vocabulary tokens a query must match when none of them is distinctive.
   * One generic word is a coincidence; two of the site's own words together are a subject.
   */
  minGenericMatches: number;
  /**
   * Shortest head term that may claim a query's word as its own derivation. "фотография" is
   * the site's head term "фото" with an ending, and must be read as generic rather than as a
   * rare match on some other page's "фотографий" — but a three-letter stem would swallow
   * unrelated words, so the folding starts at four characters.
   */
  headTermMinLength: number;
  /**
   * Queries containing one of these are dropped whatever the overlap: they are about a
   * named third party or a marketplace, not about the audited site's topic.
   *
   * query_relevance@3: the veto is skipped for a word the audited site claims as its own
   * subject. The list assumes the site is not a job board, a lender or a download portal,
   * and on the sites where that assumption is false it deleted every query they exist to
   * answer. A site that says "вакансии" in its own topics is allowed to be about vacancies.
   */
  negativeTokens: string[];
  /**
   * Characters that must match before two words count as inflections of one another. Five is
   * long enough that "нейросеть"/"нейросетью" fold together while "очки"/"онлайн" do not.
   */
  inflectionPrefixLength: number;
  /** A query whose script is not the audit language's script is a language mismatch. */
  enforceScript: boolean;
  /** Ceiling on keywords kept per audit after filtering. */
  maxKeywords: number;
};

export const relevancePolicy: RelevancePolicy = {
  version: RELEVANCE_VERSION,
  relevantOverlap: 0.6,
  irrelevantOverlap: 0.2,
  headTermPageShare: 0.6,
  minGenericMatches: 2,
  headTermMinLength: 4,
  negativeTokens: [
    'порно',
    'porn',
    'xxx',
    'ставки',
    'казино',
    'букмекер',
    'кредит',
    'займ',
    'торрент',
    'скачать',
    'взлом',
    'кряк',
    'crack',
    'apk',
    'мод',
    'вакансии',
    'работа',
    'резюме',
    'зарплата',
  ],
  inflectionPrefixLength: 5,
  enforceScript: true,
  maxKeywords: 4000,
};

/**
 * Cluster confirmation. Keyword relevance answers "could this phrase be about the site";
 * confirmation answers the far stronger question the report actually acts on — "is this
 * cluster demonstrably about the product this site sells". Demand is deliberately absent
 * from every input below: a big Wordstat number is a reason to prioritise a confirmed
 * cluster, never a reason to believe an unconfirmed one (CP3 § 11, polish § 2).
 */
export const CLUSTER_RELEVANCE_STATUSES = ['confirmed', 'ambiguous', 'rejected'] as const;
export type ClusterRelevanceStatus = (typeof CLUSTER_RELEVANCE_STATUSES)[number];

export type ClusterRelevancePolicy = {
  version: string;
  /**
   * Weight of each confirmation signal. They are independent observations, so they add up;
   * no single weak signal reaches `confirmAt` on its own.
   */
  weights: {
    /** The head query matched the site vocabulary on a distinctive (non-head) term. */
    distinctive_term_match: number;
    /** The head query reproduces one of the site's stated topics. */
    topic_match: number;
    /** A page of the site maps to the cluster confidently and without a subject conflict. */
    landing_confident: number;
    /** The audited site was actually found in the checked result page. */
    serp_site_present: number;
    /** The cluster's results overlap the results of clusters already confirmed. */
    serp_neighbour_overlap: number;
    /** The head phrase is a literal expansion of a seed, not a Wordstat association. */
    seed_substring_expansion: number;
    /** The deterministic intent came out stated rather than unknown/mixed. */
    stated_intent: number;
    /** Most of the cluster's members passed keyword relevance on their own. */
    member_relevance: number;
    /** The head query matched the site vocabulary on two or more generic terms. */
    generic_term_match: number;
    /** A model read the head query against the site's topics and called it relevant. */
    model_confirmed_relevance: number;
  };
  /**
   * Which signals are one piece of evidence. A distinctive word and a stated topic are both read
   * off the query's wording, so together they are one observation seen twice; a landing, a
   * result page and a model reading the query are each a different one (cluster_relevance@3).
   */
  evidenceFamilies: Record<string, readonly string[]>;
  /**
   * A head built only from the site's own vocabulary and reproducing one of its topics is the
   * site naming its own subject — the lexical family then counts as this many.
   */
  completeLexicalFamilyWeight: number;
  /**
   * A head with at least this many subject terms, fewer than `longHeadVocabularyShare` of them
   * the site's own words, is an unnatural phrase ("архив с местами улучшенной картинкой
   * нейросети"): it may stay market evidence, never an action.
   */
  longHeadSubjectTerms: number;
  longHeadVocabularyShare: number;
  /** Signals strong enough that at least one of them must be present to confirm. */
  strongSignals: string[];
  /** Confidence at or above which a cluster is CONFIRMED. */
  confirmAt: number;
  /** Below this the cluster is REJECTED rather than left ambiguous. */
  rejectBelow: number;
  /**
   * Confidence a cluster whose intent is unknown or mixed must reach instead of `confirmAt`.
   * An unstated intent plus weak product evidence is exactly the combination that produced
   * "create a landing page for «фотография это»", so it is held to a higher bar.
   */
  confirmAtUnknownIntent: number;
  /**
   * Confidence at or above which a confirmed cluster may produce a recommendation.
   * `cluster_relevance@2`: it used to equal `confirmAt`, which made the second gate a
   * restatement of the first — every confirmed cluster on all three RC audits was also
   * recommendation-eligible, so the gate decided nothing.
   */
  recommendationConfidence: number;
  /** The same bar for a cluster whose intent came out unknown or mixed. */
  recommendationConfidenceUnknownIntent: number;
  /**
   * Independent evidence families a cluster needs before it may become an action. Confirmation
   * asks for one strong signal — enough to call the semantics this site's own. Recommending
   * asks for two families, because two wording signals are one observation, and a shared word
   * is not a page worth building or rewriting.
   */
  recommendationEvidenceFamilies: number;
  /** Share of a cluster's keywords that must be `relevant` for `member_relevance`. */
  memberRelevanceShare: number;
  /** Containment of the head query in a site topic that counts as `topic_match`. */
  topicContainment: number;
  /** Shared Top-N domains with a confirmed cluster that count as `serp_neighbour_overlap`. */
  neighbourOverlap: number;
};

export const clusterRelevancePolicy: ClusterRelevancePolicy = {
  version: CLUSTER_RELEVANCE_VERSION,
  weights: {
    distinctive_term_match: 0.34,
    topic_match: 0.3,
    landing_confident: 0.3,
    serp_site_present: 0.4,
    serp_neighbour_overlap: 0.14,
    seed_substring_expansion: 0.16,
    stated_intent: 0.12,
    member_relevance: 0.12,
    generic_term_match: 0.16,
    model_confirmed_relevance: 0.2,
  },
  strongSignals: [
    'distinctive_term_match',
    'topic_match',
    'landing_confident',
    'serp_site_present',
  ],
  evidenceFamilies: {
    lexical: ['distinctive_term_match', 'topic_match'],
    landing: ['landing_confident'],
    serp: ['serp_site_present', 'serp_neighbour_overlap'],
    model: ['model_confirmed_relevance'],
  },
  completeLexicalFamilyWeight: 2,
  longHeadSubjectTerms: 5,
  longHeadVocabularyShare: 0.5,
  confirmAt: 0.5,
  rejectBelow: 0.12,
  confirmAtUnknownIntent: 0.62,
  recommendationConfidence: 0.7,
  recommendationConfidenceUnknownIntent: 0.8,
  recommendationEvidenceFamilies: 2,
  memberRelevanceShare: 0.5,
  topicContainment: 0.6,
  neighbourOverlap: 0.3,
};

export const SEARCH_INTENTS = [
  'informational',
  'commercial',
  'transactional',
  'navigational',
  'tool_action',
  'local',
  'mixed',
  'unknown',
] as const;
export type SearchIntent = (typeof SEARCH_INTENTS)[number];

export type IntentPolicy = {
  version: string;
  /** Token → intent. A query matching several gets `mixed` unless one rule dominates. */
  markers: Record<Exclude<SearchIntent, 'mixed' | 'unknown'>, string[]>;
  /** Rank used when several intents match: the first one wins the tie. */
  precedence: SearchIntent[];
};

export const intentPolicy: IntentPolicy = {
  version: INTENT_VERSION,
  markers: {
    transactional: [
      'купить',
      'заказать',
      'оформить',
      'оплатить',
      'подписка',
      'тариф',
      'тарифы',
      'цена',
      'цены',
      'стоимость',
      'сколько стоит',
      'промокод',
      'скидка',
    ],
    commercial: [
      'лучший',
      'лучшие',
      'топ',
      'рейтинг',
      'сравнение',
      'отзывы',
      'обзор',
      'аналог',
      'аналоги',
      'альтернатива',
      'какой выбрать',
      'какая лучше',
      'сервис',
      'сервисы',
    ],
    tool_action: [
      'сделать',
      'создать',
      'сгенерировать',
      'генератор',
      'генерация',
      'оживить',
      'оживление',
      'обработать',
      'улучшить',
      'убрать фон',
      'конвертировать',
      'перевести',
      'нарисовать',
      'написать',
      'редактор',
      'онлайн',
      'бесплатно',
      'без регистрации',
    ],
    informational: [
      'что такое',
      'как',
      'почему',
      'зачем',
      'инструкция',
      'гайд',
      'guide',
      'пример',
      'примеры',
      'значение',
      'отличие',
      'своими руками',
      'можно ли',
    ],
    navigational: ['официальный сайт', 'вход', 'войти', 'личный кабинет', 'логин', 'app store'],
    local: ['москва', 'спб', 'санкт-петербург', 'рядом', 'адрес', 'на карте', 'недалеко'],
  },
  // A query that both names a tool action and a price is a buying query first.
  precedence: [
    'transactional',
    'tool_action',
    'commercial',
    'local',
    'navigational',
    'informational',
  ],
};

export type ClusteringPolicy = {
  version: string;
  /** Token-similarity above which a query joins a cluster. */
  joinSimilarity: number;
  /** Similarity between two cluster heads above which the clusters merge. */
  mergeSimilarity: number;
  /** Share of shared Top-N domains that makes two SERPs the same result set. */
  serpOverlapMerge: number;
  /** Below this the SERP says two queries are *not* the same intent, blocking a lexical merge. */
  serpOverlapSplit: number;
  maxClusterSize: number;
  maxClusters: number;
  /** Two queries never share a cluster when their deterministic intents genuinely conflict. */
  separateIntents: boolean;
};

export const clusteringPolicy: ClusteringPolicy = {
  version: CLUSTERING_VERSION,
  joinSimilarity: 0.45,
  mergeSimilarity: 0.6,
  serpOverlapMerge: 0.5,
  serpOverlapSplit: 0.1,
  maxClusterSize: 400,
  maxClusters: 120,
  separateIntents: true,
};
