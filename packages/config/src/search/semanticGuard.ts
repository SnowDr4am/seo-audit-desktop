/**
 * The words that can never make a phrase this site's subject, and the lines past which a
 * rule-based verdict has to be checked by somebody else. One lexicon for all three layers —
 * seeds, relevance, the final quality gates — so they cannot disagree about what "чтобы" is.
 *
 * `normalizationPolicy.stopWords` is deliberately left alone: it decides tokenization and
 * cluster identity, and widening it would renumber every stored cluster.
 */
export const SEMANTIC_GUARD_VERSION = 'semantic_guard@2';

export type ExcludedVertical = {
  id: string;
  /** Whole tokens. */
  words: string[];
  /** Word starts; long enough that no ordinary word of a product query begins with one. */
  stems: string[];
  /** Runs of whole tokens. */
  phrases: string[];
};

export type SemanticGuardPolicy = {
  version: string;
  /** Conjunctions, pronouns, particles and linking adverbs: a query of these is about nothing. */
  functionWords: string[];
  /**
   * Word starts of verbs general enough to follow any object. "создать" alone is the Wordstat
   * head of every "создать X" on the internet; with its object ("создать фото") it is demand.
   */
  genericVerbStems: string[];
  /** Whole-word generic verbs where a stem would swallow unrelated words. */
  genericVerbWords: string[];
  /** Offer qualifiers not in `normalizationPolicy.functionModifiers` (mostly English). */
  qualifierWords: string[];
  /** Tokens that only ever appear in a query because somebody pasted an address. */
  urlTokens: string[];
  /** Top-level domains read as "domain-like" after a dot. */
  domainSuffixes: string[];
  /**
   * Brands that are never the audited site's own subject. Only a floor: a competitor seen in a
   * checked result page is recognised from its domain, and a navigational query from its intent.
   */
  knownForeignBrands: string[];
  /**
   * Demand no product site is ever asked to serve, however many words it shares with the
   * site: "ai porno photo" has "ai" and "photo" in common with a photo editor and nothing
   * else. Kept apart from the stop words — it is a vertical, not grammar.
   */
  excludedVerticals: ExcludedVertical[];
  /**
   * When a query token is somebody else's product, read off the result pages the audit already
   * holds. An unknown word alone is never enough: the engine has to show a site that goes by it.
   */
  serpBrandEvidence: {
    minTokenLength: number;
    /** What a product domain adds to its name: `topaz` + `labs`, `muke` + `ai`. */
    brandSuffixes: string[];
    /** Titles that must carry the token before its concentration on one site is judged. */
    minTitleMentions: number;
    /** Share of those titles one registrable domain must hold for the token to be its name. */
    dominantDomainShare: number;
    /**
     * Share of all result domains whose titles use the token above which it is a common word
     * of the market ("image", "редактор"), not anybody's name.
     */
    maxGenericDomainShare: number;
    /**
     * Other domains that may title with the word when the named domain itself does not
     * (evoto.ai with an empty title). More, and the word is shared vocabulary.
     */
    maxOtherTitleDomains: number;
  };
};

