import { describe, expect, it } from 'vitest';
import type {
  CompetitorCandidate,
  CompetitorPageProfile,
  FactorObservation,
  PageRecord,
} from '@scanner/report-schema';
import {
  analyzeSiteSignals,
  applyOwnSiteSignals,
  buildCompetitiveGaps,
  buildPageProfile,
  detectFreeAccess,
  extractFromHtml,
  scanScriptText,
  selectBundleScripts,
  type HtmlExtraction,
  type ScriptBundleEvidence,
} from '../src/index.js';
import { page } from './contentFixtures.js';

const SITE = 'https://lumee.example';
const SEED = `${SITE}/`;

/** The shell every page of the audited SPA serves before JavaScript. */
const SHELL_HEAD = '<script type="module" crossorigin src="/assets/index-hS6SDfKJ.js"></script>';

const lumeeHome = (extra = ''): string =>
  `<html lang="ru"><head><title>Lumee — ИИ фотосессии</title>${SHELL_HEAD}</head><body>
  <header><nav><a href="/pricing">Тарифы</a><a href="/#support">Поддержка</a></nav></header>
  <main>
    <h1>ИИ фотосессия по одному селфи</h1>
    <p>Загрузите фото, выберите стиль и получите готовую фотосессию за несколько минут.
    Оплата токенами, без подписки. Тарифы от 490 ₽ за пакет токенов, оплатить можно картой.</p>
    <p>Сотни стилей: деловой портрет, путешествия, студийный свет, fashion-съёмка и другие.</p>
    ${extra}
    <section id="support">
      <h2>Всё о сервисе в одном месте</h2>
      <p>Тарифы, условия работы и прямая связь с поддержкой</p>
    </section>
  </main>
  <footer><a href="/#support">Контакты</a><a href="/offer">Публичная оферта</a></footer>
</body></html>`;

const pricingHtml = `<html lang="ru"><head><title>Тарифы</title>${SHELL_HEAD}</head><body>
  <main><h1>Тарифы</h1><p>Пакет 100 токенов — 490 ₽. Оплатить можно картой.</p></main>
</body></html>`;

/** Strings the production bundle of the audited site actually carries. */
const LUMEE_BUNDLE = [
  'const i18n={ru:{auth:{signUpBonusHint:"{{tokens}} токенов в подарок за регистрацию",',
  'signupBonus:"Подтвердите почту после регистрации — начислим {{tokens}} токенов в подарок на первую генерацию.",',
  'bonus:"Подтвердите почту — начислим {{tokens}} токенов в подарок"},',
  'contacts:{eyebrow:"Контакты",title:"Связаться с нами",formTitle:"Форма обращения",subject:"Тема обращения"},',
  'footer:{supportLabel:"Поддержка",supportTitle:"Связаться с нами"}}};',
  'function loadGa(e){const s=document.createElement("script");s.async=!0;',
  's.src=`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(e)}`;',
  'document.head.appendChild(s);window.dataLayer=window.dataLayer||[];',
  'window.gtag=function(){dataLayer.push(arguments)};gtag("js",new Date);gtag("config",e)}',
  '(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};',
  'k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})',
  '(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");',
].join('');

const bundleOf = (
  text: string,
  state: ScriptBundleEvidence['state'] = 'complete',
): ScriptBundleEvidence => ({
  state,
  scriptsReferenced: 1,
  records: [
    {
      url: `${SITE}/assets/index-hS6SDfKJ.js`,
      pageUrl: SEED,
      status: 'scanned',
      bytes: text.length,
      errorCode: null,
      scan: scanScriptText(text),
    },
  ],
});

type Fixture = { url: string; type: PageRecord['page_type']; html: string; rendered?: string };

