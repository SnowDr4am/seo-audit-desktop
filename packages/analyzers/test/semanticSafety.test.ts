import { describe, expect, it } from 'vitest';
import type { PageRecord, SearchIntelligenceData, SiteTopic } from '@scanner/report-schema';
import {
  buildSiteVocabulary,
  buildVisibilityFindings,
  classifyQueryQuality,
  classifySerpContent,
  confirmClusterRelevance,
  contentTokens,
  isActionableQueryClass,
  isBlockingQueryClass,
  mapClusterToLanding,
  normalizeQuery,
  phraseShapeOf,
  queryClassFromSerp,
  stableSnapshotOf,
} from '../src/search/index.js';

/**
 * Regression fixtures from the lumee.example audit of 2026-09-16 (docs/AUDIT_REVIEW_2026-09-16_full-crawl.md).
 * The strings are the live ones; the rules they exercise are not about this site.
 */

const page = (
  path: string,
  title: string,
  h1: string,
  type = 'landing',
  rendered: { title: string; h1: string } | null = null,
): PageRecord =>
  ({
    normalized_url: `https://lumee.example${path}`,
    final_url: `https://lumee.example${path}`,
    url: `https://lumee.example${path}`,
    http_status: 200,
    error_code: null,
    page_type: type,
    template_id: null,
    indexable: { value: true, blocked_by: [], reason_code: null },
    rendered:
      rendered === null
        ? null
        : {
            title: rendered.title,
            h1: rendered.h1,
            h1s: [rendered.h1],
            meta_description: null,
            headings: [],
          },
    raw: { title, h1, h1s: [h1], meta_description: null, headings: [] },
  }) as unknown as PageRecord;

const PAGES = [
  page(
    '/',
    'ИИ фотосессия онлайн — создать фото и видео нейросетью | Lumee',
    'Фото и видео, которые выглядят как настоящая съёмка',
    'home',
  ),
  page(
    '/ru/obrabotka-foto-nejrosetyu',
    'Обработка фото нейросетью онлайн — AI-редактирование снимка | Lumee',
    'Обработка фото нейросетью',
  ),
  page(
    '/ru/ai-foto-po-opisaniyu',
    'Создать фото по описанию нейросетью онлайн — из текста в изображение | Lumee',
    'Фото по описанию: создать изображение нейросетью',
  ),
  page(
    '/ru/nejroset-dlya-foto',
    'Нейросеть для фото онлайн — обработка и создание фото ИИ | Lumee',
    'Нейросеть для фото: обработка и генерация онлайн',
  ),
  page(
    '/ru/video-iz-foto',
    'Видео из фото онлайн — создать видео нейросетью из снимка | Lumee',
    'Видео из фото нейросетью онлайн',
  ),
  page(
    '/ru/ai-avatar',
    'ИИ аватар онлайн — создать аватарку нейросетью по фото | Lumee',
    'ИИ аватар по фото',
  ),
  page('/ru/ai-fotosessiya', 'ИИ фотосессия по фото онлайн | Lumee', 'ИИ фотосессия по фото'),
  page(
    '/ru/ozhivit-foto',
    'Оживить фото онлайн — создать видео из фото нейросетью | Lumee',
    'Оживить фото нейросетью',
  ),
  page(
    '/blog/etika-ozhivleniya-foto-blizkih',
    'Оживление фотографий близких, которых больше нет: как подойти бережно | Lumee',
    'Оживление фотографий близких, которых больше нет: как подойти бережно',
    'article',
  ),
  page(
    '/pricing',
    'Тарифы Lumee — цены на ИИ фотосессии и генерацию фото нейросетью',
    'Тарифы',
    'pricing',
  ),
];

const topic = (label: string): SiteTopic => ({
  id: label,
  label,
  normalized: normalizeQuery(label),
  sources: ['landing_title'],
  source_pages: [],
  source_templates: [],
  terms: contentTokens(normalizeQuery(label)),
  support: 3,
  confidence: 1,
});

const lead = (entry: PageRecord): string => `${entry.raw?.title ?? ''} ${entry.raw?.h1 ?? ''}`;
const vocabulary = buildSiteVocabulary(
  [topic('ии фотосессия'), topic('фото нейросетью')],
  PAGES.map(lead),
  PAGES.filter((entry) => entry.page_type !== 'article').map(lead),
);

const quality = (query: string, intent: 'informational' | 'tool_action' = 'tool_action') =>
  classifyQueryQuality({
    query,
    normalized: normalizeQuery(query),
    vocabulary,
    intent,
    ownBrands: new Set(['lumee']),
  });

