import type { SerpResultKind } from './taxonomy.js';

/**
 * The deterministic signal set behind `serp_result_classification@2`. Every entry is a
 * *shape* — a URL path segment, a phrase, a schema.org type — never "this domain is a
 * competitor". A rule keyed on a domain name would answer the question by assumption:
 * a site is a product competitor because its pages look like a product, not because we
 * recognised its name (CP4 § 2).
 *
 * v2 splits the set by how far a signal can be trusted. URL structure, schema.org types and
 * page markup are *strong*: they mean the same thing in every language this scanner will
 * ever meet. Wording in a title or a snippet is *supporting* — it carries weight 1, so no
 * verdict rests on a Russian phrase alone and a market whose vocabulary we have not learnt
 * degrades into `unknown` (which a probe can settle) rather than into a wrong answer
 * (CP4 calibration § 8).
 */
export const SERP_CLASSIFICATION_POLICY_VERSION = 'serp_result_classification@2';

export type KindWeight = { kind: SerpResultKind; weight: number };

export type PathSignal = { code: string; pattern: RegExp; kinds: KindWeight[] };
export type TextSignal = { code: string; pattern: RegExp; kinds: KindWeight[] };
export type SchemaSignal = { code: string; types: readonly string[]; kinds: KindWeight[] };

/** URL shape. The strongest evidence available before anything has been downloaded. */
export const pathSignals: PathSignal[] = [
  {
    code: 'path_forum',
    pattern:
      /\/(forum|forums|topic|topics|thread|threads|viewtopic|showthread|questions?|answers?|otvet|otvety|qa|discussion)(\/|$|\.)/,
    kinds: [{ kind: 'forum_ugc', weight: 3 }],
  },
  {
    code: 'path_article',
    pattern:
      /\/(blog|article|articles|post|posts|stati|statya|publications|journal|guides?|howto|kak-)(\/|$|-)/,
    kinds: [
      { kind: 'content', weight: 3 },
      { kind: 'media', weight: 1 },
    ],
  },
  {
    code: 'path_dated_article',
    pattern: /\/(19|20)\d{2}\/\d{1,2}\//,
    kinds: [
      { kind: 'media', weight: 2 },
      { kind: 'content', weight: 1 },
    ],
  },
  {
    code: 'path_news',
    pattern: /\/(news|novosti|lenta|press)(\/|$)/,
    kinds: [{ kind: 'media', weight: 3 }],
  },
  {
    code: 'path_reference',
    pattern:
      /\/(wiki|wikipedia|dic|dict|dictionary|slovar|glossary|glossariy|termin|encyclopedia)(\/|$)/,
    kinds: [{ kind: 'dictionary_reference', weight: 3 }],
  },
  {
    code: 'path_catalog',
    pattern:
      /\/(catalog|catalogue|category|categories|shop|store|market|brands|rating|reyting)(\/|$)/,
    kinds: [{ kind: 'aggregator_marketplace', weight: 2 }],
  },
  {
    code: 'path_directory',
    pattern: /\/(apps|tools|software|services|integrations|plugins|extensions|marketplace)(\/|$)/,
    kinds: [
      { kind: 'platform_tool', weight: 2 },
      { kind: 'aggregator_marketplace', weight: 1 },
    ],
  },
  {
    /** A URL carrying a search query is a listing of other people's pages, not an offer. */
    code: 'path_query_listing',
    pattern: /[?&](q|query|text|search|s)=/,
    kinds: [{ kind: 'aggregator_marketplace', weight: 2 }],
  },
  {
    code: 'path_commercial',
    pattern:
      /\/(pricing|price|prices|tarif|tarify|tariffs|plans|podpiska|subscription|kupit|buy|order|zakaz)(\/|$|-)/,
    kinds: [{ kind: 'product_business', weight: 3 }],
  },
  {
    code: 'path_offer',
    pattern:
      /\/(product|products|service|services|uslugi|usluga|vozmozhnosti|features|solutions|resheniya)(\/|$|-)/,
    kinds: [{ kind: 'product_business', weight: 3 }],
  },
  {
    /**
     * A URL segment naming an action the visitor performs. Slugs are written in Latin script
     * on practically every site, which makes this the language-neutral counterpart of the
     * wording signals below.
     */
    code: 'path_tool',
    pattern:
      /\/(create|generate|generator|generation|editor|edit|converter|convert|maker|builder|upload|studio|apps|app|online|tool)(\/|$|-)/,
    kinds: [
      { kind: 'platform_tool', weight: 2 },
      { kind: 'product_business', weight: 1 },
    ],
  },
];