let ids = 0;
const run = (
  fixtures: Fixture[],
  bundles: ScriptBundleEvidence | null,
): ReturnType<typeof analyzeSiteSignals> =>
  analyzeSiteSignals({
    pages: fixtures.map((fixture) => page(fixture.url, { page_type: fixture.type })),
    extractions: new Map<string, HtmlExtraction>(
      fixtures.map((fixture) => [fixture.url, extractFromHtml(fixture.html)]),
    ),
    renderedExtractions: new Map<string, HtmlExtraction>(
      fixtures
        .filter((fixture) => fixture.rendered !== undefined)
        .map((fixture) => [fixture.url, extractFromHtml(fixture.rendered!)]),
    ),
    scriptBundles: bundles,
    knownUrls: [`${SITE}/pricing`, `${SITE}/offer`],
    seedUrl: SEED,
    market: 'RU',
    templates: [],
    evidenceForPage: (url) => [`ev:${url}`],
    nextFindingId: () => `f${(ids += 1)}`,
    generatedAt: '2026-09-16T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });

const codes = (result: ReturnType<typeof analyzeSiteSignals>): string[] =>
  result.findings.map((finding) => finding.code).sort();

const lumeePages = (rendered?: string): Fixture[] => [
  { url: SEED, type: 'home', html: lumeeHome(), ...(rendered === undefined ? {} : { rendered }) },
  { url: `${SITE}/pricing`, type: 'pricing', html: pricingHtml },
];

describe('script bundles', () => {
  it('keeps same-origin script references and follows none of a third party', () => {
    const extraction = extractFromHtml(
      `<html><head>${SHELL_HEAD}<link rel="modulepreload" href="/assets/vendor-1.js">` +
        '<script src="https://mc.yandex.ru/metrika/tag.js"></script></head><body></body></html>',
    );
    expect(extraction.scriptSrcs).toEqual([
      '/assets/index-hS6SDfKJ.js',
      '/assets/vendor-1.js',
      'https://mc.yandex.ru/metrika/tag.js',
    ]);
    const selection = selectBundleScripts({ seedUrl: SEED, pages: [{ url: SEED, extraction }] });
    expect(selection.targets.map((target) => target.url)).toEqual([
      `${SITE}/assets/index-hS6SDfKJ.js`,
      `${SITE}/assets/vendor-1.js`,
    ]);
    expect(selection.entryReferenced).toBe(2);
  });

  it('reads counters, signup credits and a contact form out of the bundle text', () => {
    const scan = scanScriptText(LUMEE_BUNDLE);
    expect(scan.analyticsTags.map((tag) => tag.provider).sort()).toEqual([
      'google_analytics',
      'yandex_metrika',
    ]);
    expect(scan.freeAccess.map((match) => match.kind)).toEqual(['free_credits_after_signup']);
    expect(scan.freeAccess[0]?.snippet).toContain('токенов в подарок');
    expect(scan.supportForm).toHaveLength(1);
  });

  it('finds Google Tag Manager in a bundle, and reads escaped Cyrillic', () => {
    const gtm = scanScriptText(
      'const id="GTM-DEMO001";const u="https://www.googletagmanager.com/gtm.js?id="+id;',
    );
    expect(gtm.analyticsTags).toEqual([
      { provider: 'google_tag_manager', id: 'GTM-DEMO001', via: 'bundle' },
    ]);
    const escaped = scanScriptText(
      'x:"\\u0442\\u043e\\u043a\\u0435\\u043d\\u043e\\u0432 \\u0432 \\u043f\\u043e\\u0434\\u0430\\u0440\\u043e\\u043a"',
    );
    expect(escaped.freeAccess.map((match) => match.kind)).toEqual(['free_credits_after_signup']);
  });
});

describe('analytics verdict', () => {
  it('detects GA and Metrika that only the bundle loads', () => {
    const result = run(lumeePages(), bundleOf(LUMEE_BUNDLE));
    expect(result.data.analytics.verdict).toBe('detected');
    expect(result.data.analytics.state).toBe('detected');
    expect(result.data.analytics.providers.map((entry) => [entry.provider, entry.sources])).toEqual(
      [
        ['google_analytics', ['bundle']],
        ['yandex_metrika', ['bundle']],
      ],
    );
    expect(codes(result)).not.toContain('TECH.ANALYTICS.NOT_DETECTED');
  });

  it('detects GTM that only the bundle names', () => {
    const result = run(
      lumeePages(),
      bundleOf('window.dataLayer=[];load("https://www.googletagmanager.com/gtm.js?id=GTM-DEMO002")'),
    );
    expect(result.data.analytics.providers.map((entry) => entry.provider)).toEqual([
      'google_tag_manager',
    ]);
  });

  it('detects a counter injected at runtime into the rendered DOM', () => {
    const rendered = lumeeHome(
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-DEMO000003"></script>',
    );
    const result = run(lumeePages(rendered), bundleOf('export const x=1;'));
    expect(result.data.analytics.verdict).toBe('detected');
    expect(result.data.analytics.providers[0]).toMatchObject({
      provider: 'google_analytics',
      ids: ['G-DEMO000003'],
      sources: ['rendered'],
    });
  });

  it('does not confirm an absence while the bundle was not read', () => {
    for (const bundles of [null, bundleOf('export const x=1;', 'partial')]) {
      const result = run(lumeePages(lumeeHome()), bundles);
      expect(result.data.analytics.verdict).toBe('not_confirmed');
      expect(result.data.analytics.state).toBe('not_checked');
      expect(codes(result)).not.toContain('TECH.ANALYTICS.NOT_DETECTED');
    }
  });

  it('confirms an absence after the raw page, the rendered page and every script', () => {
    const result = run(lumeePages(lumeeHome()), bundleOf('export const x=1;'));
    expect(result.data.analytics.verdict).toBe('confirmed_absent');
    expect(result.data.analytics.bundle_scan.state).toBe('complete');
    const finding = result.findings.find((entry) => entry.code === 'TECH.ANALYTICS.NOT_DETECTED');
    expect(finding?.confidence).toBe('medium');
  });
});

describe('contact channels', () => {
  it('counts a support section and its menu link as a way to reach the site', () => {
    const result = run(lumeePages(), null);
    expect(result.data.trust.contacts.state).toBe('detected');
    expect(result.data.trust.contacts.kinds).toEqual(['support_link', 'support_section']);
    expect(result.data.trust.contacts.direct).toBe(false);
    expect(codes(result)).not.toContain('TRUST.CONTACTS.NOT_FOUND');
    expect(codes(result)).toContain('TRUST.CONTACTS.NO_DIRECT_CHANNEL');
    const finding = result.findings.find(
      (entry) => entry.code === 'TRUST.CONTACTS.NO_DIRECT_CHANNEL',
    );
    expect(finding?.severity).toBe('low');
  });

  it('counts a message form, and the form a bundle draws', () => {
    const form = run(
      [
        {
          url: SEED,
          type: 'home',
          html: `<html lang="ru"><body><main><h1>Сервис</h1><p>Тарифы от 490 ₽. Оплатить картой.</p>
          <form class="feedback"><input name="email" type="email"><textarea name="message"></textarea></form>
          </main></body></html>`,
        },
        { url: `${SITE}/pricing`, type: 'pricing', html: pricingHtml },
      ],
      null,
    );
    expect(form.data.trust.contacts.kinds).toContain('support_form');
    expect(codes(form)).not.toContain('TRUST.CONTACTS.NOT_FOUND');

    const bundle = run(lumeePages(), bundleOf(LUMEE_BUNDLE));
    expect(bundle.data.trust.contacts.channels).toContainEqual({
      kind: 'support_form',
      source: 'bundle',
      url: `${SITE}/assets/index-hS6SDfKJ.js`,
    });
  });

  it('does not ask for a direct channel when an email is published', () => {
    const result = run(
      [
        {
          url: SEED,
          type: 'home',
          html: lumeeHome('<a href="mailto:help@example.com">help@example.com</a>'),
        },
        { url: `${SITE}/pricing`, type: 'pricing', html: pricingHtml },
      ],
      null,
    );
    expect(result.data.trust.contacts.direct).toBe(true);
    expect(codes(result)).not.toContain('TRUST.CONTACTS.NO_DIRECT_CHANNEL');
  });
});

describe('requisites', () => {
  it('keys the operator finding on registration numbers, not on a company form', () => {
    const result = run(
      [
        { url: SEED, type: 'home', html: lumeeHome('<p>ООО «Люми», все права защищены</p>') },
        { url: `${SITE}/pricing`, type: 'pricing', html: pricingHtml },
        {
          url: `${SITE}/offer`,
          type: 'legal',
          html: '<html lang="ru"><body><main><h1>Оферта</h1><p>ООО «Люми» оказывает услуги.</p></main></body></html>',
        },
      ],
      null,
    );
    expect(result.data.trust.legal_details.state).toBe('detected');
    expect(result.data.trust.registration_ids.state).toBe('not_detected_in_checked_html');
    expect(codes(result)).toContain('TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED');
  });
});

describe('free access', () => {
  const pagesOf = (html: string, rendered: string | null = null) => [
    {
      url: SEED,
      static: extractFromHtml(html),
      rendered: rendered === null ? null : extractFromHtml(rendered),
    },
  ];

  it('reads signup credits from the static page and from the bundle', () => {
    const fromStatic = detectFreeAccess({
      seedUrl: SEED,
      pages: pagesOf(lumeeHome('<p>100 токенов в подарок за регистрацию</p>')),
      bundles: null,
    });
    expect(fromStatic.state).toBe('free_credits_after_signup');
    expect(fromStatic.evidence[0]).toMatchObject({ source: 'static', url: SEED });

    const fromBundle = detectFreeAccess({
      seedUrl: SEED,
      pages: pagesOf(lumeeHome()),
      bundles: bundleOf(LUMEE_BUNDLE),
    });
    expect(fromBundle.state).toBe('free_credits_after_signup');
    expect(fromBundle.evidence[0]?.source).toBe('bundle');
  });

  it('does not confirm «no free trial» while the bundle was not read', () => {
    const unread = detectFreeAccess({ seedUrl: SEED, pages: pagesOf(lumeeHome()), bundles: null });
    expect(unread).toMatchObject({ state: 'not_found_on_checked_pages', absence_confirmed: false });

    const read = detectFreeAccess({
      seedUrl: SEED,
      pages: pagesOf(lumeeHome(), lumeeHome()),
      bundles: bundleOf('export const x=1;'),
    });
    expect(read).toMatchObject({ state: 'not_found_on_checked_pages', absence_confirmed: true });
  });

  it('stores the signal on the site profile', () => {
    const result = run(lumeePages(), bundleOf(LUMEE_BUNDLE));
    expect(result.data.commercial.free_access?.state).toBe('free_credits_after_signup');
  });
});

describe('demo_or_trial gap against the site signals', () => {
  const present: FactorObservation = { state: 'present', evidence: ['trial_text'] };
  const competitorProfile = (domain: string): CompetitorPageProfile => ({
    ...buildPageProfile({
      url: `https://${domain}/`,
      domain,
      isTarget: false,
      role: 'ranking',
      clusterId: 'c1',
      query: 'ии фотосессия',
      rank: 1,
      fetchedAt: null,
      httpStatus: 200,
      fromRendered: false,
      extraction: extractFromHtml(lumeeHome('<p>Попробовать бесплатно</p>')),
    }),
  });
  const competitor = (domain: string): CompetitorCandidate => ({
    version: 'competitor_qualification@1',
    domain,
    kind: 'direct_product_competitor',
    result_kind: 'product_business',
    qualified: true,
    confidence: 0.8,
    score: 8,
    signals: [],
    blockers: [],
    cluster_ids: ['c1'],
    queries: ['ии фотосессия'],
    ranking_urls: [`https://${domain}/`],
    appearances: 3,
    best_rank: 2,
    avg_rank: 3,
    visibility_proxy: 0.8,
    crawled: true,
    evidence_state: 'confirmed',
    business_evidence: 'confirmed',
    comparable: true,
    pages_fetched: 1,
    pages_failed: 0,
    skip_reason: null,
  });
  const domains = ['a.example', 'b.example', 'c.example'];
  const gapsFor = (targets: CompetitorPageProfile[]) =>
    buildCompetitiveGaps({
      clusters: [
        {
          clusterId: 'c1',
          label: 'ии фотосессия',
          targetUrl: SEED,
          queries: [],
          landingMissing: false,
        },
      ],
      targetProfiles: targets,
      competitorProfiles: domains.map(competitorProfile),
      competitors: domains.map(competitor),
    }).filter((gap) => gap.factor === 'demo_or_trial');
  const target = (): CompetitorPageProfile[] => [
    buildPageProfile({
      url: SEED,
      domain: 'lumee.example',
      isTarget: true,
      role: 'ranking',
      clusterId: null,
      query: null,
      rank: null,
      fetchedAt: null,
      httpStatus: 200,
      fromRendered: false,
      extraction: extractFromHtml(lumeeHome()),
    }),
  ];

  it('is a gap on the static profile alone — the false absence being fixed', () => {
    expect(competitorProfile('a.example').commercial.demo_or_trial).toMatchObject({
      state: present.state,
    });
    expect(target()[0]?.commercial.demo_or_trial?.state).toBe('absent');
    expect(gapsFor(target())).toHaveLength(1);
  });

  it('is no gap when the site gives signup credits', () => {
    const pages = [{ url: SEED, static: extractFromHtml(lumeeHome()), rendered: null }];
    const reconciled = applyOwnSiteSignals(target(), {
      freeAccess: detectFreeAccess({ seedUrl: SEED, pages, bundles: bundleOf(LUMEE_BUNDLE) }),
      contactChannels: [],
    });
    expect(reconciled[0]?.commercial.demo_or_trial).toEqual({
      state: 'present',
      evidence: ['free_access_free_credits_after_signup'],
    });
    expect(gapsFor(reconciled)).toEqual([]);
  });

  it('is no gap when the absence of free access was not confirmed', () => {
    const pages = [{ url: SEED, static: extractFromHtml(lumeeHome()), rendered: null }];
    const reconciled = applyOwnSiteSignals(target(), {
      freeAccess: detectFreeAccess({ seedUrl: SEED, pages, bundles: null }),
      contactChannels: [],
    });
    expect(reconciled[0]?.commercial.demo_or_trial?.state).toBe('unknown');
    expect(gapsFor(reconciled)).toEqual([]);
  });

  it('recognises signup credits as the competitor factor too', () => {
    const profile = buildPageProfile({
      url: `${SITE}/signup`,
      domain: 'lumee.example',
      isTarget: true,
      role: 'other',
      clusterId: null,
      query: null,
      rank: null,
      fetchedAt: null,
      httpStatus: 200,
      fromRendered: false,
      extraction: extractFromHtml(lumeeHome('<p>50 токенов в подарок за регистрацию</p>')),
    });
    expect(profile.commercial.demo_or_trial?.evidence).toContain(
      'free_access_free_credits_after_signup',
    );
  });
});
