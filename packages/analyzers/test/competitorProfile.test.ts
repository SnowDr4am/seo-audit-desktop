import { describe, expect, it } from 'vitest';
import { extractFromHtml } from '../src/html/extract.js';
import { buildPageProfile, pageEvidenceOf, unreadableProfile } from '../src/competitors/profile.js';
import { selectCompetitorUrls } from '../src/competitors/urlSelection.js';

const productPage = `
<html lang="ru"><head>
  <title>Аренда велосипеда онлайн</title>
  <link rel="canonical" href="https://rentbike.example/arenda">
  <script type="application/ld+json">{"@type":"Product","name":"Аренда"}</script>
</head><body>
  <h1>Аренда велосипеда</h1>
  <h2>Как это работает</h2>
  <p>Выбираете модель, оформляете заказ и забираете велосипед в пункте выдачи. Аренда доступна посуточно и на выходные, а также на длительный срок для жителей города.</p>
  <h2>Тарифы</h2>
  <p>Сутки — от 500 ₽, выходные — 900 руб.</p>
  <h2>Требования</h2>
  <p>Нужен паспорт и залог. Минимальный возраст — 18 лет.</p>
  <h2>Ограничения</h2>
  <p>Нельзя выезжать за пределы города, лимит пробега — 100 км.</p>
  <h2>Частые вопросы</h2>
  <p>Собрали ответы на вопросы клиентов.</p>
  <p>ООО «Прокат», ИНН 7700000000. Написать нам: contact@example.com</p>
  <a href="/pricing">Тарифы и цены</a>
  <a href="/otzyvy">Отзывы клиентов</a>
  <a href="/oferta">Публичная оферта</a>
  <a href="/kontakty">Контакты</a>
  <a href="/primery">Примеры работ</a>
  <a href="/blog/post-1">Блог</a>
  <a href="/start">Попробовать бесплатно</a>
  <a href="/brochure.pdf">Скачать буклет</a>
</body></html>`;

const profile = buildPageProfile({
  url: 'https://rentbike.example/arenda',
  domain: 'rentbike.example',
  isTarget: false,
  role: 'ranking',
  clusterId: 'c1',
  query: 'аренда велосипеда онлайн',
  rank: 2,
  fetchedAt: '2026-09-08T10:00:00.000Z',
  httpStatus: 200,
  fromRendered: false,
  extraction: extractFromHtml(productPage),
});

describe('competitor_profile@5', () => {
  it('measures the competitor page with the same GEO function as the site’s own pages', () => {
    expect(profile.geo?.version).toBe('geo_signals@2');
    expect(profile.geo?.schema_types).toEqual(['Product']);
    expect(profile.geo?.numeric_facts).toBeGreaterThanOrEqual(3);
    const unread = unreadableProfile({
      url: 'https://rentbike.example/x',
      domain: 'rentbike.example',
      isTarget: false,
      role: 'ranking',
      clusterId: null,
      query: null,
      rank: null,
      fetchedAt: null,
      httpStatus: null,
      fromRendered: false,
      errorCode: 'NETWORK_ERROR',
    });
    // An unread page is not a page without the signals: it stays out of the denominator.
    expect(unread.geo).toBeNull();
  });

  it('reduces a page to comparable facts without keeping its HTML', () => {
    expect(profile.version).toBe('competitor_profile@5');
    expect(profile.title).toBe('Аренда велосипеда онлайн');
    expect(profile.h1).toBe('Аренда велосипеда');
    expect(profile.schema_types).toContain('Product');
    expect(profile.headings.map((heading) => heading.text)).toContain('Тарифы');
    expect(JSON.stringify(profile)).not.toContain('<h2>');
  });

  it('observes commercial facts only where the page states them', () => {
    expect(profile.commercial['public_pricing']?.state).toBe('present');
    expect(profile.commercial['legal_details']?.state).toBe('present');
    expect(profile.commercial['contacts_support']?.state).toBe('present');
    expect(profile.price_samples.length).toBeGreaterThan(0);
  });

  it('detects content blocks from headings', () => {
    expect(profile.content['how_it_works']?.state).toBe('present');
    expect(profile.content['requirements']?.state).toBe('present');
    expect(profile.content['limitations']?.state).toBe('present');
    expect(profile.content['faq']?.state).toBe('present');
    expect(profile.content['requirements']?.evidence).toContain('heading');
  });

  it('answers "unknown", not "absent", for a page it could not read', () => {
    const thin = buildPageProfile({
      ...{
        url: 'https://thin.example/',
        domain: 'thin.example',
        isTarget: false,
        role: 'ranking' as const,
        clusterId: null,
        query: null,
        rank: null,
        fetchedAt: null,
        httpStatus: 200,
        fromRendered: false,
      },
      extraction: extractFromHtml('<html><body><h1>x</h1></body></html>'),
    });

    expect(thin.commercial['public_pricing']?.state).toBe('unknown');
    expect(thin.content['pricing_info']?.state).toBe('unknown');
  });

  it('keeps a page that could not be fetched as evidence with everything unknown', () => {
    const failed = unreadableProfile({
      url: 'https://blocked.example/',
      domain: 'blocked.example',
      isTarget: false,
      role: 'ranking',
      clusterId: null,
      query: null,
      rank: null,
      fetchedAt: null,
      httpStatus: 403,
      fromRendered: false,
      errorCode: 'HTTP_403',
    });

    expect(failed.error_code).toBe('HTTP_403');
    expect(failed.commercial).toEqual({});
  });

  it('hands the classifier the page evidence it needs to revisit its verdict', () => {
    const evidence = pageEvidenceOf(profile);
    expect(evidence.hasPricing).toBe(true);
    expect(evidence.schemaTypes).toContain('Product');
  });
});

describe('competitor_url_selection@1', () => {
  it('follows only pages that carry a fact the comparison needs, in priority order', () => {
    const selected = selectCompetitorUrls({
      profile,
      remainingForDomain: 11,
      remainingTotal: 50,
      alreadySelected: new Set(['https://rentbike.example/arenda']),
    });

    const roles = selected.map((entry) => entry.role);
    expect(roles[0]).toBe('pricing');
    expect(roles).toContain('legal');
    expect(roles).toContain('contacts');
    // A blog post is not a comparable fact, and a PDF is not a page.
    expect(selected.some((entry) => entry.url.includes('/blog/'))).toBe(false);
    expect(selected.some((entry) => entry.url.endsWith('.pdf'))).toBe(false);
  });

  it('never exceeds the per-domain page budget', () => {
    const selected = selectCompetitorUrls({
      profile,
      remainingForDomain: 2,
      remainingTotal: 50,
      alreadySelected: new Set(),
    });
    expect(selected).toHaveLength(2);
  });

  it('stops when the whole-run page budget is spent', () => {
    const selected = selectCompetitorUrls({
      profile,
      remainingForDomain: 11,
      remainingTotal: 0,
      alreadySelected: new Set(),
    });
    expect(selected).toEqual([]);
  });
});
