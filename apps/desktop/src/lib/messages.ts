import type { Failure } from '../components/Feedback.js';

/** UI strings resolved from machine codes — the worker never sends localized text. */
const stageLabels: Record<string, string> = {
  'audit.started': 'Запуск аудита',
  'audit.completed': 'Аудит завершён',
  'audit.failed': 'Аудит не выполнен',
  'audit.partial': 'Аудит выполнен частично',

  'stage.discovery': 'Проверка адреса',
  'stage.discovery.validating_url': 'Проверяем адрес',
  'stage.discovery.resolving_host': 'Определяем хост',
  'stage.discovery.done': 'Адрес принят',
  'stage.discovery.robots': 'Читаем robots.txt',
  'stage.discovery.sitemap': 'Читаем sitemap',

  'stage.crawl_raw': 'Обход сайта',
  'stage.crawl_raw.fetching': 'Обходим страницы',
  'stage.crawl_raw.sitemap_urls': 'Проверяем URL из sitemap',
  'stage.crawl_raw.done': 'Обход завершён',

  'stage.render_sample': 'Рендеринг выборки',
  'stage.render_sample.rendering': 'Рендерим страницы в браузере',
  'stage.render_sample.done': 'Рендеринг завершён',

  'stage.classify': 'Разбор структуры',
  'stage.classify.fingerprinting': 'Ищем повторяющиеся шаблоны',
  'stage.classify.screenshots': 'Снимаем скриншоты шаблонов',
  'stage.classify.done': 'Структура разобрана',

  'stage.site_probe': 'Проверка домена',
  'stage.site_probe.host': 'Проверяем варианты хоста',
  'stage.site_probe.tls': 'Проверяем сертификат',
  'stage.site_probe.external_links': 'Проверяем внешние ссылки',
  'stage.site_probe.trailing_slash': 'Проверяем адреса со слэшем и без',
  'stage.site_probe.scripts': 'Читаем скрипты сайта',
  'stage.site_probe.done': 'Домен проверен',

  'stage.technical': 'Технический разбор',
  'stage.technical.analyzing': 'Анализируем собранные данные',
  'stage.technical.done': 'Анализ завершён',

  'stage.search_topics': 'Темы сайта',
  'stage.search_topics.reading_site': 'Читаем, о чём сайт',
  'stage.search_topics.done': 'Темы определены',

  'stage.wordstat_expansion': 'Сбор спроса',
  'stage.wordstat_expansion.collecting': 'Собираем запросы в Wordstat',
  'stage.wordstat_expansion.done': 'Спрос собран',

  'stage.keyword_processing': 'Обработка запросов',
  'stage.keyword_processing.normalizing': 'Приводим запросы к единому виду',
  'stage.keyword_processing.resolving': 'Разбираем спорные запросы',
  'stage.keyword_processing.done': 'Запросы обработаны',

  'stage.keyword_clustering': 'Группировка запросов',
  'stage.keyword_clustering.grouping': 'Группируем запросы по темам',
  'stage.keyword_clustering.trends': 'Смотрим динамику спроса',
  'stage.keyword_clustering.done': 'Группы собраны',

  'stage.search_serp': 'Проверка выдачи',
  'stage.search_serp.checking': 'Смотрим выдачу Яндекса',
  'stage.search_serp.done': 'Выдача проверена',
  'stage.search_index': 'Проверка индексации',
  'stage.search_index.checking': 'Смотрим, есть ли страницы в индексе Яндекса',
  'stage.search_index.done': 'Индексация проверена',

  'stage.landing_mapping': 'Посадочные страницы',
  'stage.landing_mapping.matching': 'Подбираем страницы под запросы',
  'stage.landing_mapping.done': 'Страницы сопоставлены',

  'stage.landing_mapping_refine': 'Уточнение по выдаче',
  'stage.landing_mapping_refine.matching': 'Уточняем страницы по выдаче',
  'stage.landing_mapping_refine.done': 'Страницы уточнены',

  'stage.search_opportunities_preliminary': 'Отбор запросов для выдачи',
  'stage.search_opportunities_preliminary.scoring': 'Выбираем, чью выдачу проверять',
  'stage.search_opportunities_preliminary.done': 'Запросы для выдачи отобраны',

  'stage.search_opportunities': 'Точки роста',
  'stage.search_opportunities.scoring': 'Оцениваем точки роста',
  'stage.search_opportunities.done': 'Точки роста определены',

  'stage.competitor_qualification': 'Отбор конкурентов',
  'stage.competitor_qualification.qualifying': 'Отбираем конкурентов из выдачи',
  'stage.competitor_qualification.done': 'Конкуренты отобраны',

  'stage.competitor_crawl': 'Чтение конкурентов',
  'stage.competitor_crawl.fetching': 'Читаем страницы конкурентов',
  'stage.competitor_crawl.done': 'Страницы конкурентов прочитаны',

  'stage.competitive_gaps': 'Сравнение с конкурентами',
  'stage.competitive_gaps.comparing': 'Сравниваем сайт с конкурентами',
  'stage.competitive_gaps.done': 'Сравнение завершено',

  'stage.content': 'Разбор контента',
  'stage.content.analyzing': 'Сравниваем страницы с прочитанным Топом',
  'stage.content.done': 'Контент разобран',

  'stage.geo_aeo': 'GEO/AEO-сигналы',
  'stage.geo_aeo.analyzing': 'Ищем прямые ответы, FAQ и разметку сущностей',
  'stage.geo_aeo.done': 'GEO/AEO-сигналы измерены',

  'stage.performance': 'Скорость загрузки',
  'stage.performance.measuring': 'Замеряем скорость выбранных страниц',
  'stage.performance.done': 'Скорость замерена',

  'stage.ai_analyst': 'AI-аналитик',
  'stage.ai_analyst.reasoning': 'AI-аналитик разбирает результаты',

  'stage.report': 'Формирование отчёта',
  'stage.report.rendering_pdf': 'Готовим PDF',
};

