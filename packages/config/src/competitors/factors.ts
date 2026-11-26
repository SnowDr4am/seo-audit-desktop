import {
  EMAIL_PATTERN,
  FREE_ACCESS_RULES,
  REVIEW_LINK_PATTERN,
  MESSENGER_HREF_PATTERN,
  PHONE_PATTERN,
  REVIEW_SCHEMA_TYPES,
  REVIEW_TEXT_PATTERN,
} from '../signals/policy.js';
import type { CommercialFactor, CompetitorPageRole, ContentTopic } from './taxonomy.js';

/**
 * How CP4 decides that a page states something. Every rule is a *visible* marker — a price
 * with a currency, a heading that asks a question, a link labelled "оферта" — so a factor is
 * only ever "present" because the page said it, and "unknown" whenever it did not (CP4 § 8).
 */

export type FactorRule = {
  code: string;
  /** Matched against the page's visible text, headings and link anchors, lower-cased. */
  text?: RegExp;
  /** Matched against internal link hrefs of the page. */
  href?: RegExp;
  /** Matched against the page's schema.org types. */
  schema?: readonly string[];
};

export type FactorSpec = {
  factor: CommercialFactor;
  /** Any rule matching makes the factor `present`. */
  rules: FactorRule[];
  /**
   * A factor is only `absent` (rather than `unknown`) when the page was read well enough for
   * its silence to mean something. `requiresText` marks the factors that need visible text.
   */
  requiresText: boolean;
};

/** A number followed by a currency, or a currency followed by a number. */
export const PRICE_PATTERN =
  /(?:(?:от|from)\s*)?\d[\d\s.,]{0,9}\s?(?:₽|руб(?:\.|лей|ля)?|rub|р\.)|(?:\$|€)\s?\d[\d\s.,]{0,9}/gi;