const serp = (rows: [string, string][]) =>
  rows.map(([domain, title], index) => ({ rank: index + 1, domain, title, snippet: null }));

const AANG_SERP = serp([
  ['ru.wikipedia.org', 'Аватар: Легенда об Аанге — Википедия'],
  ['kinopoisk.ru', 'Аватар: Легенда об Аанге (сериал, 1-3 сезоны, все...) — Кинопоиск'],
  ['rutube.ru', 'Аватар: Легенда об Аанге (мультсериал, 2004) – смотреть...'],
  ['vkvideo.ru', 'Аватар: Легенда об Аанге (Все сезоны) (1-61 серия)...'],
  ['hd.kinopoisk.ru', 'Аватар: Легенда об Аанге (сериал, все серии...) — Кинопоиск'],
  ['kino.mail.ru', '1-й сезон сериала Аватар: Легенда об Аанге (Avatar: The Last...)'],
  ['avatar.fandom.com', 'Аватар: Легенда об Аанге | Аватар Вики | Fandom'],
  ['t-j.ru', '«Аватар: Легенда об Аанге» 2024: отзыв, актеры, сезоны, сюжет...'],
  ['ru.ruwiki.ru', 'Аватар: Легенда об Аанге — сюжет, создатели, число... — РУВИКИ'],
  ['kinoafisha.info', 'Легенда об Аанге: Последний маг воздуха 2026 | Киноафиша'],
]);

const STORY_SERP = serp([
  ['mishka-knizhka-ru.example', 'Фотография, на которой меня нет - Астафьев - читать рассказ...'],
  ['ru.wikipedia.org', 'Фотография, на которой меня нет — Википедия'],
  ['dramaschool-ru.example', 'Фотография, на которой меня нет | Астафьев Виктор Петрович'],
  ['rus-center.lgaki.info', 'Фотография, на которой меня нет'],
  ['ru.ruwiki.ru', 'Фотография на которой меня нет — Рувики...'],
  ['daningrad-ru.example', 'Фотография, на которой меня нет. Виктор Астафьев читать...'],
  ['hobobo-ru.example', 'Фотография, на которой меня нет'],
  ['lc-rt-ru.example', 'В.П. Астафьев. Рассказ «Фотография, на которой меня нет»...'],
  ['chitai-gorod-ru.example', 'Фотография, на которой меня нет (Виктор Астафьев) купить...'],
  ['royallib-com.example', 'Астафьев Виктор - Фотография, на которой меня нет, скачать...'],
]);

const ADULT_SERP = serp([
  ['rt-pornhub-org.example', 'Ai Generated Porn Порно Видео | Pornhub-com.example'],
  ['pixaryai-com.example', 'Генератор видео без цензуры с искусственным...'],
  ['myimg-ai.example', 'Изображение в видео AI NSFW без цензуры бесплатно - MyIMG'],
  ['ailibri-com.example', 'Порно нейросеть: генераторы видео для взрослых'],
  ['tenchat-ru.example', 'ТОП-10+ ИИ для эротики: генерация видео 18+ с бесплатными...'],
  ['yollo-ai.example', 'Yollo AI: Бесплатный ролевой чат с искусственным интеллектом...'],
]);

const EDITOR_SERP = serp([
  ['skillbox-ru.example', '13 нейросетей для обработки фото: топ... / Skillbox Media'],
  ['picsart-com.example', 'AI Редактор фотографий - Бесплатное редактирование... | Picsart'],
  ['sinonim-org.example', 'ИИ редактор фото онлайн - обработка фото нейросетью'],
  ['ezenhancer-ai.example', 'Бесплатный ИИ-фоторедактор онлайн | EzEnhancer'],
  ['pollo-ai.example', 'Бесплатный фоторедактор с использованием ИИ... | Pollo AI'],
  ['fotor-com.example', 'ИИ Фоторедактор - Автоматическое редактирование фото на базе...'],
]);

