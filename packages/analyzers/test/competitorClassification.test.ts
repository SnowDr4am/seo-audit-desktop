import { describe, expect, it } from 'vitest';
import { classifySerpResult } from '../src/competitors/classify.js';

/**
 * Fixtures are deliberately about a made-up subject (a bicycle rental service). CP4 must not
 * contain knowledge of any particular audited site, and a test written around one would hide
 * exactly that mistake.
 */
const base = {
  query: 'аренда велосипеда онлайн',
  clusterId: 'c1',
  rank: 3,
};

describe('serp_result_classification@2', () => {
  it('reads a product page off its URL shape and its offer wording', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://rentbike.example/pricing',
      domain: 'rentbike.example',
      title: 'Аренда велосипеда — тарифы',
      snippet: 'Тариф на сутки от 500 ₽, оформить заказ онлайн.',
    });

    expect(result.kind).toBe('product_business');
    expect(result.signals.map((signal) => signal.code)).toContain('path_commercial');
    expect(result.version).toBe('serp_result_classification@2');
  });

  it('does not turn an article into a product competitor because it ranks', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://techblog.example/ru/articles/845123/',
      domain: 'techblog.example',
      title: 'Как выбрать велосипед для города: инструкция',
      snippet: 'Разбираем, на что смотреть при выборе. Читайте в нашем блоге.',
    });

    expect(result.kind).toBe('content');
    expect(result.kind).not.toBe('product_business');
  });

  it('recognises a forum thread from its path', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://community.example/forum/topic/12345',
      domain: 'community.example',
      title: 'Где взять велосипед в аренду? — обсуждение',
      snippet: 'Ответы участников, 34 комментария.',
    });

    expect(result.kind).toBe('forum_ugc');
  });

  it('recognises a listicle as an aggregator rather than a competitor', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://reviews.example/rating/bikes',
      domain: 'reviews.example',
      title: 'Топ-10 сервисов аренды велосипедов',
      snippet: 'Рейтинг и сравнение сервисов на 2026 год.',
    });

    expect(result.kind).toBe('aggregator_marketplace');
  });

  it('keeps the engine out of its own result page', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://yandex.ru/maps/?text=аренда',
      domain: 'yandex.ru',
      title: 'Аренда велосипедов на карте',
      snippet: null,
    });

    expect(result.kind).toBe('search_engine_owned');
    expect(result.signals[0]?.code).toBe('host_search_engine');
  });

  it('answers "unknown" instead of guessing when nothing fired', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://unknown.example/x9',
      domain: 'unknown.example',
      title: null,
      snippet: null,
    });

    expect(result.kind).toBe('unknown');
    expect(result.blockers).toContain('no_signal');
  });

  it('lets the fetched page overturn a snippet-level verdict', () => {
    const input = {
      ...base,
      url: 'https://magazine.example/',
      domain: 'magazine.example',
      title: 'Сервис для аренды — платформа для города',
      snippet: 'Онлайн-сервис аренды. Тариф от 300 ₽.',
    };

    const fromSnippet = classifySerpResult(input);
    expect(fromSnippet.kind).toBe('product_business');
    expect(fromSnippet.blockers).toContain('serp_evidence_only');

    const fromPage = classifySerpResult(input, {
      schemaTypes: ['NewsArticle'],
      hasPricing: false,
      hasCta: false,
      hasArticleByline: true,
      externalDomainCount: 3,
      wordCount: 2400,
      formCount: 0,
      fromRendered: false,
    });
    expect(fromPage.kind).toBe('content');
    expect(fromPage.source).toBe('page');
  });

  it('marks a result whose text has nothing to do with the query', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://other.example/x',
      domain: 'other.example',
      title: 'Доставка пиццы круглосуточно',
      snippet:
        'Горячая пицца за тридцать минут по всему городу, доставка курьером и самовывоз из пиццерии рядом с домом.',
    });

    expect(result.kind).toBe('irrelevant');
  });

  it('does not call a result off topic on a brand name alone', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://brandname.example/',
      domain: 'brandname.example',
      title: 'Бренднейм',
      snippet: 'Коротко.',
    });

    // Nothing was shown that could be judged; "unknown" is the honest answer.
    expect(result.kind).toBe('unknown');
  });

  it('reads a listing of other people’s offers as an aggregator, not a business', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://board.example/moskva/uslugi?q=аренда+велосипеда',
      domain: 'board.example',
      title: 'Аренда велосипеда в Москве — цены и отзывы | Услуги на Доске',
      snippet: '1 199 объявлений об услугах по аренде велосипедов в Москве. Заказать услугу.',
    });

    expect(result.kind).toBe('aggregator_marketplace');
  });

  it('recognises an online tool from its URL structure, not from its wording alone', () => {
    const result = classifySerpResult({
      ...base,
      url: 'https://tool.example/ru/app/bike-planner',
      domain: 'tool.example',
      title: 'Подобрать велосипед онлайн бесплатно',
      snippet:
        'Загрузите параметры и подберите велосипед онлайн бесплатно, без регистрации — за пару кликов.',
    });

    expect(['product_business', 'platform_tool']).toContain(result.kind);
    expect(result.signals.map((signal) => signal.code)).toContain('path_tool');
  });

  it('leaves a verdict to a probe when only the wording suggests a product', () => {
    // Wording is supporting evidence: on its own it must not decide, so a market whose
    // vocabulary this scanner has not learnt degrades to `unknown`, not to a wrong answer.
    const result = classifySerpResult({
      ...base,
      url: 'https://tool.example/bike-x1',
      domain: 'tool.example',
      title: 'Подобрать велосипед',
      snippet: 'Создайте подборку велосипедов под свой рост и бюджет за пару кликов сегодня.',
    });

    expect(result.kind).toBe('unknown');
    expect(result.blockers).toContain('weak_signal');
  });

  it('lets the page markup decide where the snippet could not', () => {
    const input = {
      ...base,
      url: 'https://tool.example/bike-x1',
      domain: 'tool.example',
      title: 'Подобрать велосипед',
      snippet: 'Создайте подборку велосипедов под свой рост и бюджет за пару кликов сегодня.',
    };
    const withPage = classifySerpResult(input, {
      schemaTypes: [],
      hasPricing: true,
      hasCta: true,
      hasArticleByline: false,
      externalDomainCount: 1,
      wordCount: 600,
      formCount: 1,
      fromRendered: false,
    });

    expect(withPage.kind).toBe('product_business');
    expect(withPage.signals.map((signal) => signal.code)).toContain('page_interactive_form');
  });
});
