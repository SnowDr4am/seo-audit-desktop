import { devBriefRu } from './devBrief.ru.js';
import { mainRu } from './main.ru.js';

/** Keys are machine codes from `AuditResult`; UI strings never live in the schema itself. */
export const ru = {
  ...devBriefRu,
  ...mainRu,

  'report.title': 'SEO-аудит сайта',
  'report.subtitle': 'Техническое состояние сайта, покрытие поискового спроса и точки роста',
  'report.generated_at': 'Дата аудита',
  'report.audit_id': 'ID аудита',
  'report.schema_version': 'Версия схемы',
  'report.app_version': 'Версия приложения',
  'report.profile': 'Профиль аудита',
  'report.profile.quick': 'Быстрый',
  'report.profile.deep': 'Полный',

  'section.overview': 'Обзор',
  'section.summary': 'Сводка',
  'section.page_basics': 'Стартовая страница',
  'section.findings': 'Технические находки',
  'section.crawl': 'Обход сайта',
  'section.indexability': 'Индексируемость и canonical',
  'section.on_page': 'Мета-данные и заголовки',
  'section.architecture': 'Структура и внутренние ссылки',
  'section.raw_render': 'Исходный HTML и страница после JavaScript',
  'section.pages': 'Страницы',
  'section.appendix': 'Приложение: границы проверки и методика',
  'section.coverage': 'Что вошло в аудит',
  'section.warnings': 'Предупреждения',
  'section.how_to_read': 'Как читать этот отчёт',

  'metric.pages_crawled': 'Страниц обойдено',
  'metric.indexable': 'Индексируемых',
  'metric.errors': 'Ошибок',
  'metric.warnings': 'Предупреждений',
  'metric.rendered': 'Отрендерено',
  'metric.failed': 'с ошибкой',
  'metric.of': 'из',
  'metric.budget': 'бюджет',

  'unit.seconds': 'с',
  'unit.minutes': 'мин',
  'unit.ms': 'мс',

  'field.input_url': 'Запрошенный URL',
  'field.final_url': 'Итоговый URL',
  'field.http_status': 'HTTP-статус',
  'field.redirects': 'Редиректы',
  'field.host': 'Хост',
  'field.title': 'Title',
  'field.h1': 'H1',
  'field.h1_count': 'Количество H1',
  'field.text_chars': 'Объём видимого текста',
  'field.content_type': 'Content-Type',
  'field.fetched_at': 'Время загрузки',
  'field.chars': 'знаков',
  'field.depth': 'уровень',
  'field.none': '—',
  'field.missing': 'отсутствует',
  'field.no_redirects': 'нет',
  'field.yes': 'да',
  'field.no': 'нет',
  'field.not_established': 'не установлено',

  'field.crawl_seed': 'Стартовый URL',
  'field.crawl_pages_requested': 'URL в обходе',
  'field.crawl_pages_fetched': 'Успешно загружено',
  'field.crawl_pages_failed': 'Ошибок загрузки',
  'field.crawl_blocked_by_robots': 'Запрещено robots.txt',
  'field.crawl_urls_discovered': 'Найдено URL',
  'field.crawl_urls_not_visited': 'Не обойдено (за пределами лимита)',
  'field.crawl_max_depth': 'Максимальная достигнутая глубина',
  'field.crawl_retries': 'Повторных попыток',
  'field.crawl_duration': 'Длительность обхода',
  'field.crawl_limited_by': 'Чем ограничен обход',
  'field.crawl_patterns': 'URL-паттернов охвачено',
  'field.crawl_selection': 'Как отбирались страницы',

  'crawl_selection.seed': 'стартовая страница',
  'crawl_selection.new_pattern': 'первая страница паттерна',
  'crawl_selection.anomaly': 'проверка после сбоя на соседней',
  'crawl_selection.landing': 'страница навигации',
  'crawl_selection.sitemap': 'объявлена в sitemap',
  'crawl_selection.sample': 'выборка внутри паттерна',
  'crawl_selection.key_page': 'ключевая страница',
  'crawl.plan_not_recorded': 'не записывалось в этой версии',

  'field.robots_url': 'Адрес robots.txt',
  'field.robots_status': 'Статус',
  'field.robots_groups': 'Групп User-agent',
  'field.robots_rules': 'Правил Allow/Disallow',
  'field.robots_crawl_delay': 'Crawl-delay',
  'field.robots_sitemaps': 'Объявленные Sitemap',
  'field.robots_allowed': 'URL явно разрешено',
  'field.robots_disallowed': 'URL запрещено',

  'field.sitemap_documents': 'Файлы sitemap',
  'field.sitemap_total_urls': 'URL в sitemap',
  'field.sitemap_urls_crawled': 'Из них проверено',
  'field.sitemap_urls_not_crawled': 'Не проверено (за пределами лимита)',
  'field.sitemap_missing_pages': 'Индексируемых страниц вне sitemap',
  'field.sitemap_limited': 'Чтение sitemap обрезано лимитом',

  'field.idx_indexable': 'Индексируемых страниц',
  'field.idx_noindex': 'Закрыто noindex',
  'field.idx_robots_blocked': 'Запрещено robots.txt',
  'field.idx_canonicalized': 'Canonical указывает на другой URL',
  'field.idx_non_html': 'Не HTML',
  'field.idx_error': 'Не загрузилось',

  'field.canonical_self': 'Canonical на себя',
  'field.canonical_other': 'Canonical на другой URL',
  'field.canonical_missing': 'Canonical отсутствует',
  'field.canonical_invalid': 'Canonical некорректен',
  'field.canonical_clusters': 'Кластеров canonical',

  'field.onpage_titles_missing': 'Страниц без Title',
  'field.onpage_titles_duplicated': 'Страниц с дублирующимся Title',
  'field.onpage_descriptions_missing': 'Страниц без description',
  'field.onpage_descriptions_duplicated': 'Страниц с дублирующимся description',
  'field.onpage_h1_missing': 'Страниц без H1',
  'field.onpage_h1_multiple': 'Страниц с несколькими H1',
  'field.onpage_hreflang_pages': 'Страниц с hreflang',
  'field.onpage_structured_data_pages': 'Страниц с JSON-LD',

  'field.links_internal': 'Внутренних ссылок',
  'field.links_external': 'Внешних ссылок',
  'field.links_nofollow': 'Внутренних nofollow',
  'field.links_broken': 'Ссылок на битые URL',
  'field.links_redirecting': 'Ссылок на редиректы',
  'field.depth_histogram': 'Страниц по глубине',
  'field.links_without_inlinks': 'Без входящих ссылок в измеренном графе обхода',

  'field.render_budget': 'Бюджет рендера',
  'field.render_selected': 'Отобрано страниц',
  'field.render_rendered': 'Отрендерено',
  'field.render_failed': 'Ошибок рендера',

  'field.limit_max_pages': 'Лимит страниц обхода',
  'limit.max_pages.full_crawl': 'без лимита — читаются все найденные страницы',
  'field.limit_safety_max_pages': 'Аварийный предел обхода',
  'field.limit_max_depth': 'Максимальная глубина',
  'field.limit_max_render': 'Максимум рендеров',
  'field.limit_concurrency': 'Параллельных запросов',
  'field.limit_timeout': 'Таймаут запроса',
  'field.limit_response_bytes': 'Максимальный размер ответа',
  'field.limit_redirects': 'Лимит редиректов',
  'field.limit_crawl_wall_clock': 'Лимит времени на обход сайта',
  'field.limit_retries': 'Максимум попыток на URL',
  'field.ruleset_version': 'Версия набора правил',
  'field.policy_version': 'Версия политики обхода',

  'crawl_limit.profile_max_pages': 'достигнут лимит страниц',
  'crawl_limit.wall_clock': 'достигнут лимит времени',
  'crawl_limit.max_depth': 'достигнута максимальная глубина',
  'crawl_limit.cancelled': 'обход остановлен',
  'crawl_limit.safety_cap': 'сработал аварийный предел обхода',
  'crawl_limit.not_limited': 'обход завершён полностью',
  'field.crawl_excluded': 'URL исключены из обхода',
  'crawl_exclusion.duplicate_url': 'тот же документ под другим адресом',
  'crawl_exclusion.faceted_navigation': 'комбинация фильтров, а не отдельный документ',
  'crawl_exclusion.query_combination_cap': 'слишком много вариантов одного списка',
  'crawl_exclusion.calendar_trap': 'календарь, генерирующий адреса без конца',
  'crawl_exclusion.path_too_deep': 'путь глубже любого реального документа',
  'crawl_exclusion.repeating_path_segment': 'зацикленный путь с повторяющимся сегментом',
  'crawl_exclusion.pattern_url_cap': 'один шаблон URL выдаёт больше адресов, чем возможно',
  'crawl_exclusion.robots_disallowed': 'запрещено robots.txt',
  'crawl_exclusion.non_crawlable_extension': 'файл, а не HTML-документ',
  'crawl_exclusion.off_site': 'другой домен',
  'crawl_exclusion.unsupported_scheme': 'не HTTP-адрес',
  'crawl_exclusion.max_depth': 'глубже максимальной глубины обхода',
  'crawl_exclusion.safety_cap': 'после срабатывания аварийного предела',

  'robots.unavailable': 'недоступен',
  'sitemap.kind.urlset': 'список URL',
  'sitemap.kind.sitemapindex': 'индекс',
  'sitemap.kind.unknown': 'не распознан',

  'canonical.self': 'на себя',
  'canonical.other': 'на другой URL',
  'canonical.missing': 'отсутствует',
  'canonical.invalid': 'некорректен',

  'indexability.indexable': 'Индексируется',
  'indexability.blocked': 'Не индексируется',
  'indexability.reason.robots_disallow': 'Запрещено robots.txt',
  'indexability.reason.meta_noindex': 'meta robots: noindex',
  'indexability.reason.x_robots_noindex': 'X-Robots-Tag: noindex',
  'indexability.reason.canonicalized_to_other_url': 'Canonical на другой URL',
  'indexability.reason.not_html': 'Не HTML',
  'indexability.reason.unknown': 'Не индексируется',

  'page.depth_unlinked': 'не достигнута по ссылкам обхода',
  'page.status_error': 'ошибка',

  'render.state.rendered': 'Отрендерено',
  'render.state.not_selected': 'Не выбиралась',
  'render.state.failed': 'Ошибка рендера',
  'render.state.skipped': 'Пропущено',

  'render_reason.homepage': 'главная страница',
  'render_reason.low_raw_text': 'мало текста в raw HTML',
  'render_reason.spa_markers_without_h1': 'нет H1 при признаках клиентского рендеринга',
  'render_reason.title_matches_homepage': 'Title совпадает с главной',
  'render_reason.seo_landing': 'посадочная страница',
  'render_reason.commercial_page': 'тарифы / коммерческая страница',
  'render_reason.trust_legal_page': 'юридическая / доверительная страница',
  'render_reason.noscript_heavy': 'много содержимого в noscript',
  'render_reason.anomalous_page': 'нетипичный ответ при обходе',
  'render_reason.representative_sample': 'выборка',
  'render_reason.template_sample': 'одна страница шаблона',

  'render_diff.text_only_after_render': 'Основной текст появляется только после исполнения JS',
  'render_diff.title_only_after_render': 'Title появляется только после исполнения JS',
  'render_diff.h1_only_after_render': 'H1 появляется только после исполнения JS',
  'render_diff.links_only_after_render': 'Внутренние ссылки появляются только после исполнения JS',
  'render_diff.text_lost_after_render': 'Часть текста из raw HTML исчезает после исполнения JS',
  'render_diff.h1_lost_after_render': 'H1 из raw HTML исчезает после исполнения JS',
  'render_diff.headings_lost_after_render': 'Заголовки из raw HTML исчезают после исполнения JS',
  'render_diff.links_lost_after_render':
    'Внутренние ссылки из raw HTML исчезают после исполнения JS',
  'render_diff.canonical_differs': 'Canonical в raw HTML и в DOM различаются',
  'render_diff.metadata_differs': 'Мета-данные в raw HTML и в DOM различаются',
  'render_diff.structured_data_only_after_render': 'JSON-LD появляется только после исполнения JS',

  'severity.critical': 'Критично',
  'severity.high': 'Ошибка',
  'severity.medium': 'Предупреждение',
  'severity.low': 'Замечание',
  'severity.info': 'Информация',

  'category.HTTP': 'HTTP',
  'category.INDEXABILITY': 'Индексируемость',
  'category.CANONICAL': 'Canonical',
  'category.META': 'Мета-данные',
  'category.HEADINGS': 'Заголовки',
  'category.ROBOTS': 'robots.txt',
  'category.SITEMAP': 'Sitemap',
  'category.LINKS': 'Внутренние ссылки',
  'category.STRUCTURED_DATA': 'Микроразметка',
  'category.RAW_RENDER': 'Raw / Rendered',
  'category.ARCHITECTURE': 'Структура сайта',
  'category.DUPLICATES': 'Дубли',
  'category.STRUCTURE': 'Структура текста',
  'category.VOLUME': 'Объём',
  'category.FORMAT': 'Форматирование',
  'category.QUESTIONS': 'Вопросы',
  'category.TOPICS': 'Темы',
  'category.TRUST': 'Доверие',
  'category.CTA': 'Призыв к действию',
  'category.ANSWERS': 'Ответы',
  'category.FAQ': 'FAQ',
  'category.ENTITY': 'Сущности',
  'category.CITABILITY': 'Факты',
  'category.OTHER': 'Прочее',

  'findings.empty': 'Детерминированные проверки CP1 не нашли проблем в рамках обхода.',

  'finding.TECH.HTTP.CLIENT_ERROR.title': 'Страницы отвечают ошибкой 4xx',
  'finding.TECH.HTTP.CLIENT_ERROR.description':
    'В рамках обхода часть URL вернула клиентскую ошибку. Такие URL не попадают в индекс, а внутренние ссылки на них тратят обход впустую.',
  'finding.TECH.HTTP.SERVER_ERROR.title': 'Страницы отвечают ошибкой 5xx',
  'finding.TECH.HTTP.SERVER_ERROR.description':
    'Сервер вернул ошибку. Это самый тяжёлый класс технических проблем: страница недоступна и людям, и роботам.',
  'finding.TECH.HTTP.FETCH_FAILED.title': 'URL не удалось загрузить',
  'finding.TECH.HTTP.FETCH_FAILED.description':
    'Запрос завершился таймаутом или сетевой ошибкой после разрешённых повторов. Возможна нестабильность сервера или защита от ботов.',
  'finding.TECH.HTTP.REDIRECT_CHAIN.title': 'URL отвечают редиректом',
  'finding.TECH.HTTP.REDIRECT_CHAIN.description':
    'Запрошенный адрес не является конечным. Отдельный редирект не является ошибкой, но внутренние ссылки лучше вести на конечный URL.',
  'finding.TECH.HTTP.EXCESSIVE_REDIRECTS.title': 'Длинные цепочки редиректов',
  'finding.TECH.HTTP.EXCESSIVE_REDIRECTS.description':
    'Три и более переходов до конечного URL. Каждое звено — дополнительный запрос и потеря части сигналов.',

  'finding.TECH.INDEXABILITY.NOINDEX.title': 'Страницы закрыты от индексации',
  'finding.TECH.INDEXABILITY.NOINDEX.description':
    'В meta robots или в заголовке X-Robots-Tag указан noindex. Если страница должна участвовать в поиске, директиву нужно снять.',
  'finding.TECH.INDEXABILITY.ROBOTS_BLOCKED.title': 'URL запрещены в robots.txt',
  'finding.TECH.INDEXABILITY.ROBOTS_BLOCKED.description':
    'Правило robots.txt запрещает обход этих адресов, и по самому адресу не понять, служебная это страница или контентная. Служебные разделы (вход, кабинет, корзина, метки кампаний) сюда не попадают — они закрыты уместно. Проверьте список: если среди адресов есть страницы, которые должны быть в поиске, сузьте правило.',
  'finding.TECH.INDEXABILITY.CONFLICTING_SIGNALS.title': 'Противоречивые сигналы индексации',
  'finding.TECH.INDEXABILITY.CONFLICTING_SIGNALS.description':
    'URL одновременно запрещён в robots.txt и содержит noindex. Робот не сможет прочитать noindex, потому что не имеет права загрузить страницу.',
  'finding.TECH.INDEXABILITY.NOFOLLOW_PAGE.title': 'Страницы с директивой nofollow',
  'finding.TECH.INDEXABILITY.NOFOLLOW_PAGE.description':
    'Директива nofollow на уровне страницы отменяет передачу веса по всем ссылкам документа.',

  'finding.TECH.CANONICAL.MISSING.title': 'Нет canonical',
  'finding.TECH.CANONICAL.MISSING.description':
    'На странице отсутствует rel=canonical. При наличии вариантов URL это оставляет выбор канонической версии поисковой системе.',
  'finding.TECH.CANONICAL.POINTS_TO_OTHER.title': 'Canonical указывает на другой URL',
  'finding.TECH.CANONICAL.POINTS_TO_OTHER.description':
    'Страница передаёт индексацию другому адресу. Если это не намеренная склейка, страница исключается из поиска.',
  'finding.TECH.CANONICAL.TEMPLATE_COLLAPSED.title':
    'Canonical склеивает целый шаблон страниц с одним адресом',
  'finding.TECH.CANONICAL.TEMPLATE_COLLAPSED.description':
    'Все или почти все страницы одного типа (одного шаблона) указывают в canonical — теге, ' +
    'которым страница называет свой основной адрес, — на одну и ту же чужую страницу, чаще ' +
    'всего на главную. Поисковик считает их копиями этой страницы и не показывает в поиске ' +
    'ни одну из них. Исправляется одной правкой шаблона.',
  'finding.TECH.CANONICAL.NON_200_TARGET.title': 'Canonical ведёт на недоступный URL',
  'finding.TECH.CANONICAL.NON_200_TARGET.description':
    'Целевой адрес canonical в рамках обхода ответил не 200. Такой canonical игнорируется или трактуется непредсказуемо.',
  'finding.TECH.CANONICAL.INVALID.title': 'Некорректное значение canonical',
  'finding.TECH.CANONICAL.INVALID.description': 'Значение rel=canonical не разбирается как URL.',

  'finding.TECH.META.TITLE_MISSING.title': 'Нет Title',
  'finding.TECH.META.TITLE_MISSING.description': 'У индексируемой страницы отсутствует тег title.',
  'finding.TECH.META.TITLE_EMPTY.title': 'Пустой Title',
  'finding.TECH.META.TITLE_EMPTY.description': 'Тег title присутствует, но не содержит текста.',
  'finding.TECH.META.TITLE_DUPLICATE.title': 'Дублирующиеся Title',
  'finding.TECH.META.TITLE_DUPLICATE.description':
    'Несколько индексируемых страниц имеют одинаковый title.',
  'finding.TECH.META.TITLE_TOO_LONG.title': 'Слишком длинный Title',
  'finding.TECH.META.TITLE_TOO_LONG.description':
    'Title длиннее 70 символов. Точная граница обрезки в выдаче зависит от ширины, а не от числа символов.',
  'finding.TECH.META.TITLE_TOO_SHORT.title': 'Слишком короткий Title',
  'finding.TECH.META.TITLE_TOO_SHORT.description': 'Title короче 10 символов.',
  'finding.TECH.META.DESCRIPTION_MISSING.title': 'Нет meta description',
  'finding.TECH.META.DESCRIPTION_MISSING.description':
    'У индексируемой страницы отсутствует описание, и сниппет формируется автоматически.',
  'finding.TECH.META.DESCRIPTION_DUPLICATE.title': 'Дублирующиеся meta description',
  'finding.TECH.META.DESCRIPTION_DUPLICATE.description':
    'Несколько индексируемых страниц имеют одинаковое описание.',

  'finding.CONTENT.STRUCTURE.NO_SUBHEADINGS.title': 'Длинный текст без подзаголовков',
  'finding.CONTENT.STRUCTURE.NO_SUBHEADINGS.description':
    'В теле страницы больше 400 слов и ни одного H2. Текст читается сплошной простынёй, ' +
    'и поисковик не видит, из каких смысловых блоков он состоит.',
  'finding.CONTENT.STRUCTURE.OUTLINE_BROKEN.title': 'Структура заголовков нарушена',
  'finding.CONTENT.STRUCTURE.OUTLINE_BROKEN.description':
    'H3 идёт раньше H2, подзаголовки дублируются или состоят из одного служебного слова — ' +
    'иерархия текста не читается.',
  'finding.CONTENT.VOLUME.BELOW_TOP.title': 'Содержания меньше, чем у прочитанного Топа',
  'finding.CONTENT.VOLUME.BELOW_TOP.description':
    'Объём собственного текста страницы ниже нижнего квартиля прочитанных страниц Топа ' +
    'того же типа. Это симптом неполного раскрытия темы, а не самостоятельный фактор.',
  'finding.CONTENT.FORMAT.PLAIN_TEXT_ONLY.title': 'Только сплошной текст',
  'finding.CONTENT.FORMAT.PLAIN_TEXT_ONLY.description':
    'На странице нет ни списков, ни таблиц, ни иллюстраций, хотя у большинства прочитанных ' +
    'страниц Топа того же типа они есть.',
  'finding.CONTENT.QUESTIONS.NOT_ANSWERED.title': 'Нет блока вопросов',
  'finding.CONTENT.QUESTIONS.NOT_ANSWERED.description':
    'Страница не отвечает ни на один вопрос заголовком и не размечена FAQPage, ' +
    'хотя большинство прочитанных страниц Топа того же типа вопросы разбирают.',
  'finding.CONTENT.TOPICS.UNCOVERED_SUBTOPICS.title': 'Подтемы Топа не раскрыты',
  'finding.CONTENT.TOPICS.UNCOVERED_SUBTOPICS.description':
    'Разделы, которые есть у большинства прочитанных страниц Топа того же типа, ' +
    'на странице не найдены ни в заголовках, ни в тексте.',
  'finding.CONTENT.TOPICS.QUERY_TERMS_MISSING.title': 'Слова запроса не найдены на странице',
  'finding.CONTENT.TOPICS.QUERY_TERMS_MISSING.description':
    'Часть слов головного запроса кластера, к которому привязана посадочная, не встречается ' +
    'ни в Title, ни в H1, ни в тексте — даже в других словоформах. Синонимы и перефразировки ' +
    'правило не видит, поэтому это повод проверить предмет страницы, а не вставлять фразу.',
  'finding.CONTENT.TRUST.UNATTRIBUTED.title': 'Нет автора и даты',
  'finding.CONTENT.TRUST.UNATTRIBUTED.description':
    'Материал не сообщает, кто его написал и когда. Читатель не может оценить актуальность.',
  'finding.CONTENT.CTA.MISSING.title': 'Нет призыва к действию',
  'finding.CONTENT.CTA.MISSING.description':
    'На коммерческой странице нет ни ссылки-действия, ни формы: посетителю не предложен ' +
    'следующий шаг.',

  'fact.content.no_h2_on_long_page': 'Длинные страницы без H2',
  'fact.content.outline_issue_codes': 'Нарушения структуры заголовков',
  'fact.content.words_below_top_p25': 'Объём против прочитанного Топа',
  'fact.content.no_lists_tables_or_figures': 'Страницы без списков, таблиц и иллюстраций',
  'fact.content.no_question_block_while_top_has_one': 'Нет вопросов, хотя они есть у Топа',
  'fact.content.subtopics_missing_against_top': 'Подтемы Топа, не найденные на странице',
  'fact.content.head_query_terms_absent':
    'Слова запроса, не найденные в Title, H1 и тексте (с учётом словоформ)',
  'fact.content.no_author_and_no_date': 'Материалы без автора и даты',
  'fact.content.no_action_anchor_or_form': 'Страницы без действия и формы',

  'content.unstructured_text_is_hard_to_scan':
    'Сплошной текст трудно просматривать, и его смысловые блоки не выделены.',
  'content.outline_does_not_read_as_a_hierarchy': 'Заголовки не складываются в иерархию.',
  'content.less_material_than_the_read_top':
    'Материала меньше, чем у прочитанного Топа. Это симптом неполного раскрытия, а не фактор.',
  'content.unformatted_against_the_read_top':
    'Большинство прочитанных страниц Топа подают то же списками или таблицами.',
  'content.questions_left_to_the_top':
    'Вопросы, которые разбирает Топ, на странице остаются без ответа.',
  'content.top_answers_more_of_the_question':
    'Прочитанный Топ раскрывает разделы, которых на странице нет.',
  'content.page_may_not_address_the_subject_it_is_mapped_to':
    'Возможно, страница не раскрывает предмет запроса. Синонимы правило не проверяет.',
  'content.reader_cannot_tell_who_wrote_it_or_when':
    'Читатель не видит, кто и когда написал материал.',
  'content.visitor_is_not_offered_a_next_step': 'Посетителю не предложен следующий шаг.',

  'content.add_subheadings': 'Разбить текст на разделы с подзаголовками H2.',
  'content.fix_outline': 'Выстроить заголовки по уровням.',
  'content.expand_to_top_range': 'Дописать недостающие разделы из плана страницы.',
  'content.add_lists_or_tables': 'Перевести перечисления в списки, сравнения — в таблицы.',
  'content.add_faq_block': 'Добавить блок вопросов и ответов.',
  'content.cover_missing_subtopics': 'Раскрыть подтемы из плана страницы.',
  'content.confirm_subject_in_own_words':
    'Проверить, раскрывает ли страница предмет запроса своими словами; дословная фраза не нужна.',
  'content.state_author_and_date': 'Указать автора и дату публикации или обновления.',
  'content.add_primary_cta': 'Добавить основной призыв к действию.',

  'impact.CONTENT.STRUCTURE.NO_SUBHEADINGS': 'Читаемость и понимание структуры текста',
  'impact.CONTENT.STRUCTURE.OUTLINE_BROKEN': 'Читаемость структуры текста',
  'impact.CONTENT.VOLUME.BELOW_TOP': 'Полнота раскрытия темы',
  'impact.CONTENT.FORMAT.PLAIN_TEXT_ONLY': 'Восприятие и удержание',
  'impact.CONTENT.QUESTIONS.NOT_ANSWERED': 'Покрытие вопросов пользователя',
  'impact.CONTENT.TOPICS.UNCOVERED_SUBTOPICS': 'Полнота ответа на интент',
  'impact.CONTENT.TOPICS.QUERY_TERMS_MISSING': 'Соответствие страницы запросу',
  'impact.CONTENT.TRUST.UNATTRIBUTED': 'Доверие к материалу',
  'impact.CONTENT.CTA.MISSING': 'Конверсия страницы',

  'finding.TECH.ANALYTICS.NOT_DETECTED.title': 'Счётчики аналитики не обнаружены',
  'finding.TECH.ANALYTICS.NOT_DETECTED.description':
    'Ни Яндекс Метрики, ни Google Analytics, ни Google Tag Manager не найдено ни в исходном HTML, ' +
    'ни в странице после JavaScript, ни в скриптах сайта, которые она загружает. Счётчик ещё ' +
    'может подключаться после согласия на cookies — проверьте это в кабинете аналитики.',
  'finding.COMMERCIAL.PRICE.NOT_VISIBLE.title': 'На странице тарифов не видно цены',
  'finding.COMMERCIAL.PRICE.NOT_VISIBLE.description':
    'На странице с тарифами не найдено ни одной суммы с валютой — ни в исходном HTML, ни в ' +
    'разметке Offer. Если страница не рендерилась, цена может выводиться скриптом.',
  'finding.COMMERCIAL.PRICE.ONLY_AFTER_RENDER.title': 'Цена появляется только после JavaScript',
  'finding.COMMERCIAL.PRICE.ONLY_AFTER_RENDER.description':
    'В исходном HTML цены нет, а в DOM после выполнения JavaScript она есть. Робот, который не ' +
    'выполняет скрипты, цену не увидит.',
  'finding.COMMERCIAL.OFFER_SCHEMA.MISSING.title': 'Цена без разметки Offer',
  'finding.COMMERCIAL.OFFER_SCHEMA.MISSING.description':
    'Цена на странице видна, но не описана разметкой schema.org Offer или Product с ценой.',
  'finding.TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED.title': 'Не указаны реквизиты владельца сайта',
  'finding.TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED.description':
    'На проверенных страницах коммерческого сайта не найдены ИНН и ОГРН (ОГРНИП) продавца. ' +
    'Без них покупатель не может проверить, с кем заключает сделку.',
  'finding.TRUST.LEGAL.TERMS_NOT_FOUND.title': 'Не найдена оферта или пользовательское соглашение',
  'finding.TRUST.LEGAL.TERMS_NOT_FOUND.description':
    'Ни в sitemap, ни в ссылках прочитанных страниц нет страницы оферты или условий ' +
    'использования, хотя сайт продаёт услугу.',
  'finding.TRUST.LEGAL.PRIVACY_NOT_FOUND.title': 'Не найдена политика конфиденциальности',
  'finding.TRUST.LEGAL.PRIVACY_NOT_FOUND.description':
    'Ни в sitemap, ни в ссылках прочитанных страниц нет политики конфиденциальности или ' +
    'обработки персональных данных.',
  'finding.TRUST.CONTACTS.NOT_FOUND.title': 'Не найдены контактные данные',
  'finding.TRUST.CONTACTS.NOT_FOUND.description':
    'Ни на одной проверенной странице нет телефона, почты или ссылки на мессенджер — ни ' +
    'текстом, ни ссылками tel:/mailto:. Ссылка «Контакты» этому не противоречит: она может ' +
    'вести на форму или раздел без самих контактных данных.',
  'finding.TRUST.CONTACTS.NO_DIRECT_CHANNEL.title': 'Нет прямого email, телефона или мессенджера',
  'finding.TRUST.CONTACTS.NO_DIRECT_CHANNEL.description':
    'Связаться с сервисом можно — через раздел поддержки или форму обращения. Но прямого адреса ' +
    'почты, телефона или мессенджера на проверенных страницах не найдено; часть посетителей ' +
    'ищет именно их, прежде чем платить.',
  'finding.TRUST.SOCIAL_PROOF.NOT_FOUND.title': 'Не найдены отзывы',
  'finding.TRUST.SOCIAL_PROOF.NOT_FOUND.description':
    'На проверенных главной, посадочных и коммерческих страницах нет блока отзывов и разметки ' +
    'Review или AggregateRating. Это рекомендация по доверию, а не ошибка SEO.',

  'fact.signals.analytics_not_detected': 'Где искали счётчики',
  'fact.signals.pricing_page_without_price': 'Страницы тарифов без цены',
  'fact.signals.price_only_in_rendered_dom': 'Цена есть только после JavaScript',
  'fact.signals.price_without_offer_markup': 'Цена без разметки Offer',
  'fact.signals.operator_details_not_found': 'Где искали реквизиты',
  'fact.signals.terms_page_not_found': 'Где искали оферту',
  'fact.signals.privacy_page_not_found': 'Где искали политику конфиденциальности',
  'fact.signals.contacts_not_found': 'Где искали контакты',
  'fact.signals.contact_channels_without_direct': 'Какие каналы связи найдены',
  'fact.signals.social_proof_not_found': 'Страницы без отзывов',

  'signals.tag_may_load_outside_checked_html':
    'Счётчик может подключаться вне проверенного HTML — отсутствие не доказано.',
  'signals.visitor_cannot_see_cost': 'Посетитель не видит, сколько стоит услуга.',
  'signals.price_depends_on_javascript': 'Цена зависит от выполнения JavaScript.',
  'signals.buyer_cannot_identify_seller': 'Покупатель не может установить, кто продавец.',
  'signals.social_proof_supports_choice':
    'Отзывы помогают выбору, но их отсутствие не фактор ранжирования.',

  'signals.verify_analytics_tags':
    'Проверить, установлены ли счётчики, и подключить их в исходном HTML.',
  'signals.show_prices_in_html': 'Показать цены тарифов текстом на странице.',
  'signals.render_prices_on_server': 'Отдавать цены в исходном HTML.',
  'signals.add_offer_markup': 'Разметить цены schema.org Offer.',
  'signals.publish_operator_details':
    'Опубликовать реквизиты: наименование или ФИО, ИНН, ОГРН (ОГРНИП).',
  'signals.publish_terms': 'Опубликовать оферту или пользовательское соглашение.',
  'signals.publish_privacy_policy': 'Опубликовать политику обработки персональных данных.',
  'signals.publish_contacts': 'Указать телефон, почту или мессенджер для связи.',
  'signals.add_direct_contact':
    'Рядом с формой или разделом поддержки указать почту или мессенджер для прямой связи.',
  'signals.show_social_proof': 'Добавить отзывы клиентов или примеры результатов.',

  'signals.state.detected': 'Обнаружено',
  'signals.state.not_detected_in_checked_html': 'Не обнаружено в проверенном HTML',
  'signals.state.not_checked': 'Не проверялось',
  'signals.analytics_verdict.detected': 'Обнаружено',
  'signals.analytics_verdict.confirmed_absent':
    'Не обнаружено: проверены исходный HTML, страница после JavaScript и скрипты сайта',
  'signals.analytics_verdict.not_confirmed':
    'Не подтверждено: в HTML счётчиков нет, но скрипты сайта прочитаны не полностью',
  'signals.analytics_verdict.not_checked': 'Не проверялось',
  'signals.free_access.explicit_trial': 'Есть бесплатная проба',
  'signals.free_access.free_credits_after_signup':
    'Бесплатные токены или кредиты после регистрации',
  'signals.free_access.freemium': 'Есть бесплатный тариф',
  'signals.free_access.not_found_on_checked_pages':
    'На проверенных публичных страницах не найдено явного сообщения о бесплатной пробе',
  'signals.free_access.not_checked': 'Не проверялось',
  'signals.source.static': 'исходный HTML',
  'signals.source.rendered': 'страница после JavaScript',
  'signals.source.bundle': 'скрипты сайта',
  'signals.presence.checked': 'Страница прочитана',
  'signals.presence.exists_not_checked': 'Страница есть, но не проверялась',
  'signals.presence.not_found_in_known_urls': 'Не найдена среди известных адресов',
  'signals.provider.yandex_metrika': 'Яндекс Метрика',
  'signals.provider.google_analytics': 'Google Analytics',
  'signals.provider.google_tag_manager': 'Google Tag Manager',
  'signals.site_kind.commercial': 'Коммерческий сайт',
  'signals.site_kind.informational': 'Информационный сайт',
  'signals.site_kind.unknown': 'Тип сайта не определён',

  'impact.TECH.ANALYTICS.NOT_DETECTED': 'Готовность к измерению трафика',
  'impact.COMMERCIAL.PRICE.NOT_VISIBLE': 'Коммерческие факторы',
  'impact.COMMERCIAL.PRICE.ONLY_AFTER_RENDER': 'Коммерческие факторы',
  'impact.COMMERCIAL.OFFER_SCHEMA.MISSING': 'Коммерческие факторы',
  'impact.TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED': 'Доверие к продавцу',
  'impact.TRUST.LEGAL.TERMS_NOT_FOUND': 'Доверие к продавцу',
  'impact.TRUST.LEGAL.PRIVACY_NOT_FOUND': 'Доверие к продавцу',
  'impact.TRUST.CONTACTS.NOT_FOUND': 'Доверие к продавцу',
  'impact.TRUST.CONTACTS.NO_DIRECT_CHANNEL': 'Доверие к продавцу',
  'impact.TRUST.SOCIAL_PROOF.NOT_FOUND': 'Доверие к продавцу',

  'finding.TECH.HEADINGS.H1_MISSING.title': 'Нет H1',
  'finding.TECH.HEADINGS.H1_MISSING.description':
    'В raw HTML индексируемой страницы отсутствует заголовок первого уровня.',
  'finding.TECH.HEADINGS.H1_MULTIPLE.title': 'Несколько H1 на странице',
  'finding.TECH.HEADINGS.H1_MULTIPLE.description':
    'На странице больше одного H1. В HTML5 это допустимо, но затрудняет определение основной темы документа.',

  'finding.TECH.ROBOTS.UNAVAILABLE.title': 'robots.txt недоступен',
  'finding.TECH.ROBOTS.UNAVAILABLE.description':
    'Файл не отдаётся или вернул ошибку. Само по себе это не ошибка сайта: при отсутствии robots.txt обход не ограничен.',
  'finding.TECH.ROBOTS.NO_SITEMAP_DECLARATION.title': 'В robots.txt не объявлен sitemap',
  'finding.TECH.ROBOTS.NO_SITEMAP_DECLARATION.description':
    'Директива Sitemap отсутствует, поэтому карту сайта приходится искать по соглашению.',
  'finding.TECH.ROBOTS.SITEMAP_DECLARATION_UNREACHABLE.title':
    'Объявленный в robots.txt sitemap недоступен',
  'finding.TECH.ROBOTS.SITEMAP_DECLARATION_UNREACHABLE.description':
    'robots.txt ссылается на карту сайта, которая не загружается.',
  'finding.TECH.ROBOTS.IMPORTANT_URL_BLOCKED.title': 'Важные URL запрещены в robots.txt',
  'finding.TECH.ROBOTS.IMPORTANT_URL_BLOCKED.description':
    'Правило robots.txt закрывает адреса, которые должны быть в поиске: они перечислены в sitemap, на них указывает canonical или hreflang, либо это страницы с контентом — разделы, карточки, статьи. Робот не прочитает их содержимое. Запреты служебных разделов (вход, кабинет, корзина, метки кампаний) сюда не входят.',

  'finding.TECH.SITEMAP.MISSING.title': 'XML-карта сайта не найдена',
  'finding.TECH.SITEMAP.MISSING.description':
    'Ни объявленный, ни стандартный адрес sitemap не отдал корректный XML.',
  'finding.TECH.SITEMAP.FETCH_FAILED.title': 'Sitemap не загрузился',
  'finding.TECH.SITEMAP.FETCH_FAILED.description':
    'Запрос карты сайта завершился сетевой ошибкой или таймаутом.',
  'finding.TECH.SITEMAP.INVALID_XML.title': 'Sitemap не разбирается как XML',
  'finding.TECH.SITEMAP.INVALID_XML.description':
    'Файл отдан, но его содержимое не является корректным urlset или sitemapindex.',
  'finding.TECH.SITEMAP.URL_NOT_OK.title': 'URL из sitemap отвечают не 200',
  'finding.TECH.SITEMAP.URL_NOT_OK.description':
    'Карта сайта предлагает роботу адреса, которые возвращают ошибку или редирект.',
  'finding.TECH.SITEMAP.URL_NOT_INDEXABLE.title': 'URL из sitemap не индексируются',
  'finding.TECH.SITEMAP.URL_NOT_INDEXABLE.description':
    'Адреса присутствуют в карте сайта, но закрыты noindex, robots.txt или canonical.',
  'finding.TECH.SITEMAP.PAGE_NOT_LISTED.title': 'Индексируемые страницы отсутствуют в sitemap',
  'finding.TECH.SITEMAP.PAGE_NOT_LISTED.description':
    'Страницы найдены обходом и открыты для индексации, но карта сайта их не перечисляет. Вывод сделан только по полностью прочитанной карте.',
  'finding.TECH.SITEMAP.LASTMOD_UNIFORM.title': 'Почти у всех URL в sitemap одна дата lastmod',
  'finding.TECH.SITEMAP.LASTMOD_UNIFORM.description':
    'Одинаковая дата изменения у большинства адресов обычно означает, что генератор ставит время сборки, а не дату правки страницы. Такой lastmod не помогает поиску понять, что обновилось.',
  'finding.TECH.SITEMAP.TRUNCATED.title': 'Чтение sitemap ограничено лимитом',
  'finding.TECH.SITEMAP.TRUNCATED.description':
    'Карта сайта больше, чем разрешено читать за один аудит, поэтому выводы по её полноте не делаются.',

  'finding.TECH.LINKS.BROKEN_INTERNAL.title': 'Внутренние ссылки ведут на битые URL',
  'finding.TECH.LINKS.BROKEN_INTERNAL.description':
    'Ссылки внутри сайта указывают на адреса, вернувшие ошибку.',
  'finding.TECH.LINKS.REDIRECTING_INTERNAL.title': 'Внутренние ссылки ведут на редиректы',
  'finding.TECH.LINKS.REDIRECTING_INTERNAL.description':
    'Ссылку можно вести сразу на конечный адрес и не тратить лишний запрос.',
  'finding.TECH.LINKS.NOFOLLOW_INTERNAL.title': 'Внутренние ссылки с rel=nofollow',
  'finding.TECH.LINKS.NOFOLLOW_INTERNAL.description':
    'Внутри сайта nofollow обычно не нужен и мешает распределению веса.',

  'finding.TECH.ARCHITECTURE.DEEP_PAGES.title': 'Страницы на большой глубине',
  'finding.TECH.ARCHITECTURE.DEEP_PAGES.description':
    'До страниц требуется четыре и более переходов от стартового URL.',
  'finding.TECH.ARCHITECTURE.NO_INTERNAL_INLINKS.title':
    'Нет входящих внутренних ссылок в рамках обхода',
  'finding.TECH.ARCHITECTURE.NO_INTERNAL_INLINKS.description':
    'Среди прочитанных страниц ни одна не ссылается на эти URL. Если обход ограничен лимитами, это наблюдение по измеренному графу ссылок, а не доказательство полного отсутствия ссылок на сайте.',
  'finding.TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS.title':
    'URL из sitemap без наблюдаемых входящих ссылок',
  'finding.TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS.description':
    'Адреса есть в карте сайта, но ни одна прочитанная страница на них не ссылается. Вывод сделан только при достаточном охвате sitemap обходом; сиротами они названы лишь когда обход прочитал всю карту.',

  'finding.TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE.title':
    'Адрес со слэшем и без слэша отдаёт одну страницу дважды',
  'finding.TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE.description':
    'Вариант адреса с добавленным или убранным слэшем отвечает 200 без редиректа и без canonical на основной адрес. Проверено на нескольких страницах из обхода.',
  'finding.TECH.DUPLICATES.URL_VARIANTS.title': 'Варианты одного URL доступны одновременно',
  'finding.TECH.DUPLICATES.URL_VARIANTS.description':
    'Адреса различаются только слэшем, регистром или www и при этом отвечают отдельно.',

  'finding.TECH.STRUCTURED_DATA.MALFORMED_JSON_LD.title': 'Некорректный JSON-LD',
  'finding.TECH.STRUCTURED_DATA.MALFORMED_JSON_LD.description':
    'Блок ld+json не разбирается как JSON, поэтому разметка не будет прочитана.',

  'finding.TECH.RENDER.CONTENT_ONLY_IN_DOM.title':
    'Основной текст отсутствует в raw HTML и появляется после клиентского рендеринга',
  'finding.TECH.RENDER.CONTENT_ONLY_IN_DOM.description':
    'Сервер отдаёт заметно меньше текста, чем видно в браузере после исполнения скриптов. Зафиксирован факт расхождения, а не вывод о том, что содержимое не будет проиндексировано.',
  'finding.TECH.RENDER.TITLE_ONLY_IN_DOM.title': 'Title появляется только после исполнения JS',
  'finding.TECH.RENDER.TITLE_ONLY_IN_DOM.description':
    'В ответе сервера title отсутствует и устанавливается скриптом.',
  'finding.TECH.RENDER.H1_ONLY_IN_DOM.title': 'H1 появляется только после исполнения JS',
  'finding.TECH.RENDER.H1_ONLY_IN_DOM.description':
    'В raw HTML заголовка первого уровня нет, в отрендеренном DOM он присутствует.',
  'finding.TECH.RENDER.LINKS_ONLY_IN_DOM.title':
    'Внутренние ссылки появляются только после исполнения JS',
  'finding.TECH.RENDER.LINKS_ONLY_IN_DOM.description':
    'Навигация строится скриптом, поэтому в ответе сервера часть ссылок отсутствует.',
  'finding.TECH.RENDER.CANONICAL_DIFFERS.title': 'Canonical различается в raw HTML и в DOM',
  'finding.TECH.RENDER.CANONICAL_DIFFERS.description':
    'Скрипт меняет rel=canonical после загрузки. Какое значение будет учтено — зависит от момента обработки страницы.',
  'finding.TECH.RENDER.METADATA_DIFFERS.title': 'Мета-данные различаются в raw HTML и в DOM',
  'finding.TECH.RENDER.METADATA_DIFFERS.description':
    'Title, description или meta robots переписываются на клиенте.',
  'finding.TECH.RENDER.CONTENT_LOST_IN_DOM.title':
    'После исполнения JS на странице заметно меньше текста, чем в ответе сервера',
  'finding.TECH.RENDER.CONTENT_LOST_IN_DOM.description':
    'Скрипт убирает или заменяет часть содержимого, которое сервер отдал в HTML. Робот и пользователь видят разные версии страницы. Зафиксирован факт расхождения, а не вывод об индексации.',
  'finding.TECH.RENDER.H1_LOST_IN_DOM.title': 'H1 исчезает после исполнения JS',
  'finding.TECH.RENDER.H1_LOST_IN_DOM.description':
    'В ответе сервера заголовок первого уровня есть, в отрендеренном DOM его нет.',
  'finding.TECH.RENDER.HEADINGS_LOST_IN_DOM.title': 'Заголовки исчезают после исполнения JS',
  'finding.TECH.RENDER.HEADINGS_LOST_IN_DOM.description':
    'Часть заголовков из ответа сервера отсутствует в DOM после загрузки скриптов.',
  'finding.TECH.RENDER.LINKS_LOST_IN_DOM.title': 'Внутренние ссылки исчезают после исполнения JS',
  'finding.TECH.RENDER.LINKS_LOST_IN_DOM.description':
    'Ссылки, которые есть в ответе сервера, скрипт убирает после загрузки.',
  'finding.TECH.RENDER.STRUCTURED_DATA_ONLY_IN_DOM.title':
    'JSON-LD появляется только после исполнения JS',
  'finding.TECH.RENDER.STRUCTURED_DATA_ONLY_IN_DOM.description':
    'Микроразметка вставляется скриптом и отсутствует в ответе сервера.',

  'inference.noindex_excludes_from_index':
    'Директива noindex является прямым указанием исключить документ из индекса.',
  'inference.robots_blocks_crawling_not_indexing':
    'robots.txt запрещает загрузку, но не гарантирует отсутствие URL в индексе.',
  'inference.blocked_page_noindex_is_unreachable':
    'Робот не увидит noindex на странице, которую ему запрещено загружать.',
  'inference.canonical_delegates_indexing':
    'Canonical на другой адрес — заявка на склейку: в поиске обычно остаётся целевой URL.',
  'inference.long_title_is_truncated_in_serp':
    'Длинный title, вероятно, будет обрезан в сниппете. Точная граница зависит от выдачи и не является фиксированной величиной.',
  'inference.client_rendered_content_may_be_missed':
    'Содержимое, доступное только после исполнения JS, обрабатывается поисковыми системами отдельным этапом и с задержкой. Это не означает, что оно не будет проиндексировано.',

  'rec.remove_noindex_if_page_should_rank':
    'Снять noindex со страниц, которые должны участвовать в поиске.',
  'rec.add_self_referencing_canonical': 'Добавить rel=canonical, указывающий на сам URL.',
  'rec.declare_sitemap_in_robots': 'Добавить директиву Sitemap в robots.txt.',
  'rec.publish_xml_sitemap': 'Опубликовать XML-карту сайта и объявить её в robots.txt.',

  'fact.http.client_error_urls': 'URL с ошибкой 4xx',
  'fact.http.server_error_urls': 'URL с ошибкой 5xx',
  'fact.http.fetch_error_codes': 'Коды ошибок загрузки',
  'fact.http.redirect_chains': 'Цепочки редиректов',
  'fact.http.long_redirect_chains': 'Длинные цепочки редиректов',
  'fact.indexability.noindex_urls': 'URL с noindex',
  'fact.indexability.robots_blocked_urls': 'URL, запрещённые robots.txt',
  'fact.robots.important_blocked_urls':
    'Закрытые в robots.txt адреса, которые должны индексироваться',
  'robots.block_reason.site_wide_rule': 'правило закрывает весь сайт',
  'robots.block_reason.sitemap_conflict': 'адрес есть в sitemap',
  'robots.block_reason.canonical_target': 'на адрес указывает canonical',
  'robots.block_reason.hreflang_target': 'на адрес указывает hreflang',
  'robots.block_reason.important_page_type': 'страница с контентом',
  'fact.indexability.conflicting_urls': 'URL с противоречивыми директивами',
  'fact.indexability.nofollow_pages': 'URL с nofollow',
  'fact.canonical.missing_urls': 'URL без canonical',
  'fact.canonical.target_urls': 'Цели canonical',
  'fact.canonical.template_collapsed': 'Шаблон, склеенный canonical',
  'fact.value.canonical_collapsed':
    '{pages} из {template_pages} страниц шаблона {pattern} указывают canonical на {target}',
  'fact.value.canonical_collapsed_home': '— это главная страница',
  'fact.value.canonical_collapsed_rendered': 'из них {count} — только после выполнения JavaScript',
  'rec.canonical_template_self':
    'Исправить шаблон: canonical каждой страницы должен указывать на её собственный адрес.',
  'fact.canonical.non_200_targets': 'Цели canonical со статусом не 200',
  'fact.canonical.invalid_values': 'Некорректные значения canonical',
  'fact.meta.title_missing_urls': 'URL без title',
  'fact.meta.title_empty_urls': 'URL с пустым title',
  'fact.meta.short_titles': 'Короткие title',
  'fact.meta.long_titles': 'Длинные title',
  'fact.meta.duplicate_titles': 'Группы одинаковых title',
  'fact.meta.description_missing_urls': 'URL без description',
  'fact.meta.duplicate_descriptions': 'Группы одинаковых description',
  'fact.headings.h1_missing_urls': 'URL без H1',
  'fact.headings.h1_counts': 'Количество H1 на страницу',
  'fact.robots.fetch_result': 'Ответ robots.txt',
  'fact.robots.sitemap_declarations': 'Объявления Sitemap',
  'fact.robots.unreachable_sitemap_declarations': 'Недоступные объявления Sitemap',
  'fact.sitemap.attempted_locations': 'Проверенные адреса sitemap',
  'fact.sitemap.fetch_errors': 'Ошибки загрузки sitemap',
  'fact.sitemap.parse_notes': 'Замечания разбора sitemap',
  'fact.sitemap.truncated': 'Обрезка чтения sitemap',
  'fact.sitemap.urls_with_bad_response': 'URL из sitemap с плохим ответом',
  'fact.sitemap.non_indexable_urls': 'Неиндексируемые URL из sitemap',
  'fact.sitemap.indexable_urls_not_listed': 'Индексируемые URL вне sitemap',
  'fact.sitemap.valuable_pages_not_listed': 'Посадочные и карточки вне sitemap',
  'fact.links.broken_internal_edges': 'Внутренние ссылки на битые URL',
  'fact.links.redirecting_internal_edges': 'Внутренние ссылки на редиректы',
  'fact.links.nofollow_internal_edges': 'Внутренние ссылки с nofollow',
  'fact.architecture.deep_urls': 'Глубокие URL',
  'fact.architecture.sitemap_urls_without_observed_inlinks':
    'URL из sitemap без наблюдаемых входящих ссылок',
  'fact.sitemap.lastmod_distribution': 'Распределение lastmod в sitemap',
  'fact.duplicates.trailing_slash_samples': 'Проверка вариантов со слэшем и без',
  'fact.render.text_lost_after_render': 'Сравнение объёма текста',
  'fact.render.h1_lost_after_render': 'Сравнение H1',
  'fact.render.headings_lost_after_render': 'Сравнение заголовков',
  'fact.render.links_lost_after_render': 'Сравнение внутренних ссылок',
  'fact.architecture.urls_without_observed_inlinks': 'URL без наблюдаемых входящих ссылок',
  'fact.duplicates.url_variant_groups': 'Группы вариантов URL',
  'fact.structured_data.malformed_blocks': 'Некорректные блоки JSON-LD',
  'fact.render.text_only_after_render': 'Сравнение объёма текста',
  'fact.render.title_only_after_render': 'Сравнение title',
  'fact.render.h1_only_after_render': 'Сравнение H1',
  'fact.render.links_only_after_render': 'Сравнение числа внутренних ссылок',
  'fact.render.canonical_differs': 'Сравнение canonical',
  'fact.render.metadata_differs': 'Сравнение мета-данных',
  'fact.render.structured_data_only_after_render': 'Сравнение JSON-LD',
  'fact.render.same_pattern_raw_gap': 'Страницы того же шаблона с тем же пробелом в исходном HTML',

  'error.REQUEST_TIMEOUT': 'таймаут',
  'error.NETWORK_ERROR': 'сетевая ошибка',
  'error.ROBOTS_DISALLOWED': 'запрещено robots.txt',
  'error.REDIRECT_LIMIT_EXCEEDED': 'превышен лимит редиректов',
  'error.DNS_RESOLUTION_FAILED': 'DNS не разрешается',
  'error.DECOMPRESSION_LIMIT_EXCEEDED': 'превышен лимит распаковки',
  'error.PROBE_BUDGET_EXHAUSTED': 'проверка остановлена лимитом',
  'error.RESPONSE_TOO_LARGE': 'ответ слишком большой',
  'error.TARGET_NOT_HTML': 'не HTML',
  'error.TARGET_HTTP_ERROR': 'сайт ответил ошибкой',
  'error.URL_INVALID': 'адрес не разобран',
  'error.URL_ADDRESS_BLOCKED': 'адрес во внутренней сети',
  'error.URL_HOST_BLOCKED': 'адрес локальной машины',
  'error.URL_SCHEME_NOT_ALLOWED': 'схема адреса не поддерживается',
  'error.REDIRECT_LOOP': 'петля редиректов',
  'error.RENDER_FAILED': 'страница не отрисовалась',
  'error.RENDER_TIMEOUT': 'таймаут отрисовки',

  /** Values of a fact row's `blocked_by` — what actually keeps the URL out of the index. */
  'indexability.blocker.robots': 'robots.txt',
  'indexability.blocker.meta': 'meta robots: noindex',
  'indexability.blocker.header': 'X-Robots-Tag: noindex',
  'indexability.blocker.canonical': 'canonical на другой URL',

  /**
   * Values of a fact row's `state` — how a probed variant or link actually answered. Printed
   * in the row itself, so these are fragments rather than sentences.
   */
  'fact.value.state.ok': 'отвечает',
  'fact.value.state.redirect': 'редирект',
  'fact.value.state.client_error': 'ошибка 4xx',
  'fact.value.state.server_error': 'ошибка 5xx',
  'fact.value.state.error': 'ошибка',
  'fact.value.state.unverified': 'не проверен',

  /** Values of a fact row's `code` — which observation of the finding this row is. */
  'fact.value.code.skipped_level': 'пропуск уровня',
  'fact.value.code.starts_below_h1': 'начало не с H1',
  'fact.value.code.empty_heading': 'пустой заголовок',
  'fact.value.code.repeated_heading': 'повтор заголовка',
  'fact.value.code.reciprocal_missing': 'нет обратной ссылки',
  'fact.value.code.duplicate_target': 'дубль адреса',
  'fact.value.code.duplicate_value': 'дубль значения',
  'fact.value.code.invalid_syntax': 'неверный синтаксис',
  'fact.value.code.self_hreflang_vs_canonical': 'hreflang расходится с canonical',
  'fact.value.code.target_outside_crawl_scope': 'цель вне обхода',
  'fact.value.code.target_not_200': 'цель отвечает не 200',
  'fact.value.code.target_not_indexable': 'цель неиндексируема',
  'fact.value.code.target_has_no_hreflang_observed': 'у цели hreflang не найден',

  /**
   * A warning whose message is not in `WARNING_MESSAGE_KEYS` falls back to the sentence for
   * its code, so an internal English message never reaches the reader.
   */
  'warning.code.LANDING_ACTION_RECONCILED_WITH_INTENT':
    'Действие по пересечению посадочных приведено в соответствие с анализом интентов',
  'warning.code.DNS_RESOLUTION_FAILED': 'Не удалось определить IP-адрес',
  'warning.code.REQUEST_TIMEOUT': 'Ответа не дождались',
  'warning.code.NETWORK_ERROR': 'Соединение не удалось',
  'warning.code.REDIRECT_LIMIT_EXCEEDED': 'Слишком длинная цепочка редиректов',
  'warning.code.REDIRECT_LOOP': 'Петля редиректов',
  'warning.code.RESPONSE_TOO_LARGE': 'Ответ слишком большой для разбора',
  'warning.code.DECOMPRESSION_LIMIT_EXCEEDED': 'Ответ распаковывается в слишком большой объём',
  'warning.code.TARGET_HTTP_ERROR': 'Страница ответила ошибкой',
  'warning.code.TARGET_NOT_HTML': 'По адресу не HTML-страница',
  'warning.code.STAGE_FAILED': 'Этап аудита не выполнен',
  'warning.code.PERSISTENCE_ERROR': 'Не удалось записать данные на диск',
  'warning.code.RENDER_FAILED': 'Страницу не удалось открыть в браузере',
  'warning.code.RENDER_TIMEOUT': 'Страница не отрисовалась за отведённое время',
  'warning.code.BROWSER_UNAVAILABLE': 'Браузер для рендеринга недоступен',
  'warning.code.ROBOTS_UNAVAILABLE': 'robots.txt прочитать не удалось',
  'warning.code.SITEMAP_UNAVAILABLE': 'sitemap прочитать не удалось',
  'warning.code.CRAWL_BUDGET_EXHAUSTED': 'Обход остановлен лимитом',
  'warning.code.PROVIDER_NOT_CONFIGURED': 'Провайдер не настроен',
  'warning.code.PROVIDER_AUTH_FAILED': 'Провайдер не принял ключ доступа',
  'warning.code.PROVIDER_PERMISSION_DENIED': 'Провайдер отклонил запрос',
  'warning.code.PROVIDER_RATE_LIMITED': 'Провайдер ограничил частоту запросов',
  'warning.code.PROVIDER_QUOTA_EXCEEDED': 'Квота провайдера исчерпана',
  'warning.code.PROVIDER_INVALID_REQUEST': 'Провайдер не принял запрос',
  'warning.code.PROVIDER_MODEL_UNAVAILABLE': 'Запрошенная модель недоступна',
  'warning.code.PROVIDER_UNAVAILABLE': 'Провайдер не вернул данных',
  'warning.code.PROVIDER_TIMEOUT': 'Провайдер не ответил вовремя',
  'warning.code.PROVIDER_RESPONSE_INVALID': 'Ответ провайдера не разобран',
  'warning.code.PROVIDER_BUDGET_EXHAUSTED': 'Бюджет обращений к провайдеру исчерпан',
  'warning.code.INTERNAL_ERROR': 'Внутренняя ошибка приложения',

  'warning.competitor_page_unread': 'Страницу конкурента не удалось прочитать',
  'warning.competitor_page_unrendered': 'Страницу конкурента не удалось открыть в браузере',
  'warning.extra_serp_unchecked': 'Дополнительную выдачу проверить не удалось',
  'warning.serp_unchecked': 'Выдачу по запросу проверить не удалось',
  'warning.serp_budget': 'Проверка выдачи остановлена лимитом',
  'warning.ambiguous_kept': 'Спорные запросы остались с детерминированным вердиктом',
  'warning.wordstat_refused': 'Провайдер данных о спросе отклонил запрос',
  'warning.keywords_budget': 'Сбор запросов остановлен лимитом',
  'warning.trends_missing': 'Динамика спроса по кластеру не собрана',
  'warning.host_variants': 'Варианты хоста проверить не удалось',
  'warning.tls_uninspected': 'TLS-сертификат проверить не удалось',
  'warning.external_links': 'Внешние ссылки проверить не удалось',
  'warning.new_landing_dropped':
    'Рекомендация создать новую страницу противоречила данным выдачи и не вошла в отчёт',

  'coverage.performance.provider_not_configured':
    'Полевые данные (CrUX) не подключены — есть только лабораторный замер',
  'collection.state.completed': 'Проверено полностью',
  'collection.state.complete_with_failures': 'Проверено с ошибками на части страниц',
  'collection.state.partial': 'Проверено частично',
  'coverage.technical.crawl_pages_failed':
    'Обойдены все найденные URL: прочитано {fetched} из {discovered}, не удалось получить — {failed}.',
  'coverage.technical.crawl_wall_clock':
    'Обход остановлен по времени: прочитано {fetched} страниц из {discovered} найденных URL.',
  'coverage.technical.crawl_profile_max_pages':
    'Обход остановлен лимитом страниц: прочитано {fetched} из {discovered} найденных URL.',
  'coverage.technical.crawl_safety_cap':
    'Обход остановлен аварийным пределом: прочитано {fetched} из {discovered} найденных URL.',
  'coverage.technical.crawl_cancelled':
    'Обход прерван: прочитано {fetched} страниц из {discovered} найденных URL.',
  'collection.state.insufficient': 'Недостаточно данных',
  'score.composition.performance_dominant':
    'Из чего сложилась оценка: {percent}% снятых баллов дала лабораторная скорость {pages} измеренных страниц (из {selected} отобранных). Её вклад в этот балл ограничен потолком и понижен по покрытию замера; полная оценка скорости стоит отдельным числом ниже. {rest} Это не оценка всего технического SEO сайта: базовые проверки — коды ответов, canonical, hreflang, robots, sitemap, внутренние ссылки — разобраны в своих разделах отдельно.',
  'score.composition.performance_dominant_unknown_scope':
    'Из чего сложилась оценка: {percent}% снятых баллов дала лабораторная скорость. Её вклад в этот балл ограничен потолком; полная оценка скорости стоит отдельным числом ниже. {rest} Это не оценка всего технического SEO сайта: базовые проверки — коды ответов, canonical, hreflang, robots, sitemap, внутренние ссылки — разобраны в своих разделах отдельно.',
  'score.composition.other_penalty': 'Остальные технические проверки сняли {points} балла из 100.',
  'score.composition.no_other_penalty': 'Другие технические проверки баллов не сняли.',
  'coverage.serp.partial_cluster_coverage':
    'Выдача проверена по {checked} кластерам из {eligible}; по остальным позиции не измерялись.',
  'collection.state.not_measured': 'Не проверялось',
  'collection.state.skipped_budget': 'Не завершено: закончился бюджет',
  'collection.state.failed': 'Ошибка',
  'status.ok': 'Проверено',
  'status.partial': 'Частично',
  'status.not_analyzed': 'Не выполнено',
  'status.not_implemented': 'Пока не анализируется',
  'status.failed': 'Ошибка',

  'reason.not_implemented_in_checkpoint': 'Раздел появится в следующих версиях приложения',
  'reason.no_readable_content': 'Обход не дал ни одной страницы с собственным текстом',
  'reason.provider_not_configured': 'Провайдер не настроен',
  'reason.provider_error': 'Ошибка провайдера',
  'reason.budget_exhausted': 'Исчерпан бюджет',
  'reason.not_in_profile': 'Не входит в профиль аудита',
  'reason.target_blocked': 'Целевой сайт недоступен для анализа',
  'reason.internal_error': 'Внутренняя ошибка',
  'reason.renderer_unavailable': 'Браузер для рендеринга недоступен на этой машине',
  'reason.render_failed': 'Часть страниц сайта не открылась в браузере',
  'reason.no_seeds': 'Из содержимого сайта не удалось собрать ни одной опорной фразы',
  'reason.no_clusters': 'Собранные запросы не сгруппировались ни в один кластер',
  'reason.no_confirmed_clusters': 'Ни один кластер не подтверждён как тема этого сайта',
  'reason.no_serp_results': 'Выдача по запросам сайта не собиралась',
  'reason.no_qualified_competitors': 'В прочитанной выдаче не нашлось конкурентов для сравнения',
  'reason.no_crawled_competitors': 'Ни одну страницу конкурентов не удалось прочитать',

  // Причины, по которым AI-анализ не выполнился. Оператор чинит их в разных местах: ключ,
  // доступ к модели, лимит запросов — поэтому раздел называет конкретную, а не «не удалось».
  'analyst.reason.provider_not_configured': 'ключ LLM-провайдера не задан',
  'analyst.reason.provider_not_authorized': 'провайдер отклонил ключ или доступ к модели',
  'analyst.reason.model_unavailable': 'выбранная модель недоступна на этом аккаунте',
  'analyst.reason.provider_rate_limited': 'провайдер ограничил частоту запросов',
  'analyst.reason.provider_timeout': 'провайдер не ответил за отведённое время',
  'analyst.reason.provider_error': 'ошибка на стороне провайдера',
  'analyst.reason.invalid_response': 'ответ модели не прошёл проверку и был отброшен',
  'analyst.reason.input_too_large': 'сводка аудита не поместилась в один запрос',
  'analyst.reason.budget_exhausted': 'исчерпан бюджет на AI-анализ',

  'content.unavailable': 'Контент не анализировался',
  'content.disclaimer':
    'Раздел описывает страницы, которые обход действительно прочитал. Ожидания взяты только ' +
    'из прочитанных страниц Топа того же типа: где такого Топа нет, страница описана сама по ' +
    'себе и разрывов ей не приписывается.',
  'content.metric.pages_analyzed': 'Страниц разобрано',
  'content.metric.pages_analyzed_hint': 'из них с эталоном Топа: {benchmarked}',
  'content.metric.page_plans': 'Планов страниц',
  'content.metric.findings': 'Находок по контенту',
  'content.scope.page_only': 'Сравнивать не с чем — Топ этого типа не прочитан',
  'content.scope.benchmarked': 'Сравнение с {pages} стр. Топа с {domains} доменов',
  'content.basis.cluster_ranking_pages': 'эталон — страницы, ранжирующиеся по тому же кластеру',
  'content.basis.page_type': 'эталон — прочитанные страницы Топа того же типа',
  'content.top_words': 'Топ: {p25}–{p75}, медиана {median}',
  'content.outline': 'H2: {h2} · H3: {h3} · списков: {lists} · таблиц: {tables}',
  'content.benchmark.competitor_pages_not_read':
    'Страницы конкурентов не читались, поэтому ожидания по содержанию не выводились.',
  'content.benchmark.top_sample_too_small':
    'Прочитанных страниц Топа одного типа оказалось слишком мало, чтобы говорить о норме.',
  'content.signal.faq_schema': 'FAQPage-разметка',
  'content.signal.faq_headings': 'блок вопросов',
  'content.signal.question_headings': 'заголовки-вопросы',
  'content.signal.author_named': 'указан автор',
  'content.signal.date_stated': 'указана дата',
  'content.signal.sources_cited': 'есть источники',
  'content.signal.examples_shown': 'примеры и иллюстрации',
  'content.signal.lists_used': 'списки',
  'content.signal.tables_used': 'таблицы',
  'content.signal.media_used': 'изображения',
  'content.signal.cta_present': 'призыв к действию',
  'content.signal.form_present': 'форма',

  'section.performance': 'Скорость загрузки',
  'performance.not_checked': 'Скорость в этом аудите не измерялась',
  'performance.disclaimer':
    'Лабораторные и полевые данные — разные источники. Лабораторный замер — одна холодная ' +
    'загрузка страницы в локальном браузере с троттлингом; полевые данные — 75-й перцентиль ' +
    'реальных пользователей Chrome. Где они расходятся, показаны оба. Влияние скорости на ' +
    'позиции аудит не измерял.',
  'performance.thresholds':
    'Пороги: Web Vitals (web.dev) — LCP 2,5/4 с, INP 200/500 мс, CLS 0,1/0,25, TTFB 0,8/1,8 с; ' +
    'вес JS и изображений — политика приложения (≈ две медианы HTTP Archive).',
  'performance.conditions':
    'Лаборатория: мобильный экран {width}px, CPU ×{cpu}, сеть {down} Мбит/с и {latency} мс, ' +
    'холодный кэш, наблюдение {observed} после загрузки',
  'performance.sampling':
    'Измерено страниц: {measured} из {selected} отобранных (бюджет {budget}); не измерено: ' +
    '{failed} из отобранных и {unmeasured} остальных страниц обхода',
  'performance.source.measured': 'измерено',
  'performance.source.partial': 'измерено частично',
  'performance.source.no_data': 'у источника нет данных по сайту',
  'performance.source.provider_not_configured': 'источник не настроен',
  'performance.source.renderer_unavailable': 'браузер недоступен на этой машине',
  'performance.source.failed': 'замер не удался',
  'performance.source.not_run': 'не выполнялось',
  'performance.lab': 'Лабораторный замер',
  'performance.field': 'Полевые данные (CrUX)',
  'performance.field_scope.url': 'страница',
  'performance.field_scope.origin': 'весь сайт (origin)',
  'performance.reason.home': 'главная',
  'performance.reason.landing': 'посадочная кластера',
  'performance.reason.template_representative': 'представитель шаблона',
  'performance.reason.render_anomaly': 'аномалия рендеринга',
  'performance.run.measured': 'измерено',
  'performance.run.failed': 'не измерено: {code}',
  'performance.run.invalid': 'замер неполный и не учитывается: {reasons}',
  'performance.coverage_incomplete':
    'надёжно измерено {valid} из {selected} отобранных страниц — остальные не измерены, ' +
    'а не быстрые; выводы о скорости по сайту предварительные',
  'performance.invalid.load_failed': 'страница не загрузилась',
  'performance.invalid.http_status_not_ok': 'сервер не вернул страницу',
  'performance.invalid.final_url_other_host': 'загрузка ушла на другой сайт',
  'performance.invalid.no_contentful_paint': 'страница не отрисовалась',
  'performance.invalid.required_metrics_missing': 'браузер не сообщил LCP или CLS',
  'performance.invalid.document_not_loaded': 'HTML-документ не догрузился',
  'performance.invalid.stylesheets_not_loaded': 'стили страницы не загрузились',
  'performance.invalid.blank_document': 'документ почти пустой',
  'performance.invalid.content_footprint_missing': 'на странице нет основного текста',
  'performance.invalid.transfer_collapsed_vs_previous':
    'загружено в разы меньше, чем при прошлом замере этой страницы',
  'performance.invalid.transfer_collapsed_vs_template':
    'загружено в разы меньше, чем на других страницах этого шаблона',
  'performance.invalid.invalid_sample': 'замер неполный',
  'performance.invalid.other': 'замер неполный',
  'performance.weight': 'вес {total}, запросов {requests}',
  'performance.weight_floor': 'часть запросов отклонена фильтром — вес не меньше указанного',
  'performance.resource.document': 'HTML',
  'performance.resource.script': 'JS',
  'performance.resource.stylesheet': 'CSS',
  'performance.resource.image': 'изображения',
  'performance.resource.font': 'шрифты',
  'performance.resource.media': 'медиа',
  'performance.resource.other': 'прочее',
  'performance.rating.good': 'хорошо',
  'performance.rating.needs_improvement': 'требует улучшения',
  'performance.rating.poor': 'плохо',
  'performance.not_measured': 'не измерено',
  'performance.diagnostic': 'диагностика, не Core Web Vital',
  'performance.not_measured.lab_has_no_interaction': 'в лаборатории не измеряется',
  'performance.not_measured.no_entry_reported': 'браузер не сообщил значение',
  'performance.not_measured.not_in_field_record': 'нет в полевых данных',
  'performance.not_measured.invalid_sample': 'замер неполный',
  'performance.label.render_blocking': 'Блокируют отрисовку',
  'performance.label.largest': 'Самые тяжёлые ресурсы',
  'performance.label.resources': 'Вес по типам',

  'section.changes': 'Изменения с прошлого аудита',
  'diff.no_baseline': 'Это первый аудит этого сайта — сравнивать не с чем',
  'diff.different_host': 'Базовый аудит относится к другому сайту — сравнение не выполняется',
  'diff.baseline': 'Базовый аудит',
  'diff.baseline_value': 'аудит от {date}',
  'diff.value.severity.critical': 'критично',
  'diff.value.severity.high': 'ошибка',
  'diff.value.severity.medium': 'предупреждение',
  'diff.value.severity.low': 'замечание',
  'diff.value.severity.info': 'информация',
  'diff.value.confidence.high': 'высокая',
  'diff.value.confidence.medium': 'средняя',
  'diff.value.confidence.low': 'низкая',
  'diff.schema': 'Версия схемы',
  'diff.coverage': 'Охват обхода',
  'diff.pages': 'страниц обойдено: было {previous}, стало {current}',
  'diff.none': 'нет',
  'diff.non_comparable': 'сравнение некорректно',
  'diff.change': '{field}: было {previous}, стало {current}',
  'diff.metric_value': 'было {previous}, стало {current}',
  'diff.cluster_parts': 'кластеров до: {previous}, после: {current}',
  'diff.action_counts':
    'закрыто {resolved}, осталось {open}, не перепроверено {unchecked} из {total}',
  'diff.fixed': 'Исправлено',
  'diff.appeared': 'Новое',
  'diff.remaining': 'Осталось',
  'diff.not_rechecked': 'Не перепроверено',
  'diff.measured': 'Измеримые показатели сайта',
  'diff.scope_metrics': 'Охват самого аудита (не оценка сайта)',
  'diff.scope_value': 'в прошлом аудите {previous}, в этом {current}',
  'diff.search': 'Кластеры спроса',
  'diff.performance': 'Скорость',
  'diff.actions': 'План работ прошлого аудита',
  'diff.performance_not_comparable': 'Метрик, которые сравнивать нельзя',
  'diff.performance_unreliable': 'Сравнение скорости ненадёжно из-за различий в измерениях',
  'diff.performance_source.lab': 'лабораторный замер',
  'diff.performance_sample_note':
    'Каждое значение — одна холодная загрузка страницы в каждом из аудитов. Разницу между двумя такими загрузками нельзя читать как изменение сайта.',
  'diff.performance_source.field': 'полевые данные',
  'diff.verdict.resolved': 'находки больше нет, область проверена',
  'diff.verdict.new': 'появилось в этом аудите',
  'diff.verdict.persistent': 'без изменений',
  'diff.verdict.not_rechecked': 'в этом аудите не проверялось',
  'diff.field.severity': 'тяжесть',
  'diff.field.confidence': 'уверенность',
  'diff.field.affected': 'затронуто страниц',
  'diff.field.evidence': 'доказательств',
  'diff.field.template_prevalence': 'шаблонов затронуто',
  'diff.reason.section_not_analyzed': 'раздел в этом аудите не анализировался',
  'diff.reason.url_outside_current_crawl': 'страница не попала в выборку этого обхода',
  'diff.reason.template_outside_current_crawl': 'шаблон не попал в выборку этого обхода',
  'diff.cluster.changed': 'состав заметно изменился',
  'diff.cluster.merged': 'вошёл в другой кластер',
  'diff.cluster.split': 'разделился на несколько',
  'diff.cluster.new': 'новый',
  'diff.cluster.disappeared': 'исчез',
  'diff.cluster.insufficient_match': 'сопоставить не удалось',
  'diff.cluster.persisted': 'без изменений',
  'diff.action.resolved': 'выполнено',
  'diff.action.partially_resolved': 'выполнено частично',
  'diff.action.still_open': 'осталось',
  'diff.action.not_rechecked': 'не перепроверено',
  'diff.action.superseded': 'задача больше не актуальна',
  'diff.metric.technical': 'Техническое состояние',
  'diff.metric.search_coverage': 'Покрытие поискового спроса',
  'diff.metric.search_clusters': 'Кластеров в анализе',
  'diff.note.schema_differs':
    'аудиты записаны разными версиями схемы; обе стороны приведены к текущей перед сравнением',
  'diff.note.profile_differs': 'аудиты выполнены разными профилями',
  'diff.note.coverage_widened':
    'измерение стало полнее: обойдено больше страниц, чем в прошлый раз',
  'diff.note.coverage_narrowed': 'измерение стало у́же: обойдено меньше страниц, чем в прошлый раз',
  'diff.note.denominator_changed':
    'знаменатель показателя изменился — изменение числа не описывает изменение сайта',
  'diff.note.not_measured_before': 'в прошлом аудите не измерялось',
  'diff.note.some_findings_not_rechecked':
    'часть находок в этом аудите не перепроверялась; они не засчитаны как исправленные',
  'diff.note.period_missing': 'период на одной из сторон неизвестен',
  'diff.note.lab_profile_differs': 'условия лабораторного замера изменились',
  'diff.note.form_factor_differs': 'тип устройства в полевых данных изменился',
  'diff.note.not_measured_now': 'в этом аудите не измерялось или данных для оценки недостаточно',
  'diff.note.performance_measurement_differs':
    'в оценку входит скорость, а замеры скорости в двух аудитах несопоставимы',
  'diff.note.within_lab_repeatability':
    'разница укладывается в разброс одиночного лабораторного замера — это не изменение сайта',
  'diff.note.cluster_composition_changed':
    'состав кластеров между аудитами изменился, поэтому показатель считался по разным множествам',
  'diff.note.performance_not_comparable': 'замеры скорости в двух аудитах несопоставимы',
  'diff.note.performance_sample_invalid_before': 'в прошлом аудите замер скорости был неполным',
  'diff.note.performance_sample_invalid_now': 'в этом аудите замер скорости неполный',
  'diff.note.performance_pages_differ': 'скорость измерена на разных страницах',
  'diff.note.performance_templates_differ': 'скорость измерена на страницах разных шаблонов',
  'diff.note.transfer_profile_differs':
    'объём загруженного на одной и той же странице отличается в разы — загрузка была неполной',
  'diff.note.cluster_denominator_changed':
    'изменилось число кластеров, по которым считается показатель',
  'diff.note.cluster_algorithm_differs':
    'кластеры построены разными версиями алгоритма: появление и исчезновение кластеров не сравнивается',
  'diff.field.scope': 'область находки',
  'diff.scope.site': 'весь сайт',
  'diff.scope.template': 'шаблон',
  'diff.scope.url': 'страница',
  'diff.reason.url_not_measured_in_current_crawl': 'страница попала в обход, но не была прочитана',
  'diff.reason.performance_not_remeasured':
    'страницы с этой проблемой в этом аудите не удалось надёжно измерить',
  'diff.reason.performance_measurement_not_comparable':
    'замеры скорости в двух аудитах несопоставимы',
  'diff.reason.insufficient_recheck_coverage':
    'в этом обходе перепроверена слишком малая часть страниц этой находки',
  'diff.cluster.non_comparable': 'сравнить нельзя',
  'diff.cluster_summary':
    'Сопоставлено кластеров: {matched}; новых: {fresh}; исчезло: {gone}; существенно изменились: {changed}; надёжно сопоставить не удалось: {unmatched}.',
  'diff.cluster_weak_match':
    'Сопоставление кластеров ненадёжное — выводов о росте или падении спроса по ним не делаем.',
  'diff.cluster_summary_label': 'Как аудит сгруппировал спрос в этот раз',
  'diff.cluster_non_comparable': 'Кластеров, которые сравнить нельзя',
  'diff.cluster_non_comparable_note':
    'запросы не собирались повторно или сменился алгоритм группировки — это изменение измерения, а не сайта',
  'diff.disclaimer':
    'Сравнение считается из двух сохранённых аудитов, офлайн, и не хранится. Отсутствие ' +
    'находки в новом аудите засчитано как исправление только там, где эта область реально ' +
    'перепроверялась. Показатели, у которых изменился знаменатель, условия замера или окно ' +
    'отчёта, помечены как несравнимые, а не показаны как рост или падение.',

  'category.LANDING': 'Посадочные страницы',
  'category.CTR': 'Переходы из выдачи',
  'category.QUERY': 'Запросы',
  'category.ANALYTICS': 'Аналитика',
  'category.COMMERCIAL': 'Коммерческие факторы',
  'category.LEGAL': 'Юридическая информация',
  'category.CONTACTS': 'Контакты',
  'category.SOCIAL_PROOF': 'Отзывы',
  'category.INDEX': 'Индексация',

  'action_group.remediation.landing_assignment': 'Назначение посадочных страниц',
  'action_group.remediation.snippet_text': 'Текст сниппета в выдаче',
  'action_group.remediation.landing_intent_merge':
    'Объединение посадочных, которые отвечают на один запрос',
  'action_group.remediation.landing_intent_separation': 'Разведение запросов по разным страницам',
  'action_group.remediation.landing_targeting_clarification':
    'Уточнение, за какой спрос отвечает страница',

  'finding.PERFORMANCE.LCP.SLOW.title': 'Основной контент появляется поздно (LCP)',
  'finding.PERFORMANCE.LCP.SLOW.description':
    'Largest Contentful Paint выше порога «плохо». В фактах — источник каждого значения: ' +
    'лабораторный замер или полевые данные.',
  'finding.PERFORMANCE.INP.SLOW.title': 'Медленная реакция на действия (INP)',
  'finding.PERFORMANCE.INP.SLOW.description':
    'Interaction to Next Paint реальных пользователей выше порога «плохо». Только по полевым ' +
    'данным: в лаборатории INP не измеряется.',
  'finding.PERFORMANCE.CLS.HIGH.title': 'Вёрстка сдвигается при загрузке (CLS)',
  'finding.PERFORMANCE.CLS.HIGH.description': 'Cumulative Layout Shift выше порога «плохо».',
  'finding.PERFORMANCE.TTFB.SLOW.title': 'Долгий ответ сервера (TTFB)',
  // Лабораторный профиль сам добавляет к каждому первому байту искусственный round-trip, и
  // аудит не выделял из замера серверную часть. Без полевых данных это наблюдение, а не
  // доказанный дефект бэкенда.
  'finding.PERFORMANCE.TTFB.SLOW.lab_only.title':
    'Лабораторный TTFB выше ориентира — перепроверить без эмуляции сети',
  'finding.PERFORMANCE.TTFB.SLOW.lab_only.description':
    'Время до первого байта в лабораторном замере выше 0,8 с — линии «требует улучшения» по web.dev. Замер шёл с эмуляцией сети (искусственный round-trip входит в TTFB), и серверная часть времени из него не выделялась, поэтому это наблюдение лаборатории, а не подтверждённая проблема ответа сервера.',
  'finding.PERFORMANCE.TTFB.SLOW.description':
    'Время до первого байта (TTFB) выше 0,8 с — линии «требует улучшения» по web.dev.',
  'finding.PERFORMANCE.JS.HEAVY.title': 'Много JavaScript',
  'finding.PERFORMANCE.JS.HEAVY.description':
    'Объём загружаемого JavaScript выше линии политики приложения.',
  'finding.PERFORMANCE.IMAGE.HEAVY.title': 'Тяжёлые изображения',
  'finding.PERFORMANCE.IMAGE.HEAVY.description':
    'Объём загружаемых изображений выше линии политики приложения.',
  'impact.PERFORMANCE.LCP.SLOW': 'Скорость появления контента',
  'impact.PERFORMANCE.INP.SLOW': 'Отзывчивость интерфейса',
  'impact.PERFORMANCE.CLS.HIGH': 'Стабильность вёрстки',
  'impact.PERFORMANCE.TTFB.SLOW': 'Время ответа сервера',
  'impact.PERFORMANCE.JS.HEAVY': 'Нагрузка на браузер',
  'impact.PERFORMANCE.IMAGE.HEAVY': 'Объём загрузки',
  'category.PERFORMANCE': 'Скорость',

  'fact.performance.lab_lcp': 'LCP в лаборатории',
  'fact.performance.lab_cls': 'CLS в лаборатории',
  'fact.performance.lab_lcp_spread': 'LCP: охват проблемы по проверенным страницам',
  'fact.performance.lab_cls_spread': 'CLS: охват проблемы по проверенным страницам',
  'fact.performance.lab_ttfb': 'TTFB в лаборатории',
  'fact.performance.lab_ttfb_spread': 'TTFB: охват по проверенным страницам',
  'fact.value.origin': 'сайт целиком',
  'fact.value.spread_scope.site': 'системно, на страницах разных шаблонов',
  'fact.value.spread_scope.template': 'системно, в пределах одного шаблона',
  'fact.value.spread_scope.isolated': 'на части страниц',
  'fact.value.cwv_spread': 'плохо на {poor} из {measured} проверенных страниц',
  'fact.value.ttfb_spread': 'дольше 0,8 с на {affected} из {measured} проверенных страниц',
  'fact.value.median': 'медиана {value}',
  'fact.value.range': 'от {min} до {max}',
  'fact.value.shared_blocking': 'у всех таких страниц блокирует отрисовку: {paths}',
  'fact.value.contacts_scope': 'проверено страниц: {pages}, из них после JavaScript: {rendered}',
  'fact.value.search_index':
    'проверено адресов оператором url: {checked}, в индексе: {in_index}; site: нашёл {site}, host: нашёл {host}',
  'fact.value.search_brand_found': '«{query}»: сайт на {rank}-м месте',
  'fact.value.search_brand_missing': '«{query}»: сайта нет в первых {depth} результатах',
  'fact.performance.field_lcp_p75': 'LCP, полевые данные (p75)',
  'fact.performance.field_inp_p75': 'INP, полевые данные (p75)',
  'fact.performance.field_cls_p75': 'CLS, полевые данные (p75)',
  'fact.performance.field_ttfb_p75': 'TTFB, полевые данные (p75)',
  'fact.performance.lab_script_bytes': 'JavaScript, байт',
  'fact.performance.lab_image_bytes': 'Изображения, байт',

  'performance.field_and_lab_disagree':
    'Лабораторный замер и данные реальных пользователей расходятся; показаны оба.',
  'performance.lcp_poor_for_real_visitors':
    'У реальных пользователей основной контент появляется поздно.',
  'performance.lcp_poor_in_one_throttled_load':
    'В одном замере с троттлингом основной контент появился поздно; у реальных пользователей может отличаться.',
  'performance.cls_poor_for_real_visitors': 'У реальных пользователей вёрстка заметно сдвигается.',
  'performance.cls_poor_in_one_throttled_load':
    'В одном замере вёрстка заметно сдвинулась; у реальных пользователей может отличаться.',
  'performance.lcp_poor_across_measured_pages':
    'Основной контент появляется поздно на всех или почти всех проверенных страницах — проблема системная по охвату.',
  'performance.lcp_poor_across_template':
    'Основной контент появляется поздно на всех проверенных страницах одного шаблона — проблема системная по охвату.',
  'performance.cls_poor_across_measured_pages':
    'Вёрстка заметно сдвигается на всех или почти всех проверенных страницах — системная проблема стабильности макета.',
  'performance.cls_poor_across_template':
    'Вёрстка заметно сдвигается на всех проверенных страницах одного шаблона — системная проблема стабильности макета.',
  'performance.ttfb_poor_for_real_visitors': 'Сервер отвечает реальным пользователям медленно.',
  'performance.ttfb_poor_in_one_throttled_load':
    'В одном замере сервер ответил медленно; однократный замер может быть случайностью.',
  'performance.inp_poor_for_real_visitors':
    'Интерфейс медленно реагирует на действия реальных пользователей.',
  'performance.script_payload_over_policy_line': 'JavaScript тяжелее линии политики приложения.',
  'performance.image_payload_over_policy_line': 'Изображения тяжелее линии политики приложения.',
  'performance.fix_lcp': 'Ускорить появление главного элемента первого экрана.',
  'performance.fix_inp': 'Сократить работу скриптов в обработчиках действий.',
  'performance.fix_cls':
    'Записать профиль загрузки (Layout Shifts) и исправлять элементы, которые он покажет: что именно сдвигает вёрстку, аудит не измерял.',
  'performance.fix_ttfb':
    'Проверить путь ответа сервера на HTML-документ; причина задержки аудитом не измерялась.',
  'performance.check_server_response':
    'Проверить путь ответа сервера на HTML-документ — кэширование, серверную отрисовку, редиректы перед документом — и исправлять то, что покажет разбор; причина задержки аудитом не измерялась.',
  'performance.ttfb_slow_across_measured_pages':
    'Сервер отвечает дольше 0,8 с на всех проверенных страницах разных шаблонов — сигнал системный по охвату. Замер лабораторный, с эмуляцией сети.',
  'performance.ttfb_slow_across_template':
    'Сервер отвечает дольше 0,8 с на всех проверенных страницах одного шаблона. Замер лабораторный, с эмуляцией сети.',
  'performance.ttfb_slow_on_some_measured_pages':
    'Сервер ответил дольше 0,8 с только на части проверенных страниц; однократный замер может быть случайностью.',
  'performance.reduce_script_payload': 'Сократить и отложить JavaScript.',
  'performance.reduce_image_payload': 'Сжать изображения и отдавать их по размеру экрана.',

  'action_group.remediation.largest_paint_path': 'Путь к главному элементу первого экрана (LCP)',
  'action_group.remediation.interaction_latency': 'Отзывчивость интерфейса (INP)',
  'action_group.remediation.layout_stability': 'Стабильность вёрстки (CLS)',
  'action_group.remediation.server_response': 'Время ответа сервера (TTFB)',
  'action_group.remediation.javascript_payload': 'Объём JavaScript',

  'section.geo': 'GEO / AEO: готовность к машинным ответам',
  'geo.not_checked': 'GEO/AEO-сигналы в этом аудите не проверялись',
  'geo.disclaimer':
    'Раздел измеряет признаки, которые помогают машине понять страницу и извлечь из неё ' +
    'ответ: вопросы с ответами, разметку сущностей, конкретные факты. Он не утверждает, что ' +
    'страница будет или не будет показана или процитирована AI-поиском: такого измерения в ' +
    'аудите нет. Отсутствие признака — это отсутствие признака, а не оценка выдачи.',
  'geo.metric.pages': 'Страниц проверено',
  'geo.metric.pages_hint': 'из них с эталоном Топа: {benchmarked}',
  'geo.metric.questions': 'Вопросов на страницах',
  'geo.metric.questions_hint': 'с прямым ответом: {direct}',
  'geo.metric.cluster_questions': 'Вопросов из спроса',
  'geo.metric.cluster_questions_hint': 'нашли вопрос на странице: {answered}',
  'geo.metric.structured': 'Страниц с JSON-LD',
  'geo.metric.structured_hint': 'с FAQPage: {faq}',
  'geo.scope.page_only': 'Сравнивать не с чем — сигналы Топа не измерены',
  'geo.scope.benchmarked': 'Сравнение с {pages} стр. Топа с {domains} доменов',
  'geo.benchmark.competitor_pages_not_read':
    'Страницы конкурентов не читались, поэтому сравнения с Топом нет.',
  'geo.benchmark.top_sample_too_small':
    'Измеренных страниц Топа оказалось слишком мало, чтобы говорить о норме.',
  'geo.benchmark.competitor_signals_not_measured':
    'Страницы конкурентов прочитаны версией, которая не измеряла эти сигналы.',
  'geo.answer.direct': 'прямой ответ',
  'geo.answer.long': 'ответ в длинном абзаце',
  'geo.answer.none': 'ответа нет',
  'geo.cluster.answered_directly': 'есть вопрос и прямой ответ',
  'geo.cluster.answered_without_direct_answer': 'вопрос есть, прямого ответа нет',
  'geo.cluster.not_found': 'такого вопроса на странице нет',
  'geo.questions': 'Вопросов: {total} · с прямым ответом: {direct}',
  'geo.signal.lead_summary': 'краткое вступление',
  'geo.signal.tables': 'таблицы',
  'geo.signal.ordered_lists': 'нумерованные шаги',
  'geo.signal.definition_lists': 'определения',
  'geo.signal.numeric_facts': 'фактов с числами: {count}',
  'geo.signal.formats_named': 'названо форматов: {count}',
  'geo.signal.author_named': 'указан автор',
  'geo.signal.date_stated': 'указана дата',
  'geo.signal.organization_schema': 'разметка Organization',
  'geo.expects.no_authorship': 'Для этого типа страницы автор и дата не ожидаются',
  'geo.entity.missing': 'не заполнено: {fields}',
  'geo.entity.name_not_on_page': 'название из разметки не найдено на странице',
  'geo.benchmark_signal.faq': 'FAQ или блок вопросов',
  'geo.benchmark_signal.direct_answers': 'прямые ответы под вопросами',
  'geo.benchmark_signal.lead_summary': 'краткое вступление',
  'geo.benchmark_signal.authorship': 'автор или дата',
  'geo.benchmark_signal.factual_blocks': 'таблицы, шаги или определения',
  'geo.benchmark_signal.numeric_facts': 'конкретные числа',
  'geo.benchmark_signal.structured_data': 'разметка JSON-LD',
  'geo.benchmark_signal.organization_schema': 'разметка Organization',
  'geo.benchmark_value': '{present} из {total} доменов',
  'geo.site.organization_names': 'Названия организации в разметке',
  'geo.site.organization_pages': 'Страниц с разметкой организации',
  'geo.site.about_link': 'Ссылка «О компании» на входной странице',
  'geo.site.contact_link': 'Ссылка на страницу или раздел контактов на входной странице',
  'geo.yes': 'есть',
  'geo.no': 'не найдена',

  'finding.GEO.ANSWERS.NO_DIRECT_ANSWER.title': 'На странице есть вопрос без прямого ответа',
  'finding.GEO.ANSWERS.NO_DIRECT_ANSWER.description':
    'Под заголовком-вопросом нет ответа или ответ растворён в длинном абзаце. Находка считает ' +
    'страницы, где такой вопрос есть хотя бы один, — это не значит, что прямых ответов на ' +
    'странице нет вовсе. Сколько вопросов отвечено прямо, а сколько нет, показано рядом. ' +
    'Измерено, что стоит сразу под вопросом, а не встречаются ли слова вопроса где-то на странице.',
  'fact.geo.answer_coverage': 'Покрытие вопросов прямыми ответами',
  'finding.merged_occurrences': 'повторяется в {count} находках',
  'finding.GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED.title':
    'Вопросы из спроса не заданы на странице',
  'finding.GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED.description':
    'Вопросительные запросы подтверждённого кластера, для которого страница — посадочная, не ' +
    'совпали ни с одним вопросом на ней. Ответ в тексте без вопроса правило не видит.',
  'finding.GEO.FAQ.SCHEMA_NOT_VISIBLE.title': 'Вопросы из FAQPage не видны на странице',
  'finding.GEO.FAQ.SCHEMA_NOT_VISIBLE.description':
    'Разметка FAQPage содержит вопросы, которых нет в видимом тексте страницы.',
  'finding.GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING.title': 'Разметка не называет тип страницы',
  'finding.GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING.description':
    'У статьи нет Article, у карточки товара нет Product. Проверяется только там, где тип ' +
    'документа однозначно задаёт тип сущности.',
  'finding.GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY.title': 'Сущность в разметке без ключевых полей',
  'finding.GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY.description':
    'Объявленная сущность не заполняет поле, без которого её нельзя опознать: название, ' +
    'цену и валюту предложения, ответ на вопрос FAQ.',
  'finding.GEO.ENTITY.CONFLICTING_NAMES.title': 'Организация названа по-разному',
  'finding.GEO.ENTITY.CONFLICTING_NAMES.description':
    'Разметка Organization на страницах сайта называет организацию разными именами.',
  'finding.GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE.title':
    'Название из разметки не встречается на странице',
  'finding.GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE.description':
    'Продукт или сервис в JSON-LD назван так, как страница его не называет ни в Title, ни в H1, ' +
    'ни в тексте.',
  'finding.GEO.CITABILITY.FEWER_FACTS_THAN_TOP.title': 'Меньше конкретных фактов, чем у Топа',
  'finding.GEO.CITABILITY.FEWER_FACTS_THAN_TOP.description':
    'На странице почти нет чисел с единицами, цен и размеров, хотя у большинства измеренных ' +
    'доменов Топа они есть.',
  'finding.GEO.TRUST.NO_ORGANIZATION_IDENTITY.title': 'Не видно, кто стоит за сайтом',
  'finding.GEO.TRUST.NO_ORGANIZATION_IDENTITY.description':
    'Ни на одной проверенной странице нет разметки организации, а на входной странице нет ' +
    'ссылок «О компании» и на контакты.',
  'finding.GEO.PRODUCT_SCHEMA.MISSING.title': 'Разметка не говорит, что и почём продаёт сайт',
  'finding.GEO.PRODUCT_SCHEMA.MISSING.description':
    'Сайт продаёт продукт или услугу, но ни на одной проверенной странице нет машиночитаемого ' +
    'описания продукта с ценой — разметки Product, SoftwareApplication или Service с ' +
    'предложением (Offer). Поисковик и ИИ-ассистенты берут название, цену и рейтинг для ' +
    'расширенного сниппета и ответа именно оттуда.',
  'finding.GEO.LLMS_TXT.MISSING.title': 'Нет файла llms.txt',
  'finding.GEO.LLMS_TXT.MISSING.description':
    'В корне сайта нет файла /llms.txt — короткого текстового описания сайта и ссылок на ' +
    'главные страницы для ИИ-ассистентов. Это необязательный и пока не общепринятый формат: ' +
    'его отсутствие не влияет на позиции в поиске, но файл помогает ассистенту правильно ' +
    'пересказать, что делает сайт.',

  'impact.GEO.ANSWERS.NO_DIRECT_ANSWER': 'Извлекаемость ответа',
  'impact.GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED': 'Покрытие вопросов спроса',
  'impact.GEO.FAQ.SCHEMA_NOT_VISIBLE': 'Соответствие разметки странице',
  'impact.GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING': 'Машинное понимание типа страницы',
  'impact.GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY': 'Опознаваемость сущности',
  'impact.GEO.ENTITY.CONFLICTING_NAMES': 'Согласованность сущностей',
  'impact.GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE': 'Согласованность сущностей',
  'impact.GEO.CITABILITY.FEWER_FACTS_THAN_TOP': 'Цитируемость фактов',
  'impact.GEO.TRUST.NO_ORGANIZATION_IDENTITY': 'Контекст доверия',
  'impact.GEO.PRODUCT_SCHEMA.MISSING': 'Машинное понимание предложения',
  'impact.GEO.LLMS_TXT.MISSING': 'Описание сайта для ИИ-ассистентов',
  'fact.geo.product_offer_markup_absent': 'Проверено страниц без Product/Service с Offer',
  'fact.geo.competitors_with_product_offer': 'Конкуренты из Топа с такой разметкой',
  'fact.value.competitors_with_product_offer': '{with} из {read} прочитанных доменов: {domains}',
  'fact.value.product_offer_absent': 'проверено страниц: {pages}, из них ключевых: {key}',
  'fact.geo.llms_txt': 'Проверка /llms.txt',
  'geo.declare_product_offer':
    'Разметить продукт в JSON-LD: Product, SoftwareApplication или Service с названием, ' +
    'описанием и вложенным Offer (цена, валюта, доступность) на главной, тарифах и посадочных.',
  'geo.publish_llms_txt':
    'Опубликовать /llms.txt: одна строка о том, что делает сайт, и список главных страниц со ' +
    'ссылками и короткими описаниями.',

  'fact.geo.questions_without_direct_answer': 'Вопросы без прямого ответа',
  'fact.geo.cluster_questions_not_asked_on_page': 'Вопросы кластера, которых нет на странице',
  'fact.geo.faq_schema_questions_not_in_visible_text': 'Вопросы FAQPage вне видимого текста',
  'fact.geo.page_type_without_its_schema_type': 'Тип страницы и объявленная разметка',
  'fact.geo.entity_critical_fields_missing': 'Незаполненные ключевые поля',
  'fact.geo.organization_names_declared': 'Названия организации в разметке',
  'fact.geo.entity_name_not_on_page': 'Названия, которых нет на странице',
  'fact.geo.numeric_facts_against_top': 'Факты с числами против Топа',
  'fact.geo.organization_identity_not_found': 'Признаки организации',

  'geo.answer_not_stated_under_its_question':
    'Ответ, не стоящий сразу под вопросом, может хуже извлекаться как ответ. Как с этим ' +
    'обходится конкретный поисковик или ассистент, аудит не измерял.',
  'geo.page_may_not_answer_its_cluster_questions':
    'Возможно, страница не отвечает на эти вопросы. Ответ в тексте без вопроса правило не видит.',
  'geo.faq_markup_must_describe_visible_content':
    'Разметка FAQ должна описывать вопросы, которые видит посетитель; скрытые вопросы в ' +
    'разметке нарушают правила поисковых систем.',
  'geo.markup_does_not_name_what_the_page_is': 'Разметка не называет, чем является страница.',
  'geo.entity_without_identity': 'Без этих полей сущность нельзя однозначно опознать.',
  'geo.site_names_itself_in_several_ways': 'Сайт по-разному называет себя в разметке.',
  'geo.markup_names_what_the_page_does_not': 'Разметка называет продукт иначе, чем сама страница.',
  'geo.fewer_quotable_facts_than_top':
    'Конкретных фактов меньше, чем у Топа. Будут ли они процитированы, аудит не измерял.',
  'geo.site_owner_not_stated':
    'По проверенным страницам не видно, кто стоит за сайтом. Остальные страницы не проверялись.',

  'geo.state_the_answer_first': 'Поставить короткий ответ сразу под вопросом.',
  'geo.answer_cluster_questions': 'Задать и раскрыть вопросы кластера, если они про эту страницу.',
  'geo.show_or_remove_faq_markup': 'Показать вопросы на странице или убрать их из разметки.',
  'geo.declare_page_entity': 'Добавить JSON-LD того типа, которым является страница.',
  'geo.complete_entity_fields': 'Заполнить ключевые поля сущности.',
  'geo.one_organization_name': 'Называть организацию в разметке одинаково.',
  'geo.align_entity_name': 'Привести название в разметке к названию на странице.',
  'geo.state_concrete_facts': 'Указать конкретные характеристики, цены, форматы и ограничения.',
  'geo.state_organization_identity':
    'Разметить Organization и дать ссылки на страницы о компании и контакты.',

  'action_plan.title': 'План работ',
  'action_plan.description':
    'Все задачи по порядку, в каком их стоит делать: «Сейчас» — то, без чего остальная работа ' +
    'не даст результата, затем «Далее» и «Позже». Несколько находок, которые закрывает одна ' +
    'правка, — одна задача; мелкие правки шаблонов собраны в одну задачу в самом конце.',
  'action_plan.disclaimer':
    'План говорит, что и в каком порядке делать. Он не обещает роста трафика или позиций — ' +
    'таких величин этот аудит не измерял.',
  'action_plan.scope.template': '{findings} находок · одна правка шаблона · {pages} стр.',
  'action_plan.scope.other': '{findings} находок · {pages} стр.',
  'action_plan.depends_on': 'После: {groups}',
  'action_plan.reason.blocked_until_indexable':
    'страница сначала должна попадать в индекс — иначе переписывать её рано',
  'action_plan.reason.unblocks_group': 'разблокирует другие задачи',
  'action_plan.reason.waits_for_landing_decision':
    'сначала нужно решить, какая страница остаётся под этот интент — иначе правка может уйти вместе со страницей',
  'action_plan.reason.pulled_forward_as_blocker':
    'перенесена раньше, потому что её ждёт задача этого горизонта',
  'action_plan.reason.depends_on_group': 'зависит от задачи выше',
  'action_plan.reason.root_cause_named': 'закрывает названную корневую причину',
  'action_plan.reason.analyst_rank': 'входит в приоритеты аналитика',
  'action_plan.reason.high_severity': 'высокая тяжесть находок',
  'action_plan.reason.one_edit_many_pages': 'одна правка закрывает несколько страниц',
  'action_plan.reason.dependency_cycle_broken': 'зависимости зациклились — порядок выбран по рангу',

  // R13. Название задачи — это правка, которую делает исполнитель, а не роль исполнителя:
  // «Атрибуты width/height у изображений» можно взять в работу, «Правка шаблона» — нет.
  'action_group.remediation.http_status': 'Коды ответа страниц',
  'action_group.remediation.redirect_chains': 'Цепочки редиректов',
  'action_group.remediation.indexability_directives': 'Директивы индексации (meta robots)',
  'action_group.remediation.robots_txt_rules': 'Правила в robots.txt',
  'action_group.remediation.robots_txt_availability': 'Доступность robots.txt',
  'action_group.remediation.robots_txt_sitemap_line': 'Строка Sitemap в robots.txt',
  'action_group.remediation.canonical_tag': 'Тег canonical',
  'action_group.remediation.url_variants': 'Дубли URL-вариантов',
  'action_group.remediation.title_tag': 'Тег Title',
  'action_group.remediation.meta_description': 'Meta description',
  'action_group.remediation.h1_tag': 'Заголовок H1',
  'action_group.remediation.heading_outline': 'Иерархия заголовков',
  'action_group.remediation.sitemap_file': 'Файл sitemap.xml',
  'action_group.remediation.sitemap_contents': 'Состав sitemap.xml',
  'action_group.remediation.internal_link_targets': 'Битые и редиректные внутренние ссылки',
  'action_group.remediation.internal_link_attributes': 'Атрибуты внутренних ссылок',
  'action_group.remediation.internal_linking_structure': 'Внутренняя перелинковка',
  'action_group.remediation.structured_data_markup': 'Разметка JSON-LD',
  'action_group.remediation.server_side_rendering': 'Отдача контента в HTML без JS',
  'action_group.remediation.render_metadata_parity': 'Расхождение метаданных HTML и DOM',
  'action_group.remediation.render_content_parity': 'Скрипты убирают содержимое страницы',
  'action_group.remediation.search_ranking_gap': 'Довести посадочные до уровня топа',
  'action_group.remediation.hreflang_set': 'Набор hreflang',
  'action_group.remediation.hreflang_targets': 'Цели hreflang',
  'action_group.remediation.open_graph_tags': 'Теги Open Graph',
  'action_group.remediation.open_graph_image': 'Изображение для шеринга',
  // Семейство покрывает и отсутствующий alt, и повторяющийся: имя семейства не должно
  // утверждать ни того, ни другого. Конкретный дефект называет сама задача.
  'action_group.remediation.image_alt_text': 'Текст alt у изображений',
  'action_group.remediation.image_dimensions': 'Атрибуты width/height у изображений',
  'action_group.remediation.image_payload': 'Объём и количество изображений',
  'action_group.remediation.host_scheme': 'HTTPS и редирект на него',
  'action_group.remediation.host_variants': 'Зеркала домена',
  'action_group.remediation.tls_certificate': 'TLS-сертификат',
  'action_group.remediation.external_link_targets': 'Внешние ссылки',
  'action_group.remediation.template_classification': 'Нераспознанные шаблоны',
  'action_group.remediation.content_structure': 'Структура текста страницы',
  'action_group.remediation.content_depth': 'Объём и полнота материала',
  'action_group.remediation.content_formatting': 'Форматирование: списки и таблицы',
  'action_group.remediation.content_questions': 'Блок вопросов и ответов',
  'action_group.remediation.content_topic_coverage': 'Раскрытие подтем',
  'action_group.remediation.content_query_wording': 'Формулировки под спрос',
  'action_group.remediation.content_attribution': 'Автор и дата материала',
  'action_group.remediation.content_cta': 'Призыв к действию',
  'action_group.remediation.analytics_tags': 'Счётчики аналитики',
  'action_group.remediation.pricing_visibility': 'Цены на странице тарифов',
  'action_group.remediation.pricing_server_render': 'Цены в исходном HTML',
  'action_group.remediation.offer_markup': 'Разметка Offer',
  'action_group.remediation.operator_identity': 'Реквизиты владельца сайта',
  'action_group.remediation.legal_documents': 'Оферта и политика конфиденциальности',
  'action_group.remediation.contact_details': 'Контакты',
  'action_group.remediation.social_proof': 'Отзывы',
  'action_group.remediation.answer_blocks': 'Прямые ответы под вопросами',
  'action_group.remediation.faq_markup': 'Разметка FAQPage',
  'action_group.remediation.structured_data_entities': 'Сущности в JSON-LD',
  'action_group.remediation.factual_blocks': 'Конкретные факты на странице',
  'action_group.remediation.organization_identity': 'Кто стоит за сайтом',
  'action_group.remediation.product_offer_markup': 'Разметка продукта с ценой',
  'action_group.remediation.llms_txt': 'Файл llms.txt для ИИ-ассистентов',
  'action_group.remediation.unspecified': 'Прочая правка',
  'action_group.remediation.analyst_priority': 'Приоритет аналитика',
  'action_group.on_template': '{title} — шаблон {template}',

  'action_group.kind.template': 'Правка шаблона',
  'action_group.kind.page': 'Отдельная страница',
  'action_group.kind.site': 'Настройка сайта',
  'action_group.kind.analyst': 'Приоритет аналитика',
  'action_group.analyst': 'Приоритет аналитика',
  'action_group.template.dev': 'Правка шаблона',
  'action_group.template.dev.template': 'Правка шаблона {template}',
  'action_group.template.content': 'Тексты шаблона',
  'action_group.template.content.template': 'Тексты шаблона {template}',
  'action_group.template.marketing': 'Маркетинг на шаблоне',
  'action_group.template.marketing.template': 'Маркетинг на шаблоне {template}',
  'action_group.template.owner': 'Решение владельца по шаблону',
  'action_group.template.owner.template': 'Решение владельца по шаблону {template}',
  'action_group.page.dev': 'Правка страницы',
  'action_group.page.content': 'Текст страницы',
  'action_group.page.marketing': 'Маркетинг страницы',
  'action_group.page.owner': 'Решение владельца по странице',
  'action_group.site.dev': 'Настройка сайта',
  'action_group.site.content': 'Тексты по сайту',
  'action_group.site.marketing': 'Маркетинг по сайту',
  'action_group.site.owner': 'Решение владельца',

  'effort.who.dev': 'разработка',
  'effort.who.content': 'контент',
  'effort.who.marketing': 'маркетинг',
  'effort.who.owner': 'владелец',

  'section.content': 'Контент',
  'audit_section.technical': 'Технический аудит',
  'audit_section.content': 'Контент',
  'audit_section.search_demand': 'Поисковый спрос',
  'audit_section.serp': 'Выдача',
  'audit_section.competitors': 'Конкуренты',
  'audit_section.commercial_factors': 'Коммерческие факторы',
  'audit_section.performance': 'Скорость загрузки',
  'audit_section.geo_aeo': 'GEO / AEO',

  'audit_status.CREATED': 'Создан',
  'audit_status.RUNNING': 'Выполняется',
  'audit_status.PARTIAL': 'Частично выполнен',
  'audit_status.COMPLETED': 'Завершён',
  'audit_status.FAILED': 'Не выполнен',
  'audit_status.CANCELLED': 'Отменён',

  // ── CP2 ────────────────────────────────────────────────────────────────────
  'section.templates': 'Шаблоны страниц',
  'section.site_structure': 'Структура сайта',
  'section.internationalization': 'Языковые версии (hreflang)',
  'section.social': 'Open Graph и соцсети',
  'section.images': 'Изображения',
  'section.headings': 'Иерархия заголовков',
  'section.host_tls': 'Хост и HTTPS',
  'section.external_links': 'Внешние ссылки',
  'section.screenshots': 'Скриншоты шаблонов',
  'section.score': 'Техническое состояние сайта',
  'section.methodology': 'Методика',

  'metric.technical_health': 'Техническое состояние',
  'metric.experimental': 'экспериментальная модель',
  'metric.templates': 'Шаблонов',
  'metric.unclassified': 'без шаблона:',
  'metric.systemic': 'Системных проблем',

  'scope.site': 'САЙТ',
  'scope.template': 'ШАБЛОН',
  'scope.page': 'СТРАНИЦА',

  'template_finding.systemic': 'Системная проблема шаблона',
  'template_finding.exception': 'Единичное исключение',
  'template_finding.mixed': 'Часть страниц шаблона',

  'coverage.of_checked': 'из',
  'coverage.of_discovered': 'из найденных',

  'page_type.home': 'Главная',
  'page_type.landing': 'Посадочная',
  'page_type.category': 'Каталог / листинг',
  'page_type.product': 'Карточка',
  'page_type.blog_listing': 'Блог — список',
  'page_type.article': 'Статья',
  'page_type.pricing': 'Тарифы',
  'page_type.legal': 'Юридическая',
  'page_type.auth': 'Авторизация',
  'page_type.pagination': 'Пагинация',
  'page_type.utility': 'Служебная',
  'page_type.unknown': 'Не определено',

  'classify_reason.url.root': 'корневой URL',
  'classify_reason.url.language_root': 'корень языковой версии',
  'classify_reason.url.auth_segment': 'сегмент авторизации в URL',
  'classify_reason.url.legal_segment': 'юридический сегмент в URL',
  'classify_reason.url.pricing_segment': 'сегмент тарифов в URL',
  'classify_reason.url.category_segment': 'сегмент категории в URL',
  'classify_reason.url.product_segment': 'сегмент карточки в URL',
  'classify_reason.url.utility_segment': 'служебный сегмент в URL',
  'classify_reason.url.pagination_segment': 'сегмент пагинации в URL',
  'classify_reason.url.pagination_value': 'номер страницы в URL',
  'classify_reason.url.blog_root': 'корень блога',
  'classify_reason.url.blog_entry': 'запись блога',
  'classify_reason.url.blog_section': 'раздел блога',
  'classify_reason.crawl.entry_url': 'входной URL аудита',
  'classify_reason.crawl.depth_zero': 'нулевая глубина обхода',
  'classify_reason.schema.article': 'schema.org: статья',
  'classify_reason.schema.product': 'schema.org: товар',
  'classify_reason.schema.collection': 'schema.org: коллекция / список',
  'classify_reason.schema.item_list': 'schema.org: ItemList',
  'classify_reason.schema.landing': 'schema.org: FAQ / HowTo',
  'classify_reason.schema.about': 'schema.org: AboutPage',
  'classify_reason.schema.contact': 'schema.org: ContactPage',
  'classify_reason.schema.software': 'schema.org: SoftwareApplication / WebApplication',
  'classify_reason.content.listing_shape': 'структура списка: много ссылок, мало текста',
  'classify_reason.content.body_form': 'форма в теле страницы',
  'classify_reason.content.tool_action': 'кнопка запуска продукта',
  'classify_reason.content.long_form': 'объёмный текст',
  'classify_reason.content.long_form_with_faq': 'объёмный текст с FAQ / HowTo',
  'classify_reason.classify.no_signal': 'сигналов не найдено',
  'classify_reason.classify.signals_disagree': 'сигналы противоречат друг другу',
  'classify_reason.classify.template_signals_disagree':
    'страницы шаблона классифицированы по-разному',

  'representative.shortest_url': 'самый короткий URL',
  'representative.shallowest': 'минимальная глубина',
  'representative.median_content': 'медианный объём текста',
  'representative.longest_content': 'самый объёмный текст',
  'representative.most_outlinks': 'больше всего исходящих ссылок',

  'template_characteristic.layout': 'Каркас разметки',
  'template_characteristic.headings': 'Схема заголовков',
  'template_characteristic.schema': 'schema.org',
  'template_characteristic.meta': 'Мета-поля',
  'template.generic_label': 'общий шаблон {index}',
  'template.group_row': 'мелкие шаблоны: {count}',
  'template.group_summary':
    'Ещё {templates} ({pages} стр.) без отклонений внутри шаблона сведены по типу страниц: {breakdown}. Их находки перечислены в разделе находок со страницами.',

  'outlier.h1_count_differs': 'другое количество H1',
  'outlier.title_missing_in_template': 'нет title, хотя у шаблона он есть',
  'outlier.description_missing_in_template': 'нет description, хотя у шаблона он есть',
  'outlier.canonical_state_differs': 'другое состояние canonical',
  'outlier.indexability_differs': 'другая индексируемость',
  'outlier.content_length_outlier': 'объём текста сильно отличается',

  'redirect_loop.self': 'редирект на себя',
  'redirect_loop.two_step': 'цикл из двух шагов',
  'redirect_loop.cycle': 'цикл редиректов',

  'host.ambiguous': 'варианты хоста расходятся',
  'field.unknown': 'Неизвестно',
  'field.inlinks': 'входящих',
  'field.evidence_items': 'свидетельств',
  'field.outlinks': 'исходящих',

  'score.performance.scope': 'измерено страниц: {valid} из {selected} отобранных',
  'score.performance.note':
    'Оценка скорости считается по лабораторным загрузкам отобранных страниц и описывает только их. В «Техническое состояние сайта» скорость входит ограниченным вкладом — этот балл построен на полном обходе, а лабораторный замер на нём не измерялся.',
  'score.confidence.high': 'высокая уверенность',
  'score.confidence.medium': 'средняя уверенность',
  'score.confidence.low': 'низкая уверенность',
  'score.note.performance_lab_sample':
    'Скорость измерена лабораторно на отобранных страницах, а не на всём сайте.',
  'score.disclaimer':
    'Техническое состояние — детерминированная оценка: 100 минус штрафы за найденные проблемы, с учётом критичности, охвата и того, системная это проблема или единичная. Это не предсказание позиций и не оценка контента.',
  'score.experimental_note':
    'Модель помечена как экспериментальная: формула и веса могут измениться в следующей версии.',
  'score.sample_note':
    'Оценка построена по выборке страниц, а не по всему сайту — см. охват обхода.',

  'field.coverage_discovered': 'Найдено URL',
  'field.coverage_observed': 'Проверено',
  'field.coverage_rendered': 'Отрендерено',
  'field.coverage_ratio': 'Охват обхода',
  'field.coverage_sampled': 'Выборочный обход',
  'field.arch_sitemap_only': 'Достигнуты только через sitemap, не по ссылкам обхода',
  'field.arch_not_in_sitemap': 'Все обойдённые URL вне sitemap, включая неиндексируемые',
  'field.arch_without_inlinks': 'Без входящих ссылок в измеренном графе обхода',
  'field.arch_by_type': 'По типам страниц',

  'field.hreflang_pages': 'Страниц с hreflang',
  'field.hreflang_entries': 'Всего объявлений',
  'field.hreflang_languages': 'Языки',
  'field.hreflang_x_default': 'Есть x-default',
  'field.hreflang_invalid': 'Страниц с некорректным синтаксисом',
  'field.hreflang_duplicates': 'Страниц с дублями',
  'field.hreflang_missing_self': 'Нет self-ссылки',
  'field.hreflang_missing_reciprocal': 'Страниц без обратной ссылки',
  'field.hreflang_unverified': 'Страниц с непроверенными ссылками (вне охвата обхода)',
  'field.hreflang_target_not_ok': 'Страниц со ссылкой на цель не 200',

  'field.social_pages': 'Проверено страниц',
  'field.social_og_title_missing': 'Нет og:title',
  'field.social_og_description_missing': 'Нет og:description',
  'field.social_og_image_missing': 'Нет og:image',
  'field.social_og_url_missing': 'Нет og:url',
  'field.social_og_url_mismatch': 'og:url ≠ canonical',
  'field.social_twitter_card_missing': 'Нет twitter:card',
  'field.social_shared_images': 'Одна картинка на многих страницах',

  'field.images_total': 'Изображений в разметке',
  'field.images_alt_missing': 'Без атрибута alt',
  'field.images_alt_empty': 'С пустым alt (декоративные)',
  'field.images_without_dimensions': 'Без width/height',
  'field.images_lazy': 'С lazy-загрузкой',
  'field.images_external': 'С внешних доменов',
  'field.images_pages_missing_alt': 'Страниц с массовым отсутствием alt',
  'field.images_probed': 'Запрошено файлов изображений',

  'field.headings_total': 'Всего заголовков H1–H6',
  'field.headings_levels': 'По уровням',
  'field.headings_skipped': 'Пропущенные уровни',
  'field.headings_empty': 'Пустые заголовки',
  'field.headings_starts_below_h1': 'Начинаются не с H1',
  'field.headings_repeated': 'Повторяющиеся заголовки',

  'field.host_canonical': 'Канонический хост',
  'field.host_scheme': 'Схема',
  'field.host_https': 'HTTPS доступен',
  'field.host_http_redirect': 'HTTP → HTTPS редирект',
  'field.host_multiple_live': 'Несколько живых вариантов',
  'field.host_variants': 'Проверенные варианты',
  'field.tls_valid': 'Сертификат валиден',
  'field.tls_issuer': 'Издатель',
  'field.tls_valid_to': 'Действует до',
  'field.tls_days_left': 'Дней до истечения',
  'field.tls_protocol': 'Протокол TLS',

  'field.external_unique': 'Уникальных внешних URL',
  'field.external_checked': 'Проверено (бюджет)',
  'field.external_ok': 'Доступны',
  'field.external_redirect': 'Редиректы',
  'field.external_broken': 'Битые',
  'field.external_unverified': 'Не проверено',

  'field.redirect_loops_count': 'Циклов редиректов',
  'field.redirect_loops_list': 'Цепочки',

  'category.HREFLANG': 'Языковые версии',
  'category.SOCIAL': 'Соцсети',
  'category.IMAGES': 'Изображения',
  'category.HOST': 'Хост',
  'category.TLS': 'HTTPS',
  'category.EXTERNAL_LINKS': 'Внешние ссылки',
  'category.TEMPLATES': 'Шаблоны',

  'stage.classify': 'Шаблоны и типы страниц',
  'stage.site_probe': 'Проверки хоста и ссылок',

  'finding.TECH.HTTP.REDIRECT_LOOP.title': 'Цикл редиректов',
  'finding.TECH.HTTP.REDIRECT_LOOP.description':
    'Цепочка редиректов возвращается к уже пройденному URL и не может завершиться. Это отличается от «слишком длинной цепочки»: такой адрес недостижим в принципе.',
  'finding.TECH.HREFLANG.INVALID_VALUE.title': 'Некорректное значение hreflang',
  'finding.TECH.HREFLANG.INVALID_VALUE.description':
    'Значение не соответствует формату «язык[-регион]» и не является x-default.',
  'finding.TECH.HREFLANG.DUPLICATE_VALUE.title': 'Дубли в hreflang',
  'finding.TECH.HREFLANG.DUPLICATE_VALUE.description':
    'Один и тот же язык или один и тот же адрес объявлен в hreflang несколько раз.',
  'finding.TECH.HREFLANG.MISSING_SELF.title': 'Нет self-ссылки в hreflang',
  'finding.TECH.HREFLANG.MISSING_SELF.description':
    'Страница объявляет языковые версии, но не ссылается на саму себя.',
  'finding.TECH.HREFLANG.MISSING_RECIPROCAL.title': 'Нет обратной hreflang-ссылки',
  'finding.TECH.HREFLANG.MISSING_RECIPROCAL.description':
    'Страница ссылается на языковую версию, а та не ссылается обратно. Проверено только для страниц, попавших в обход.',
  'finding.TECH.HREFLANG.TARGET_NOT_OK.title': 'hreflang ведёт на недоступный адрес',
  'finding.TECH.HREFLANG.TARGET_NOT_OK.description':
    'Указанная языковая версия отвечает не кодом 200.',
  'finding.TECH.HREFLANG.TARGET_NOT_INDEXABLE.title': 'hreflang ведёт на неиндексируемую страницу',
  'finding.TECH.HREFLANG.TARGET_NOT_INDEXABLE.description':
    'Указанная языковая версия закрыта от индексации.',
  'finding.TECH.HREFLANG.CANONICAL_CONFLICT.title': 'hreflang противоречит canonical',
  'finding.TECH.HREFLANG.CANONICAL_CONFLICT.description':
    'Self-ссылка hreflang и canonical указывают на разные адреса.',
  'finding.TECH.HREFLANG.NO_X_DEFAULT.title': 'Нет x-default',
  'finding.TECH.HREFLANG.NO_X_DEFAULT.description':
    'Объявлено несколько языковых версий, но не указана версия по умолчанию.',

  'finding.TECH.SOCIAL.OG_TITLE_MISSING.title': 'Нет og:title',
  'finding.TECH.SOCIAL.OG_TITLE_MISSING.description':
    'При репосте соцсеть подставит заголовок сама — обычно это title страницы или её первый текст.',
  'finding.TECH.SOCIAL.OG_DESCRIPTION_MISSING.title': 'Нет og:description',
  'finding.TECH.SOCIAL.OG_DESCRIPTION_MISSING.description':
    'Описание для превью в соцсетях не задано.',
  'finding.TECH.SOCIAL.OG_IMAGE_MISSING.title': 'Нет og:image',
  'finding.TECH.SOCIAL.OG_IMAGE_MISSING.description': 'Превью при репосте будет без картинки.',
  'finding.TECH.SOCIAL.OG_URL_MISSING.title': 'Нет og:url',
  'finding.TECH.SOCIAL.OG_URL_MISSING.description': 'Канонический адрес для соцсетей не указан.',
  'finding.TECH.SOCIAL.OG_URL_MISMATCH.title': 'og:url не совпадает с canonical',
  'finding.TECH.SOCIAL.OG_URL_MISMATCH.description':
    'Соцсети и поисковые системы получают разные адреса одной страницы.',
  'finding.TECH.SOCIAL.TWITTER_CARD_MISSING.title': 'Нет twitter:card',
  'finding.TECH.SOCIAL.TWITTER_CARD_MISSING.description':
    'Информационно: без twitter:card превью в X собирается из Open Graph.',
  'finding.TECH.SOCIAL.SHARED_OG_IMAGE.title': 'Одна og:image на многих страницах',
  'finding.TECH.SOCIAL.SHARED_OG_IMAGE.description':
    'Показано распространение, а не ошибка: общая картинка бренда — нормальное решение, индивидуальная — обычно заметнее в ленте.',

  'finding.TECH.IMAGES.ALT_MISSING.title': 'Изображения без alt',
  'finding.TECH.IMAGES.ALT_MISSING.description':
    'На этих страницах у значительной части изображений нет атрибута alt. Пустой alt="" не считается ошибкой — это пометка декоративной картинки.',
  'finding.TECH.IMAGES.NO_DIMENSIONS.title': 'Изображения без width/height',
  'finding.TECH.IMAGES.NO_DIMENSIONS.description':
    'Без явных размеров браузер не может зарезервировать место под картинку, и вёрстка «прыгает» при загрузке.',
  'finding.TECH.IMAGES.DUPLICATE_ALT.title': 'Повторяющийся alt',
  'finding.TECH.IMAGES.DUPLICATE_ALT.description':
    'Один и тот же alt используется на нескольких страницах.',
  'finding.TECH.IMAGES.EXCESSIVE_COUNT.title': 'Очень много изображений на странице',
  'finding.TECH.IMAGES.EXCESSIVE_COUNT.description': 'Информационное наблюдение.',

  'finding.TECH.HEADINGS.SKIPPED_LEVEL.title': 'Пропущен уровень заголовка',
  'finding.TECH.HEADINGS.SKIPPED_LEVEL.description':
    'В структуре есть переход вида H2 → H4. Это наблюдение об иерархии, а не критическая ошибка.',
  'finding.TECH.HEADINGS.EMPTY_HEADING.title': 'Пустой заголовок',
  'finding.TECH.HEADINGS.EMPTY_HEADING.description':
    'Тег заголовка есть, текста в нём нет — обычно это вёрстка вокруг иконки или логотипа.',
  'finding.TECH.HEADINGS.STARTS_BELOW_H1.title': 'Заголовки начинаются не с H1',
  'finding.TECH.HEADINGS.STARTS_BELOW_H1.description': 'Информационное наблюдение о структуре.',
  'finding.TECH.HEADINGS.REPEATED_HEADING.title': 'Повторяющиеся заголовки на странице',
  'finding.TECH.HEADINGS.REPEATED_HEADING.description':
    'Один и тот же текст заголовка встречается на странице несколько раз.',

  'finding.TECH.HOST.HTTPS_UNAVAILABLE.title': 'HTTPS недоступен',
  'finding.TECH.HOST.HTTPS_UNAVAILABLE.description':
    'Ни один HTTPS-вариант хоста не ответил корректно.',
  'finding.TECH.HOST.NO_HTTPS_REDIRECT.title': 'HTTP не перенаправляется на HTTPS',
  'finding.TECH.HOST.NO_HTTPS_REDIRECT.description':
    'Сайт открывается по http:// без редиректа на https://.',
  'finding.TECH.HOST.MULTIPLE_LIVE_VARIANTS.title': 'Несколько живых вариантов хоста',
  'finding.TECH.HOST.MULTIPLE_LIVE_VARIANTS.description':
    'И www-, и без-www версия отвечают 200 без редиректа друг на друга: сигналы сайта делятся между двумя хостами.',

  'finding.TECH.TLS.INVALID_CERTIFICATE.title': 'Сертификат не проходит проверку',
  'finding.TECH.TLS.INVALID_CERTIFICATE.description':
    'Базовая проверка при подключении; это не полный аудит безопасности.',
  'finding.TECH.TLS.HOSTNAME_MISMATCH.title': 'Сертификат не соответствует домену',
  'finding.TECH.TLS.HOSTNAME_MISMATCH.description': 'Имя в сертификате не совпадает с хостом.',
  'finding.TECH.TLS.EXPIRING_SOON.title': 'Сертификат скоро истекает',
  'finding.TECH.TLS.EXPIRING_SOON.description': 'До истечения меньше 30 дней.',

  'finding.TECH.EXTERNAL_LINKS.BROKEN.title': 'Битые внешние ссылки',
  'finding.TECH.EXTERNAL_LINKS.BROKEN.description':
    'Внешний адрес ответил кодом 4xx или 5xx. Таймауты сюда не попадают — они помечены как непроверенные.',
  'finding.TECH.EXTERNAL_LINKS.REDIRECT.title': 'Внешние ссылки через редирект',
  'finding.TECH.EXTERNAL_LINKS.REDIRECT.description': 'Информационное наблюдение.',

  'finding.TECH.TEMPLATES.UNCLASSIFIED_PAGES.title': 'Страницы без определённого типа',
  'finding.TECH.TEMPLATES.UNCLASSIFIED_PAGES.description':
    'Детерминированные сигналы не сошлись, поэтому тип страницы не определён. Это состояние отчёта, а не дефект сайта.',

  'fact.hreflang.invalid_values': 'Некорректные значения',
  'fact.hreflang.duplicate_values': 'Дубли',
  'fact.hreflang.missing_self': 'Страницы без self-ссылки',
  'fact.hreflang.missing_reciprocal': 'Без обратной ссылки',
  'fact.hreflang.targets_not_ok': 'Недоступные цели',
  'fact.hreflang.targets_not_indexable': 'Неиндексируемые цели',
  'fact.hreflang.canonical_conflicts': 'Конфликты с canonical',
  'fact.hreflang.languages': 'Объявленные языки',
  'fact.social.og_title_missing': 'Страницы без og:title',
  'fact.social.og_description_missing': 'Страницы без og:description',
  'fact.social.og_image_missing': 'Страницы без og:image',
  'fact.social.og_url_missing': 'Страницы без og:url',
  'fact.social.twitter_card_missing': 'Страницы без twitter:card',
  'fact.social.og_url_mismatch': 'Расхождения og:url и canonical',
  'fact.social.shared_og_images': 'Повторяющиеся картинки',
  'fact.images.alt_missing': 'Изображения без alt',
  'fact.images.without_dimensions': 'Без размеров',
  'fact.images.duplicate_alt': 'Повторяющиеся alt',
  'fact.images.excessive_count': 'Страницы с большим числом изображений',
  'fact.headings.skipped_levels': 'Пропуски уровней',
  'fact.headings.empty': 'Пустые заголовки',
  'fact.headings.starts_below_h1': 'Начало не с H1',
  'fact.headings.repeated': 'Повторы',
  'fact.http.redirect_loops': 'Найденные циклы',
  'fact.host.variants': 'Варианты хоста',
  'fact.host.live_variants': 'Живые варианты',
  'fact.tls.certificate': 'Сертификат',
  'fact.tls.expiry': 'Срок действия',
  'fact.external_links.broken': 'Битые адреса',
  'fact.external_links.redirect': 'Редиректы',
  'fact.templates.unclassified': 'Страницы',

  'rec.redirect_http_to_https': 'Настроить постоянный редирект с http:// на https://.',
  'rec.pick_one_canonical_host':
    'Выбрать один канонический хост и перенаправлять на него остальные варианты.',

  'footer.generated_by': 'Отчёт сформирован приложением',
  'disclaimer.scores':
    'Отчёт фиксирует наблюдаемое состояние сайта на момент обхода. Факты отделены от трактовок: раздел «Что это значит» — это интерпретация, а не измерение. Ни один показатель отчёта не является предсказанием позиции в поиске.',
  'coverage.hint':
    'Разделы ниже перечислены честно: отмечено, что действительно проверено, а что ещё не анализируется.',
  'coverage.commercial_partial':
    'Сравниваются на подтверждённых конкурентах: цены, контакты и поддержка, отзывы и рейтинг, юридические данные и сведения о компании, демо или пробный период, условия возврата и оплаты, целевое действие. Это сравнение с прочитанными страницами Топа, а не отдельный полный аудит коммерческих факторов.',

  'section.search': 'Поисковый спрос',
  'section.search_coverage': 'Покрытие поискового спроса',
  'section.search_opportunities': 'Точки роста',
  'section.search_competitors': 'Домены в выдаче',
  'section.search_methodology': 'Методика: поисковые данные',

  'metric.search_coverage': 'Покрытие поискового спроса',

  'search.unavailable': 'Поисковые данные не собирались',
  'search.status': 'Статус раздела',
  'search.engine.yandex': 'Яндекс',
  'search.market.RU': 'Россия',
  'search.language.ru': 'Русский',

  'search.metric.frequency': 'Частотность Wordstat (показов за 30 дней)',
  'search.metric.clusters': 'Кластеров запросов',
  'search.metric.high_demand': 'с высоким спросом',
  'search.metric.keywords': 'Релевантных запросов',
  'search.metric.collected': 'собрано всего',
  'search.metric.max_frequency': 'Максимальная частотность',
  'search.metric.max_frequency_hint': 'наибольшая частотность одного ведущего запроса',
  'search.metric.top10': 'Запросов в Топ-10',
  'search.metric.found_within_depth': 'Найдено в Топ-{depth}',
  'search.metric.serp_coverage': 'Кластеров с проверенной выдачей',
  'search.metric.serp_not_checked': 'выдача не проверялась',
  'search.metric.serp_coverage_unmeasured':
    'эта версия аудита не вела учёт выбора кластеров для проверки выдачи',
  'search.metric.not_found': 'не найдено в проверенной выдаче',
  'search.metric.opportunities_high': 'Высоких точек роста',
  'search.metric.of': 'из',

  // Единый контракт усечения: любая таблица, показывающая не всё, печатает эту строку,
  // а число рядом либо считается по показанному срезу, либо явно называется общим (R1).
  'scope.shown_of': 'Показано {shown} из {total}',
  'scope.of_total': 'всего {total}',

  'search.demand.low': 'Низкий',
  'search.demand.medium': 'Средний',
  'search.demand.high': 'Высокий',
  'search.demand.very_high': 'Очень высокий',

  'search.intent.informational': 'Информационный',
  'search.intent.commercial': 'Коммерческий',
  'search.intent.transactional': 'Транзакционный',
  'search.intent.navigational': 'Навигационный',
  'search.intent.tool_action': 'Действие в сервисе',
  'search.intent.local': 'Локальный',
  'search.intent.mixed': 'Смешанный',
  'search.intent.unknown': 'Не определён',

  'search.trend.growing': 'Растёт',
  'search.trend.stable': 'Стабилен',
  'search.trend.declining': 'Снижается',
  'search.trend.seasonal': 'Сезонный',
  'search.trend.insufficient_data': 'Данных недостаточно',

  'search.coverage.covered_strong': 'Покрыт',
  'search.coverage.covered_weak': 'Покрыт слабо',
  'search.coverage.no_dedicated_landing': 'Нет посадочной',
  'search.coverage.wrong_landing': 'Посадочная непригодна',
  'search.coverage.cannibalization_risk': 'Риск пересечения посадочных',
  'search.coverage.observed_cannibalization': 'Каннибализация видна в выдаче',
  'search.coverage.unknown': 'Не определено',

  'search.landing.none': 'не найдена',
  'search.landing.ambiguous': 'несколько кандидатов',
  'search.landing.no_confident_landing': 'уверенного соответствия нет',

  'search.position.not_found_within': 'Не найден в Топ-',
  'search.position.not_checked': 'Выдача не проверялась',
  'search.position.not_found_depth_unknown': 'Не найден в проверенной выдаче',

  'search.opportunity.low': 'Низкая',
  'search.opportunity.medium': 'Средняя',
  'search.opportunity.high': 'Высокая',
  'search.opportunity.very_high': 'Очень высокая',

  'search.action.create_landing': 'Создать посадочную страницу',
  'search.action.optimize_existing': 'Оптимизировать существующую страницу',
  'search.action.push_near_top': 'Дожать до Топ-10',
  'search.action.fix_indexability': 'Исправить индексируемость',
  'search.action.resolve_cannibalization': 'Развести страницы, которые уже конкурируют в выдаче',
  'search.action.separate_landing_intents':
    'Проверить распределение интентов и развести целевые запросы страниц',
  'search.action.expand_topic': 'Расширить тематику',
  'search.action.monitor': 'Наблюдать',
  // Без имени страницы «оставить одну посадочную» — это риск потерять страницу, а не задача.
  // Какую именно оставить (и оставить ли), решает план работ; таблица только называет случай.
  'search.action.consolidate_landing': 'Пересечение посадочных — решение в плане работ',
  'search.action.clarify_landing_targeting': 'Уточнить, какая страница отвечает за кластер',

  'search.effort.s': 'S — небольшая правка',
  'search.effort.m': 'M — работа на несколько дней',
  'search.effort.l': 'L — отдельная задача',

  'search.signal.title': 'Совпадение с Title',
  'search.signal.h1': 'Совпадение с H1',
  'search.signal.url_slug': 'Совпадение с URL',
  'search.signal.description': 'Совпадение с description',
  'search.signal.headings': 'Совпадение с подзаголовками',
  'search.signal.page_type_intent': 'Тип страницы соответствует намерению',
  'search.signal.serp_ranking_url': 'Страница уже ранжируется по запросу',
  'search.signal.subject_gap': 'На странице нет ключевого предмета запроса',
  'search.signal.foreign_subject': 'Страница ведёт о другом предмете',
  'search.signal.subject_conflict': 'Предмет запроса и предмет страницы расходятся',

  'search.provider.wordstat.topRequests': 'Wordstat: сбор запросов',
  'search.provider.wordstat.dynamics': 'Wordstat: динамика',
  'search.provider.wordstat.regions': 'Wordstat: регионы',
  'search.provider.wordstat.regionsTree': 'Wordstat: справочник регионов',
  'search.provider.search.web.sync': 'Выдача: синхронные запросы',
  'search.provider.search.web.deferred': 'Выдача: отложенные запросы',
  'search.cost.estimated':
    'Стоимость — оценка по опубликованному прайсу провайдера, а не выставленный счёт.',

  'search.denominator.legend_title': 'Что означает каждое число про спрос',
  'search.denominator.confirmed': 'Подтверждённые кластеры',
  'search.denominator.confirmed_note':
    'Кластеры, чья связь с продуктом подтверждена. Знаменатель всех утверждений про спрос сайта.',
  'search.denominator.eligible': 'Готовые к рекомендациям',
  'search.denominator.eligible_note':
    'Из подтверждённых — те, где уверенности хватает, чтобы строить на них рекомендацию.',
  'search.denominator.opportunities': 'Точки роста',
  'search.denominator.opportunities_note':
    'Кластеры, по которым аудит сформировал оценку потенциала. Это не список задач: задачи — в плане работ.',
  'search.denominator.serp_queries': 'Проверено запросов в выдаче',
  'search.denominator.serp_queries_note':
    'Отдельные запросы, по которым куплена выдача. Все утверждения о позициях относятся только к ним.',
  'search.denominator.serp_clusters': 'Кластеров с проверенной выдачей',
  'search.denominator.serp_clusters_note':
    'Подтверждённые кластеры, по которым выдача проверена, из всех подтверждённых. По остальным позиции не измерялись.',
  'search.unit.clusters': 'кластеров',
  'search.freshness.cached': 'Часть данных взята из локального кэша провайдера.',
  'freshness.title': 'Когда собраны данные',
  'freshness.search': 'Поиск (запросы и выдача)',
  'freshness.competitors': 'Страницы конкурентов',
  'freshness.cached': 'из кэша от {date}',
  'freshness.cached_unknown_date': 'из кэша, дата сбора не записана',
  'freshness.live': 'собраны в этом запуске',
  'search.budget.reached': 'Сбор остановлен по бюджету:',

  'search.topic_source.homepage_title': 'Title главной',
  'search.topic_source.homepage_h1': 'H1 главной',
  'search.topic_source.landing_title': 'Title посадочных',
  'search.topic_source.landing_h1': 'H1 посадочных',
  'search.topic_source.template_label': 'Шаблон',
  'search.topic_source.nav_anchor': 'Навигация',
  'search.topic_source.schema_type': 'Schema.org',

  'search.method.metric': 'Частотность —',
  'search.method.metric_detail':
    'показатель Яндекс Wordstat: сколько раз фразу спрашивали за последние 30 дней в выбранном регионе. Это не визиты, не клики и не прогноз трафика.',
  'search.method.region': 'Регион сбора:',
  'search.method.sample': 'Сидов / собранных запросов / кластеров:',
  'search.method.serp': 'Проверено запросов в выдаче:',
  'search.method.depth': 'глубина проверки —',
  'search.method.serp_coverage': 'Выдача проверена для кластеров:',
  'search.method.of': 'из',
  'search.method.serp_selection': 'Что отобрало эти кластеры:',
  'search.method.serp_skipped': 'Выдача не проверялась для кластеров:',
  'search.serp_selection.confirmed_cluster': 'кластер подтверждён',
  'search.serp_selection.high_opportunity': 'предварительно высокий приоритет',
  'search.serp_selection.medium_opportunity': 'предварительно средний приоритет',
  'search.serp_selection.budget_topup': 'добор до бюджета',
  'search.serp_skipped.relevance_rejected': 'запрос не о сайте',
  'search.serp_skipped.no_representative_query': 'нет представительного запроса',
  'search.serp_skipped.below_selection_budget': 'ниже приоритета, бюджет исчерпан',
  'search.serp_skipped.budget_limit_reached': 'лимит бюджета остановил проверку',
  'search.serp_skipped.provider_error': 'провайдер не ответил',
  'search.serp_skipped.serp_not_run': 'проверка выдачи не выполнялась',
  'search.method.aggregate_caveat':
    'Индекс спроса кластера — величина для сортировки, а не число пользователей: частотности связанных фраз пересекаются и не складываются.',
  'search.method.cache':
    'Ответы провайдера кэшируются локально; для каждого фрагмента данных сохранена дата сбора.',

  'search.why.demand_low': 'Низкий спрос',
  'search.why.demand_medium': 'Средний спрос',
  'search.why.demand_high': 'Высокий спрос',
  'search.why.demand_very_high': 'Очень высокий спрос',
  'search.why.visibility_top_3': 'Сайт уже в Топ-3',
  'search.why.visibility_top_10': 'Сайт в Топ-10',
  'search.why.visibility_top_20': 'Сайт в Топ-20 — близко к первой странице',
  'search.why.visibility_top_50': 'Сайт ниже Топ-20',
  'search.why.visibility_not_found': 'Сайт не найден в проверенном диапазоне',
  'search.why.visibility_not_checked': 'Выдача по этому кластеру не проверялась',
  'search.why.capped_relevance_confidence':
    'Приоритет ограничен: связь кластера с продуктом подтверждена не полностью',
  'search.why.capped_conclusion_not_measured':
    'Приоритет ограничен: часть вывода опирается на непроверенные данные',
  'search.why.landing_strong': 'Есть релевантная посадочная',
  'search.why.landing_weak': 'Посадочная слабо соответствует запросу',
  'search.why.landing_missing': 'Подходящей посадочной нет',
  'search.why.landing_conflicting': 'В выдаче по этому кластеру найдено несколько страниц сайта',
  'search.why.landing_overlapping': 'Несколько страниц сайта претендуют на один кластер',
  'search.why.technical_ready': 'Технически страница готова',
  'search.why.technical_issues': 'На странице есть технические проблемы',
  'search.why.technical_blocked': 'Страница закрыта от индексации',

  'search.reason.no_page_matches_cluster': 'Ни одна страница не соответствует кластеру',
  'search.reason.strong_topical_match': 'Страница явно про этот запрос',
  'search.reason.partial_topical_match': 'Совпадение частичное',
  'search.reason.weak_topical_match': 'Слабое тематическое соответствие',
  'search.reason.ranks_in_top_10': 'Страница уже в Топ-10',
  'search.reason.visibility_not_checked': 'Выдача по кластеру не проверялась',
  'search.reason.close_mapping_scores': 'Две страницы одинаково подходят под запрос',
  'search.reason.multiple_ranking_urls': 'По запросу ранжируется несколько страниц сайта',
  'search.reason.multiple_candidate_landings': 'Несколько страниц-кандидатов',
  'search.reason.no_confident_page_for_cluster': 'Ни одна страница не подходит уверенно',
  'search.reason.landing_subject_conflict': 'Предмет страницы расходится с запросом',
  'search.reason.no_clear_page_for_cluster': 'Явной страницы под кластер нет',
  'search.reason.only_off_intent_documents_match':
    'Под запрос подходят только статьи, а не страница того типа, который ищут',
  'search.reason.overlapping_titles': 'Пересекающиеся Title',
  'search.reason.landing_meta_noindex': 'Посадочная закрыта meta noindex',
  'search.reason.landing_robots_disallow': 'Посадочная запрещена в robots.txt',
  'search.reason.landing_canonical_elsewhere': 'Canonical посадочной указывает на другую страницу',
  'search.reason.landing_x_robots_noindex': 'Посадочная закрыта заголовком X-Robots-Tag',
  'search.reason.landing_not_indexable': 'Посадочная неиндексируема',

  // ── Polish pass: confirmation ladder, honest wording, executive summary ────
  'search.relevance.confirmed': 'Подтверждён',
  'search.relevance.ambiguous': 'Не подтверждён',
  'search.relevance.rejected': 'Отклонён',
  'search.relevance.title': 'Связь кластера с продуктом сайта',
  'search.relevance.eligible': 'Готов к рекомендациям',
  'search.relevance.not_eligible': 'В рекомендации не идёт',
  'search.relevance.hint':
    'Кластеры, связь которых с продуктом сайта не подтверждена, остаются в исследовательских данных, но не влияют на покрытие спроса и не превращаются в рекомендации. Большая частотность сама по себе связь не подтверждает.',

  'search.signal.distinctive_term_match': 'Совпадение по характерному термину сайта',
  'search.signal.generic_term_match': 'Совпадение по нескольким словам сайта',
  'search.signal.topic_match': 'Совпадение с заявленной тематикой сайта',
  'search.signal.landing_confident': 'Есть страница, уверенно отвечающая на запрос',
  'search.signal.serp_site_present': 'Сайт найден в выдаче по этому кластеру',
  'search.signal.serp_neighbour_overlap': 'Выдача пересекается с подтверждёнными кластерами',
  'search.signal.seed_substring_expansion': 'Прямое расширение фразы с сайта',
  'search.signal.stated_intent': 'Намерение запроса определено',
  'search.signal.member_relevance': 'Большая часть запросов кластера релевантна',

  'search.blocker.no_product_signal': 'Нет подтверждения связи с продуктом сайта',
  'search.blocker.intent_unknown': 'Намерение запроса не определено',
  'search.blocker.unknown_intent_without_product_signal':
    'Намерение не определено и связь с продуктом не подтверждена',
  'search.blocker.head_query_irrelevant': 'Ведущий запрос не относится к тематике сайта',
  'search.blocker.head_query_names_a_competitor': 'Ведущий запрос называет чужой бренд',
  'search.blocker.head_query_is_an_address': 'Ведущий запрос — адрес сайта',
  'search.blocker.head_query_without_subject': 'В ведущем запросе нет предмета',
  'search.blocker.head_query_excluded_vertical': 'Ведущий запрос из исключённой тематики',
  'search.blocker.head_query_outside_site_vocabulary': 'Ведущий запрос вне словаря сайта',
  'search.blocker.weak_head_requires_model_review': 'Слабый ведущий запрос не подтверждён моделью',
  'search.blocker.relevance_ambiguous': 'Связь с продуктом не подтверждена',
  'search.blocker.relevance_rejected': 'Кластер отклонён как посторонний',
  'search.blocker.head_query_entertainment_media':
    'Ведущий запрос — название фильма, сериала, книги или песни',
  'search.blocker.head_query_adult_explicit': 'Ведущий запрос относится к контенту 18+',
  'search.blocker.head_query_ui_fragment': 'Ведущий запрос — обрывок интерфейсного текста',
  'search.blocker.head_query_sentence_fragment':
    'Ведущий запрос — строка текста, а не поиск инструмента',
  'search.blocker.head_query_boilerplate': 'Ведущий запрос — служебный текст сайта',
  'search.blocker.head_query_malformed': 'Ведущий запрос не читается как поисковая фраза',
  'search.blocker.serp_entertainment_media':
    'В выдаче по запросу — кино, книги, музыка или энциклопедии, а не инструменты',
  'search.blocker.serp_adult_explicit': 'В выдаче по запросу — контент 18+',
  'search.blocker.head_subject_outside_site_vocabulary':
    'Запрос называет предмет, которого нет на сайте',
  'search.blocker.head_query_not_actionable': 'Связь запроса с продуктом не подтверждена',
  'search.blocker.serp_intent_unclear': 'Выдача по запросу смешанная: намерение не ясно',

  'search.metric.confirmed': 'Подтверждённых кластеров',
  'search.component.relevance_confidence': 'Уверенность в связи с продуктом',
  'search.component.demand': 'Спрос',
  'search.component.visibility_gap': 'Разрыв по видимости',
  'search.component.landing_coverage': 'Посадочная',
  'search.component.technical_readiness': 'Техническая готовность',
  'search.component.effort': 'Объём работ',
  'search.component.final_priority': 'Итоговый приоритет',
  'search.component.unknown': 'не измерено',

  // Значения компонентов приоритета. Хранятся как enum'ы (`very_high`, `not_found`, `s`) —
  // раздел «Точки роста» показывает их словами.
  'search.visibility.top_3': 'Топ-3',
  'search.visibility.top_10': 'Топ-10',
  'search.visibility.top_20': 'Топ-20',
  'search.visibility.top_50': 'Топ-50',
  'search.visibility.not_found': 'Не найден в проверенной выдаче',
  'search.visibility.not_checked': 'Выдача не проверялась',
  'search.landing_state.strong': 'Есть подходящая страница',
  'search.landing_state.weak': 'Страница подходит слабо',
  'search.landing_state.missing': 'Подходящей страницы нет',
  'search.landing_state.overlapping': 'Несколько страниц-кандидатов',
  'search.landing_state.conflicting': 'Ранжируется несколько страниц сайта',
  'search.technical_state.ready': 'Готова',
  'search.technical_state.issues': 'Есть технические замечания',
  'search.technical_state.blocked': 'Закрыта от индексации',
  'search.metric.confirmed_hint': 'из всех найденных',
  'search.overlap.title': 'Риск пересечения посадочных',
  'search.overlap.explain':
    'Несколько страниц сайта претендуют на один поисковый кластер. По текущим данным нельзя утверждать, что поисковая каннибализация уже происходит.',
  'search.overlap.observed_explain':
    'По проверенным запросам в выдаче найдено несколько страниц сайта — страницы конкурируют между собой.',
  'search.overlap.totals':
    'По подтверждённым кластерам: риск пересечения — {risk}, наблюдаемая каннибализация — {observed}.',

  // ── R4. Интенты и пересечение посадочных ──────────────────────────────────────
  'search.intent.title': 'Интенты и пересечение посадочных',
  'search.intent.explain':
    'Три разных состояния, которые легко спутать. «Риск пересечения» — несколько наших страниц ' +
    'подходят под один кластер; это видно по сайту, выдачу могли и не проверять. «Каннибализация ' +
    'видна в выдаче» — по кластеру реально видны несколько наших URL. «Один поисковый интент» — ' +
    'по двум кластерам поисковик выдаёт одни и те же страницы, поэтому вторая посадочная, ' +
    'скорее всего, не нужна. Это утверждение про спрос, а не про наш сайт: оно верно и когда ' +
    'страниц две, и когда одна, и когда ни одной.',
  'search.intent.not_measured':
    'Пары кластеров не сравнивались: аудит сделан до появления этого слоя. Пустой список здесь ' +
    'значит «не проверяли», а не «пересечений нет».',
  'search.intent.totals':
    'Сравнённых пар: один интент — {shared}, разные интенты — {separate}, данных не хватило — {insufficient}.',
  'search.intent.overlap': 'Общих URL: {shared} из {compared} сравнённых',
  'search.intent.unresolved_summary':
    'Для {count} пар выдачи недостаточно — решения по ним не сформированы, в таблицу они не вынесены.',
  'search.intent.action.keep_separate': 'Страницы уже разведены — оставить как есть',
  'search.intent.landing.both': 'Посадочные назначены обоим кластерам',
  'search.intent.landing.shared_page': 'Обоим кластерам отвечает одна страница',
  'search.intent.landing.one_side': 'Посадочная назначена только одному кластеру',
  'search.intent.landing.none': 'Посадочная не назначена',
  'search.intent.status.shared_intent': 'Один поисковый интент',
  'search.intent.status.separate_intent': 'Разные интенты',
  'search.intent.status.insufficient_serp_evidence': 'Данных выдачи не хватило',
  'search.intent.status_explain.shared_intent':
    'По обоим запросам поисковик выдаёт во многом одни и те же страницы.',
  'search.intent.status_explain.separate_intent':
    'По запросам выдаются разные страницы — поисковик отвечает на них по-разному.',
  'search.intent.status_explain.insufficient_serp_evidence':
    'Вывод не сделан. Это не значит, что интенты разные: значит, доказательств не хватило.',
  // Без имени страницы «оставить одну посадочную» читается как «удалить вторую». Здесь речь о
  // том, что второй страницы не нужно заводить; какая страница отвечает — сказано рядом.
  'search.intent.action.keep_single_landing':
    'Вторая посадочная не нужна — раскрыть оба запроса на одной',
  'search.intent.action.merge_landings': 'Пересечение посадочных — решение в плане работ',
  'search.intent.action.separate_landings': 'Развести запросы по разным страницам',
  'search.intent.action.clarify_targeting': 'Уточнить, за что отвечает каждая страница',
  'search.intent.action.insufficient_evidence': 'Решение не принимается — нет доказательств',
  'search.intent.reason.one_landing_serves_both': 'Обоим запросам отвечает одна страница',
  'search.intent.reason.no_landing_mapped': 'Посадочная не назначена',
  'search.intent.reason.two_landings_same_page_type':
    'Две страницы одного типа претендуют на один интент',
  'search.intent.reason.two_landings_differ_by_page_type':
    'Страницы разного типа: решение о слиянии — продуктовое, автоматически не даём',
  'search.intent.reason.two_landings_page_type_unknown':
    'Тип одной из страниц не определён — слияние автоматически не предлагаем',
  'search.intent.reason.observed_cannibalization': 'В выдаче видны обе страницы сайта',
  'search.intent.reason.one_page_two_intents': 'Одна страница закрывает два разных интента',
  'search.intent.reason.landings_already_separate': 'Страницы уже разведены — оставить как есть',
  'search.intent.reason.confidence_below_action_bar':
    'Уверенности не хватает, чтобы двигать страницы',
  'search.intent.reason.serp_evidence_insufficient': 'Выдачи для вывода недостаточно',
  'search.intent.blocker.serp_not_checked_a': 'Выдача по первому кластеру не проверялась',
  'search.intent.blocker.serp_not_checked_b': 'Выдача по второму кластеру не проверялась',
  'search.intent.blocker.too_few_results': 'Слишком мало результатов для сравнения',
  'search.intent.blocker.result_depth_mismatch':
    'Глубина выдачи у двух запросов слишком разная, пересечение ненадёжно',
  'search.intent.blocker.mixed_result_types': 'Выдача смешанная: страницы разного типа',
  'search.intent.blocker.intent_conflict': 'Интенты запросов противоречат друг другу',
  'search.intent.blocker.overlap_between_thresholds':
    'Пересечение выдачи посередине: ни один, ни разные интенты утверждать нельзя',
  'search.intent.tech.compared': 'Сравнивали результатов',
  'search.intent.tech.results': 'Результатов по каждому запросу',
  'search.intent.tech.shared_urls': 'Общих URL',
  'search.intent.tech.url_jaccard': 'Пересечение по URL (Jaccard)',
  'search.intent.tech.domain_jaccard': 'Пересечение по доменам (Jaccard)',
  'search.intent.tech.intent_agreement': 'Совпадение интентов запросов',
  'search.intent.tech.page_type_agreement': 'Совпадение типов страниц в выдаче',
  'search.intent.agreement.agree': 'совпадает',
  'search.intent.agreement.conflict': 'расходится',
  'search.intent.agreement.unknown': 'не определено',
  'search.intent.queries': 'Запросы, по которым снималась выдача',
  'search.intent.shared_urls': 'Общие URL выдачи',
  'search.intent.pages': 'Текущие страницы',
  'finding.SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS.title':
    'Две посадочные под один поисковый интент',
  'finding.SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS.description':
    'По двум кластерам поисковик выдаёт во многом одни и те же страницы, а на сайте под них ' +
    'сделаны две отдельные посадочные одного типа.',
  'finding.SEARCH.INTENT.SEPARATE_ON_ONE_LANDING.title':
    'Одна страница закрывает два разных интента',
  'finding.SEARCH.INTENT.SEPARATE_ON_ONE_LANDING.description':
    'Поисковик отвечает на два кластера разными страницами, а на сайте под оба назначена одна.',
  'finding.SEARCH.INTENT.TARGETING_UNCLEAR.title':
    'Непонятно, за какой спрос отвечает каждая из страниц',
  'finding.SEARCH.INTENT.TARGETING_UNCLEAR.description':
    'Пересечение спроса подтверждено выдачей, но что делать со страницами — решение продуктовое: ' +
    'страницы разного типа или уверенности не хватает, поэтому аудит не двигает их сам.',
  'impact.SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS': 'Структура посадочных',
  'impact.SEARCH.INTENT.SEPARATE_ON_ONE_LANDING': 'Структура посадочных',
  'impact.SEARCH.INTENT.TARGETING_UNCLEAR': 'Структура посадочных',
  'finding.SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP.title':
    'Сайт не найден в проверенной выдаче по своему спросу',
  'finding.SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP.description':
    'По всем проверенным запросам подтверждённого спроса домена нет в проверенной глубине выдачи. ' +
    'Это не доказательство, что страницы не проиндексированы: они могут быть в индексе и стоять ' +
    'ниже. Но пока это не проверено, правки текстов и заголовков могут не дать эффекта.',
  'impact.SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP': 'Видимость в поиске',
  'finding.SEARCH.VISIBILITY.INDEXED_NOT_RANKING.title':
    'Страницы в индексе, но по своим запросам стоят ниже 50-го места',
  'finding.SEARCH.VISIBILITY.INDEXED_NOT_RANKING.description':
    'Проверка индексации нашла ключевые страницы в Яндексе, а по проверенным запросам ' +
    'подтверждённого спроса сайта нет в проверенной глубине выдачи. Причина не в индексе, а в ' +
    'том, насколько страницы отвечают на запросы по сравнению с топом.',
  'impact.SEARCH.VISIBILITY.INDEXED_NOT_RANKING': 'Видимость в поиске',
  'fact.search.visibility_not_found': 'Проверенные запросы, по которым сайт не найден',
  'search.visibility_not_found_is_not_deindexing':
    'Отсутствие в Топе проверенных запросов не равно отсутствию в индексе: это сигнал к проверке, а не вывод о причине.',
  'search.check_indexing_and_visibility':
    'Проверить фактическую индексацию и видимость ключевых посадочных: Яндекс Вебмастер (Страницы в поиске, Проверка URL), Google Search Console (Проверка URL, Индексирование страниц); оператор site: — только как вспомогательный сигнал.',
  'action_group.remediation.search_visibility_check': 'Проверка индексации и видимости в поиске',
  'finding.SEARCH.INDEX.NOT_INDEXED.title': 'В индексе Яндекса нет ни одной страницы сайта',
  'finding.SEARCH.INDEX.NOT_INDEXED.description':
    'Яндекс не нашёл ни одной страницы сайта: запросы site: и host: пусты, ни один из проверенных ' +
    'ключевых адресов не нашёлся оператором url:, при этом контрольный запрос по домену поиск ' +
    'обработал. Пока страниц нет в индексе, сайт не может появиться в выдаче ни по одному запросу, ' +
    'и правки текстов на позиции не повлияют.',
  'impact.SEARCH.INDEX.NOT_INDEXED': 'Индексация',
  'finding.SEARCH.INDEX.PARTIAL.title': 'В индексе Яндекса только часть ключевых страниц',
  'finding.SEARCH.INDEX.PARTIAL.description':
    'Часть ключевых страниц — главная, посадочные, тарифы — не находится в Яндексе оператором ' +
    'url:. Страница, которой нет в индексе, не получает показов, как бы хорошо она ни была сделана.',
  'impact.SEARCH.INDEX.PARTIAL': 'Индексация',
  'fact.search.index_checked': 'Проверка индексации в Яндексе',
  'search.submit_for_indexing':
    'Добавить сайт в Яндекс Вебмастер, отправить sitemap и ключевые адреса на переобход; ' +
    'проверить, что robots.txt и метатеги их не закрывают.',
  'action_group.remediation.search_indexing': 'Индексация сайта в Яндексе',
  'finding.SEARCH.BRAND.NOT_IN_TOP.title': 'По названию сайта первыми показываются чужие сайты',
  'finding.SEARCH.BRAND.NOT_IN_TOP.description':
    'Человек, который ищет сайт по названию, видит в первых строках Яндекса другие сайты с тем ' +
    'же словом в адресе, а сам сайт ниже третьего места или не виден совсем. Часть тех, кто ' +
    'уже знает о продукте, уходит к однофамильцам.',
  'impact.SEARCH.BRAND.NOT_IN_TOP': 'Поиск по названию',
  'fact.search.brand_query': 'Запрос по названию сайта',
  'fact.search.brand_namesakes': 'Сайты с тем же названием в первой десятке',
  'search.strengthen_brand_query':
    'Писать название одинаково на всех страницах, в заголовке главной и в описании компании ' +
    'для поисковиков (разметка Organization); ' +
    'зарегистрировать сайт в Яндекс Бизнесе и справочниках, чтобы Яндекс связал название с ' +
    'этим адресом.',
  'action_group.remediation.brand_search': 'Сайт по своему названию',
  'finding.SEARCH.WORDING.SCRIPT_MISMATCH.title':
    'Заголовок страницы написан не теми буквами, какими ищут',
  'finding.SEARCH.WORDING.SCRIPT_MISMATCH.description':
    'Люди ищут слово в одном написании (например, «ии»), а в Title и H1 посадочной оно ' +
    'написано латиницей («AI») и написания из запроса там нет. Для человека это одно слово, ' +
    'а поисковик сильнее связывает страницу с тем написанием, которое стоит в заголовке.',
  'impact.SEARCH.WORDING.SCRIPT_MISMATCH': 'Соответствие спросу',
  'fact.search.wording_script_mismatch': 'Написание в запросе и на странице',
  'fact.search.wording_form_demand': 'Спрос на оба написания',
  'fact.value.wording_script_mismatch':
    '{page}: запрос «{query}» пишет «{query_form}», а заголовок страницы — «{page_form}»',
  'fact.value.wording_form_demand':
    '«{query}» — {frequency} запросов в месяц, «{alternative}» — {alternative_frequency}',
  'search.wording_query_script_first':
    'Написать Title и H1 так, как ищут: сначала написание из запроса, латинское — вторым ' +
    'синонимом дальше в заголовке.',
  'finding.SEARCH.LANDING.NO_DEMAND.title': 'Посадочные страницы со спросом ниже рабочего порога',
  'finding.SEARCH.LANDING.NO_DEMAND.description':
    'Под эти посадочные нет подтверждённого спроса либо измеренный спрос ниже указанного в ' +
    'факте рабочего порога. Порог — критерий окупаемости отдельной SEO-посадочной, а не ' +
    'утверждение об абсолютном отсутствии запросов. Страницу стоит сравнить с соседним спросом.',
  'impact.SEARCH.LANDING.NO_DEMAND': 'Соответствие спросу',
  'fact.search.landing_without_demand': 'Посадочная без спроса',
  'fact.search.landing_neighbour_demand': 'Запросы со спросом, под которые на сайте нет страницы',
  'fact.value.landing_no_cluster': '{page}: ни один подтверждённый запрос не ведёт на страницу',
  'fact.value.landing_low_demand':
    '{page}: её запрос «{query}» — {frequency} в месяц, меньше порога {min}',
  'fact.value.demand_row': '«{query}» — {frequency} в месяц',
  'search.repurpose_landing':
    'Не удалять страницу, а перенастроить её под соседний запрос, который ищут: новый Title, ' +
    'H1 и первый экран под этот запрос, адрес — если его ещё не проиндексировали.',
  'action_group.remediation.landing_repurpose':
    'Перенастроить посадочные со спросом ниже рабочего порога',
  'action_group.remediation.metadata_query_script':
    'Title и H1 на кириллице, латиницу — вторым синонимом',
  'fact.search.serp_intent_overlap': 'Пересечение выдачи двух кластеров',
  'fact.value.serp_intent_overlap':
    'по запросам «{a}» и «{b}» в выдаче {shared} общих адресов из {compared}',
  'search.one_intent_two_landings':
    'Поисковик отвечает на оба кластера одними и теми же страницами, а на сайте под них сделаны две.',
  'search.two_intents_one_landing':
    'Поисковик отвечает на кластеры разными страницами, а на сайте под оба назначена одна.',
  'search.landing_targeting_unclear':
    'Спрос двух кластеров пересекается по выдаче; какой странице он принадлежит — не определено.',
  // Само по себе пересечение выдачи не означает 301: какая страница остаётся, какая уходит и
  // нужен ли редирект вообще — это решение с проверками, и оно напечатано в плане работ.
  'search.merge_landings':
    'Спрос обеих страниц один. Какая из них остаётся основной и что делать со второй — в плане работ; пересечение само по себе редиректа не требует.',
  'search.separate_landings':
    'Развести запросы по двум страницам: у каждой свой заголовок, свой первый экран и свои внутренние ссылки.',
  'search.clarify_targeting':
    'Зафиксировать, за какой спрос отвечает каждая страница, и привести к этому заголовки и внутренние ссылки.',

  'search.coverage.denominator': 'В расчёт вошли только подтверждённые кластеры',
  'search.metric.recommendation_eligible': 'Готовы к рекомендациям',
  'search.metric.recommendation_eligible_hint': 'Подтверждённых кластеров',
  'search.blocker.single_strong_signal': 'Только один сильный сигнал',
  'search.blocker.confidence_below_recommendation_bar': 'Уверенности недостаточно для действия',
  'search.blocker.unknown_intent_confidence_bar': 'Интент не определён, уверенности недостаточно',
  'search.blocker.mixed_result_forms': 'Домен ранжируется страницами разного типа',
  'search.blocker.form_from_single_page': 'Тип бизнеса подтверждён только одной страницей',
  'search.blocker.business_root_incompatible': 'Главная страница — бизнес другого типа',
  'search.blocker.business_root_not_read': 'Главную страницу прочитать не удалось',
  'search.coverage.scope.broad': 'Покрытие поискового спроса',
  'search.coverage.scope.sampled': 'Покрытие поискового спроса по исследованной выборке',
  'search.coverage.scope.sampled_note':
    'Scanner проверил {observed} страниц из {discovered} найденных. На сайте такого размера ' +
    'оценка описывает исследованную выборку и может не отражать всё покрытие сайта.',
  'search.coverage.excluded': 'Исключено из расчёта',
  'search.coverage.model': 'Модель расчёта',

  'search.cost.run_title': 'Стоимость этого запуска',
  'search.cost.requested': 'Запросов нужно было',
  'search.cost.executed': 'Выполнено к провайдеру',
  'search.cost.cache': 'Взято из кэша',
  'search.cost.collected_earlier': 'Данные из кэша собраны',
  'search.cost.provenance':
    '{cache} из {requested} запросов к поисковым данным взяты из локального кэша — они были собраны раньше этого запуска.',
  'search.cost.all_live': 'Все запросы этого запуска выполнены к провайдеру.',

  'score.affected': 'затронуто',
  'score.indexable': 'индексируемых',
  'score.systemic': 'системная проблема',
  'score.isolated': 'единичные случаи',
  'score.capped.performance': 'урезано общим лимитом для скорости: без него {uncapped}',
  'score.capped.severity': 'урезано общим лимитом для этой важности: без него {uncapped}',
  'finding.SCORE.INDEXABILITY_SHARE.title': 'Доля индексируемых страниц',

  'exec.title': 'Главное за минуту',
  'exec.health': 'Техническое состояние',
  'exec.coverage': 'Покрытие поискового спроса',
  'exec.pages': 'Проверено страниц',
  'exec.visibility': 'Видимость в поиске',
  'exec.visibility_value': '{top} из {checked} проверенных запросов в Топ-10',
  'exec.visibility_none': 'Выдача не проверялась',
  'exec.findings': 'Что подтверждено',
  'exec.actions': 'С чего начать',
  'exec.no_findings': 'Значимых подтверждённых проблем не обнаружено.',
  'exec.no_actions': 'Подтверждённых точек роста высокого приоритета не обнаружено.',
  'exec.fact.health': 'Техническое состояние сайта оценено в {value} из 100.',
  'exec.fact.coverage':
    'Покрытие поискового спроса — {value} из 100 по {clusters} подтверждённым кластерам.',
  'exec.fact.coverage_sampled':
    'Покрытие поискового спроса по исследованной выборке — {value} из 100 ' +
    'по {clusters} подтверждённым кластерам; проверено {observed} страниц из {discovered} найденных.',
  'exec.fact.not_found':
    'По {count} из {checked} проверенных приоритетных запросов сайт не найден в Топ-{depth}.',
  'exec.fact.opportunities': 'Обнаружено подтверждённых точек роста высокого приоритета: {count}.',
  'exec.fact.systemic': 'Системных проблем шаблонов: {count} из {total} находок.',
  'exec.fact.overlap':
    'Кластеров, на которые претендует несколько страниц сайта: {count}. Это риск пересечения, а не подтверждённая каннибализация.',
  'exec.fact.missing_landing': 'Подтверждённых кластеров без подходящей посадочной: {count}.',
  'exec.fact.errors': 'Находок уровня «критично» и «высоко»: {count}.',
  'exec.fact.excluded':
    'Кластеров исключено из расчёта покрытия как неподтверждённые: {count} из {total}.',

  'section.appendix_divider': 'Приложение',
  'appendix.hint':
    'Дальше — справочные таблицы для того, кто будет выполнять план: вопросы, которые решает специалист, какая страница отвечает на какой спрос, что есть у конкурентов, мелкие находки и как собраны данные.',

  'field.host_variant_chain': 'Цепочка ответов',
  'host.redirect_confirmed': 'Итог: HTTPS {status}; перенаправление с HTTP подтверждено',
  'host.redirect_chain_unknown':
    'Код ответа самого HTTP-адреса в этом аудите не сохранён, поэтому цепочка не показывается.',

  'render.raw': 'Исходный HTML',
  'render.rendered': 'После выполнения JavaScript',

  'stage.search_topics': 'Определяем тематики',
  'stage.search_topics.reading_site': 'Определяем тематики',
  'stage.search_topics.done': 'Тематики определены',
  'stage.wordstat_expansion': 'Собираем поисковый спрос',
  'stage.wordstat_expansion.collecting': 'Собираем поисковый спрос',
  'stage.wordstat_expansion.done': 'Спрос собран',
  'stage.keyword_processing': 'Обрабатываем запросы',
  'stage.keyword_processing.normalizing': 'Обрабатываем запросы',
  'stage.keyword_processing.resolving': 'Уточняем спорные запросы',
  'stage.keyword_processing.done': 'Запросы обработаны',
  'stage.keyword_clustering': 'Группируем запросы',
  'stage.keyword_clustering.grouping': 'Группируем запросы',
  'stage.keyword_clustering.trends': 'Смотрим динамику спроса',
  'stage.keyword_clustering.done': 'Запросы сгруппированы',
  'stage.search_serp': 'Проверяем выдачу',
  'stage.search_serp.checking': 'Проверяем выдачу',
  'stage.search_serp.done': 'Выдача проверена',
  'stage.search_index': 'Проверяем индексацию',
  'stage.search_index.checking': 'Проверяем, есть ли страницы в индексе Яндекса',
  'stage.search_index.done': 'Индексация проверена',
  'stage.landing_mapping': 'Сопоставляем посадочные',
  'stage.landing_mapping.matching': 'Сопоставляем посадочные',
  'stage.landing_mapping.done': 'Посадочные сопоставлены',
  'stage.landing_mapping_refine': 'Уточняем посадочные по выдаче',
  'stage.landing_mapping_refine.matching': 'Уточняем посадочные по выдаче',
  'stage.landing_mapping_refine.done': 'Посадочные уточнены',
  'stage.search_opportunities_preliminary': 'Выбираем кластеры для проверки выдачи',
  'stage.search_opportunities_preliminary.scoring': 'Выбираем кластеры для проверки выдачи',
  'stage.search_opportunities_preliminary.done': 'Кластеры для выдачи выбраны',
  'stage.search_opportunities': 'Ищем точки роста',
  'stage.search_opportunities.scoring': 'Ищем точки роста',
  'stage.search_opportunities.done': 'Точки роста найдены',

  'stage.competitor_qualification': 'Отбираем конкурентов',
  'stage.competitor_qualification.qualifying': 'Отбираем конкурентов',
  'stage.competitor_qualification.done': 'Конкуренты отобраны',
  'stage.competitor_crawl': 'Читаем страницы конкурентов',
  'stage.competitor_crawl.fetching': 'Читаем страницы конкурентов',
  'stage.competitor_crawl.done': 'Страницы конкурентов прочитаны',
  'stage.competitive_gaps': 'Сравниваем с Топом',
  'stage.competitive_gaps.comparing': 'Сравниваем с Топом',
  'stage.competitive_gaps.done': 'Сравнение готово',

  'exec.fact.competitors':
    'Кандидатов из выдачи — {candidates}; подтверждено конкурентов — {qualified}; сравнено конкурентов по прочитанным страницам — {comparable}.',
  'section.competitors': 'Конкуренты',
  'section.competitor_gaps': 'Чем Топ отличается от сайта',
  'section.competitor_appendix': 'Конкуренты: доказательная база',

  'competitors.unavailable': 'Конкуренты не анализировались в этом аудите',
  'competitors.unavailable_legacy':
    'Аудит выполнен до появления анализа конкурентов — данных по ним в нём нет',

  // Конкуренты отбираются только из проверенной выдачи. Когда выдачи нет, общая формулировка
  // причины («Провайдер не настроен») не объясняет, при чём тут раздел о конкурентах, —
  // поэтому раздел называет и следствие, и причину. Слова «не выполнено» здесь нет: рядом
  // всегда стоит статус раздела, и он говорит ровно это.
  'competitors.reason.provider_not_configured':
    'Поисковая выдача недоступна — поисковый провайдер не настроен',
  'competitors.reason.provider_error': 'Проверенной выдачи нет — поисковый провайдер вернул ошибку',
  'competitors.reason.budget_exhausted':
    'Бюджет на обращения к поиску исчерпан до того, как собрали выдачу',
  'competitors.reason.no_seeds':
    'Из содержимого сайта не удалось собрать запросы — выдача не проверялась',
  'competitors.reason.no_clusters':
    'Собранные запросы не сгруппировались в кластеры — выдача не проверялась',
  'competitors.reason.no_confirmed_clusters':
    'Ни один кластер не подтверждён как тема сайта — выдача не проверялась',
  'competitors.reason.no_serp_results': 'Проверенной поисковой выдачи нет',
  'competitors.reason.internal_error': 'Сбор поисковой выдачи прервала внутренняя ошибка',
  'section_status.ok': 'собрано',
  'section_status.partial': 'собрано частично',
  'section_status.not_analyzed': 'не собиралось',
  'section_status.not_implemented': 'не собиралось',
  'section_status.failed': 'ошибка',
  'competitors.disclaimer':
    'Сравнение описывает, что есть на прочитанных страницах Топа и чего нет на целевой странице. Это не утверждение о факторах ранжирования.',
  'competitors.empty':
    'Ни один домен из проверенной выдачи не прошёл квалификацию как продуктовый конкурент.',
  'competitors.gaps_empty': 'Измеримых различий с прочитанными страницами Топа не найдено.',
  'competitors.other_presence': 'Кто ещё встречается в выдаче',
  'competitors.other_presence_hint':
    'Эти домены попали в проверенную выдачу, но не сравниваются с сайтом как продуктовые конкуренты — рядом указана причина.',
  'competitors.kind_breakdown': 'Что вообще стоит в выдаче',
  'competitors.representative_queries': 'На каких запросах смотрели выдачу',
  'competitors.budget_title': 'Бюджет обхода конкурентов',
  'competitors.ranking_urls': 'Страницы в выдаче',
  'competitors.reasons': 'Почему это конкурент',
  'competitors.blockers': 'Почему не сравниваем',
  'competitors.pages_read': 'Прочитано страниц',
  'competitors.clusters': 'Кластеров',
  'competitors.serps': 'Появлений в выдаче',
  'competitors.best_position': 'Лучшая позиция',
  'competitors.confidence': 'Уверенность',

  'competitors.metric.confirmed': 'Подтверждено конкурентов',
  'competitors.metric.confirmed_hint':
    'кандидатов из выдачи — {candidates}; сравнено конкурентов — {comparable}',
  'competitors.metric.serps': 'Проверенных выдач',
  'competitors.metric.serps_hint': '{results} результатов классифицировано',
  'competitors.metric.pages': 'Прочитано страниц конкурентов',
  'competitors.metric.pages_hint': 'бюджет — {allowed}',
  'competitors.metric.gaps': 'Измеренных различий',
  'competitors.metric.gaps_hint': '{high} с высоким приоритетом',

  'competitors.query_source.cp3_serp': 'выдача из поискового блока',
  'competitors.card.overlap': 'Пересечение: {clusters} кластеров · {appearances} проверенных выдач',
  'competitors.card.best_position': 'лучшая позиция {rank}',
  'competitors.card.topics': 'Темы',
  'competitors.card.page_kind': 'Что стоит в выдаче',
  'competitors.card.advantages': 'Что у него есть, а на сайте не найдено',
  'competitors.card.pages': 'Страницы в выдаче',
  'competitors.partial.stopped': 'Сбор остановлен лимитом: {stopped}',
  'competitors.query_source.new_serp': 'выдача запрошена дополнительно',

  'competitors.budget.serps': 'Проверенных выдач',
  'competitors.budget.extra_serps': 'Дополнительных запросов выдачи',
  'competitors.budget.domains': 'Рассмотрено доменов',
  'competitors.budget.qualified': 'Сравнено конкурентов',
  'competitors.budget.pages': 'Скачано страниц',
  'competitors.budget.failed': 'Страниц не прочитано',
  'competitors.budget.rendered': 'Страниц открыто в браузере',
  'competitors.budget.stopped_by': 'Что остановило',
  'competitors.budget.not_limited': 'лимиты не достигнуты',
  'competitors.stopped.page_budget': 'лимит страниц',
  'competitors.stopped.wall_clock': 'лимит времени',
  'competitors.stopped.serp_budget': 'лимит запросов выдачи',
  'competitors.stopped.no_qualified_competitors': 'некого сравнивать',
  'competitors.stopped.no_crawled_competitors': 'страницы конкурентов не прочитаны',
  'competitors.stopped.crawl_failed': 'обход конкурентов не выполнен',
  'competitors.stopped.domain_budget': 'лимит числа сравниваемых конкурентов',
  'competitors.stopped.render_budget': 'лимит открытий страниц в браузере',

  'competitors.methodology.representative':
    'Конкуренты ищутся только по кластерам, чья связь с продуктом сайта подтверждена.',
  'competitors.methodology.classification':
    'Каждый результат выдачи классифицируется по форме URL, заголовку и сниппету, а после скачивания — по разметке самой страницы.',
  'competitors.methodology.qualification':
    'Домен становится конкурентом только при совпадении нескольких сигналов: повторяемость, коммерческий интент, продуктовая форма страницы, совпадение предмета.',
  'competitors.methodology.crawl':
    'Скачивается ранжирующая страница и ограниченный набор связанных с ней страниц; robots.txt конкурента соблюдается.',
  'competitors.methodology.comparison':
    'Сравниваются только измеренные признаки страниц: содержание — на ранжирующих страницах, коммерция и доверие — на уровне домена.',

  'competitors.version.classification': 'Классификация выдачи',
  'competitors.version.qualification': 'Квалификация конкурентов',
  'competitors.version.profile': 'Профиль страницы',
  'competitors.version.content_gap': 'Различия в содержании',
  'competitors.version.commercial_gap': 'Коммерческие различия',
  'competitors.version.trust_gap': 'Различия в доверии',
  'competitors.version.budget': 'Бюджет обхода',

  'competitor.kind.direct_product_competitor': 'Прямой продуктовый конкурент',
  'competitor.kind.adjacent_product_competitor': 'Смежный продукт',
  'competitor.kind.competing_tool_or_section': 'Конкурирующая страница или раздел',
  'competitor.kind.content_competitor': 'Контентный конкурент',
  'competitor.kind.non_product_serp_presence': 'Непродуктовое присутствие в выдаче',
  'competitor.kind.unknown': 'Не определено',

  'competitor.signal.multi_cluster_presence': 'Встречается по нескольким кластерам',
  'competitor.signal.repeated_in_serps': 'Повторяется в проверенных выдачах',
  'competitor.signal.commercial_intent_presence': 'Ранжируется по коммерческому интенту',
  'competitor.signal.serp_prominence': 'Заметная позиция в выдаче',
  'competitor.signal.product_page_shape': 'Страница выглядит как продуктовая',
  'competitor.signal.platform_page_shape': 'Страница выглядит как онлайн-инструмент',
  'competitor.signal.subject_overlap': 'Совпадает предмет с сайтом',
  'competitor.signal.page_confirmed_product': 'Разметка страницы подтвердила продукт',
  'competitor.signal.target_form_ceiling': 'Потолок по типу страниц',
  'competitor.signal.business_root_form': 'Тип главной страницы домена',
  'competitor.signal.business_root_compatible': 'Главная страница домена — сопоставимый бизнес',
  'competitor.signal.domain_subject_compatibility': 'Совпадает задача домена с сайтом',
  'competitor.signal.result_form_support': 'Чем подтверждён тип домена',
  'competitor.signal.qualification_ceiling': 'Итоговый потолок квалификации',

  // Words the qualification trace is written in: the ceiling a pair of forms permits, what
  // the domain's front page said about its subject, and where its form came from.
  'competitor.ceiling.direct': 'прямой конкурент',
  'competitor.ceiling.adjacent': 'смежный продукт',
  'competitor.ceiling.content': 'контент',
  'competitor.ceiling.presence': 'присутствие в выдаче',
  'competitor.trace.serp': 'выдача',
  'competitor.trace.root': 'главная',
  'competitor.trace.unread': 'не прочитана',
  'competitor.trace.confirmed': 'подтверждена',
  'competitor.trace.weak': 'затронута частично',
  'competitor.trace.mismatch': 'другая задача',
  'competitor.trace.serp_dominant': 'преобладающим типом страниц в выдаче',
  'competitor.trace.root_resolved': 'главной страницей домена',
  'competitor.trace.single_page': 'одной прочитанной страницей',

  'competitor.blocker.single_appearance': 'Встретился только один раз',
  'competitor.blocker.non_product_result_kind': 'Не продуктовый тип результата',
  'competitor.blocker.content_result_kind': 'Контентный тип результата',
  'competitor.blocker.no_commercial_intent': 'Нет коммерческого интента',
  'competitor.blocker.subject_mismatch': 'Другой предмет',
  'competitor.blocker.kind_unknown': 'Тип результата не определён',
  'competitor.blocker.page_signals_contradict': 'Страница не подтвердила продукт',
  'competitor.blocker.below_qualification_threshold': 'Сигналов недостаточно',
  'competitor.blocker.qualified_budget': 'Не вошёл в бюджет сравнения',
  'competitor.blocker.page_inaccessible': 'Страницы недоступны',
  'competitor.blocker.page_evidence_insufficient': 'Страница не дала достаточных признаков',
  'competitor.blocker.render_required': 'Страница пуста без JavaScript',
  'competitor.blocker.robots_disallowed': 'Запрещено robots.txt',
  'competitor.blocker.business_root_is_not_product': 'Главная страница домена — не продукт',
  'competitor.blocker.business_root_not_read': 'Главную страницу домена прочитать не удалось',
  'competitor.blocker.business_root_incompatible': 'Бизнес домена другого типа',
  'competitor.blocker.business_root_adjacent_only': 'Бизнес домена смежный, не прямой',
  'competitor.blocker.mixed_result_forms': 'В выдаче страницы разных типов',
  'competitor.blocker.form_from_single_page': 'Тип домена подтверждён одной страницей',
  'competitor.blocker.domain_subject_mismatch': 'Домен занят другой задачей',
  'competitor.blocker.domain_subject_weak': 'Домен затрагивает тему лишь частично',
  'competitor.blocker.domain_subject_unread': 'Тему домена прочитать не удалось',
  'competitor.blocker.serp_subject_below_direct': 'Предмет совпадает недостаточно',
  'competitor.blocker.direct_presence_insufficient': 'Слишком редкое или низкое присутствие',
  'competitor.blocker.direct_requires_domain_evidence': 'Нужны данные о самом домене',

  'competitor.signal.ranking_page_competes': 'Конкурирует именно эта страница, а не весь домен',

  'competitor.evidence.confirmed': 'страницы прочитаны',
  'competitor.evidence.insufficient': 'страница прочитана, признаков мало',
  'competitor.evidence.inaccessible': 'страницы недоступны',
  'competitor.evidence.render_required': 'страница пуста без JavaScript',
  'competitor.evidence.not_attempted': 'страницы не запрашивались',

  'competitor.business_evidence.confirmed': 'бизнес подтверждён',
  'competitor.business_evidence.section_only':
    'конкурирует страница или раздел, прямой бизнес-конкурент не подтверждён',
  'competitor.business_evidence.unread':
    'главную страницу домена прочитать не удалось, бизнес не подтверждён',
  'competitor.business_evidence.not_attempted': 'бизнес не проверялся',

  'competitors.section_competitors': 'Конкурирующие страницы и разделы',
  'competitors.section_competitors_hint':
    'Эти страницы отвечают на тот же запрос, но домен целиком не подтверждён как прямой бизнес-конкурент. Они участвуют в сравнении содержания и намерения и не участвуют в сравнении цен, отзывов и юридических данных.',
  'competitors.inaccessible': 'Кандидаты, страницы которых недоступны',
  'competitors.inaccessible_hint':
    'Эти домены присутствуют в проверенной выдаче, но их страницы прочитать не удалось. Они не входят ни в один знаменатель сравнения: отсутствие признаков у них — наше слепое пятно, а не их недостаток.',
  'competitors.confirmed_group': 'Подтверждённые конкуренты',
  'competitors.candidates_group': 'Кандидаты из выдачи',
  'competitors.merged_clusters': 'измерено на кластерах: {count}',

  'serp_kind.product_business': 'Продукт или бизнес',
  'serp_kind.content': 'Контент',
  'serp_kind.aggregator_marketplace': 'Агрегатор или маркетплейс',
  'serp_kind.platform_tool': 'Платформа или инструмент',
  'serp_kind.media': 'СМИ и видео',
  'serp_kind.forum_ugc': 'Форум и пользовательский контент',
  'serp_kind.dictionary_reference': 'Справочник',
  'serp_kind.search_engine_owned': 'Сервис поисковой системы',
  'serp_kind.irrelevant': 'Не по теме запроса',
  'serp_kind.unknown': 'Не определено',

  'gap.dimension.intent': 'Ответ на запрос',
  'gap.dimension.content': 'Содержание',
  'gap.dimension.commercial': 'Коммерция',
  'gap.dimension.trust': 'Доверие',
  'gap.dimension.structure': 'Разметка',

  'gap.severity.high': 'Высокий приоритет',
  'gap.severity.medium': 'Средний приоритет',
  'gap.severity.low': 'Низкий приоритет',
  'gap.severity.info': 'К сведению',

  // Две разные метрики под одной подписью давали двум таблицам одного отчёта разную медиану
  // «слов в тексте» (1570 и 2068). Клиентская метрика одна — текст самой страницы; вторая
  // остаётся, но называется тем, что она измеряет.
  'benchmark.metric.content_word_count': 'Слов в тексте',
  'benchmark.metric.word_count': 'Слов во всём документе (с меню и подвалом)',
  'benchmark.metric.heading_count': 'Заголовков',
  'benchmark.metric.section_count': 'Смысловых блоков',
  'benchmark.metric.image_count': 'Изображений',
  'benchmark.metric.internal_link_count': 'Внутренних ссылок',

  'gap.prevalence': '{present} из {total}',
  'gap.prevalence_typed': '{present} из {total} {unit}',

  'page_type.plural.home': 'главных',
  'page_type.plural.landing': 'посадочных',
  'page_type.plural.category': 'категорий',
  'page_type.plural.product': 'карточек',
  'page_type.plural.blog_listing': 'листингов блога',
  'page_type.plural.article': 'статей',
  'page_type.plural.pricing': 'страниц с ценами',
  'page_type.plural.legal': 'правовых страниц',
  'page_type.plural.auth': 'страниц входа',
  'page_type.plural.pagination': 'страниц пагинации',
  'page_type.plural.utility': 'служебных страниц',
  'page_type.plural.unknown': 'страниц',
  'gap.scope.ranking_page': 'сравнивались страницы, стоящие в выдаче',
  'gap.scope.domain': 'сравнивались сайты целиком',

  'gap.explanation.intent':
    'На запрос «{cluster}» у {present} из {total} прочитанных страниц Топа есть отдельная страница под этот запрос, а у сайта такой страницы нет.',
  'gap.explanation.content':
    'Блок «{factor}» есть у {present} из {total} прочитанных страниц Топа и отсутствует на целевой странице.',
  'gap.explanation.commercial':
    '«{factor}» встречается у {present} из {total} сравниваемых конкурентов и не найдено на сайте.',
  'gap.explanation.trust':
    '«{factor}» указано у {present} из {total} сравниваемых конкурентов и не найдено на сайте.',
  'gap.explanation.structure':
    '«{factor}» есть у {present} из {total} прочитанных страниц Топа и отсутствует на целевой странице.',

  'competitor.best_rank': 'лучшая позиция в проверенной выдаче —',
  'gap.factor.how_it_works': 'Как это работает',
  'gap.factor.pricing_info': 'Информация о цене',
  'gap.factor.requirements': 'Требования к исходным данным',
  'gap.factor.limitations': 'Ограничения',
  'gap.factor.examples': 'Примеры и результаты',
  'gap.factor.faq': 'Частые вопросы',
  'gap.factor.use_cases': 'Сценарии использования',
  'gap.factor.formats_supported': 'Поддерживаемые форматы',
  'gap.factor.privacy_security': 'Конфиденциальность и безопасность',
  'gap.factor.support': 'Поддержка',
  'gap.factor.comparison': 'Сравнение с альтернативами',
  'gap.factor.guarantees': 'Гарантии',
  'gap.factor.public_pricing': 'Открытая цена',
  'gap.factor.reviews': 'Отзывы',
  'gap.factor.aggregate_rating': 'Рейтинг',
  'gap.factor.company_identity': 'Сведения о компании',
  'gap.factor.legal_details': 'Юридические документы',
  'gap.factor.contacts_support': 'Контакты и поддержка',
  'gap.factor.demo_or_trial': 'Демо или бесплатная проба',
  'gap.factor.examples_results': 'Примеры работ',
  'gap.factor.refund_terms': 'Условия возврата',
  'gap.factor.payment_terms': 'Способы оплаты',
  'gap.factor.clear_primary_cta': 'Явное целевое действие',
  'gap.factor.structured_data': 'Микроразметка',
  'gap.factor.breadcrumbs': 'Хлебные крошки',
  'gap.factor.dedicated_landing': 'Отдельная страница под запрос',

  'gap.recommendation.default':
    'Добавить этот блок на целевую страницу и проверить его на прочитанных страницах Топа.',
  'gap.recommendation.how_it_works': 'Описать порядок работы сервиса на целевой странице.',
  'gap.recommendation.pricing_info': 'Показать стоимость или диапазон цен на целевой странице.',
  'gap.recommendation.requirements': 'Перечислить требования к исходным материалам.',
  'gap.recommendation.limitations': 'Честно описать ограничения сервиса.',
  'gap.recommendation.examples': 'Добавить примеры результатов.',
  'gap.recommendation.faq': 'Собрать блок частых вопросов.',
  'gap.recommendation.use_cases': 'Показать, кому и для чего сервис подходит.',
  'gap.recommendation.formats_supported':
    'Указать поддерживаемые форматы и ограничения по размеру.',
  'gap.recommendation.privacy_security': 'Объяснить, что происходит с загруженными файлами.',
  'gap.recommendation.support': 'Показать способ связаться с поддержкой.',
  'gap.recommendation.comparison': 'Сравнить решение с очевидными альтернативами.',
  'gap.recommendation.guarantees': 'Сформулировать гарантии.',
  'gap.recommendation.public_pricing': 'Опубликовать цену или тарифы.',
  'gap.recommendation.reviews': 'Разместить отзывы клиентов.',
  'gap.recommendation.aggregate_rating': 'Показать сводную оценку, если она есть.',
  'gap.recommendation.company_identity': 'Указать, кто оказывает услугу.',
  'gap.recommendation.legal_details': 'Опубликовать оферту и политику конфиденциальности.',
  'gap.recommendation.contacts_support': 'Добавить контакты и канал поддержки.',
  'gap.recommendation.demo_or_trial': 'Дать возможность попробовать до оплаты.',
  'gap.recommendation.examples_results': 'Показать примеры выполненных работ.',
  'gap.recommendation.refund_terms': 'Описать условия возврата.',
  'gap.recommendation.payment_terms': 'Перечислить способы оплаты.',
  'gap.recommendation.clear_primary_cta': 'Сделать одно очевидное целевое действие.',
  'gap.recommendation.structured_data': 'Добавить микроразметку, соответствующую типу страницы.',
  'gap.recommendation.breadcrumbs': 'Добавить хлебные крошки.',
  'gap.recommendation.dedicated_landing': 'Создать отдельную страницу под этот запрос.',
  // ── CP5: AI-аналитик ──────────────────────────────────────────────────────
  'section.analyst': 'Выводы и план действий',
  'analyst.disclaimer': 'Интерпретация на основе данных аудита',
  'analyst.deterministic_note':
    'Измеренные показатели выше собраны кодом. Этот раздел — их интерпретация.',
  'analyst.assessment': 'Оценка ситуации',
  'analyst.assessment_unavailable':
    'Общая оценка не сформирована: недостаточно подтверждённых данных. Ниже — причины и ' +
    'приоритеты, прошедшие проверку на данных аудита.',
  // Сводка без модели: только числа из измерений и задачи «Плана работ», без причин и прогнозов.
  'analyst.measured.label': 'Краткая оценка по измеренным данным (AI-анализ недоступен)',
  'analyst.measured.label_because':
    'Краткая оценка по измеренным данным (AI-анализ недоступен: {reason})',
  'analyst.measured.label_no_assessment':
    'Краткая оценка по измеренным данным (AI-анализ не сформировал общую оценку)',
  'analyst.measured.note':
    'Это не интерпретация модели: показатели и задачи перенесены из измерений аудита и «Плана работ» без выводов о причинах.',
  'analyst.measured.health': 'Техническое состояние — {value} из 100.',
  'analyst.measured.health_confidence': 'Техническое состояние — {value} из 100 ({confidence}).',
  'analyst.measured.health_missing': 'Техническое состояние не оценено.',
  'analyst.measured.coverage': 'Покрытие поискового спроса — {value} из 100 ({state}).',
  'analyst.measured.coverage_missing': 'Покрытие поискового спроса не рассчитано: {state}.',
  'analyst.measured.presence_observed':
    'В проверенной выдаче сайт найден по {count} из {checked} запросов (Топ-{depth}).',
  'analyst.measured.presence_not_observed':
    'По {checked} проверенным запросам сайт не найден в Топ-{depth}.',
  'analyst.measured.presence_not_measured': 'Видимость в поисковой выдаче не измерялась.',
  'analyst.measured.findings': 'Находок уровня «критично»: {critical}, уровня «высоко»: {high}.',
  'analyst.measured.not_measured': 'Не проверялись разделы: {sections}.',
  'analyst.measured.no_steps': 'Задач к выполнению в «Плане работ» нет.',
  'analyst.measured.steps': 'Первые задачи из «Плана работ»',
  'analyst.constraint': 'Главное ограничение',
  'analyst.root_causes': 'Главные причины',
  // Заголовок намеренно не обещает порядок работ: порядок один и живёт в «Плане работ».
  // Раздел объясняет, как аналитик читает уже составленный план.
  'analyst.priorities': 'Комментарий аналитика к плану работ',
  'analyst.priorities.note':
    'Порядок и горизонт задач взяты из «Плана работ» — это единственный список задач в отчёте. ' +
    'Здесь аналитик объясняет, почему задача важна, и на что он при этом опирался.',
  'analyst.plan_position': 'В плане работ — №{order}',
  'analyst.no_plan_position': 'Отдельной задачи в плане работ нет',
  'analyst.action_withheld':
    'Формулировка действия не прошла сверку с измерениями и не печатается. Что делать — в задаче плана работ.',
  'analyst.redacted.generic': 'Часть текста удалена: утверждение противоречило измерениям аудита.',
  'analyst.redacted.image_dimensions':
    'Удалён совет задать изображениям размеры: на проверенных страницах width и height уже заданы.',
  'analyst.redacted.image_alt':
    'Удалён совет добавить alt: на проверенных страницах alt проставлен у всех изображений.',
  'analyst.redacted.legal_requisites':
    'Удалён совет опубликовать реквизиты: реквизиты найдены в проверенном HTML.',
  'analyst.redacted.contact_methods':
    'Удалён совет добавить контакты: способ связи найден в проверенном HTML.',
  'analyst.redacted.pricing_terms':
    'Удалено утверждение об отсутствии цен и условий оплаты: цены найдены на проверенных страницах.',
  'analyst.redacted.social_proof':
    'Удалён совет добавить отзывы: признаки отзывов найдены в проверенном HTML.',
  'analyst.redacted.analytics_tags':
    'Удалён совет подключить аналитику: счётчик найден в проверенном HTML.',
  'analyst.redacted.analytics_tags_unconfirmed':
    'Удалено утверждение об отсутствии аналитики: аудит не смог подтвердить, что счётчиков нет.',
  'analyst.redacted.contact_methods_unconfirmed':
    'Удалено утверждение об отсутствии контактов: аудит не смог подтвердить, что их нет.',
  'analyst.redacted.demo_or_trial':
    'Удалён совет дать бесплатную пробу: бесплатный доступ до оплаты на сайте найден.',
  'analyst.redacted.demo_or_trial_unconfirmed':
    'Удалено утверждение об отсутствии бесплатной пробы: аудит не смог подтвердить, что её нет.',
  'analyst.redacted.page_title':
    'Удалён совет добавить Title: Title есть у всех проверенных страниц.',
  'analyst.redacted.page_h1': 'Удалён совет добавить H1: H1 есть у всех проверенных страниц.',
  'analyst.redacted.meta_description':
    'Удалён совет добавить description: description есть у всех проверенных страниц.',
  'analyst.redacted.canonical':
    'Удалён совет добавить canonical: canonical задан на всех проверенных страницах.',
  'analyst.redacted.structured_data':
    'Удалён совет добавить микроразметку: структурированные данные найдены на проверенных страницах.',
  'analyst.redacted.sitemap': 'Удалён совет создать sitemap: sitemap найден и прочитан.',
  'analyst.redacted.robots_txt': 'Удалён совет добавить robots.txt: файл найден и прочитан.',
  'analyst.redacted.internal_links':
    'Удалён совет добавить внутренние ссылки: внутренние ссылки в обходе есть.',
  'analyst.redacted.direct_answers':
    'Удалено утверждение об отсутствии прямых ответов: часть вопросов на сайте отвечена прямо, находка считает страницы с неполным покрытием.',
  'analyst.redacted.confirmed_competitor_gap':
    'Удалена формулировка о подтверждённом разрыве с конкурентами: детерминированное сравнение не нашло ни одного разрыва.',
  'analyst.fallback.layout_shift_profiling':
    'Причину сдвигов вёрстки нужно определить профилированием: у изображений размеры уже заданы, поэтому источник сдвига — другой элемент. Снимите layout shift в браузере и исправьте то, что он покажет.',
  'analyst.observations': 'Дополнительные наблюдения',
  'analyst.uncertainties': 'Что осталось непроверенным',
  'analyst.do_not_conclude': 'Что пока нельзя утверждать',
  'analyst.evidence': 'На чём основано',
  'analyst.why_now': 'Почему сейчас',
  'analyst.dependencies': 'Зависит от',
  'analyst.ranking_coverage_partial':
    'Позиции проверены только по части подтверждённых кластеров: {checked} из {total}, глубина проверки — Топ-{depth}. По остальным кластерам выводов о видимости делать нельзя.',
  'analyst.ranking_coverage_full':
    'Позиции проверены по всем {total} подтверждённым кластерам, глубина проверки — Топ-{depth}.',
  'analyst.ranking_coverage_none':
    'Выдача не проверялась ни по одному кластеру, поэтому о позициях сайта выводов делать нельзя.',
  'analyst.empty': 'Аналитик не выделил ни одной причины.',

  'analyst.status.completed': 'Выполнен',
  'analyst.status.unavailable': 'Не выполнялся',
  'analyst.status.failed': 'Не удалось выполнить',
  'analyst.status.skipped_budget': 'Пропущен из-за бюджета',
  'analyst.status.not_analyzed': 'Не выполнялся',
  'analyst.unavailable_note':
    'AI-анализ не выполнялся. Измеренные данные сохранены полностью; аналитическое резюме не формировалось. План работ, технические находки и замеры скорости от этого не зависят — они собраны детерминированно.',
  'analyst.failed_note':
    'AI-анализ не удалось выполнить. Измеренные данные сохранены полностью; аналитическое резюме сформировано не было. План работ, технические находки и замеры скорости от этого не зависят — они собраны детерминированно.',
  'analyst.unavailable_note_because':
    'AI-анализ не выполнялся ({reason}). Измеренные данные сохранены полностью; аналитическое резюме не формировалось. План работ, технические находки и замеры скорости от этого не зависят.',
  'analyst.failed_note_because':
    'AI-анализ не удалось выполнить ({reason}). Измеренные данные сохранены полностью; аналитическое резюме сформировано не было. План работ, технические находки и замеры скорости от этого не зависят.',

  // Что именно недоступно клиенту из-за сбоя аналитика — на первой странице, а не отсылкой
  // к другому разделу.
  'analyst.completeness.partial': 'Аналитический вывод выполнен частично',
  'analyst.completeness.failed': 'Аналитический вывод выполнить не удалось',
  'analyst.completeness.not_run': 'Аналитический вывод не формировался',
  'analyst.completeness.detail':
    'Не сформировано: {sections}. Измеренные разделы отчёта — обход, технические проверки, скорость, спрос и выдача — полные. План работ и задание разработчику собраны детерминированно и от этого сбоя не зависят.',
  'analyst.section.executive_assessment': 'общая оценка',
  'analyst.section.root_causes': 'главные причины',
  'analyst.section.priorities': 'приоритеты аналитика',

  'analyst.readiness.not_ready': 'не готов к конкуренции в поиске',
  'analyst.readiness.early': 'ранняя стадия',
  'analyst.readiness.partially_ready': 'частично готов',
  'analyst.readiness.ready': 'готов',
  'analyst.readiness.unknown': 'оценить нельзя',

  'analyst.horizon.now': 'Сейчас',
  'analyst.horizon.next': 'Далее',
  'analyst.horizon.later': 'Позже',

  'analyst.effort.low': 'мало работы',
  'analyst.effort.medium': 'средний объём',
  'analyst.effort.high': 'много работы',

  'analyst.confidence.high': 'высокая уверенность',
  'analyst.confidence.medium': 'средняя уверенность',
  'analyst.confidence.low': 'низкая уверенность',

  'analyst.claim.observed_fact': 'измерено',
  'analyst.claim.comparative_observation': 'сравнение с конкурентами',
  'analyst.claim.seo_inference': 'интерпретация',
  'analyst.claim.recommendation': 'рекомендация',

  'analyst.direction.improves_technical_health': 'улучшает техническое состояние',
  'analyst.direction.improves_indexing': 'улучшает индексацию',
  'analyst.direction.improves_search_coverage': 'расширяет покрытие спроса',
  'analyst.direction.improves_visibility': 'повышает шанс попасть в выдачу',
  'analyst.direction.improves_landing_clarity': 'проясняет посадочные страницы',
  'analyst.direction.improves_comparability': 'сокращает отставание от топа',
  'analyst.direction.reduces_risk': 'снижает риск',
  'analyst.direction.unknown': 'направление эффекта неизвестно',

  'analyst.area.technical': 'техническое состояние',
  'analyst.area.indexing': 'индексация',
  'analyst.area.site_structure': 'структура сайта',
  'analyst.area.content': 'контент',
  'analyst.area.search_demand': 'поисковый спрос',
  'analyst.area.landing_mapping': 'посадочные страницы',
  'analyst.area.visibility': 'видимость в выдаче',
  'analyst.area.commercial': 'коммерческие факторы',
  'analyst.area.trust': 'доверие',
  'analyst.area.competitive': 'конкуренты',

  'analyst.meta.model': 'Модель',
  'analyst.meta.requests': 'Запросов к модели',
  'analyst.meta.cache': 'Из кэша',
  'analyst.meta.cost': 'Стоимость запросов к модели',
  'analyst.meta.failed_requests': 'Запросов к модели без ответа',
  'analyst.meta.repair': 'Повторный запрос аналитику',
  'analyst.meta.repair.improved': 'выполнен, ответ восстановлен',
  'analyst.meta.repair.not_improved': 'выполнен, лучше не стало',
  'analyst.meta.repair.failed': 'выполнен, ответа не получено',
  'analyst.meta.repair.skipped_budget': 'нужен, но не выполнен — бюджет',
  'analyst.meta.input_size': 'Размер входных данных',
  'analyst.meta.dropped': 'Отклонено проверкой',
  'analyst.meta.collected_at': 'Анализ выполнен',
  'analyst.meta.yes': 'да',
  'analyst.meta.no': 'нет',

  'analyst.ref.finding': 'находка',
  'analyst.ref.cluster': 'кластер',
  'analyst.ref.opportunity': 'точка роста',
  'analyst.ref.gap': 'отличие от топа',
  'analyst.ref.evidence': 'наблюдение',
  'analyst.ref.url': 'страница',
  'analyst.ref.competitor': 'конкурент',

  // hardening: measured vs not measured, coverage sufficiency, quality gates
  'page.status_robots': 'запрещено robots.txt',
  'serp.reason.provider_returned_no_results': 'поисковик вернул пустую выдачу',
  'serp.reason.provider_error': 'ошибка провайдера выдачи',
  'serp.reason.quota_rate_limited': 'провайдер ограничил частоту или квоту запросов',
  'serp.reason.stage_deadline_exhausted': 'закончилось время этапа проверки выдачи',
  'serp.reason.query_budget_exhausted': 'исчерпан бюджет запросов к выдаче',
  'serp.reason.not_started_due_to_global_cancel': 'поисковый блок остановлен общим лимитом времени',
  'serp.reason.provider_not_configured': 'провайдер выдачи не настроен',
  'serp.reason.no_eligible_clusters': 'нет подтверждённых кластеров для проверки',
  'serp.reason.not_recorded': 'причина не записывалась этой версией аудита',
  'serp.state.measured': 'Выдача проверена',
  'serp.state.partial': 'Выдача проверена частично',
  'serp.state.not_measured': 'Выдача не измерена',
  'search.serp.not_measured':
    'Выдача не измерена: {reason}. Позиции, пересечение интентов и сравнение с Топом не рассчитывались.',
  'search.serp.checked':
    'Выдача проверена по {clusters} из {eligible} подтверждённых кластеров ({queries} запросов, Топ-{depth}).',
  'search.intent.not_measured_serp': 'Раздел не рассчитан: выдача не измерена ({reason}).',
  'search.serp_skipped.stage_deadline_exhausted': 'закончилось время этапа',
  'search.serp_skipped.query_budget_exhausted': 'исчерпан бюджет запросов',
  'search.serp_skipped.rate_limited': 'провайдер ограничил запросы',
  'search.serp_skipped.not_started_due_to_global_cancel': 'поисковый блок остановлен',
  'search.serp_skipped.provider_not_configured': 'провайдер не настроен',
  'search.serp_skipped.provider_returned_no_results': 'пустая выдача',
  'search.landing.candidate': 'кандидаты, не подтверждены: {path}',
  'search.unconfirmed.summary':
    'Не подтверждено как спрос сайта: {count} кластеров. Примеры ниже; полный список — в данных аудита.',
  'search.seeds.rejected':
    'Отклонено фраз-кандидатов в сиды: {count} (служебные разделы, типы разметки, URL, метки одной страницы).',
  'search.why.capped_coverage_evidence_insufficient':
    'Уровень ограничен: данных для оценки покрытия недостаточно',
  'search.why.capped_landing_crawl_incomplete':
    'Уровень ограничен: обход прочитал не все известные посадочные — страница может существовать',
  'search.technical_state.not_applicable': 'страницы нет',
  'coverage.sufficiency.state.measured': 'измерено',
  'coverage.sufficiency.state.low_confidence': 'низкая уверенность',
  'coverage.sufficiency.state.insufficient_evidence': 'недостаточно данных',
  'coverage.sufficiency.state.not_measured': 'не измерено',
  'coverage.sufficiency.reason.too_few_confirmed_clusters': 'подтверждённых кластеров слишком мало',
  'coverage.sufficiency.reason.serp_not_measured': 'выдача не проверялась',
  'coverage.sufficiency.reason.serp_share_below_low_bar':
    'выдача проверена по слишком малой доле кластеров',
  'coverage.sufficiency.reason.serp_share_below_bar':
    'выдача проверена не по всем значимым кластерам',
  'coverage.sufficiency.reason.landing_crawl_not_recorded_on_cut_crawl':
    'обход прерван, а посадочные не учитывались',
  'coverage.sufficiency.reason.landing_candidates_not_recorded':
    'посадочные из sitemap не учитывались',
  'coverage.sufficiency.reason.landing_crawl_below_low_bar':
    'прочитано меньше половины ключевых страниц из sitemap',
  'coverage.sufficiency.reason.landing_crawl_below_bar':
    'прочитаны не все ключевые страницы из sitemap',
  'coverage.sufficiency.reason.landing_mapping_uncertain': 'привязка посадочных неуверенная',
  'search.coverage.insufficient': 'Недостаточно данных для надёжной оценки покрытия: {reasons}.',
  'search.coverage.low_confidence': 'Оценка с низкой уверенностью: {reasons}.',
  'exec.coverage_insufficient': 'Недостаточно данных для надёжной оценки',
  'exec.coverage_context': 'выдача: {serp} · ключевые страницы из sitemap: {landings}',
  'exec.ratio_of': '{part} из {whole}',
  'exec.not_recorded': 'не учитывались',
  'exec.health_scope': 'обойдено {fetched} из {discovered} URL · {ratio}',
  'exec.health_performance_coverage': 'скорость измерена на {valid} из {selected} стр.',
  'exec.health_scope_all': 'обойдено {fetched} URL',
  'exec.health_perf_included': 'лабораторная скорость учтена ограниченным вкладом',
  'exec.health_perf_missing': 'скорость не измерена и не учтена',
  'exec.presence': 'Присутствие в выдаче',
  'exec.presence_observed': 'найден по {count} из {checked} проверенных запросов (Топ-{depth})',
  'exec.presence_not_observed':
    'не найден ни по одному из {checked} проверенных запросов (Топ-{depth})',
  'exec.presence_not_measured': 'выдача не измерена: {reason}',
  'exec.fact.crawl_cut':
    'Обойдено {fetched} из {discovered} найденных URL ({ratio}); выводы уровня сайта относятся к этой выборке.',
  // Две разные сущности назывались одним словом «посадочные»: список ключевых адресов из
  // sitemap (знаменатель 26) и все страницы, которые классификатор отнёс к типу «посадочная»
  // (знаменатель 45). Названия теперь разные (review § 3.5).
  'exec.fact.crawl_safety_cap':
    'Обход остановлен аварийным пределом: прочитано {fetched} страниц из {discovered} найденных URL. Это защита от бесконечного обхода, а не выборка — причина указана в разделе «Обход».',
  'exec.fact.crawl_complete_with_failures':
    'Проверено {fetched} страниц из {discovered} найденных; {failed} страниц получить не удалось.',
  'exec.fact.landings':
    'Ключевых страниц из sitemap (посадочные, тарифы, юридические) прочитано: {crawled} из {known}.',
  'exec.fact.coverage_insufficient': 'Покрытие поискового спроса не рассчитано: {reasons}.',
  'exec.fact.coverage_low':
    'Покрытие поискового спроса — {value} из 100, низкая уверенность: {reasons}.',
  'exec.fact.presence_observed':
    'Сайт найден в проверенной выдаче (Топ-{depth}) по {count} из {checked} запросов.',
  'exec.fact.presence_not_observed':
    'В проверенной выдаче (Топ-{depth}) сайт не найден ни по одному из {checked} запросов. Это не проверка индексации.',
  'exec.fact.presence_not_measured': 'Присутствие в выдаче не измерено: {reason}.',
  'quality.banner.inconsistent':
    'Отчёт не прошёл проверку согласованности. Числа и рекомендации нельзя использовать без ручной проверки.',
  'quality.banner.degraded':
    'Часть проверок согласованности не пройдена; затронутые места перечислены ниже.',
  'quality.check.systemic_cwv_not_understated':
    'Системная проблема скорости не попала в срочные задачи',
  'quality.check.llm_text_matches_measurements': 'Текст аналитика противоречит измерениям аудита',
  'quality.check.template_label_consistent': 'Один шаблон назван в отчёте по-разному',
  'quality.check.metric_label_single_value': 'Под одной подписью напечатаны разные метрики',
  'quality.check.analyst_reads_the_plan':
    'Комментарий аналитика расходится с планом работ по срокам',
  'quality.check.trust_detectors_agree':
    'Коммерческие признаки сайта определены двумя слоями по-разному',
  'quality.subject.reviews': 'отзывы',
  'quality.subject.contacts': 'контакты',
  'quality.detail.trust_detectors_agree.signals_absent_profiles_present':
    'в блоке коммерческих факторов признак не найден, а в сравнении с конкурентами найден на тех же страницах.',
  'quality.check.cwv_scope_supported': 'Проблема скорости названа общесайтовой без оснований',
  'quality.check.landing_mapping_consistency': 'Привязка кластеров к посадочным противоречит себе',
  'quality.check.intent_action_consistency': 'Решения по посадочным противоречат данным выдачи',
  'quality.check.content_gap_evidence_valid': 'Пробел в содержании без независимого источника',
  'quality.check.eligibility_consistency': 'Допуск кластера к рекомендации противоречит себе',
  'quality.check.no_generic_head_in_client_clusters': 'Слишком общий ведущий запрос в кластере',
  'quality.check.no_url_or_foreign_brand_in_wording':
    'В предложенном заголовке адрес или чужой бренд',
  'quality.check.subtopics_confirmed_and_valid': 'Подтема или вопрос не подтверждены источниками',
  'quality.check.no_contradictory_create_landing':
    'Совет создать страницу противоречит данным аудита',
  'quality.check.foreign_brand_in_client_semantics': 'В клиентской семантике чужой бренд',
  'quality.check.excluded_vertical_in_client_semantics':
    'В клиентской семантике исключённая тематика',
  'quality.check.performance_change_supported': 'Изменение скорости не подтверждено замерами',
  'quality.check.analyst_repair_failure_graceful': 'Повторный запрос к модели обработан неверно',
  'quality.check.page_retargeting_supported': 'Смена целевого запроса страницы не подтверждена',

  // Расшифровки конкретных нарушений: пользователь видит смысл, а не внутренний токен.
  'quality.subject.cls': 'сдвиги вёрстки (CLS)',
  'quality.subject.lcp': 'загрузка главного элемента (LCP)',
  'quality.detail.systemic_cwv_not_understated.not_in_now':
    'проблема системная и подтверждена с высокой уверенностью, но в плане работ она не попала в блок «Сейчас».',
  'quality.detail.systemic_cwv_not_understated.field_poor_in_later':
    'полевые данные реальных пользователей плохие, но задача стоит в блоке «Позже».',
  'quality.detail.systemic_cwv_not_understated.not_in_plan':
    'проблема системная и подтверждена, но в плане работ для неё нет задачи.',
  'quality.detail.systemic_cwv_not_understated.confidence_low':
    'проблема воспроизводится на всех измеренных страницах, но записана с низкой уверенностью.',
  'quality.detail.systemic_cwv_not_understated.scope_isolated':
    'проблема воспроизводится на всех измеренных страницах, но записана как единичная.',
  'quality.detail.systemic_cwv_not_understated.priority_below_high':
    'проблема воспроизводится на всех измеренных страницах, но её важность понижена.',
  'quality.detail.systemic_cwv_not_understated.systemic_without_finding':
    'замеры показывают системную проблему, но находки о ней в отчёте нет.',
  'quality.detail.llm_text_matches_measurements.image_dimensions':
    'текст советует задать изображениям размеры, хотя на проверенных страницах они заданы.',
  'quality.detail.llm_text_matches_measurements.legal_requisites':
    'текст советует опубликовать реквизиты, хотя они найдены в проверенном HTML.',
  'quality.detail.llm_text_matches_measurements.contact_methods':
    'текст советует добавить контакты, хотя способ связи найден в проверенном HTML.',
  'quality.detail.llm_text_matches_measurements.social_proof':
    'текст советует добавить отзывы, хотя признаки отзывов найдены в проверенном HTML.',
  'quality.detail.llm_text_matches_measurements.analytics_tags':
    'текст советует подключить аналитику, хотя счётчик найден в проверенном HTML.',
  'quality.detail.llm_text_matches_measurements.confirmed_competitor_gap':
    'текст называет разрыв с конкурентами подтверждённым, хотя измеренных разрывов нет.',
  'quality.check.false_absence_contradictions':
    'Отчёт называет отсутствующим то, что найдено или не подтверждено',
  'quality.check.serp_not_measured_has_no_positions': 'Позиции указаны без проверенной выдачи',
  'quality.check.coverage_number_requires_sufficiency':
    'Покрытие указано числом без достаточных данных',
  'quality.check.confirmed_without_landing_within_confirmed':
    'Кластеров без посадочной больше, чем подтверждённых',
  'quality.check.render_counts_within_selection': 'Счётчики рендера не сходятся',
  'quality.check.serp_checked_within_eligible': 'Проверенных выдач больше, чем запланировано',
  'quality.check.diff_sets_disjoint': 'Сравнение с прошлым аудитом противоречит себе',
  'quality.check.action_groups_have_findings': 'В плане есть задача без находок',
  'quality.check.no_analyst_only_action_groups':
    'В плане есть задача только из приоритетов аналитика',
  'quality.check.opportunity_target_consistent': 'Точка роста с невозможным состоянием страницы',
  'quality.check.no_high_confidence_serp_conclusion_without_serp':
    'Высокий приоритет без проверенной выдачи',
  'quality.check.page_plan_states_possible': 'План страницы с невозможным состоянием',
  'quality.check.overlap_totals_consistent': 'Счётчики пересечения посадочных не сходятся',
  'quality.check.llm_call_count_consistent': 'Учёт запросов к модели не сходится',
  'quality.check.analyst_validation_loss_handled':
    'Проверка отбросила существенную часть выводов аналитика без повторного запроса',
  'quality.check.collection_status_consistent': 'Статус сбора раздела противоречит его данным',
  'quality.check.intent_action_confidence_supported':
    'Категоричное действие по интенту при недостаточной уверенности',
  'quality.check.no_internal_keys_in_client_output': 'В отчёт попали внутренние ключи',
  'quality.check.aggregate_metrics_consistent': 'Одна и та же цифра расходится между разделами',
  'quality.check.serp_depth_label_consistent': 'Подпись Топ-N не совпадает с глубиной проверки',
  'quality.check.landing_state_consistent': 'Состояние посадочной противоречит адресу',
  'quality.check.developer_tasks_actionable': 'Задание разработчику без действия',
  'quality.check.client_sections_not_empty': 'Заголовок раздела без содержания',
  'quality.check.client_report_inspected': 'Клиентский отчёт не удалось проверить',
  'quality.check.developer_task_evidence_supported':
    'Задача разработчику построена на неподтверждённой семантике',
  'quality.check.metadata_action_single_state':
    'По Title/H1 одной страницы отчёт даёт два разных ответа',
  'quality.check.consolidation_action_complete':
    'Объединение посадочных без указания, какую страницу оставить',
  'quality.check.developer_brief_covers_critical_findings':
    'Задача для разработчика есть в плане, но её нет в задании',
  'quality.check.high_overlap_has_next_action':
    'Сильное пересечение посадочных не превратилось в задачу',
  'quality.check.analyst_completeness_disclosed':
    'Сбой аналитического вывода не раскрыт или стёр детерминированные задачи',
  'quality.check.audit_delta_comparable':
    'Сравнение с прошлым аудитом показано как изменение сайта при несопоставимых измерениях',
  'quality.check.client_action_consistency':
    'Одна задача в разных разделах отчёта находится в разных состояниях',
  'quality.check.search_collection_label_consistent':
    'Состояние проверки выдачи названо по-разному в разных разделах',
  'quality.check.client_score_explained':
    'Композитная оценка напечатана без объяснения, из чего сложился штраф',
  'action_plan.label.what': 'Что делать',
  'action_plan.label.where': 'Где',
  'action_plan.label.why': 'Почему',
  'action_plan.label.check': 'Как проверить',
  'action_plan.where.site_wide': 'весь сайт',
  'action_plan.where.template': '{template} · {pages} стр.',
  'action_plan.where.pages': '{paths}',
  'action_plan.why': '{severity} · {findings} · затронуто страниц: {pages}',
  'action_plan.provisional': 'Предварительно: данных мало, перед правкой стоит перепроверить',
  'action_plan.finding.one': 'находка',
  'action_plan.finding.few': 'находки',
  'action_plan.finding.many': 'находок',
  'action_plan.scope.template_plural': '{findings} · одна правка шаблона · {pages} стр.',
  'action_plan.scope.other_plural': '{findings} · {pages} стр.',

  // ── Единый слой клиентских задач ───────────────────────────────────────────────
  'client_action.owner.seo': 'SEO-специалист',
  'client_action.owner.developer': 'разработка',
  'client_action.owner.content': 'контент-редактор',
  'client_action.owner.analytics': 'аналитика',
  'client_action.status.needs_review':
    'Решение принимает SEO-специалист: данных достаточно, чтобы назвать проблему, и недостаточно, чтобы назначить правку.',
  'client_action.status.informational': 'Наблюдение: правки не требует.',
  'client_action.status.withheld': 'Не вошло в отчёт.',

  'client_action.type.technical': 'Техническая правка',
  'client_action.type.performance': 'Скорость',
  'client_action.type.performance_diagnostic': 'Диагностика скорости',
  'client_action.type.metadata': 'Заголовки страницы',
  'client_action.type.content': 'Контент',
  'client_action.type.analytics': 'Аналитика (не фактор ранжирования)',
  'client_action.type.landing_consolidation': 'Объединение посадочных',
  'client_action.type.landing_separation': 'Разведение посадочных',
  'client_action.type.landing_clarification': 'Разграничение посадочных',
  'client_action.type.landing_decision': 'Решение по посадочным',
  'client_action.type.landing_create': 'Новая посадочная',

  'client_action.metadata.title': 'Title и H1: {page}',
  'client_action.metadata.replace':
    'Поставить приведённые ниже Title и H1. Другой текст страницы не трогать.',
  'client_action.metadata.review':
    'Не менять Title и H1 до ручной проверки: ниже сказано, под какие кластеры страница претендует и чего не хватает, чтобы назначить формулировку.',
  'client_action.metadata.check':
    'Title и H1 называют предмет страницы, и ни одна соседняя страница не называется так же.',
  'client_action.metadata.review_note': 'претендует на {clusters}; готовой строки нет: {reasons}',
  'client_action.metadata.review_note_more': '; и ещё {reasons}',

  'client_action.landing.consolidate.title': 'Одна посадочная под «{cluster}»',
  'client_action.landing.consolidate.do':
    'Оставить основную посадочную из списка ниже, перенести на неё нужный смысл со второй страницы и развести их внутренние ссылки. Редирект — только после проверок из списка «До редиректа»; само по себе пересечение посадочных редиректа не требует.',
  'client_action.landing.consolidate.check':
    'По кластеру остаётся одна посадочная: внутренние ссылки ведут на неё, canonical и sitemap согласованы, вторая страница либо разведена по смыслу, либо сведена на основную.',
  'client_action.landing.redirect.checklist':
    'Проверить органический трафик, индексацию и входящие ссылки второй страницы\nПеренести на основную посадочную содержание, которое нужно сохранить\nОбновить внутренние ссылки на вторую страницу\nСверить canonical и состав sitemap.xml\nТолько после этого ставить 301',

  'client_action.landing.decide.title': 'Выбрать основную посадочную для «{cluster}»',
  'client_action.landing.decide.do':
    'Выбрать основную посадочную после ручной проверки выдачи: посмотреть, какая из страниц-кандидатов уже показывается по запросам кластера и какая точнее отвечает намерению. До этого решения ни объединять, ни редиректить страницы нельзя.',

  'client_action.landing.decide.check':
    'По кластеру зафиксирована одна основная посадочная: решение записано, внутренние ссылки по этому спросу ведут на неё, вторая страница либо разведена по смыслу, либо вынесена в отдельную задачу.',

  'client_action.landing.separate.title': 'Развести запросы «{cluster}» по страницам',
  'client_action.landing.separate.do':
    'Развести страницы по смыслу: у каждой свой предмет в Title и H1, свои якоря внутренних ссылок и свой фокус текста. Страницы не удалять и не склеивать.',

  'client_action.landing.clarify.title': 'Уточнить, какая страница отвечает за «{cluster}»',
  'client_action.landing.clarify.do':
    'Уточнить, за какой спрос отвечает каждая из страниц-кандидатов: Title и H1, якоря внутренних ссылок, фокус текста и вспомогательные разделы. Страницы не удалять и не редиректить.',
  'client_action.landing.clarify.check':
    'Title и H1 страниц-кандидатов называют разные предметы, и внутренние ссылки по кластеру ведут на одну из них.',

  'client_action.landing.create.title': 'Создать страницу под «{cluster}», спрос {demand} в месяц',
  'client_action.landing.create.do':
    'Сделать отдельную посадочную страницу под этот запрос: запрос в Title и H1, ответ на него на первом экране, ссылки на страницу из меню или с главной, адрес страницы — в sitemap.xml.',
  'client_action.landing.create.check':
    'Страница открывается с ответом 200, открыта для индексации, есть в sitemap.xml, на неё ведут ссылки с главной или из меню, а её Title и H1 называют запрос.',

  'client_action.gap.title': '{factor_code} — есть у {present} из {total} прочитанных страниц Топа',
  'client_action.gap.check':
    'Раздел есть на странице и виден в исходном HTML, без выполнения JavaScript.',

  'client_action.why.evidence': 'Основание: {evidence}',
  'client_action.urgency.data_not_collected_retroactively':
    'Срочно: данные о посетителях не собираются задним числом — каждый день без счётчика потерян.',
  'client_action.urgency.nothing_counts_until_indexed':
    'Первым делом: пока страниц нет в индексе, ни одна другая правка не даст результата в поиске.',
  'client_action.urgency.unindexed_pages_first':
    'Первым делом: страницы, которых нет в индексе, в выдаче не участвуют вовсе — работа над ними пока не даст результата.',
  'client_action.urgency.window_before_indexing':
    'Срочно: страниц ещё нет в индексе, поэтому адреса, Title, H1 и canonical сейчас можно менять без потерь — после индексации это будет переезд.',
  'client_action.evidence.competitor.prevalence':
    'есть у {present} из {total} прочитанных страниц топа, у сайта не найдено',
  'client_action.evidence.serp_intent.shared_intent':
    'выдача по обоим направлениям спроса отвечает одним набором страниц',
  'client_action.evidence.cluster.demand': 'показов в месяц по главному запросу',
  'client_action.evidence.cannibalization.observed':
    'в проверенной выдаче по этому спросу встречены несколько адресов сайта',
  'client_action.evidence.cannibalization.landing_overlap_risk':
    'на этот спрос одинаково претендуют несколько страниц сайта',
  'client_action.evidence.page_plan.title': 'привязка страницы к направлениям спроса (Title)',
  'client_action.evidence.page_plan.h1': 'привязка страницы к направлениям спроса (H1)',

  'client_action.blocker.no_proposed_wording': 'аудит не смог собрать готовую формулировку',
  'client_action.blocker.cluster_not_in_audit': 'этого направления спроса нет в данных аудита',
  'client_action.blocker.cluster_not_recommendation_eligible':
    'связь кластера с продуктом не подтверждена настолько, чтобы менять заголовки',
  'client_action.blocker.serp_not_checked_for_cluster':
    'выдача по этому направлению спроса не проверялась',
  'client_action.blocker.landing_mapping_not_confident': 'не ясно, под какой запрос страница',
  'client_action.blocker.mapping_confidence_below_threshold': 'не ясно, под какой запрос страница',
  'client_action.blocker.retargeting_confidence_below_threshold':
    'не ясно, под какой запрос страница',
  'client_action.blocker.mapping_subject_conflict': 'предмет страницы расходится с запросом',
  'client_action.blocker.cluster_not_confirmed':
    'связь этого направления спроса с продуктом не подтверждена',
  'client_action.blocker.head_query_not_actionable':
    'запрос не подтверждён как спрос на продукт сайта',
  'client_action.blocker.head_query_requires_editorial_wording':
    'англоязычный запрос нельзя выдавать за готовую формулировку Title/H1',
  'client_action.blocker.serp_intent_not_product':
    'в выдаче по запросу не инструменты и не сервисы',
  'client_action.blocker.page_topic_preserved':
    'у статьи своя тема — заголовок под запрос не меняется',
  'client_action.blocker.no_merge_verdict_above_action_bar':
    'выдача не подтвердила, что обеим страницам отвечает один интент',
  'client_action.blocker.primary_cluster_has_no_confident_landing':
    'основную страницу по данным аудита выбрать нельзя',
  'client_action.blocker.no_secondary_landing': 'вторая страница не определена',
  'client_action.blocker.fewer_than_two_candidate_pages':
    'страниц-кандидатов меньше двух — разводить нечего',
  'client_action.blocker.no_evidence_rows': 'под находками нет строк доказательств',
  'client_action.blocker.all_findings_low_confidence_or_contested':
    'все находки задачи низкой уверенности или спорной трактовки',
  'section.commercial_factors': 'Коммерческие факторы, доверие и аналитика',
  'signals.field.site_kind': 'Тип сайта',
  'signals.field.scope': 'Проверено страниц',
  'signals.field.scope_value': 'исходный HTML — {static}, после JavaScript — {rendered}',
  'signals.field.analytics': 'Счётчики аналитики',
  'signals.field.price': 'Цены',
  'signals.field.price_value': '{state}; страниц тарифов прочитано {checked} из {known}',
  'signals.field.contacts': 'Способ связи',
  'signals.field.contact_page': 'Страница контактов или поддержки',
  'signals.field.registration_ids': 'Реквизиты (ИНН, ОГРН)',
  'signals.field.legal_details': 'Сведения о владельце сайта',
  'signals.contact_kind.phone': 'телефон',
  'signals.contact_kind.email': 'почта',
  'signals.contact_kind.messenger': 'мессенджер',
  'signals.contact_kind.support_form': 'форма обращения',
  'signals.contact_kind.support_section': 'раздел поддержки',
  'signals.contact_kind.support_link': 'ссылка на раздел поддержки',
  'signals.field.free_access': 'Бесплатный доступ до оплаты',
  'signals.legal_marker.inn': 'ИНН',
  'signals.legal_marker.ogrn': 'ОГРН',
  'signals.legal_marker.legal_form': 'организационно-правовая форма в тексте',
  'signals.field.terms': 'Оферта / соглашение',
  'signals.field.privacy': 'Политика конфиденциальности',
  'signals.field.social_proof': 'Отзывы и подтверждения',
  'signals.unavailable': 'Не проверялось: не прочитано ни одной страницы',
  'signals.disclaimer':
    'Счётчики и коммерческие признаки ищутся только в проверенном HTML. «Не обнаружено» не означает, что на сайте этого нет. Наличие аналитики не является фактором ранжирования и не входит в оценку.',
  'score.note.includes_lab_performance': 'В оценку входят лабораторные замеры скорости.',
  'score.note.performance_not_measured': 'Скорость не измерена и в оценку не входит.',
  'score.note.based_on_small_sample': 'Оценка построена по выборке обхода, а не по всему сайту.',
  'score.note.performance_coverage_incomplete':
    'Скорость надёжно измерена на {valid} из {selected} отобранных страниц: неизмеренные страницы ' +
    'не считаются быстрыми, оценка предварительная.',
  'warning.code.SEARCH_SERP_STAGE_DEADLINE': 'Проверка выдачи остановлена по времени этапа',
  'warning.code.SEARCH_GLOBAL_DEADLINE': 'Поисковый блок остановлен общим лимитом времени',
  'warning.code.SEARCH_OPPORTUNITY_DROPPED_INCONSISTENT':
    'Точка роста с невозможным состоянием страницы не включена в отчёт',
  'warning.code.REPORT_QUALITY_INCONSISTENT': 'Отчёт не прошёл проверку согласованности',
  'warning.serp_stage_deadline': 'Проверка выдачи остановлена по времени этапа',
  'warning.global_deadline': 'Поисковый блок остановлен общим лимитом времени',
  'analyst.reason.model_not_supported': 'модель из настроек не входит в разрешённый список',
  'report.status_note.PARTIAL':
    'Часть этапов не выполнена полностью — список в разделе «Что вошло в аудит».',
  'report.status_note.measurement_complete': 'Измеренные данные сохранены полностью.',
  'report.status_note.COMPLETED': '',
  'report.status_note.completed_partial_sections':
    'Все этапы выполнены, но часть разделов проверена частично: {sections} — подробности в разделе «Что вошло в аудит».',
  'report.status_note.FAILED': '',
  'content.table.page': 'Страница',
  'content.table.type': 'Тип',
  'content.table.words': 'Слов в тексте',
  'content.table.outline': 'H2 / H3 / списки / таблицы',
  'content.table.signals': 'Признаки',
  'geo.table.questions': 'Вопросы / прямые ответы',
  'geo.table.schema': 'Разметка',
  'appendix.warnings_grouped': '{message} — {count}',
} as const;

export type MessageKey = keyof typeof ru;
