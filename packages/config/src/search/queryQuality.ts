/**
 * What kind of phrase a query is, decided before it may shape a cluster, a landing or a task.
 * Relevance answers "does it share the site's words"; this answers "is it the kind of phrase a
 * product page can be optimized for at all". A lyric line, a film title, a UI string cut off
 * mid-sentence and an adult query all share words with a photo product, and none of them is its
 * demand however large the Wordstat number next to it.
 */
export const QUERY_QUALITY_VERSION = 'query_quality@1';

export const QUERY_QUALITY_CLASSES = [
  /** Positive evidence that the phrase is about what the site sells. */
  'product_relevant',
  /** A reading query about the site's own subject. */
  'informational_relevant',
  'navigational',
  /** Film, series, song, book, game: the result page is about a work, not a tool. */
  'entertainment_media',
  /** Names something the site never mentions, with no evidence it is the same subject. */
  'unrelated_entity',
  'adult_explicit',
  /** Interface copy: a button, a caption, a sentence addressed to the user. */
  'ui_fragment',
  /** A clause or a line of text rather than a search for a thing. */
  'sentence_fragment',
  'boilerplate',
  'malformed',
  /** Nothing argues against it and nothing positive ties it to the product. */
  'ambiguous',
] as const;
export type QueryQualityClass = (typeof QUERY_QUALITY_CLASSES)[number];

/** Classes a recommendation may be built on. Everything else stays research data. */
export const ACTIONABLE_QUERY_CLASSES: readonly QueryQualityClass[] = [
  'product_relevant',
  'informational_relevant',
];

/** Classes that never shape a cluster: removed before clustering, kept as rejected evidence. */
export const BLOCKING_QUERY_CLASSES: readonly QueryQualityClass[] = [
  'entertainment_media',
  'adult_explicit',
  'ui_fragment',
  'sentence_fragment',
  'boilerplate',
  'malformed',
];

export const SERP_CONTENT_CLASSES = [
  /** Tools, services and product pages answer the query. */
  'product_tool',
  /** Articles, reviews and ratings about the product category. */
  'category_content',
  'entertainment_media',
  'adult_explicit',
  /** No kind of answer dominates. */
  'mixed',
  'not_measured',
] as const;
export type SerpContentClass = (typeof SERP_CONTENT_CLASSES)[number];

export type QueryQualityPolicy = {
  version: string;
  /**
   * Personal pronouns. A search for a tool names the thing and what to do with it; "на которой
   * меня нет" or "для меня нет тебя прекрасней" is somebody quoting a text. Possessives ("мои
   * фото", "ваше фото") are deliberately absent: they are ordinary product wording.
   */
  personalPronouns: string[];
  /**
   * Words a search phrase does not end on. A phrase ending in one is a cut: "these are photos
   * from your", "photoshoot from your", "фото для".
   */
  danglingEndWords: string[];
  /** Words a search phrase does not start with; same reason. */
  danglingStartWords: string[];
  /** Openers of a sentence addressed to somebody: interface copy rather than a query. */
  sentenceOpeners: string[];
  /** Standalone tokens that mark age-restricted demand: "ии видео 18", "фото 18+". */
  ageMarkers: string[];
  /**
   * Word starts that fold a compound into its parts for matching only: "фоторедактор" is
   * "фото" + "редактор" to anybody reading it, and a page titled «AI-редактирование фото»
   * answers it. Identity and clustering never see the split.
   */
  compoundPrefixes: string[];
  /** Minimum length of what follows a compound prefix before the split is taken. */
  compoundRemainderMinLength: number;
  /** Spellings of one word; matched as equal, never merged in stored data. */
  equivalentTokens: string[][];
  /**
   * Share of a query's subject words that may be unknown to the site before the phrase is
   * called an unrelated entity. Zero: one word the site never says is enough to require
   * evidence from somewhere else.
   */
  maxForeignSubjectShare: number;
  /**
   * Pages a word must appear on (title or H1) before it counts as the site's own when no product
   * page states it. A preset or an article named once does not make its name the site's subject.
   */
  recurringTermMinPages: number;
  /**
   * Share of pages (all spellings and languages of a word together) at which a word is the site's
   * generic subject. A query naming only such words names the market, not a product function.
   */
  genericTermPageShare: number;
  /** Pages the vocabulary must be read from before `genericTermPageShare` is applied. */
  genericTermMinPages: number;
  /**
   * Endings of a Russian adjective or participle. An unknown adjective qualifies a subject the
   * site does name («семейная фотосессия ии»); an unknown noun names a different subject
   * («легенда об аватаре аанге»). Only the second makes a phrase an unrelated entity.
   */
  modifierEndings: string[];
  /** Endings of a Russian verb form: what to do with the subject, never the subject. */
  actionEndings: string[];
  /**
   * Share of a phrase's subject words the site must name before a result page of tools may
   * vouch for the rest: «ии генератор картинок» on a site that says «изображений».
   */
  serpRescueKnownShare: number;
  serp: {
    /** Results read from the top of a checked result page. */
    topResults: number;
    /** Fewer results than this and the kind of answer is not judged at all. */
    minResults: number;
    /** Registrable-domain fragments of encyclopedias, cinemas, music, books and video hosting. */
    mediaDomainFragments: string[];
    /** Title fragments of the same kinds of page. */
    mediaTitleFragments: string[];
    adultDomainFragments: string[];
    adultTitleFragments: string[];
    /** Title fragments of a page that is a tool or a service. */
    toolTitleFragments: string[];
    /** Title fragments of a page that reviews or ranks tools. */
    categoryContentFragments: string[];
    /** Share of the top results that makes a result page an entertainment answer. */
    mediaShare: number;
    /** Share of the top results that makes a result page age-restricted. */
    adultShare: number;
    /** Share of tool results below which a media-heavy page is not a product market. */
    maxToolShareForMedia: number;
    /** Share of tool plus category results that makes a result page a product market. */
    productShare: number;
  };
};