describe('P0-2 · live garbage never becomes actionable semantic demand', () => {
  it('«Фотография на которой меня нет» is a quoted line, not a product query', () => {
    const verdict = quality('Фотография на которой меня нет', 'informational');
    expect(isBlockingQueryClass(verdict.class)).toBe(true);
    expect(verdict.class).toBe('sentence_fragment');
    expect(classifySerpContent(STORY_SERP).class).toBe('entertainment_media');
  });

  it('«ии видео 18» is age-restricted demand, by its wording and by its result page', () => {
    expect(quality('ии видео 18').class).toBe('adult_explicit');
    expect(classifySerpContent(ADULT_SERP).class).toBe('adult_explicit');
  });

  it('«Легенда об аватаре Аанге» names something the site never mentions and the SERP is a cartoon', () => {
    const verdict = quality('Легенда об аватаре Аанге', 'informational');
    expect(verdict.class).toBe('unrelated_entity');
    expect(isActionableQueryClass(verdict.class)).toBe(false);
    const content = classifySerpContent(AANG_SERP);
    expect(content.class).toBe('entertainment_media');
    expect(queryClassFromSerp(verdict.class, content)).toBe('entertainment_media');
  });

  it('«These are photos from your» is interface copy', () => {
    expect(quality('These are photos from your').class).toBe('ui_fragment');
    expect(phraseShapeOf('photoshoot from your')?.class).toBe('ui_fragment');
    expect(phraseShapeOf('from your photo')?.class).toBe('sentence_fragment');
  });

  it('keeps ordinary product demand actionable', () => {
    for (const query of [
      'ии фоторедактор',
      'обработка фото нейросетью онлайн',
      'из фото в видео нейросеть онлайн бесплатно',
      'ии фотосессия по фото бесплатно',
      'семейная фотосессия ии',
    ]) {
      expect(isActionableQueryClass(quality(query).class), query).toBe(true);
    }
    expect(classifySerpContent(EDITOR_SERP).class).toBe('product_tool');
  });

  it('rejects a cluster whose head the result page shows to be a work, whatever else matched', () => {
    const head = normalizeQuery('легенда об аватаре аанге');
    const content = classifySerpContent(AANG_SERP);
    const verdict = confirmClusterRelevance({
      headNormalized: head,
      headRelevance: 'relevant',
      headAssociation: false,
      seedSource: 'landing',
      intent: 'informational',
      vocabulary,
      topics: [],
      memberRelevanceShare: 1,
      landing: { status: 'primary', score: 0.9, confidence: 0.9, hasSubjectConflict: false },
      serpSitePresent: false,
      serpNeighbourOverlap: 0.5,
      headQuality: { class: queryClassFromSerp(quality(head).class, content), reasons: [] },
      serpContent: content,
    });
    expect(verdict.status).toBe('rejected');
    expect(verdict.recommendation_eligible).toBe(false);
    expect(verdict.query_class).toBe('entertainment_media');
  });

  it('does not confirm a head with a foreign subject without evidence beyond its own wording', () => {
    const head = normalizeQuery('3д модель по фото нейросеть');
    const verdict = confirmClusterRelevance({
      headNormalized: head,
      headRelevance: 'relevant',
      headAssociation: false,
      seedSource: 'landing',
      intent: 'tool_action',
      vocabulary,
      topics: [topic('фото нейросетью')],
      memberRelevanceShare: 1,
      landing: { status: 'primary', score: 0.6, confidence: 0.7, hasSubjectConflict: false },
      serpSitePresent: false,
      serpNeighbourOverlap: null,
      headQuality: quality(head),
      serpContent: null,
    });
    expect(verdict.status).not.toBe('confirmed');
    expect(verdict.recommendation_eligible).toBe(false);
  });
});

describe('P0-6 · an existing page with the same product intent is a landing candidate', () => {
  it('maps «ии фоторедактор» to the photo-editing landing instead of "no landing"', () => {
    const landing = mapClusterToLanding({
      clusterId: 'c_editor',
      clusterTokens: contentTokens(normalizeQuery('ии фоторедактор')),
      intent: 'tool_action',
      pages: PAGES,
      rankingUrls: [],
      searchLanguage: 'ru',
    });
    expect(landing.status).not.toBe('none');
    expect(landing.candidate_urls).toContain('https://lumee.example/ru/obrabotka-foto-nejrosetyu');
    expect(landing.candidate_urls?.[0]).toBe('https://lumee.example/ru/obrabotka-foto-nejrosetyu');
  });

  it('states one canonical candidate list that starts with the primary', () => {
    const landing = mapClusterToLanding({
      clusterId: 'c_video',
      clusterTokens: contentTokens(normalizeQuery('видео из фото нейросетью')),
      intent: 'tool_action',
      pages: PAGES,
      rankingUrls: [],
      searchLanguage: 'ru',
    });
    expect(landing.state).toBe('mapped');
    expect(landing.candidate_urls?.[0]).toBe(landing.primary_url);
  });
});