export const commercialFactorSpecs: FactorSpec[] = [
  {
    factor: 'public_pricing',
    requiresText: true,
    rules: [
      { code: 'price_value', text: PRICE_PATTERN },
      { code: 'pricing_heading', text: /(тариф|стоимост|цена|цены|прайс|pricing|подписк)/ },
      { code: 'schema_offer', schema: ['Offer', 'AggregateOffer', 'PriceSpecification'] },
    ],
  },
  {
    /**
     * The same rules the site's own trust signals use. They were two rule sets before, and the
     * looser one here matched the bare word «review» in English prose — so one section of the
     * report said the site shows reviews on ten pages while another said it shows none, and a
     * recommendation was written from whichever was consulted first (review § 4.4).
     */
    factor: 'reviews',
    requiresText: true,
    rules: [
      { code: 'reviews_text', text: REVIEW_TEXT_PATTERN },
      { code: 'reviews_link', href: REVIEW_LINK_PATTERN },
      { code: 'schema_review', schema: REVIEW_SCHEMA_TYPES },
    ],
  },
  {
    factor: 'aggregate_rating',
    requiresText: true,
    rules: [
      { code: 'rating_text', text: /(\d[.,]\d\s*(из|\/)\s*5|рейтинг\s*\d|оценка\s*\d[.,]\d)/ },
      { code: 'schema_rating', schema: ['AggregateRating', 'Rating'] },
    ],
  },
  {
    factor: 'company_identity',
    requiresText: true,
    rules: [
      { code: 'legal_entity', text: /(ооо\s|ип\s|акционерное общество|llc|ltd|inc\.|gmbh)/ },
      { code: 'about_link', href: /(about|o-nas|o_nas|company|kompani)/ },
      { code: 'schema_organization', schema: ['Organization', 'Corporation', 'LocalBusiness'] },
    ],
  },
  {
    factor: 'legal_details',
    requiresText: true,
    rules: [
      { code: 'legal_ids', text: /(инн\s*\d|огрн(ип)?\s*\d|кпп\s*\d|vat\s*(no|number))/ },
      {
        code: 'legal_link',
        href: /(oferta|offer(ta)?|terms|dogovor|policy|privacy|legal|licen[sz])/,
      },
      {
        code: 'legal_text',
        text: /(публичная оферта|пользовательское соглашение|политика конфиденциальности|terms of service)/,
      },
    ],
  },
  {
    /**
     * A way to reach somebody, not a page named «поддержка». The link rule is kept — a page
     * that links to its contacts is comparable to one that does not — but the evidence codes
     * say which of the two was seen, so «есть страница поддержки» is never read as «есть
     * способ связи» (review § 4.3). The direct methods use the site's own patterns.
     */
    factor: 'contacts_support',
    requiresText: true,
    rules: [
      {
        code: 'contact_page_link',
        href: /\/(contacts?|kontakty?|support|help|podderzhka)(\/|$|-)/,
      },
      {
        code: 'contact_text',
        text: /(написать нам|напишите нам|служба поддержки|техподдержк|связаться с нами|связь с поддержкой|форма обращения|обратная связь|contact us|get in touch)/,
      },
      { code: 'contact_email', text: EMAIL_PATTERN },
      { code: 'contact_phone', text: PHONE_PATTERN },
      { code: 'contact_messenger', href: MESSENGER_HREF_PATTERN },
    ],
  },
  {
    factor: 'demo_or_trial',
    requiresText: true,
    rules: [
      {
        code: 'trial_text',
        text: /(попробовать бесплатно|бесплатный период|пробный период|демо|demo|free trial|тестовый доступ|бесплатно попробовать)/,
      },
      { code: 'trial_link', href: /(demo|trial|try|probn)/ },
      // The site's own free-access rules, so signup credits count on both sides of a gap.
      ...FREE_ACCESS_RULES.map((rule) => ({
        code: `free_access_${rule.kind}`,
        text: rule.pattern,
      })),
    ],
  },
  {
    factor: 'examples_results',
    requiresText: true,
    rules: [
      {
        code: 'examples_text',
        text: /(примеры работ|примеры|наши работы|кейс|портфолио|до\s*\/\s*после|до и после|галере)/,
      },
      {
        code: 'examples_link',
        href: /(example|primer|case|kase|portfolio|gallery|galere|works|raboty)/,
      },
    ],
  },
  {
    factor: 'refund_terms',
    requiresText: true,
    rules: [
      {
        code: 'refund_text',
        text: /(возврат (денег|средств|платеж)|гарантия возврата|refund|money[\s-]?back)/,
      },
      { code: 'refund_link', href: /(refund|vozvrat)/ },
    ],
  },
  {
    factor: 'payment_terms',
    requiresText: true,
    rules: [
      {
        code: 'payment_text',
        text: /(способы оплаты|оплата картой|принимаем к оплате|visa|mastercard|мир\b|юmoney|сбп|payment methods)/,
      },
      { code: 'payment_link', href: /(payment|oplat|checkout|billing)/ },
    ],
  },
  {
    factor: 'clear_primary_cta',
    requiresText: true,
    rules: [
      {
        code: 'cta_text',
        text: /(начать бесплатно|попробовать|создать|сгенерировать|загрузить фото|оставить заявку|заказать|получить доступ|зарегистрироваться|войти и начать|start free|get started)/,
      },
    ],
  },
];

export type ContentTopicSpec = { topic: ContentTopic; pattern: RegExp };

/**
 * Content blocks, matched against headings first and the visible text second. Headings are
 * what a page uses to promise a block; body text alone is much weaker evidence and is
 * recorded as such by the analyzer.
 */
