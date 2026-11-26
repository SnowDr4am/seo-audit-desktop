import type { PageTypeId } from '../site/classification.js';

/**
 * What the content analysis is allowed to call a fact, and when it may say anything at all.
 * Typed and versioned here rather than in `.env` (ENVIRONMENT.md § 1): these numbers decide
 * whether the report states a content gap or says it does not know.
 */
export const CONTENT_POLICY_VERSION = 'content@1';

/**
 * P1.1. When a plan may move the primary Title or H1 of a page that already works. A tool or an
 * offer page renamed after a reading query («лучшие нейросети», «промты для…», «как выбрать»)
 * stops answering the action it ranks and converts for, however good that query's demand; such
 * demand is kept as supporting content instead. A ready replacement is a destructive action and
 * needs more evidence than a refinement.
 */
export const pageRetargetingPolicy = {
  version: 'page_retargeting@1',
  /** Page types that do something or sell something: their name follows the action. */
  actionPageTypes: ['landing', 'home', 'product', 'pricing'],
  /** Page types a reader comes to read. */
  informationPageTypes: ['article', 'blog_listing'],
  listingPageTypes: ['category'],
  /** Cluster intents the primary Title/H1 of each page role may be named after. */
  compatibleIntents: {
    action: ['tool_action', 'transactional', 'commercial'],
    information: ['informational', 'commercial'],
    listing: ['commercial', 'transactional', 'tool_action'],
  },
  /** Intents that say too little to rename a working page after. */
  uncertainIntents: ['mixed', 'local', 'unknown'],
  /**
   * Words that make a query a research or reading task whatever its intent label: a comparison,
   * a list, a review, prompts, a how-to. Stems match word prefixes; short markers match a whole
   * word only.
   */
  researchStems: [
    'лучш',
    'рейтинг',
    'сравнен',
    'обзор',
    'отзыв',
    'аналог',
    'альтернатив',
    'список',
    'промт',
    'промпт',
    'prompt',
    'какой',
    'какая',
    'какие',
    'каким',
    'выбрать',
    'пример',
    'инструкц',
    'review',
    'compare',
  ],
  researchWords: ['топ', 'как', 'best', 'top', 'vs', 'how'],
  /** Landing-mapping confidence a ready Title/H1 replacement needs; below it, refine only. */
  replaceMinMappingConfidence: 0.8,
} as const;

export type ContentPolicy = {
  version: string;
  /**
   * Body words below which the page is too short for structure rules to mean anything. A
   * 40-word confirmation page is not a page missing its subheadings.
   */
  minWordsForStructure: number;
  /** Body words above which a page with no H2 at all is a wall of text. */
  wallOfTextWords: number;
  /** Body words above which the absence of any list, table or figure is worth stating. */
  minWordsForFormatting: number;
  /**
   * Share of the compared Top pages of a type that must show a subtopic before its absence
   * here is a gap. The same consensus bar CP4 uses, on the same kind of denominator.
   */
  topicPrevalence: number;
  /** Compared Top pages below which no expectation is derived from them at all. */
  minTopPagesForExpectation: number;
  /** Distinct domains behind them — one site's habit is not the Top's consensus. */
  minTopDomainsForExpectation: number;
  /** Subtopics carried per page, strongest consensus first. */
  maxExpectedTopics: number;
  /** Terms kept as the page's own vocabulary. */
  maxEntities: number;
  /** Questions carried into the page plan. */
  maxQuestions: number;
  /** Internal-link suggestions per page plan. */
  maxInternalLinks: number;
  /** Pages the content stage analyses at all, strongest reason first. */
  maxPagesAnalyzed: number;
  /** Pages that get a full page plan. */
  maxPagePlans: number;
  /** A heading shorter than this is a label, not a subtopic. */
  minTopicChars: number;
  /**
   * Registrable domains a subtopic must be seen on before its absence is a gap. Two was a
   * pair of app screens ("Не хватает 0") that happened to share a UI kit.
   */
  minSubtopicDomains: number;
  /**
   * Path segments of an application screen rather than a document. Its headings are widget
   * labels, so the page still counts in the benchmark but gives no subtopics.
   */
  appPathSegments: readonly string[];
  /** A page with a form and less body text than this is an interface, not an article. */
  appMaxContentWords: number;
  /**
   * Page types a content block («частые вопросы», «форматы») may be commissioned on. A blog
   * listing compared with tool pages is not missing their FAQ: it is a different document.
   */
  contentGapTargetTypes: readonly PageTypeId[];
  /**
   * Two domains are one evidence family when their headings overlap this much (shared normalized
   * H2/H3 over the smaller set) on at least `evidenceFamilyMinSharedHeadings` of them: sister sites on
   * one UI kit are one opinion, however many registrable domains they sit on.
   */
  evidenceFamilyHeadingOverlap: number;
  evidenceFamilyMinSharedHeadings: number;
  /**
   * Subject words a heading needs before it can show two domains share a template. «Как это
   * работает» and «Частые вопросы» are how independent sites name their sections too;
   * «Цели обработки персональных данных» word for word is one site's text.
   */
  evidenceFamilyMinHeadingWords: number;
  /**
   * Landing-mapping confidence below which the page plan names no ready Title or H1. The
   * mapping is what says the page answers the cluster at all; a string built on a guess would
   * rename a page after demand it may not be for.
   */
  minWordingMappingConfidence: number;
};

