import { describe, expect, it } from 'vitest';
import type { PageRecord } from '@scanner/report-schema';
import { extractFromHtml } from '../src/html/extract.js';
import { analyzeContent } from '../src/content/analyze.js';
import { measureGeo } from '../src/content/geoMeasure.js';
import { isCtaLabel, isQuestion } from '../src/content/measure.js';
import { page, template, withRaw } from './contentFixtures.js';

const BODY = `<p>${'Нейросеть делает студийные портреты по одному снимку за пару минут. '.repeat(20)}</p>`;

const analyse = (entries: { record: PageRecord; html: string; rendered?: string }[]) => {
  let counter = 0;
  return analyzeContent({
    pages: entries.map((entry) => entry.record),
    extractions: new Map(
      entries.map((entry) => [entry.record.normalized_url, extractFromHtml(entry.html)]),
    ),
    renderedExtractions: new Map(
      entries
        .filter((entry) => entry.rendered !== undefined)
        .map((entry) => [entry.record.normalized_url, extractFromHtml(entry.rendered!)]),
    ),
    templates: [{ ...template, urls: entries.map((entry) => entry.record.normalized_url) }],
    seedUrl: 'https://target.example/',
    clusters: [],
    competitorProfiles: [],
    links: [],
    evidenceForPage: () => ['ev1'],
    nextFindingId: () => `f${(counter += 1)}`,
    generatedAt: '2026-09-15T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
};

const ctaMissing = (outcome: ReturnType<typeof analyse>): string[] =>
  outcome.findings
    .filter((finding) => finding.code === 'CONTENT.CTA.MISSING')
    .flatMap((finding) => finding.scope.affected.sample_urls);

describe('content_signals@2 — questions', () => {
  it('reads a question by its opener or its question mark, never by a word inside the heading', () => {
    expect(isQuestion('Как оживить старое фото')).toBe(true);
    expect(isQuestion('1. Сколько стоит подписка')).toBe(true);
    expect(isQuestion('Можно ли вернуть деньги')).toBe(true);
    expect(isQuestion('What formats are supported')).toBe(true);
    expect(isQuestion('Правда, что это бесплатно?')).toBe(true);

    expect(isQuestion('Фото и видео, которые выглядят как настоящая съёмка')).toBe(false);
    expect(isQuestion('Промпты: как описать кадр, чтобы модель его собрала')).toBe(false);
    expect(isQuestion('Каталог пресетов')).toBe(false);
    expect(isQuestion('Чемпионы недели')).toBe(false);
    expect(isQuestion('Whatever you imagine')).toBe(false);
  });

  it('does not count a blog listing of card headings with one-line teasers as answered questions', () => {
    const card = (heading: string) =>
      `<article><h2>${heading}</h2><p>Короткий анонс статьи.</p><a href="/blog/x">Читать</a></article>`;
    const html = `<html><body><main><h1>Статьи</h1>
      ${card('Как сделать ИИ фотосессию?')}
      ${card('Промпты: как описать кадр, чтобы модель его собрала')}
      ${card('Фото и видео, которые выглядят как настоящая съёмка')}
      ${card('Почему нейросеть искажает руки')}
      ${card('Что выбрать для аватара: фото или видео')}
      </main></body></html>`;

    const { signals, questions } = measureGeo(extractFromHtml(html));

    expect(questions.map((question) => question.text)).toEqual([
      'Как сделать ИИ фотосессию?',
      'Почему нейросеть искажает руки',
      'Что выбрать для аватара: фото или видео',
    ]);
    expect(signals.questions_direct).toBe(0);
    expect(signals.questions_direct).toBeLessThan(signals.questions);
  });

  it('does not take a block of links under a question for its answer', () => {
    const html = `<html><body><main><h2>Какие есть пресеты?</h2>
      <p><a href="/a">Летний пресет с арбузом</a> <a href="/b">Деловой портрет в офисе</a>
      <a href="/c">Кинопортрет в стиле нуар</a> и другие</p></main></body></html>`;
    expect(measureGeo(extractFromHtml(html)).questions[0]?.answer).toBe('none');
  });

  it('still counts a real answer under a question as direct', () => {
    const html = `<html><body><main><h2>Сколько стоит обработка?</h2>
      <p>Первые пять фото бесплатно, дальше девяносто девять рублей за снимок без подписки.</p>
      </main></body></html>`;
    expect(measureGeo(extractFromHtml(html)).questions[0]?.answer).toBe('direct');
  });
});

describe('content_signals@2 — calls to action', () => {
  it('reads action labels on buttons, links, role=button and submits', () => {
    const extraction = extractFromHtml(`<html><body>
      <header><nav><a href="/login">Войти</a></nav></header>
      <main>
        <a href="/studio">Создать фото</a>
        <div role="button">Сгенерировать в студии</div>
        <button type="button" aria-label="Загрузить снимок"><svg></svg></button>
        <form><input type="submit" value="Попробовать бесплатно"></form>
      </main></body></html>`);

    const labels = extraction.actions.map((action) => [action.kind, action.label, action.inBody]);
    expect(labels).toContainEqual(['anchor', 'Создать фото', true]);
    expect(labels).toContainEqual(['role_button', 'Сгенерировать в студии', true]);
    expect(labels).toContainEqual(['button', 'Загрузить снимок', true]);
    expect(labels).toContainEqual(['submit', 'Попробовать бесплатно', true]);
    expect(labels).toContainEqual(['anchor', 'Войти', false]);
  });

  it('matches action verbs at the start of a word, in a short label only', () => {
    for (const label of [
      'Создать фото',
      'Сгенерировать в студии',
      'Бесплатно попробовать',
      'Начать',
      'Зарегистрироваться',
      'Регистрация',
      'Выберите тариф',
      'Продолжить',
      'Оформить подписку',
      'Get started',
      'Sign up free',
      'Upload a photo',
    ]) {
      expect(isCtaLabel(label), label).toBe(true);
    }
    for (const label of [
      'Мои заказы',
      'Записи блога',
      'Пересоздание архива в облаке',
      'Фото и видео нейросетью',
      'Как мы создаём портреты по одному снимку за пару минут для вас',
    ]) {
      expect(isCtaLabel(label), label).toBe(false);
    }
  });

  it('requires a call to action only on pages a visitor acts on', () => {
    const noAction = `<html><body><main><h1>Раздел</h1>${BODY}</main></body></html>`;
    const withAction = `<html><body><main><h1>Раздел</h1>${BODY}<a href="/studio">Создать фото</a></main></body></html>`;

    const outcome = analyse([
      {
        record: withRaw(page('https://target.example/', { page_type: 'home' }), 'Главная'),
        html: withAction,
      },
      {
        record: withRaw(
          page('https://target.example/ru/avatar', { page_type: 'landing' }),
          'Аватар',
        ),
        html: noAction,
      },
      {
        record: withRaw(page('https://target.example/terms', { page_type: 'legal' }), 'Условия'),
        html: noAction,
      },
      {
        record: withRaw(page('https://target.example/blog/x', { page_type: 'article' }), 'Статья'),
        html: noAction,
      },
      {
        record: withRaw(page('https://target.example/blog', { page_type: 'blog_listing' }), 'Блог'),
        html: noAction,
      },
    ]);

    expect(ctaMissing(outcome)).toEqual(['https://target.example/ru/avatar']);
  });

  it('counts a call to action that only the rendered DOM shows', () => {
    const staticHtml = `<html><body><main><h1>Аватар</h1>${BODY}</main></body></html>`;
    const rendered = `<html><body><main><h1>Аватар</h1>${BODY}<button>Создать аватар</button></main></body></html>`;

    const outcome = analyse([
      {
        record: withRaw(
          page('https://target.example/ru/avatar', { page_type: 'landing' }),
          'Аватар',
        ),
        html: staticHtml,
        rendered,
      },
    ]);

    expect(ctaMissing(outcome)).toEqual([]);
    expect(outcome.data.pages[0]?.measured.cta_actions).toEqual([
      { label: 'Создать аватар', kind: 'button', in_body: true, source: 'rendered' },
    ]);
  });
});
