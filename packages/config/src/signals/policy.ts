/**
 * Public diagnostics a visitor's browser can see without any account of the site's owner:
 * which analytics tags the markup loads, whether a commercial page shows its price, and whether
 * the operator behind the site can be identified. None of them is a ranking factor; they are
 * readiness and trust signals, and every rule here only ever states what the checked HTML shows.
 */
export const SITE_SIGNALS_VERSION = 'site_signals@2';

export const ANALYTICS_PROVIDERS = [
  'yandex_metrika',
  'google_analytics',
  'google_tag_manager',
] as const;
export type AnalyticsProvider = (typeof ANALYTICS_PROVIDERS)[number];

export type AnalyticsTagRule = {
  provider: AnalyticsProvider;
  /** Group 1, when present, is the counter or container id. */
  pattern: RegExp;
  /** Where the rule is allowed to read: a `src`/`href` URL or the text of a script. */
  target: 'url' | 'text';
  /** The same text must also contain this, so a bare id string is never a tag on its own. */
  requires?: RegExp;
};

/**
 * `ym(123, 'init')` is the counter itself; `tag.js` alone may be a loader with no counter. Both
 * count as the tag being present — the id is recorded when the markup states it.
 */
export const analyticsTagRules: readonly AnalyticsTagRule[] = [
  {
    provider: 'yandex_metrika',
    target: 'url',
    pattern: /mc\.yandex\.(?:ru|com|by|kz)\/(?:metrika\/(?:tag|watch)\.js|watch\/(\d{4,}))/i,
  },
  { provider: 'yandex_metrika', target: 'text', pattern: /\bym\(\s*(\d{4,})\s*,\s*['"]init['"]/ },
  {
    provider: 'yandex_metrika',
    target: 'text',
    pattern: /new\s+Ya\.Metrika2?\(\s*\{[^}]*?\bid\s*:\s*(\d{4,})/,
  },
  {
    provider: 'yandex_metrika',
    target: 'text',
    pattern: /mc\.yandex\.(?:ru|com|by|kz)\/(?:metrika\/(?:tag|watch)\.js|watch\/(\d{4,}))/i,
  },
  {
    provider: 'google_analytics',
    target: 'url',
    pattern: /googletagmanager\.com\/gtag\/js\?(?:[^"'\s]*&)?id=((?:G|UA|AW|DC)-[A-Z0-9-]+)/i,
  },
  {
    provider: 'google_analytics',
    target: 'url',
    pattern: /google-analytics\.com\/(?:analytics|ga)\.js/i,
  },
  /**
   * A bundle builds the loader URL at runtime (`gtag/js?id=${id}`), so the id is not in the
   * text; the loader alone still names the provider.
   */
  { provider: 'google_analytics', target: 'url', pattern: /googletagmanager\.com\/gtag\/js\b/i },
  {
    provider: 'google_analytics',
    target: 'text',
    pattern: /\bgtag\(\s*['"]config['"]\s*,\s*['"]((?:G|UA)-[A-Z0-9-]+)['"]/,
  },
  {
    provider: 'google_analytics',
    target: 'text',
    pattern: /\bga\(\s*['"]create['"]\s*,\s*['"](UA-[A-Z0-9-]+)['"]/,
  },
  {
    provider: 'google_tag_manager',
    target: 'url',
    pattern: /googletagmanager\.com\/(?:gtm\.js|ns\.html)\?(?:[^"'\s]*&)?id=(GTM-[A-Z0-9]+)/i,
  },
  {
    provider: 'google_tag_manager',
    target: 'text',
    pattern: /['"](GTM-[A-Z0-9]{4,})['"]/,
    requires: /googletagmanager\.com\/(?:gtm\.js|ns\.html)/i,
  },
  {
    provider: 'google_tag_manager',
    target: 'text',
    pattern: /googletagmanager\.com\/(?:gtm\.js|ns\.html)\?(?:[^"'\s]*&)?id=(GTM-[A-Z0-9]+)/i,
  },
  { provider: 'google_tag_manager', target: 'url', pattern: /googletagmanager\.com\/gtm\.js\b/i },
];

/**
 * A number with a currency, or a currency with a number. The competitor factors' own pattern,
 * copied rather than imported so a change to how a competitor price is read cannot silently
 * change what this audit says about the site's own pricing page.
 */
export const SIGNAL_PRICE_PATTERN =
  /(?:(?:от|from)\s*)?\d[\d\s.,]{0,9}\s?(?:₽|руб(?:\.|лей|ля)?|rub|р\.)|(?:\$|€|£)\s?\d[\d\s.,]{0,9}|\d[\d\s.,]{0,9}\s?(?:usd|eur|€|\$)/giu;

export const CURRENCY_MARKERS: readonly { code: string; pattern: RegExp }[] = [
  { code: 'RUB', pattern: /₽|руб|\brub\b|\bр\./iu },
  { code: 'USD', pattern: /\$|\busd\b/iu },
  { code: 'EUR', pattern: /€|\beur\b/iu },
];

export const PLAN_CUE_PATTERN =
  /(тариф|подписк|в месяц|\/\s?мес|оплат|пакет[аы]? кредит|per month|\/mo\b|pricing plan|subscription|billing|plans?\b)/iu;

export const PURCHASE_CUE_PATTERN =
  /(купить|оплатить|оформить (подписку|заказ)|в корзину|приобрести|buy now|subscribe|checkout|purchase)/iu;

export const DELIVERY_CUE_PATTERN = /(доставк|самовывоз|delivery|shipping)/iu;

/** Russian registration numbers, labelled: a bare 10-digit number is a phone as often as an ИНН. */
export const INN_PATTERN = /инн[\s:№.-]*\d{10}(?:\d{2})?(?!\d)/iu;
export const OGRN_PATTERN = /огрн(?:ип)?[\s:№.-]*\d{13}(?:\d{2})?(?!\d)/iu;
export const LEGAL_FORM_PATTERN =
  /(?:^|[^\p{L}])(?:ООО|ОАО|ЗАО|ПАО|АО|ИП)\s+[«"„]?[\p{Lu}]|индивидуальный предприниматель|общество с ограниченной ответственностью|(?:^|[^\p{L}])(?:LLC|Ltd\.?|Inc\.|GmbH|Limited)(?![\p{L}])/u;

export const PHONE_PATTERN =
  /(?:\+7|(?<!\d)8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/u;
export const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/iu;
export const MESSENGER_HREF_PATTERN =
  /^(?:https?:\/\/)?(?:t\.me|telegram\.me|wa\.me|api\.whatsapp\.com|vk\.com|vk\.me)\/|^viber:/iu;

export const REVIEW_TEXT_PATTERN =
  /(отзывы|отзыв клиент|что говорят (клиенты|пользователи)|нам доверяют|testimonials?|customer reviews|what (our )?(customers|users) say)/iu;
export const REVIEW_SCHEMA_TYPES: readonly string[] = ['Review', 'AggregateRating', 'UserReview'];
/** A link to a reviews page. Shared with the competitor factors so both layers agree. */
export const REVIEW_LINK_PATTERN = /\/(otzyv|otzyvy|reviews?|testimonials?)(\/|$|-)/iu;

export const PRIVACY_URL_PATTERN = /(privacy|konfidencial|personal-data|cookies?|politika)/iu;
export const TERMS_URL_PATTERN =
  /(terms|offer|oferta|agreement|soglashenie|dogovor|legal|rules|pravila)/iu;
export const PRIVACY_ANCHOR_PATTERN =
  /(политик[аиу] конфиденциальности|обработк[аиу] персональных данных|privacy policy)/iu;
export const TERMS_ANCHOR_PATTERN =
  /(оферт|пользовательское соглашение|условия (использования|оказания)|terms of (service|use))/iu;
export const CONTACT_ANCHOR_PATTERN =
  /(контакты|связаться|поддержк|обратная связь|написать нам|contact us|contacts?|support\b)/iu;

/** Contact channels a visitor can use without a phone number or an address being printed. */
export const SUPPORT_SECTION_ID_PATTERN =
  /(?:^|[-_])(?:support|contacts?|contact-us|feedback|podderzhka|kontakty|svyaz)(?:[-_]|$)/iu;
export const SUPPORT_HEADING_PATTERN =
  /(связаться с нами|свяжитесь с нами|служба поддержки|^поддержка$|обратная связь|напишите нам|^контакты$|contact us|get in touch|^support$)/iu;
export const SUPPORT_FORM_ATTR_PATTERN = /(support|contact|feedback|obrashch|svyaz|message)/iu;
/** Texts of a contact form as a bundle carries them before it is drawn. */
export const SUPPORT_FORM_TEXT_PATTERN =
  /(форма обращения|форма обратной связи|тема обращения|отправить обращение|contact form|send us a message)/iu;

export type FreeAccessKind = 'explicit_trial' | 'free_credits_after_signup' | 'freemium';

/**
 * Ways a product lets a visitor use it before paying. Signup credits are a trial in all but
 * name: «токенов в подарок за регистрацию» answers the same question «пробный период» does.
 * Bare «демо» is not here — it names a demo video as often as a way to try the product.
 */
export const FREE_ACCESS_RULES: readonly { kind: FreeAccessKind; pattern: RegExp }[] = [
  {
    kind: 'free_credits_after_signup',
    pattern:
      /((?:токен|кредит|генераци|монет)\p{L}*\s+в\s+подарок|(?:бонус|подар)\p{L}*\s+(?:за|при|после)\s+регистраци|бесплатн\p{L}*\s+(?:токен|кредит|генераци)|(?:токен|кредит)\p{L}*\s+(?:бесплатно|за\s+регистрацию)|free\s+(?:credits?|tokens?|generations?)|sign[\s-]?up\s+(?:bonus|credits?)|bonus\s+credits?)/iu,
  },
  {
    kind: 'explicit_trial',
    pattern:
      /(попробовать бесплатно|бесплатно попробовать|попробуйте бесплатно|бесплатный пробный|пробный период|бесплатный период|тестовый доступ|демо-?доступ|free trial|try (?:it )?for free|start (?:your )?free trial)/iu,
  },
  {
    kind: 'freemium',
    pattern:
      /(бесплатный тариф|бесплатный план|бесплатная версия|бесплатно навсегда|free plan|free tier|freemium|free forever)/iu,
  },
];

export type ScriptBundlePolicy = {
  /**
   * Same-origin scripts fetched per audit: those the entry page and the key pages reference,
   * then the chunks those import.
   */
  maxScripts: number;
  /** Requests in total, counting chunk names that turn out not to be files. */
  maxRequests: number;
  /** Chunk references kept per scanned file. */
  maxChunkRefsPerScript: number;
  /** Pages besides the entry page whose script references are followed. */
  maxExtraPages: number;
  maxBytesPerScript: number;
  requestTimeoutMs: number;
  /** Characters kept around a matched phrase as evidence. */
  snippetChars: number;
};

export const scriptBundlePolicy: ScriptBundlePolicy = {
  maxScripts: 12,
  maxRequests: 30,
  maxChunkRefsPerScript: 60,
  maxExtraPages: 2,
  maxBytesPerScript: 5 * 1024 * 1024,
  requestTimeoutMs: 15_000,
  snippetChars: 160,
};

export type SiteSignalsPolicy = {
  version: string;
  /** URLs carried per list in the stored data and in a finding's facts. */
  maxSampleUrls: number;
  /** Pages with plan or purchase cues before a site with no pricing page reads as commercial. */
  minCuePagesForCommercial: number;
  /** Hosts under these TLDs are read as Russian-jurisdiction operators. */
  ruTlds: readonly string[];
};

export const siteSignalsPolicy: SiteSignalsPolicy = {
  version: SITE_SIGNALS_VERSION,
  maxSampleUrls: 10,
  minCuePagesForCommercial: 2,
  ruTlds: ['ru', 'xn--p1ai', 'su'],
};