export const contentPolicy: ContentPolicy = {
  version: CONTENT_POLICY_VERSION,
  minWordsForStructure: 120,
  wallOfTextWords: 400,
  minWordsForFormatting: 350,
  topicPrevalence: 0.5,
  minTopPagesForExpectation: 3,
  minTopDomainsForExpectation: 2,
  maxExpectedTopics: 12,
  maxEntities: 15,
  maxQuestions: 8,
  maxInternalLinks: 6,
  maxPagesAnalyzed: 60,
  maxPagePlans: 12,
  minTopicChars: 4,
  minSubtopicDomains: 3,
  appPathSegments: ['app', 'apps', 'create', 'editor', 'dashboard', 'account', 'workspace'],
  appMaxContentWords: 150,
  contentGapTargetTypes: ['landing', 'product', 'home', 'pricing'],
  // Use exact shared heading text to detect repeated copy across related landing pages.
  evidenceFamilyHeadingOverlap: 0.3,
  evidenceFamilyMinSharedHeadings: 5,
  evidenceFamilyMinHeadingWords: 3,
  minWordingMappingConfidence: 0.5,
};

/**
 * Markers of a question, a call to action and an author or date, matched against visible text
 * and anchors. Every rule is something the page itself shows, so a signal is only ever
 * `present` because the page said it.
 */
/**
 * `@2`: a question has to *open* with an interrogative, and a call to action is an action
 * label on a button, a link or a submit — read off the element, not searched for anywhere in
 * the anchor text.
 */
export const CONTENT_SIGNAL_VERSION = 'content_signals@2';

/**
 * Words and phrases a question opens with, lower-case and with `ё` folded to `е`. Only the
 * start of a heading counts: the same word further in is a comparison («выглядят как
 * настоящая съёмка») or a how-to title after a colon («Промпты: как описать кадр»), and
 * `content_signals@1` counted both as questions. Longer phrases are listed before the words
 * they begin with.
 */
export const QUESTION_OPENERS: readonly string[] = [
  'можно ли',
  'нужно ли',
  'надо ли',
  'стоит ли',
  'есть ли',
  'правда ли',
  'как',
  'что',
  'почему',
  'зачем',
  'сколько',
  'когда',
  'где',
  'какой',
  'какая',
  'какое',
  'какие',
  'каких',
  'каким',
  'какую',
  'кто',
  'чем',
  'кому',
  'куда',
  'откуда',
  'чей',
  'чья',
  'чье',
  'how',
  'what',
  'why',
  'when',
  'where',
  'which',
  'who',
  'can',
  'could',
  'do',
  'does',
  'did',
  'is',
  'are',
  'should',
  'will',
];

/**
 * What makes an element's label an action. `stems` are word starts, so every form of the verb
 * matches («создать», «создайте») while a word that merely contains it does not; stems that
 * would also start a common noun of site chrome («заказы», «записи», «оплата») are spelled
 * out to the verb form. `words` must match a whole token, `phrases` a run of whole tokens.
 */
export const CTA_VOCABULARY: {
  stems: readonly string[];
  words: readonly string[];
  phrases: readonly string[];
} = {
  stems: [
    'созда',
    'сгенер',
    'генерир',
    'попроб',
    'начни',
    'начнит',
    'зарегистр',
    'регистрац',
    'загруз',
    'получ',
    'купи',
    'оформ',
    'выбрат',
    'выбери',
    'выберит',
    'продолж',
    'заказат',
    'закажит',
    'записат',
    'запишит',
    'подписат',
    'подпишит',
    'скача',
    'оживи',
    'подобрат',
    'рассчита',
    'связат',
    'позвонит',
    'оплатит',
    'creat',
    'generat',
    'start',
    'register',
    'upload',
    'choos',
    'select',
    'continu',
    'subscrib',
    'download',
  ],
  words: ['начать', 'try', 'get', 'buy', 'order', 'book', 'join', 'signup', 'request'],
  phrases: ['оставить заявку', 'в корзину', 'sign up', 'get started'],
};

export type CtaPolicy = {
  /** A label longer than this is a sentence or a card title, not an action. */
  maxLabelWords: number;
  maxLabelChars: number;
  /** Action verbs open a label («Бесплатно попробовать» at the latest in second place). */
  verbWithinFirstTokens: number;
  /** Actions carried per page. */
  maxActions: number;
  /**
   * Page types whose visitor is expected to be offered a next step. An article, a listing, a
   * legal or utility page is read, not acted on, and missing a button there is not a defect.
   */
  requiredPageTypes: readonly PageTypeId[];
};

export const ctaPolicy: CtaPolicy = {
  maxLabelWords: 6,
  maxLabelChars: 60,
  verbWithinFirstTokens: 3,
  maxActions: 8,
  requiredPageTypes: ['home', 'landing', 'product', 'pricing'],
};

export const AUTHOR_MARKERS = /(автор|редактор|эксперт|рецензент|author|written by|reviewed by)/i;

export const DATE_MARKERS =
  /(обновлено|опубликовано|дата публикации|последнее обновление|updated on|published)/i;

export const SOURCE_MARKERS =
  /(источник|источники|по данным|согласно исследовани|references?|sources?)/i;