/**
 * What the running screen shows before the worker's first progress event arrives, so the list
 * does not grow under the user. It is a *fallback*: once events start, the screen renders the
 * stages the worker actually reported. A hardcoded list is how this screen ended up showing
 * five stages of the eighteen an audit runs.
 */
export const FALLBACK_STAGES = [
  'DISCOVERY',
  'CRAWL_RAW',
  'RENDER_SAMPLE',
  'CLASSIFY',
  'SITE_PROBE',
  'TECHNICAL',
  'SEARCH_TOPIC_DISCOVERY',
  'WORDSTAT_EXPANSION',
  'KEYWORD_PROCESSING',
  'KEYWORD_CLUSTERING',
  'SEARCH_SERP',
  'SEARCH_INDEX',
  'LANDING_MAPPING',
  'SEARCH_OPPORTUNITIES',
  'COMPETITOR_QUALIFICATION',
  'COMPETITOR_CRAWL',
  'COMPETITIVE_GAPS',
  'CONTENT',
  'GEO_AEO',
  'PERFORMANCE',
  'AI_ANALYST',
  'REPORT',
] as const;

const stageNames: Record<string, string> = {
  DISCOVERY: 'Подготовка',
  CRAWL_RAW: 'Обход сайта',
  RENDER_SAMPLE: 'Рендеринг выборки',
  CLASSIFY: 'Разбор структуры',
  SITE_PROBE: 'Проверка домена',
  TECHNICAL: 'Технический анализ',
  SEARCH_TOPIC_DISCOVERY: 'Темы сайта',
  WORDSTAT_EXPANSION: 'Сбор спроса',
  KEYWORD_PROCESSING: 'Обработка запросов',
  KEYWORD_CLUSTERING: 'Группировка запросов',
  SEARCH_SERP: 'Проверка выдачи',
  SEARCH_INDEX: 'Проверка индексации',
  LANDING_MAPPING: 'Посадочные страницы',
  SEARCH_OPPORTUNITIES: 'Точки роста',
  COMPETITOR_QUALIFICATION: 'Отбор конкурентов',
  COMPETITOR_CRAWL: 'Чтение конкурентов',
  COMPETITIVE_GAPS: 'Сравнение с конкурентами',
  CONTENT: 'Разбор контента',
  GEO_AEO: 'GEO/AEO-сигналы',
  AI_ANALYST: 'AI-аналитик',
  REPORT: 'Формирование отчёта',

  // Ids no stage executes today: they are reserved in the pipeline's stage enum, and a saved
  // audit or a not-implemented section still names them. Without a label here the progress
  // list printed the enum value itself.
  PERFORMANCE: 'Скорость загрузки',
  KEYWORDS: 'Запросы',
  SERP: 'Выдача',
  COMPETITORS: 'Конкуренты',
  SEMANTIC_ANALYSIS: 'Смысловой разбор',
  PRIORITIZATION: 'Приоритизация',
};