export const contentTopicSpecs: ContentTopicSpec[] = [
  {
    topic: 'how_it_works',
    pattern:
      /(как это работает|как работает|принцип работы|как пользоваться|как сделать|этапы|шаг\s*\d|how it works)/,
  },
  { topic: 'pricing_info', pattern: /(тариф|стоимост|цена|цены|прайс|сколько стоит|pricing)/ },
  {
    topic: 'requirements',
    pattern:
      /(требовани|что нужно|какие фото подойдут|подготовк|исходн(ые|ик)|формат[ыа]? (файл|фото|изображ)|минимальн(ое|ый) (размер|разрешение)|requirements)/,
  },
  {
    topic: 'limitations',
    pattern:
      /(ограничени|что не (умеет|получится)|не подойдёт|не подойдет|нельзя|лимит|limitations)/,
  },
  { topic: 'examples', pattern: /(пример|наши работы|кейс|портфолио|до и после|галере|examples)/ },
  { topic: 'faq', pattern: /(частые вопросы|часто задаваемые|вопросы и ответы|faq|q&a)/ },
  {
    topic: 'use_cases',
    pattern: /(для кого|кому подойд|сценари|случаи использования|use cases|применени)/,
  },
  {
    topic: 'formats_supported',
    pattern:
      /(поддерживаем(ые)? формат|jpg|png|mp4|разрешени[ея]|соотношени[ея] сторон|формат[ыа] экспорта)/,
  },
  {
    topic: 'privacy_security',
    pattern:
      /(конфиденциальн|безопасност|не передаём|не передаем|удаля(ем|ются) (данные|файлы)|gdpr|защита данных)/,
  },
  { topic: 'support', pattern: /(поддержк|помощь|напишите нам|чат с|support)/ },
  { topic: 'comparison', pattern: /(сравнени|отличия|чем лучше|vs\s|альтернатив)/ },
  {
    topic: 'guarantees',
    pattern: /(гаранти|вернём деньги|вернем деньги|качество гарант|guarantee)/,
  },
];

export type PageRoleSpec = {
  role: CompetitorPageRole;
  /** Priority when the page budget is smaller than the number of candidates found. */
  priority: number;
  href: RegExp;
  anchor: RegExp;
  /** How many URLs of this role may be fetched per competitor domain. */
  maxPerDomain: number;
};

/**
 * Which of a competitor's other pages are worth a request. CP4 never walks a site: it takes
 * the ranking URL, reads the links that page already shows, and follows only the handful
 * that carry a fact the comparison needs (CP4 § 4).
 */
export const pageRoleSpecs: PageRoleSpec[] = [
  {
    role: 'pricing',
    priority: 1,
    href: /\/(pricing|price|prices|tarif|tarify|tariffs|plans|podpiska|subscription|oplata)(\/|$|\?|-)/,
    anchor: /(тариф|цен|стоимост|прайс|подписк|pricing)/,
    maxPerDomain: 2,
  },
  {
    role: 'product',
    priority: 2,
    href: /\/(product|products|service|services|uslugi|usluga|vozmozhnosti|features|solutions|resheniya|tools?)(\/|$|-)/,
    anchor: /(возможност|услуг|продукт|функц|инструмент|features)/,
    maxPerDomain: 3,
  },
  {
    role: 'reviews',
    priority: 3,
    href: /\/(reviews?|otzyv|otzyvy|testimonials?)(\/|$|-)/,
    anchor: /(отзыв|testimonial|review)/,
    maxPerDomain: 1,
  },
  {
    role: 'examples',
    priority: 4,
    href: /\/(examples?|primery|cases?|kejsy|portfolio|gallery|galere|works|raboty)(\/|$|-)/,
    anchor: /(пример|кейс|портфолио|галере|наши работы)/,
    maxPerDomain: 2,
  },
  {
    role: 'faq',
    priority: 5,
    href: /\/(faq|questions|voprosy|help)(\/|$|-)/,
    anchor: /(вопрос|faq|помощь)/,
    maxPerDomain: 1,
  },
  {
    role: 'about',
    priority: 6,
    href: /\/(about|about-us|o-nas|o_nas|company|kompaniya|team)(\/|$|-)/,
    anchor: /(о нас|о компании|about|команда)/,
    maxPerDomain: 1,
  },
  {
    role: 'legal',
    priority: 7,
    href: /\/(terms|oferta|offer|dogovor|policy|privacy|legal|licen[sz]e?|soglashenie)(\/|$|-)/,
    anchor: /(оферт|условия|соглашени|политик|конфиденциальн|terms|privacy)/,
    maxPerDomain: 2,
  },
  {
    role: 'contacts',
    priority: 8,
    href: /\/(contacts?|kontakty|support|podderzhka)(\/|$|-)/,
    anchor: /(контакт|поддержк|связаться|contact)/,
    maxPerDomain: 1,
  },
];