/** Host-label shape, read off the first label only, so it stays a shape and not a name. */
export const hostLabelSignals: PathSignal[] = [
  {
    code: 'host_forum',
    pattern: /^(forum|forums|otvet|otvety|answers|qa|club|talk)$/,
    kinds: [{ kind: 'forum_ugc', weight: 3 }],
  },
  {
    code: 'host_reference',
    pattern: /^(wiki|dic|dict|slovar|glossary|academic)$/,
    kinds: [{ kind: 'dictionary_reference', weight: 3 }],
  },
  {
    code: 'host_news',
    pattern: /^(news|novosti|lenta|press|media)$/,
    kinds: [{ kind: 'media', weight: 3 }],
  },
  {
    code: 'host_blog',
    pattern: /^(blog|journal)$/,
    kinds: [{ kind: 'content', weight: 2 }],
  },
];

/** Title and snippet, as the engine itself showed them. */
/** Wording. Supporting evidence only: every entry here carries weight 1 by construction. */
export const textSignals: TextSignal[] = [
  {
    code: 'text_listicle',
    pattern:
      /(топ[\s-]?\d+|\d+\s+лучш|лучшие\s+\d+|рейтинг\s|подборк|сравнени[ея]\s+(сервис|программ|инструмент)|обзор\s+(сервис|программ|инструмент)|top\s+\d+|best\s+\d+)/,
    kinds: [
      { kind: 'aggregator_marketplace', weight: 1 },
      { kind: 'content', weight: 1 },
    ],
  },
  {
    code: 'text_editorial',
    pattern: /(читайте|редакци|интервью|репортаж|колонка|автор:|опубликовано)/,
    kinds: [{ kind: 'media', weight: 1 }],
  },
  {
    code: 'text_howto',
    pattern: /(^|\s)(как\s|инструкц|пошагов|руководств|гайд|способ[аов]?\s)/,
    kinds: [{ kind: 'content', weight: 1 }],
  },
  {
    // Deliberately narrow: "X — это Y" is how half of all marketing copy is written, so only
    // an explicit reference-work marker counts here.
    code: 'text_definition',
    pattern:
      /(значени[ея]\s+слова|определени[ея]\s+(термина|понятия|слова)|толков(ый|ание)|википеди|энциклопед|синоним)/,
    kinds: [{ kind: 'dictionary_reference', weight: 1 }],
  },
  {
    code: 'text_discussion',
    pattern: /(форум|обсужд|ответ(ы|ов)\s|коммента|сообщени[йя]\s|тема:)/,
    kinds: [{ kind: 'forum_ugc', weight: 1 }],
  },
  {
    code: 'text_offer',
    pattern:
      /(тариф|подписк|попробовать\s+бесплатно|зарегистрироваться|оформить\s+заказ|купить|заказать|от\s+\d[\d\s]*(₽|руб|р\.)|\d[\d\s]*(₽|руб)\s*\/)/,
    kinds: [{ kind: 'product_business', weight: 1 }],
  },
  {
    /**
     * How an online product is actually described in a result page: an action the visitor
     * performs, not a price. Product sites in most verticals lead with the verb ("создайте",
     * "загрузите", "попробуйте") and mention money much later, so a classifier that only
     * knows about prices reads every one of them as `unknown`.
     */
    code: 'text_tool_action',
    pattern:
      /(онлайн\s+бесплатно|бесплатно\s+и\s+без\s+регистрации|без\s+регистрации|создай(те)?\s|сгенерируй(те)?\s|загрузи(те)?\s|попробуй(те)?\s|генератор\s|конструктор\s|редактор\s|за\s+пару\s+кликов|в\s+пару\s+кликов)/,
    kinds: [
      { kind: 'platform_tool', weight: 1 },
      { kind: 'product_business', weight: 1 },
    ],
  },
  {
    /**
     * A page that counts other people's offers is a listing, whatever the offers are about.
     * This is what separates a marketplace from the businesses inside it.
     */
    code: 'text_listing',
    pattern:
      /(\d[\d\s]*объявлен|\d[\d\s]*предложен|\d[\d\s]*товар|\d[\d\s]*исполнител|\d[\d\s]*мастер|\d[\d\s]*анкет|услуги\s+на\s|объявления\s+о|цены\s+и\s+отзывы|найдено\s+\d)/,
    kinds: [{ kind: 'aggregator_marketplace', weight: 1 }],
  },
  {
    code: 'text_service',
    pattern: /(онлайн[\s-]?сервис|наш\s+сервис|платформа\s+для|приложение\s+для|сервис\s+для)/,
    kinds: [
      { kind: 'product_business', weight: 1 },
      { kind: 'platform_tool', weight: 1 },
    ],
  },
];