const errorMessages: Record<string, string> = {
  URL_INVALID: 'Не удалось разобрать адрес. Проверьте, что он выглядит как example.com',
  URL_SCHEME_NOT_ALLOWED: 'Поддерживаются только адреса http:// и https://',
  URL_HOST_BLOCKED: 'Этот адрес относится к локальной машине и не может быть просканирован',
  URL_ADDRESS_BLOCKED: 'Адрес ведёт во внутреннюю сеть — такие цели сканировать нельзя',
  DNS_RESOLUTION_FAILED: 'Не удалось определить IP-адрес сайта',
  REDIRECT_LIMIT_EXCEEDED: 'Слишком длинная цепочка редиректов',
  RESPONSE_TOO_LARGE: 'Страница слишком большая для анализа',
  DECOMPRESSION_LIMIT_EXCEEDED: 'Ответ сайта распаковывается в подозрительно большой объём',
  REQUEST_TIMEOUT: 'Сайт не ответил вовремя',
  NETWORK_ERROR: 'Не удалось соединиться с сайтом',
  TARGET_HTTP_ERROR: 'Сайт ответил ошибкой — анализировать нечего',
  TARGET_NOT_HTML: 'По этому адресу не HTML-страница',
  BROWSER_UNAVAILABLE:
    'Chromium для аудита не найден. Запустите Scanner заново через LAUNCH_* — он установит Chromium (или выполните pnpm browsers:install).',
  RENDER_FAILED: 'Не удалось сформировать PDF',
  RENDER_TIMEOUT: 'Страница не отрисовалась за отведённое время',
  AUDIT_NOT_FOUND: 'Аудит не найден',
  PERSISTENCE_ERROR: 'Не удалось обратиться к локальной базе данных',
  INTERNAL_ERROR: 'Внутренняя ошибка приложения',
};

export const stageLabel = (code: string): string => stageLabels[code] ?? 'Идёт работа';
/** Every id in the pipeline's stage enum has an entry above; the fallback is for old audits. */
export const stageName = (stage: string): string => stageNames[stage] ?? 'Этап аудита';

export const auditStatusLabel = (status: string): string =>
  ({
    CREATED: 'Создан',
    RUNNING: 'Выполняется',
    PARTIAL: 'Частично выполнен',
    COMPLETED: 'Завершён',
    FAILED: 'Не выполнен',
    CANCELLED: 'Отменён',
  })[status] ?? status;

/** Turns a worker or bridge error into something a person can act on — never a stack trace. */
export function describeFailure(
  error: unknown,
  fallback: { title: string; hint?: string },
): Failure {
  const detail = typeof error === 'string' ? error : JSON.stringify(error);

  for (const [code, message] of Object.entries(errorMessages)) {
    if (detail.includes(code)) return { title: message, hint: null, detail };
  }
  return { title: fallback.title, hint: fallback.hint ?? null, detail };
}
