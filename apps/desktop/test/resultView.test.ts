import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AuditResult } from '@scanner/report-schema';
import { ResultView } from '../src/views/ResultView.js';
import {
  contentAuditResult,
  geoAuditResult,
  performanceAuditResult,
} from '../../../packages/report-renderer/test/contentFixture.js';

const render = (result: AuditResult): string =>
  renderToStaticMarkup(
    createElement(ResultView, {
      result,
      exporting: false,
      opening: false,
      onBack: () => undefined,
      onRerun: () => undefined,
      onExportPdf: () => undefined,
      onOpenPdf: () => undefined,
      onToast: () => undefined,
    }),
  );

/** The screen opens with what the PDF opens with: the diagnosis, the two scores, the first steps. */
describe('result screen — the same first page as the PDF', () => {
  it('shows the diagnosis and both scores, and nothing about the method on top', () => {
    const html = render(performanceAuditResult());

    expect(html).toContain('Оформление страниц');
    expect(html).toContain('Содержание и видимость');
    expect(html).toContain('Следующий шаг');
    expect(html).not.toContain('Главное за минуту');
  });
});

/**
 * The screen has to be enough to act on a content recommendation without exporting the PDF:
 * what the page was compared against, the gap with its denominator, the plan, and the facts
 * under each finding — collapsed, but present.
 */
describe('result screen — content, plan and action groups (R6/R7/R13 parity)', () => {
  it('shows the analysed page with its comparison basis, gap counts and page plan', () => {
    const html = render(contentAuditResult());

    expect(html).toContain('аренда велосипеда');
    expect(html).toContain('тому же кластеру');
    expect(html).toContain('Доставка и оплата — есть у 3 из 4 прочитанных доменов');
    // Решение по Title/H1 одно и живёт в плане работ; карточка страницы его не дублирует и,
    // тем более, ему не противоречит.
    expect(html).not.toContain('оставить как есть');
    expect(html).not.toContain('уточнить под «аренда велосипеда»');
  });

  it('shows a content finding with its fact, its contested reading and the recommendation', () => {
    const html = render(contentAuditResult());

    expect(html).toContain('Слова запроса не найдены на странице');
    expect(html).toContain('с учётом словоформ');
    expect(html).toContain('спорная трактовка');
    expect(html).toContain('дословная фраза не нужна');
  });

  it('shows the GEO/AEO section with answer states and its disclaimer', () => {
    const html = render(geoAuditResult());

    expect(html).toContain('GEO / AEO: готовность к машинным ответам');
    expect(html).toContain('Можно ли вернуть деньги? — ответа нет');
    expect(html).toContain('«как арендовать велосипед» — такого вопроса на странице нет');
    expect(html).toContain('На странице есть вопрос без прямого ответа');
    expect(html).toContain('Это не прогноз показа в AI-поиске');
  });

  it('says GEO/AEO was not checked on an audit that never measured it', () => {
    expect(render(contentAuditResult())).toContain('GEO/AEO-сигналы в этом аудите не проверялись');
  });

  it('shows lab and field performance apart, with what was not measured', () => {
    const html = render(performanceAuditResult());

    expect(html).toContain('Лаборатория · главная');
    expect(html).toContain('Полевые данные · весь сайт (origin)');
    expect(html).toContain('INP: в лаборатории не измеряется');
    expect(html).toContain('Основной контент появляется поздно (LCP)');
  });

  it('says speed was not measured on an audit that never measured it', () => {
    expect(render(contentAuditResult())).toContain('Скорость в этом аудите не измерялась');
  });

  it('opens an action group into the findings it closes', () => {
    const html = render(contentAuditResult());
    const plan = html.slice(html.indexOf('План работ'));

    expect(plan).toContain('1. ');
    expect(plan).toContain('Слова запроса не найдены на странице');
  });
});