describe('P0-15 · the semantic layer reads the same snapshot on every run', () => {
  it('prefers the raw HTML whenever it names the page, whichever pages the render sample reached', () => {
    const withRender = page('/x', 'Raw title', 'Raw h1', 'landing', { title: 'Rendered', h1: 'R' });
    const withoutRender = page('/x', 'Raw title', 'Raw h1');
    expect(stableSnapshotOf(withRender)?.title).toBe('Raw title');
    expect(stableSnapshotOf(withoutRender)?.title).toBe('Raw title');
    const shell = page('/y', '', '', 'landing', { title: 'Rendered', h1: 'R' });
    expect(stableSnapshotOf(shell)?.title).toBe('Rendered');
  });

  it('maps identically whether or not the home page happened to render', () => {
    const rendered = PAGES.map((entry) =>
      entry.normalized_url === 'https://lumee.example/'
        ? page('/', entry.raw!.title!, entry.raw!.h1!, 'home', {
            title: 'Lumee',
            h1: 'Фото в видео за минуту',
          })
        : entry,
    );
    const input = {
      clusterId: 'c',
      clusterTokens: contentTokens(normalizeQuery('фото в видео')),
      intent: 'tool_action' as const,
      rankingUrls: [],
      searchLanguage: 'ru',
    };
    expect(mapClusterToLanding({ ...input, pages: rendered })).toEqual(
      mapClusterToLanding({ ...input, pages: PAGES }),
    );
  });
});

describe('P0-13 · found in none of the checked result pages → a diagnostic, not a conclusion', () => {
  const searchWith = (checked: number, found: number): SearchIntelligenceData =>
    ({
      serp_run: { status: 'measured' },
      clusters: [
        {
          cluster_id: 'c1',
          relevance: { status: 'confirmed' },
          landing: { status: 'primary', primary_url: 'https://lumee.example/ru/video-iz-foto' },
        },
        { cluster_id: 'c_rejected', relevance: { status: 'rejected' }, landing: null },
      ],
      serp: [
        ...Array.from({ length: checked }, (_, index) => ({
          query: `запрос ${index}`,
          cluster_id: 'c1',
          engine: 'yandex',
          collected_at: '2026-09-16T12:00:00.000Z',
          depth_checked: 50,
          results: [{ rank: 1, url: 'https://x.example/', domain: 'x.example' }],
          best_rank: index < found ? 7 : null,
        })),
        {
          query: 'пока пора текст',
          cluster_id: 'c_rejected',
          engine: 'yandex',
          collected_at: '2026-09-16T12:00:00.000Z',
          depth_checked: 50,
          results: [{ rank: 1, url: 'https://y.example/', domain: 'y.example' }],
          best_rank: null,
        },
      ],
    }) as unknown as SearchIntelligenceData;

  const run = (search: SearchIntelligenceData) => {
    let id = 0;
    return buildVisibilityFindings({
      search,
      seedUrl: 'https://lumee.example/',
      templates: [],
      nextId: () => `id${(id += 1)}`,
      generatedAt: '2026-09-16T12:00:00.000Z',
      rulesetVersion: 'ruleset@1',
    });
  };

  it('asks for an indexing and visibility check when 0 of 36 checked queries found the site', () => {
    const { findings, evidence } = run(searchWith(36, 0));
    expect(findings).toHaveLength(1);
    expect(findings[0]!.code).toBe('SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP');
    expect(findings[0]!.severity).toBe('high');
    expect(findings[0]!.effort.who).toBe('marketing');
    expect(findings[0]!.inferences[0]?.code).toBe('search.visibility_not_found_is_not_deindexing');
    // Counted over confirmed demand only: the rejected lyric query is not in the denominator.
    expect(evidence[0]!.value).toMatchObject({ queries_checked: 36, queries_found: 0 });
  });

  it('says nothing on a sample too small or when the site was found anywhere', () => {
    expect(run(searchWith(5, 0)).findings).toHaveLength(0);
    expect(run(searchWith(36, 1)).findings).toHaveLength(0);
  });
});

describe('a result page of tools does not vouch for a phrase whose only known word is generic', () => {
  it('keeps «нейронка для фото» out of actionable demand on a site large enough to have generic words', () => {
    const documents = [
      ...Array.from({ length: 40 }, (_, index) => `Пресет ${index} фото нейросетью | Lumee`),
      'Обработка фото нейросетью онлайн — AI-редактирование снимка | Lumee',
      'ИИ генератор фотографий онлайн | Lumee',
    ];
    const site = buildSiteVocabulary([], documents, documents.slice(40));
    const tools = { class: 'product_tool' as const };
    const check = (query: string) =>
      classifyQueryQuality({
        query,
        normalized: normalizeQuery(query),
        vocabulary: site,
        intent: 'tool_action',
        ownBrands: new Set(['lumee']),
        serpContent: tools,
      }).class;
    expect(isActionableQueryClass(check('нейронка для фото'))).toBe(false);
    expect(check('москва фото')).toBe('ambiguous');
    expect(isActionableQueryClass(check('ии генератор картинок'))).toBe(true);
  });
});