export const queryQualityPolicy: QueryQualityPolicy = {
  version: QUERY_QUALITY_VERSION,
  personalPronouns: [
    'я',
    'меня',
    'мне',
    'мной',
    'ты',
    'тебя',
    'тебе',
    'тобой',
    'мы',
    'нас',
    'нам',
    'нами',
    'вы',
    'вас',
    'вам',
    'вами',
    'он',
    'она',
    'оно',
    'они',
    'него',
    'нее',
    'ней',
    'ему',
    'ими',
    'них',
    'i',
    'me',
    'we',
    'us',
    'you',
    'he',
    'she',
    'they',
    'them',
    'him',
  ],
  danglingEndWords: [
    'your',
    'my',
    'our',
    'their',
    'his',
    'her',
    'its',
    'the',
    'a',
    'an',
    'from',
    'of',
    'to',
    'for',
    'with',
    'and',
    'or',
    'at',
    'by',
    'in',
    'on',
    'into',
    'are',
    'is',
    'these',
    'this',
    'that',
    'для',
    'на',
    'в',
    'во',
    'с',
    'со',
    'из',
    'по',
    'к',
    'от',
    'о',
    'об',
    'и',
    'или',
    'а',
    'но',
    'что',
    'как',
    'ваш',
    'ваша',
    'ваше',
    'ваши',
    'вашего',
    'вашему',
    'вашей',
    'вашим',
    'ваших',
    'вашу',
    'мой',
    'моя',
    'мое',
    'мои',
    'свой',
    'свое',
    'свои',
    'который',
    'которая',
    'которое',
    'которые',
    'которой',
    'которых',
  ],
  danglingStartWords: [
    'these',
    'those',
    'this',
    'that',
    'from',
    'of',
    'with',
    'and',
    'or',
    'by',
    'into',
    'are',
    'is',
    'your',
    'our',
    'их',
    'вашему',
    'вашего',
    'вашей',
    'вашим',
    'ваших',
    'вашу',
    'и',
    'или',
    'а',
    'но',
  ],
  sentenceOpeners: [
    'these are',
    'this is',
    'here are',
    'here is',
    'it is',
    'you can',
    'you will',
    'we will',
    'click to',
    'вот ваши',
    'это ваши',
    'здесь будут',
    'нажмите чтобы',
  ],
  ageMarkers: ['18', '18+', '21+', '16+'],
  compoundPrefixes: ['фото', 'видео', 'аудио', 'нейро', 'photo', 'video'],
  compoundRemainderMinLength: 4,
  equivalentTokens: [
    // «аi» is what lookalike folding leaves of «AI-…» glued to a Cyrillic word by a hyphen.
    ['ии', 'ai', 'аи', 'аi'],
    ['фото', 'photo'],
    ['видео', 'video'],
  ],
  maxForeignSubjectShare: 0,
  recurringTermMinPages: 3,
  genericTermPageShare: 0.3,
  genericTermMinPages: 30,
  modifierEndings: ['ая', 'яя', 'ое', 'ее', 'ый', 'ий', 'ой', 'ые', 'ие', 'ых', 'их', 'ую', 'юю'],
  actionEndings: ['ать', 'ять', 'ить', 'еть', 'уть', 'ает', 'яет', 'ует', 'ит', 'ют', 'ят'],
  serpRescueKnownShare: 0.5,
  serp: {
    topResults: 10,
    minResults: 5,
    mediaDomainFragments: [
      'wikipedia',
      'ruwiki',
      'wiki',
      'fandom',
      'kinopoisk',
      'kino',
      'afisha',
      'imdb',
      'rutube',
      'vkvideo',
      'youtube',
      'ivi.ru',
      'okko',
      'kion',
      'netflix',
      'lordfilm',
      'rezka',
      'serial',
      'anime',
      'genius',
      'lyrics',
      'tekst',
      'pesni',
      'pesen',
      'musixmatch',
      'amalgama',
      'music',
      'zvuk',
      'spotify',
      'audiokn',
      'audioskaz',
      'knig',
      'litres',
      'royallib',
      'chitai-gorod',
      'labirint',
      'mishka-knizhka',
    ],
    mediaTitleFragments: [
      'сериал',
      'мультсериал',
      'мультфильм',
      'фильм',
      'сезон',
      'серия',
      'серии',
      'смотреть онлайн',
      'смотреть',
      'слушать',
      'аудиокниг',
      'читать',
      'рассказ',
      'роман',
      'текст песни',
      'песня',
      'аккорды',
      'lyrics',
      'клип',
      'актеры',
      'актёры',
      'сюжет',
      'википедия',
      'wiki',
      'episode',
      'season',
      'movie',
    ],
    adultDomainFragments: ['porn', 'xxx', 'sex', 'nsfw', 'hentai', 'xvideos', 'xhamster'],
    adultTitleFragments: ['порно', 'porn', 'nsfw', '18+', 'эроти', 'без цензуры', 'uncensored'],
    toolTitleFragments: [
      'онлайн',
      'online',
      'бесплатн',
      'free',
      'генератор',
      'generator',
      'нейросет',
      'сервис',
      'приложени',
      'app',
      'редактор',
      'editor',
      'создать',
      'сделать',
      'сгенерир',
      'обработ',
      ' ai ',
      ' ии ',
    ],
    categoryContentFragments: ['топ', 'лучших', 'лучшие', 'рейтинг', 'обзор', 'подборка', 'best'],
    mediaShare: 0.5,
    adultShare: 0.3,
    maxToolShareForMedia: 0.3,
    productShare: 0.5,
  },
};
