/**
 * Site topic and seed extraction. Deterministic first: the site already told us what it is
 * about in its titles, H1s, navigation and URL patterns, so a model is not needed to read
 * them back (CP3 § 5, § 6).
 */
/**
 * `site_topics@2` stops reading schema.org types and URL-shaped template labels as topics:
 * `BreadcrumbList` and `/presets/trending-photoshoots` are markup and routing, and as seeds
 * they bought Wordstat answers about nothing the site sells. A phrase seen on one page only is
 * a topic only when that page is a landing, the home page or the navigation names it.
 */
export const TOPICS_VERSION = 'site_topics@2';
export const SEEDS_VERSION = 'seed_queries@2';
export const SEED_VALIDATION_VERSION = 'seed_validation@1';

export type TopicPolicy = {
  version: string;
  /** Topics kept after scoring. Beyond this the tail is noise, not a topic. */
  maxTopics: number;
  /** Minimum pages (or one landing-type page) that must support a topic. */
  minSupport: number;
  /** Longest phrase, in tokens, extracted from a title or an H1. */
  maxPhraseTokens: number;
  minPhraseTokens: number;
  /** Weight of each source when a phrase's confidence is computed. */
  sourceWeights: {
    homepageTitle: number;
    homepageH1: number;
    landingTitle: number;
    landingH1: number;
    templateLabel: number;
    navigationAnchor: number;
    schemaType: number;
    recurringTerm: number;
  };
  /** Phrases whose confidence falls below this are not offered as topics. */
  minConfidence: number;
  /** Boilerplate that appears on nearly every page is chrome, not a topic. */
  maxDocumentFrequency: number;
  /**
   * Extra weight per token beyond the first. A single common word is always the most
   * frequent phrase on a site — "фото" appears in every title of a photo product — but it is
   * not what the site is *about*, and as a seed it buys a page of unrelated demand. The
   * multiplier lets a specific phrase outrank the generic word it contains.
   */
  specificityBonus: number;
  /** A one-word topic is dropped when a kept multi-word topic already contains it. */
  dropGenericSubsets: boolean;
};

export const topicPolicy: TopicPolicy = {
  version: TOPICS_VERSION,
  maxTopics: 12,
  minSupport: 1,
  maxPhraseTokens: 3,
  minPhraseTokens: 1,
  sourceWeights: {
    homepageTitle: 3,
    homepageH1: 3,
    landingTitle: 2,
    landingH1: 2,
    templateLabel: 1,
    navigationAnchor: 1,
    schemaType: 0,
    recurringTerm: 1,
  },
  minConfidence: 0.25,
  maxDocumentFrequency: 0.9,
  specificityBonus: 0.6,
  dropGenericSubsets: true,
};

export type SeedValidationPolicy = {
  version: string;
  /**
   * Words that name a part of a website or a question form rather than something the site
   * offers. A phrase made only of these (plus stop words and the brand) has no subject: "что
   * такое", "статьи", "разборы", "articles" returned tens of millions of Wordstat impressions
   * and none of them were about the product. Matched on the whole word or its five-letter
   * stem, so "статью" and "разборов" fold in.
   */
  genericTokens: string[];
  /** schema.org types that are markup plumbing, never a subject in their own right. */
  schemaTypes: string[];
  /** Pages a phrase must be seen on when neither the home page nor a landing states it. */
  minPagesWithoutLandingSource: number;
};

export const seedValidationPolicy: SeedValidationPolicy = {
  version: SEED_VALIDATION_VERSION,
  genericTokens: [
    // site sections and page furniture
    'статья',
    'статьи',
    'статей',
    'статью',
    'разбор',
    'разборы',
    'разборов',
    'блог',
    'новости',
    'новость',
    'главная',
    'каталог',
    'категория',
    'категории',
    'раздел',
    'разделы',
    'рубрика',
    'подборка',
    'подборки',
    'материалы',
    'материал',
    'публикации',
    'публикация',
    'пост',
    'посты',
    'страница',
    'страницы',
    'контакты',
    'компания',
    'компании',
    'вход',
    'войти',
    'регистрация',
    'кабинет',
    'профиль',
    'поиск',
    'меню',
    'подробнее',
    'читать',
    'далее',
    'смотреть',
    'больше',
    'пример',
    'примеры',
    'кейсы',
    'кейс',
    'вопросы',
    'ответы',
    'помощь',
    'поддержка',
    'документация',
    'политика',
    'конфиденциальности',
    'условия',
    'оферта',
    'соглашение',
    'такое',
    'такой',
    'нужно',
    'нужна',
    'надо',
    'часть',
    'весь',
    'все',
    'новые',
    'новое',
    'не',
    'ни',
    'article',
    'articles',
    'blog',
    'news',
    'home',
    'about',
    'contact',
    'contacts',
    'login',
    'signup',
    'register',
    'category',
    'categories',
    'page',
    'pages',
    'post',
    'posts',
    'read',
    'more',
    'view',
    'all',
    'examples',
    'example',
    'faq',
    'help',
    'support',
    'terms',
    'privacy',
    'policy',
    'what',
    'does',
    'is',
    'how',
    'why',
    'your',
    'our',
    'my',
    'you',
    'we',
    'new',
  ],
  schemaTypes: [
    'thing',
    'webpage',
    'website',
    'breadcrumblist',
    'listitem',
    'itemlist',
    'collectionpage',
    'organization',
    'corporation',
    'softwareapplication',
    'webapplication',
    'mobileapplication',
    'product',
    'productgroup',
    'offer',
    'aggregateoffer',
    'aggregaterating',
    'review',
    'person',
    'imageobject',
    'videoobject',
    'faqpage',
    'question',
    'answer',
    'howto',
    'howtostep',
    'article',
    'blogposting',
    'newsarticle',
    'searchaction',
    'entrypoint',
    'contactpoint',
    'postaladdress',
    'brand',
    'service',
    'localbusiness',
    'event',
    'place',
    'sitenavigationelement',
    'wpheader',
    'wpfooter',
    'aboutpage',
    'contactpage',
    'profilepage',
  ],
  minPagesWithoutLandingSource: 2,
};

export type SeedPolicy = {
  version: string;
  /** Upper bound before the budget is applied; the budget can only lower it. */
  maxSeeds: number;
  minSeedTokens: number;
  maxSeedTokens: number;
  /** Seeds shorter than this in characters are too generic to expand usefully. */
  minSeedChars: number;
  maxSeedChars: number;
  /** Brand-only seeds are navigational; a couple are useful, a page of them is not. */
  maxBrandSeeds: number;
  /**
   * A seed must contain at least one word that recurs across the site. Product pages are
   * often named after a preset or a scene ("Арбузное лето", "Кинопортрет"): those words
   * appear on exactly one page, they are labels rather than things people search for, and
   * each one would spend a paid provider call on nothing.
   */
  requireRecurringTerm: boolean;
  /** Distinct pages a word must appear on before it counts as site vocabulary. */
  recurringTermMinPages: number;
};

export const seedPolicy: SeedPolicy = {
  version: SEEDS_VERSION,
  maxSeeds: 30,
  minSeedTokens: 1,
  maxSeedTokens: 4,
  minSeedChars: 4,
  maxSeedChars: 60,
  maxBrandSeeds: 2,
  requireRecurringTerm: true,
  recurringTermMinPages: 2,
};