export const semanticGuardPolicy: SemanticGuardPolicy = {
  version: SEMANTIC_GUARD_VERSION,
  functionWords: [
    'чтобы',
    'если',
    'или',
    'либо',
    'также',
    'тоже',
    'только',
    'даже',
    'уже',
    'еще',
    'очень',
    'можно',
    'нельзя',
    'который',
    'которая',
    'которое',
    'которые',
    'свой',
    'своя',
    'свое',
    'свои',
    'мой',
    'моя',
    'мое',
    'мои',
    'твой',
    'наш',
    'наша',
    'ваш',
    'ваша',
    'ваше',
    'ваши',
    'вы',
    'мы',
    'он',
    'она',
    'оно',
    'они',
    'ты',
    'их',
    'его',
    'ее',
    'ему',
    'им',
    'нам',
    'вам',
    'вас',
    'нас',
    'себя',
    'себе',
    'этого',
    'этой',
    'этом',
    'эти',
    'этих',
    'тот',
    'та',
    'те',
    'то',
    'там',
    'тут',
    'здесь',
    'где',
    'когда',
    'куда',
    'почему',
    'зачем',
    'чем',
    'кто',
    'так',
    'вот',
    'ну',
    'да',
    'нет',
    'вообще',
    'просто',
    'сам',
    'сама',
    'само',
    'сами',
    'самый',
    'самая',
    'самое',
    'каждый',
    'любой',
    'другой',
    'вся',
    'всех',
    'всего',
    'чего',
    'кого',
    'него',
    'нее',
    'них',
    'между',
    'через',
    'после',
    'перед',
    'над',
    'под',
    'про',
    'около',
    'вместо',
    'ради',
    'будет',
    'быть',
    'был',
    'была',
    'были',
    'есть',
    'настоящему',
    'типа',
    'например',
    'сейчас',
    'теперь',
    'потом',
    'тогда',
    'всегда',
    'никогда',
    'иногда',
    'более',
    'менее',
    'много',
    'мало',
    'лишь',
    'почти',
    'совсем',
    'ли',
    'же',
    'бы',
    'that',
    'this',
    'these',
    'those',
    'it',
    'its',
    'with',
    'from',
    'by',
    'as',
    'at',
    'be',
    'been',
    'are',
    'was',
    'were',
    'will',
    'can',
    'could',
    'so',
    'if',
    'but',
    'not',
    'no',
    'yes',
    'just',
    'very',
    'also',
    'only',
    'even',
    'there',
    'here',
    'then',
    'than',
    'into',
    'which',
    'who',
    'when',
    'where',
    'me',
    'he',
    'she',
    'they',
    'them',
    'us',
    'their',
    'his',
    'her',
  ],
  genericVerbStems: [
    'созда',
    'сдела',
    'делат',
    'делаю',
    'получ',
    'исполь',
    'найти',
    'найди',
    'наход',
    'смотре',
    'посмотр',
    'узнат',
    'узнай',
    'хотет',
    'хочу',
    'нажми',
    'нажат',
    'перейд',
    'перейт',
    'загруз',
    'выбрат',
    'выбери',
    'начат',
    'начни',
    'попроб',
    'добав',
  ],
  genericVerbWords: [
    'create',
    'creates',
    'creating',
    'created',
    'make',
    'makes',
    'making',
    'made',
    'get',
    'gets',
    'getting',
    'use',
    'uses',
    'using',
    'used',
    'do',
    'doing',
    'find',
    'see',
    'try',
    'start',
    'go',
    'click',
    'upload',
    'choose',
    'select',
  ],
  qualifierWords: ['free', 'online', 'best', 'top', 'cheap', 'new', 'app'],
  urlTokens: ['http', 'https', 'www'],
  domainSuffixes: [
    'com',
    'net',
    'org',
    'ru',
    'io',
    'ai',
    'app',
    'co',
    'me',
    'info',
    'biz',
    'pro',
    'dev',
    'su',
    'рф',
    'uk',
    'de',
    'by',
    'kz',
    'ua',
    'xyz',
    'online',
    'site',
    'store',
    'tech',
    'tv',
    'us',
    'eu',
    'cc',
  ],
  knownForeignBrands: [
    'canva',
    'fotor',
    'picsart',
    'photoshop',
    'lightroom',
    'remini',
    'lensa',
    'midjourney',
    'ezremove',
    'ezenhancer',
    'photoroom',
    'pixlr',
    'snapseed',
    'facetune',
    'faceapp',
    'kandinsky',
    'шедеврум',
    'shedevrum',
  ],
  excludedVerticals: [
    {
      id: 'adult',
      words: [
        'adult',
        'nfsw',
        'nude',
        'nudes',
        'nudity',
        'nudify',
        'naked',
        'nsfw',
        'nswf',
        'xxx',
        'sex',
        'sexy',
        'hentai',
        'секс',
        'хентай',
        'голая',
        'голые',
        'голый',
        'голых',
        'откровенное',
        'откровенного',
        'откровенные',
        'откровенных',
        'откровенная',
        'откровенной',
        'откровенный',
      ],
      stems: [
        'porn',
        'порн',
        'undress',
        'deepnude',
        'эротик',
        'эротич',
        'обнажен',
        'раздева',
        'раздеть',
        'сексуальн',
        'интимн',
      ],
      phrases: ['без цензуры', 'no censorship', 'uncensored'],
    },
  ],
  serpBrandEvidence: {
    minTokenLength: 3,
    brandSuffixes: [
      'ai',
      'app',
      'apps',
      'labs',
      'lab',
      'hq',
      'io',
      'pro',
      'studio',
      'tech',
      'soft',
    ],
    minTitleMentions: 3,
    dominantDomainShare: 0.6,
    maxGenericDomainShare: 0.2,
    maxOtherTitleDomains: 2,
  },
};

export const DEMAND_OUTLIER_VERSION = 'demand_outlier@1';

export type DemandOutlierPolicy = {
  version: string;
  /** Keywords below which the distribution says nothing about what "normal" demand is. */
  minSample: number;
  /**
   * Orders of magnitude above the median a frequency must sit. "чтобы" at 25.7 M against a
   * photo product's median of a few hundred is five orders up; a real head term is one or two.
   */
  minOrdersAboveMedian: number;
  /** Robust z-score (median/MAD over log10) that must also be exceeded. */
  minRobustZ: number;
};

export const demandOutlierPolicy: DemandOutlierPolicy = {
  version: DEMAND_OUTLIER_VERSION,
  minSample: 8,
  minOrdersAboveMedian: 2,
  minRobustZ: 3.5,
};
