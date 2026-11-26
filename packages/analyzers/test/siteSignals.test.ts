import { describe, expect, it } from 'vitest';
import type { PageRecord } from '@scanner/report-schema';
import { analyzeSiteSignals, extractFromHtml, type HtmlExtraction } from '../src/index.js';
import { page } from './contentFixtures.js';

const SITE = 'https://example.com';

const html = (body: string, head = ''): string =>
  `<html lang="ru"><head><title>T</title>${head}</head><body>${body}</body></html>`;

type Fixture = { url: string; type: PageRecord['page_type']; html: string; rendered?: string };

let ids = 0;

function run(
  fixtures: Fixture[],
  options: { knownUrls?: string[]; market?: string | null } = {},
): ReturnType<typeof analyzeSiteSignals> {
  const pages = fixtures.map((fixture) => page(fixture.url, { page_type: fixture.type }));
  const extractions = new Map<string, HtmlExtraction>(
    fixtures.map((fixture) => [fixture.url, extractFromHtml(fixture.html)]),
  );
  const renderedExtractions = new Map<string, HtmlExtraction>(
    fixtures
      .filter((fixture) => fixture.rendered !== undefined)
      .map((fixture) => [fixture.url, extractFromHtml(fixture.rendered!)]),
  );
  return analyzeSiteSignals({
    pages,
    extractions,
    renderedExtractions,
    knownUrls: options.knownUrls ?? [],
    seedUrl: `${SITE}/`,
    market: options.market === undefined ? 'RU' : options.market,
    templates: [],
    evidenceForPage: (url) => [`ev:${url}`],
    nextFindingId: () => `f${(ids += 1)}`,
    generatedAt: '2026-09-15T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
}

const codes = (result: ReturnType<typeof analyzeSiteSignals>): string[] =>
  result.findings.map((finding) => finding.code).sort();

const INFO_HOME = html('<main><h1>Блог о садоводстве</h1><p>Статьи про грядки.</p></main>');

describe('analytics tags', () => {
  it('detects Yandex Metrika with its counter id, including the noscript pixel', () => {
    const result = run([
      {
        url: `${SITE}/`,
        type: 'home',
        html: html(
          '<noscript><div><img src="https://mc.yandex.ru/watch/98765432" alt=""></div></noscript>',
          `<script>(function(m,e,t,r,i,k,a){})(window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");
           ym(98765432, "init", { clickmap:true });</script>`,
        ),
      },
    ]);
    expect(result.data.analytics.state).toBe('detected');
    expect(result.data.analytics.providers).toEqual([
      { provider: 'yandex_metrika', ids: ['98765432'], pages: 1, sources: ['static'] },
    ]);
    expect(codes(result)).not.toContain('TECH.ANALYTICS.NOT_DETECTED');
  });

  it('detects gtag and Google Tag Manager ids', () => {
    const result = run([
      {
        url: `${SITE}/`,
        type: 'home',
        html: html(
          '',
          `<script async src="https://www.googletagmanager.com/gtag/js?id=G-DEMO000001"></script>
           <script>(function(w,d,s,l,i){j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;})(window,document,'script','dataLayer','GTM-DEMO002');</script>`,
        ),
      },
    ]);
    const providers = result.data.analytics.providers.map((entry) => [entry.provider, entry.ids]);
    expect(providers).toEqual([
      ['google_analytics', ['G-DEMO000001']],
      ['google_tag_manager', ['GTM-DEMO002']],
    ]);
  });

  it('does not state an absence the raw HTML alone cannot confirm, and a tag seen after render counts', () => {
    const none = run([{ url: `${SITE}/`, type: 'home', html: INFO_HOME }]);
    expect(none.data.analytics.verdict).toBe('not_confirmed');
    expect(none.data.analytics.state).toBe('not_checked');
    expect(codes(none)).not.toContain('TECH.ANALYTICS.NOT_DETECTED');

    const rendered = run([
      {
        url: `${SITE}/`,
        type: 'home',
        html: INFO_HOME,
        rendered: html('<p>x</p>', '<script src="https://mc.yandex.ru/metrika/tag.js"></script>'),
      },
    ]);
    expect(rendered.data.analytics.state).toBe('detected');
    expect(rendered.data.analytics.providers[0]?.sources).toEqual(['rendered']);
  });

  it('is not_checked when no page was read', () => {
    const result = run([]);
    expect(result.data.analytics.state).toBe('not_checked');
    expect(result.findings).toEqual([]);
  });
});

describe('commercial signals', () => {
  it('gives an informational site no commercial or trust findings', () => {
    const result = run([
      { url: `${SITE}/`, type: 'home', html: INFO_HOME },
      { url: `${SITE}/blog/post`, type: 'article', html: INFO_HOME },
    ]);
    expect(result.data.site_profile.kind).toBe('informational');
    expect(codes(result)).toEqual([]);
  });

  it('flags a price that exists only in the rendered DOM, not as a missing price', () => {
    const result = run([
      { url: `${SITE}/`, type: 'home', html: INFO_HOME },
      {
        url: `${SITE}/pricing`,
        type: 'pricing',
        html: html('<main><h1>Тарифы</h1><div id="root"></div></main>'),
        rendered: html('<main><h1>Тарифы</h1><p>Старт — 490 ₽ в месяц</p></main>'),
      },
    ]);
    expect(codes(result)).toContain('COMMERCIAL.PRICE.ONLY_AFTER_RENDER');
    expect(codes(result)).not.toContain('COMMERCIAL.PRICE.NOT_VISIBLE');
    const row = result.data.commercial.pages.find((entry) => entry.url === `${SITE}/pricing`);
    expect(row).toMatchObject({ price_static: false, price_rendered: true, currencies: ['RUB'] });
  });

  it('flags a pricing page with no price, at medium confidence when it was never rendered', () => {
    const result = run([
      { url: `${SITE}/`, type: 'home', html: INFO_HOME },
      {
        url: `${SITE}/pricing`,
        type: 'pricing',
        html: html('<main><h1>Тарифы</h1><p>Выберите подписку</p></main>'),
      },
    ]);
    const finding = result.findings.find((entry) => entry.code === 'COMMERCIAL.PRICE.NOT_VISIBLE');
    expect(finding?.confidence).toBe('medium');
    expect(finding?.facts[0]?.evidence_ids).toEqual([`ev:${SITE}/pricing`]);
  });

  it('does not ask a product card for a price it does not show', () => {
    const result = run([
      { url: `${SITE}/`, type: 'home', html: INFO_HOME },
      { url: `${SITE}/preset/summer`, type: 'product', html: html('<main><h1>Пресет</h1></main>') },
    ]);
    expect(codes(result)).not.toContain('COMMERCIAL.PRICE.NOT_VISIBLE');
  });
});

describe('trust signals', () => {
  const home = html(
    '<main><h1>ИИ фотосессия</h1><a href="/pricing">Тарифы</a></main>' +
      '<footer><a href="/offer">Публичная оферта</a><a href="/privacy">Политика конфиденциальности</a>' +
      '<a href="mailto:help@example.com">help@example.com</a></footer>',
  );
  const pricing = html('<main><h1>Тарифы</h1><p>Про — 990 ₽ в месяц</p></main>');

  it('flags a Russian commercial site whose checked offer page carries no registration details', () => {
    const result = run(
      [
        { url: `${SITE}/`, type: 'home', html: home },
        { url: `${SITE}/pricing`, type: 'pricing', html: pricing },
        {
          url: `${SITE}/offer`,
          type: 'legal',
          html: html('<main><h1>Оферта</h1><p>Сервис оказывает услуги генерации.</p></main>'),
        },
        { url: `${SITE}/privacy`, type: 'legal', html: html('<main><h1>Политика</h1></main>') },
      ],
      { knownUrls: [`${SITE}/offer`, `${SITE}/privacy`, `${SITE}/pricing`] },
    );
    expect(result.data.site_profile).toMatchObject({ kind: 'commercial', ru_jurisdiction: true });
    expect(result.data.trust.terms_page.presence).toBe('checked');
    expect(codes(result)).toContain('TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED');
    expect(codes(result)).not.toContain('TRUST.LEGAL.TERMS_NOT_FOUND');
    expect(codes(result)).not.toContain('TRUST.CONTACTS.NOT_FOUND');
    const operator = result.findings.find(
      (entry) => entry.code === 'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED',
    );
    expect(operator?.severity).toBe('medium');
    const proof = result.findings.find((entry) => entry.code === 'TRUST.SOCIAL_PROOF.NOT_FOUND');
    expect(proof?.severity).toBe('low');
    expect(proof?.inferences[0]?.contested).toBe(true);
  });

  it('accepts ИНН and ОГРН as an identified operator', () => {
    const result = run(
      [
        { url: `${SITE}/`, type: 'home', html: home },
        { url: `${SITE}/pricing`, type: 'pricing', html: pricing },
        {
          url: `${SITE}/offer`,
          type: 'legal',
          html: html(
            '<main><p>ИП Иванов Иван, ИНН 771234567890, ОГРНИП 312774600012345</p></main>',
          ),
        },
      ],
      { knownUrls: [`${SITE}/offer`] },
    );
    expect(result.data.trust.legal_details).toEqual({
      state: 'detected',
      markers: ['inn', 'legal_form', 'ogrn'],
    });
    expect(codes(result)).not.toContain('TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED');
  });

  it('says not_checked when the offer page exists but was not crawled', () => {
    const result = run(
      [
        { url: `${SITE}/`, type: 'home', html: home },
        { url: `${SITE}/pricing`, type: 'pricing', html: pricing },
      ],
      { knownUrls: [`${SITE}/offer`, `${SITE}/privacy`] },
    );
    expect(result.data.trust.terms_page.presence).toBe('exists_not_checked');
    expect(result.data.trust.legal_details.state).toBe('not_checked');
    expect(codes(result)).not.toContain('TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED');
    expect(codes(result)).not.toContain('TRUST.LEGAL.TERMS_NOT_FOUND');
  });

  it('reports a missing offer only when no known URL or link points at one', () => {
    const bare = html('<main><h1>ИИ фотосессия</h1><p>От 490 ₽</p></main>');
    const result = run([{ url: `${SITE}/`, type: 'home', html: bare }]);
    expect(codes(result)).toEqual(
      expect.arrayContaining(['TRUST.LEGAL.TERMS_NOT_FOUND', 'TRUST.LEGAL.PRIVACY_NOT_FOUND']),
    );
  });
});