/**
 * schema.org types, read off the fetched page. Much stronger than anything a SERP snippet
 * can say, which is why a candidate is downgraded after its page is read rather than before.
 */
export const schemaSignals: SchemaSignal[] = [
  {
    code: 'schema_product',
    types: [
      'Product',
      'Offer',
      'AggregateOffer',
      'SoftwareApplication',
      'WebApplication',
      'Service',
    ],
    kinds: [{ kind: 'product_business', weight: 4 }],
  },
  {
    code: 'schema_article',
    types: ['Article', 'NewsArticle', 'BlogPosting', 'TechArticle', 'ScholarlyArticle', 'Report'],
    kinds: [
      { kind: 'content', weight: 4 },
      { kind: 'media', weight: 1 },
    ],
  },
  {
    code: 'schema_discussion',
    types: ['QAPage', 'DiscussionForumPosting', 'Question', 'Answer'],
    kinds: [{ kind: 'forum_ugc', weight: 4 }],
  },
  {
    /**
     * `OfferCatalog` only. `ItemList` and `CollectionPage` were tried here and had to go:
     * ordinary product landings mark up their feature carousels and FAQ lists with them, so
     * the signal demoted real products to marketplaces (CP4 § 3).
     */
    code: 'schema_listing',
    types: ['OfferCatalog'],
    kinds: [{ kind: 'aggregator_marketplace', weight: 2 }],
  },
  {
    code: 'schema_reference',
    types: ['DefinedTerm', 'DefinedTermSet'],
    kinds: [{ kind: 'dictionary_reference', weight: 3 }],
  },
];

/**
 * The queried engine's own properties. They are the one place a host list is the correct
 * rule: a search engine cannot be a competitor inside its own result page, whatever its
 * pages look like.
 */
export const searchEngineHostPatterns: RegExp[] = [
  /(^|\.)yandex\.[a-z.]{2,}$/,
  /^ya\.ru$/,
  /(^|\.)dzen\.ru$/,
  /(^|\.)google\.[a-z.]{2,}$/,
  /(^|\.)bing\.com$/,
];

/**
 * Hosts whose pages are user-generated whatever the URL looks like. A weight, never an
 * override: it moves a candidate towards `forum_ugc`, and the page's own signals still decide.
 */
export const ugcPlatformHostPatterns: RegExp[] = [
  /(^|\.)vk\.com$/,
  /(^|\.)ok\.ru$/,
  /(^|\.)t\.me$/,
  /(^|\.)reddit\.com$/,
  /(^|\.)quora\.com$/,
  /(^|\.)pikabu\.ru$/,
  /(^|\.)livejournal\.com$/,
  /(^|\.)blogspot\.[a-z.]{2,}$/,
];

/** Video and social platforms: media, not products, however commercially they behave. */
export const mediaPlatformHostPatterns: RegExp[] = [
  /(^|\.)youtube\.com$/,
  /^youtu\.be$/,
  /(^|\.)rutube\.ru$/,
  /(^|\.)vimeo\.com$/,
];

export const classificationThresholds = {
  /** Below this the result stays `unknown` rather than being pushed into a category. */
  minScore: 2,
  /** The winner must lead the runner-up by this much, or the answer is `unknown`. */
  minMargin: 1,
  /** Confidence is the winner's share of all scored weight, capped here. */
  maxConfidence: 0.95,
  /**
   * Below this a snippet is too short for "shares no word with the query" to mean the result
   * is off topic rather than that the engine simply showed a brand name.
   */
  minSnippetForIrrelevant: 60,
};
