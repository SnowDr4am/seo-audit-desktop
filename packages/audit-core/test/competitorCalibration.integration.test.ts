import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ArtifactStore,
  AuditRepository,
  StageRepository,
  openDatabase,
  type Db,
} from '@scanner/persistence';
import { defaultSearchSettings, getCompetitorBudget } from '@scanner/config';
import type { CompetitorIntelligenceData } from '@scanner/report-schema';
import {
  nullLogger,
  type PageRendererPort,
  type ReportRendererPort,
  type SearchProviderSession,
} from '@scanner/shared';
import { createAuditCore } from '../src/pipeline.js';

let server: http.Server;
let origin: string;
let port: number;
let dataDir: string;
let db: Db;
let data: CompetitorIntelligenceData;
let renderCalls: string[];
let auditId: string;

const fakeRenderer: ReportRendererPort = {
  async renderPdf({ destinationPath }) {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, '%PDF-1.4 stub');
    return destinationPath;
  },
};

const loopbackLookup = async (): Promise<{ address: string; family: 4 }[]> => [
  { address: '127.0.0.1', family: 4 },
];

const page = (title: string, body: string): string =>
  `<html lang="ru"><head><title>${title}</title><meta name="description" content="${title}"></head><body>${body}</body></html>`;

const productBody = (name: string): string =>
  `<h1>ИИ фотосессия</h1>
   <script type="application/ld+json">{"@type":"Product","name":"ИИ фотосессия"}</script>
   <form action="/upload"><input type="file" name="photo"><button>Начать бесплатно</button></form>
   <h2>Как это работает</h2><p>Загружаете фотографии, нейросеть собирает портреты в разных образах для соцсетей, резюме и мессенджеров. Обработка занимает несколько минут.</p>
   <h2>Требования к фото</h2><p>Нужно 10 снимков в формате jpg или png, минимальное разрешение 512 пикселей.</p>
   <h2>Тарифы</h2><p>Пакет из 100 портретов — от 490 ₽, оплата картой.</p>
   <p>ООО «${name}», ИНН 7700000000. Написать нам: help@${name}.test</p>
   <a href="/pricing">Тарифы и цены</a><a href="/kontakty">Контакты и поддержка</a>`;

/** A full product site: its front page sells the thing its ranking page is about. */
const productSite = (name: string): Record<string, string> => ({
  '/': page(`${name} — ИИ фотосессия онлайн`, productBody(name)),
  '/ai-fotosessiya': page(`${name} — ИИ фотосессия онлайн`, productBody(name)),
  '/pricing': page(
    `${name} — тарифы`,
    `<h1>Тарифы</h1><p>Стартовый — 490 ₽, расширенный — 1 200 ₽. Способы оплаты: Visa, Mastercard, МИР. Возврат денег в течение 14 дней по запросу в поддержку.</p>`,
  ),
  '/kontakty': page(
    `${name} — контакты`,
    `<h1>Контакты</h1><p>Служба поддержки: help@${name}.test, +7 495 000 00 00. Пишите нам в любое время, отвечаем в течение суток.</p>`,
  ),
});

/**
 * A dictionary that bolted an image generator onto one section. The section competes; the
 * business does not (CP4 calibration § 1).
 */
const sectionSite: Record<string, string> = {
  '/': page(
    'Словарь — значения слов и синонимы',
    `<h1>Словарь</h1>
     <script type="application/ld+json">{"@type":"DefinedTermSet","name":"Словарь"}</script>
     <p>Толковый словарь русского языка: значение слова, синонимы, антонимы и примеры употребления в живой речи. В базе более двухсот тысяч словарных статей с разбором по составу, ударениями и пометами о стилистической окраске.</p>
     <p>Словарные статьи составлены по академическим источникам и обновляются редакцией. Для каждого слова показаны родственные формы, устойчивые сочетания и цитаты из литературы.</p>
     <a href="/image-generator">Генератор изображений</a>`,
  ),
  '/image-generator': page(
    'Генератор изображений — сгенерировать картинку',
    `<h1>Генератор изображений</h1>
     <form action="/gen"><input name="prompt"><button>Создать</button></form>
     <h2>Как это работает</h2><p>Опишите картинку словами, и нейросеть сгенерирует изображение онлайн бесплатно. Готовый файл можно скачать сразу же.</p>
     <h2>Требования к фото</h2><p>Поддерживаются форматы jpg и png, максимальный размер файла — 10 мегабайт.</p>
     <a href="/pricing">Тарифы</a>`,
  ),
  '/pricing': page(
    'Словарь — тарифы',
    `<h1>Тарифы</h1><p>Подписка на словарь — 299 ₽ в месяц, оплата картой любого банка.</p>`,
  ),
};

/** Empty without JavaScript; the rendered DOM is the real page (CP4 calibration § 3). */
const spaShell = page(
  'Генерация фото нейросетью — приложение',
  '<div id="root"></div><script src="/app.js"></script>',
);

const spaRendered = page(
  'Генерация фото нейросетью — приложение',
  productBody('spa').replace('ООО «spa»', 'ООО «Спа»'),
);

const spaSite: Record<string, string> = {
  '/': page('Спа — генерация фото нейросетью', productBody('spa')),
  '/app/create': spaShell,
};

const targetSite: Record<string, string> = {
  '/': page(
    'Фикстура — ИИ фотосессия',
    `<h1>ИИ фотосессия</h1>
     <p>Сервис делает фотосессию нейросетью: загрузите снимки и получите набор портретов в разных образах. Работаем онлайн, без студии и фотографа, подходит тем, кому нужны аккуратные снимки для профиля.</p>
     <a href="/ai-fotosessiya">ИИ фотосессия</a>`,
  ),
  '/ai-fotosessiya': page(
    'ИИ фотосессия онлайн',
    `<h1>ИИ фотосессия</h1>
     <h2>Как это работает</h2>
     <p>Загрузите свои фотографии в личном кабинете и получите готовые портреты, сгенерированные нейросетью в выбранном стиле. Подойдёт для соцсетей, резюме и мессенджеров: мы собираем несколько образов сразу, чтобы можно было выбрать понравившийся.</p>
     <h2>Что получится</h2>
     <p>Готовые портреты приходят в личный кабинет, откуда их можно скачать по одному или архивом. Мы храним результаты и позволяем вернуться к ним позже.</p>`,
  ),
};

const siteFor = (host: string): Record<string, string> | null => {
  if (host.startsWith('alpha.test')) return productSite('alpha');
  if (host.startsWith('beta.test')) return productSite('beta');
  if (host.startsWith('lexicon.test')) return sectionSite;
  if (host.startsWith('spa.test')) return spaSite;
  if (host.startsWith('127.0.0.1')) return targetSite;
  return null;
};

const serpDocuments = () => {
  const entry = (rank: number, host: string, urlPath: string, title: string, snippet: string) => ({
    rank,
    url: `http://${host}:${port}${urlPath}`,
    domain: host,
    title,
    snippet,
  });
  return [
    entry(1, 'alpha.test', '/ai-fotosessiya', 'ИИ фотосессия онлайн — тарифы', 'Тариф от 490 ₽.'),
    entry(2, 'alpha.test', '/pricing', 'ИИ фотосессия — тарифы', 'Стоимость и оплата картой.'),
    entry(3, 'beta.test', '/ai-fotosessiya', 'Нейросеть для фотосессии', 'Заказать, от 590 ₽.'),
    entry(4, 'beta.test', '/pricing', 'Нейросеть для фотосессии — цены', 'Тарифы и подписка.'),
    entry(
      5,
      'lexicon.test',
      '/image-generator',
      'Генератор изображений',
      'Создайте картинку онлайн.',
    ),
    entry(
      6,
      'lexicon.test',
      '/image-generator',
      'Генератор изображений онлайн',
      'Сгенерировать картинку.',
    ),
    entry(7, 'spa.test', '/app/create', 'Генерация фото нейросетью', 'Создайте фото онлайн.'),
    entry(8, 'spa.test', '/app/create', 'Приложение для генерации фото', 'Загрузите фото.'),
    entry(9, 'locked.test', '/ai', 'ИИ фотосессия — сервис', 'Тариф от 390 ₽, оформить заказ.'),
    entry(10, 'locked.test', '/ai', 'ИИ фотосессия онлайн', 'Заказать фотосессию нейросетью.'),
    {
      rank: 11,
      url: `${origin}/ai-fotosessiya`,
      domain: `127.0.0.1:${port}`,
      title: 'ИИ фотосессия онлайн',
      snippet: 'Сервис делает фотосессию нейросетью.',
    },
  ];
};

const fakeSession = (): SearchProviderSession => ({
  demand: {
    meta: { id: 'fake-wordstat', label: 'Fake', apiVersion: 'v1' },
    frequencyMetric: 'wordstat_30d',
    async expandSeed(request) {
      return {
        phrase: request.phrase,
        totalCount: 12_000,
        phrases: [
          { phrase: 'ии фотосессия', count: 46_770, association: false },
          { phrase: 'ии фотосессия онлайн', count: 8_100, association: false },
          { phrase: 'заказать ии фотосессию', count: 5_400, association: false },
          { phrase: 'ии фотосессия цена', count: 3_200, association: false },
          { phrase: 'сделать ии фотосессию онлайн', count: 2_100, association: false },
        ],
        cacheHit: false,
        collectedAt: '2026-09-09T09:00:00.000Z',
        latencyMs: 100,
      };
    },
    async getDynamics(request) {
      return {
        phrase: request.phrase,
        period: request.period,
        points: [],
        cacheHit: false,
        collectedAt: '2026-09-09T09:00:00.000Z',
        latencyMs: 20,
      };
    },
    async getRegionDistribution(request) {
      return {
        phrase: request.phrase,
        regions: [],
        cacheHit: false,
        collectedAt: '2026-09-09T09:00:00.000Z',
        latencyMs: 20,
      };
    },
    async getRegions() {
      return [];
    },
  },
  serp: {
    meta: { id: 'fake-serp', label: 'Fake', apiVersion: 'v1' },
    maxDepth: 50,
    supportsDeferred: false,
    async search(request) {
      return {
        query: request.query,
        mode: 'sync',
        documents: serpDocuments(),
        foundTotal: 1200,
        depthChecked: 11,
        raw: '<yandexsearch/>',
        cacheHit: false,
        collectedAt: '2026-09-09T09:05:00.000Z',
        latencyMs: 300,
      };
    },
    async searchBatch(requests) {
      return await Promise.allSettled(requests.map((request) => this.search(request)));
    },
  },
  llm: null,
  usage: {
    record: () => undefined,
    totals: () => [],
    estimatedCostUsd: () => 0,
    estimatedCostRub: () => 0,
    pricingSnapshotVersion: 'yandex_pricing@test',
  },
  budget: {
    allows: () => true,
    consume: () => undefined,
    remaining: () => 100,
    note: () => undefined,
    state: () => ({
      callsUsed: {},
      costUsd: 0,
      elapsedMs: 0,
      limitReached: false,
      stoppedBy: [],
    }),
  },
  unavailableReason: null,
});

beforeAll(async () => {
  renderCalls = [];
  server = http.createServer((req, res) => {
    const host = req.headers.host ?? '';
    const url = (req.url ?? '/').split('?')[0]!;

    if (host.startsWith('locked.test')) {
      res.writeHead(401, { 'content-type': 'text/plain' });
      res.end('unauthorized');
      return;
    }
    if (url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }

    const body = siteFor(host)?.[url];
    if (body === undefined) {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<html><body>404</body></html>');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp4-cal-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));

  /** Stands in for Chromium: the only page it actually fills in is the JavaScript shell. */
  const renderer: PageRendererPort = {
    async render(url: string) {
      renderCalls.push(url);
      const parsed = new URL(url);
      const host = `${parsed.hostname}:${parsed.port}`;
      const html =
        host.startsWith('spa.test') && parsed.pathname === '/app/create'
          ? spaRendered
          : (siteFor(host)?.[parsed.pathname] ?? '');
      return {
        url,
        finalUrl: url,
        status: 200,
        html,
        durationMs: 5,
        startedAt: '2026-09-09T09:20:00.000Z',
        completedAt: '2026-09-09T09:20:01.000Z',
        blockedRequests: 0,
      };
    },
    async close() {
      return;
    },
  };

  const core = createAuditCore({
    audits: new AuditRepository(db),
    stages: new StageRepository(db),
    artifacts: new ArtifactStore(dataDir),
    reportRenderer: fakeRenderer,
    createPageRenderer: () => renderer,
    logger: nullLogger,
    appVersion: '0.1.0-test',
    guard: { allowPrivateTargets: true },
    fetchOptions: { allowPrivateTargets: true, lookup: loopbackLookup },
    createSearchSession: () => fakeSession(),
  });

  const outcome = await core.runAudit({
    inputUrl: `${origin}/`,
    searchSettings: defaultSearchSettings,
  });
  auditId = outcome.auditId;
  data = outcome.result.competitor_intelligence.data!;
}, 120_000);

afterAll(async () => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const candidateFor = (domain: string) =>
  data.candidates.find((candidate) => candidate.domain === domain);

describe('CP4 calibration: a section is not a business', () => {
  it('confirms a product site whose own front page sells the thing', () => {
    const alpha = candidateFor('alpha.test');
    expect(alpha?.business_evidence).toBe('confirmed');
    expect(alpha?.kind).toMatch(/product_competitor$/);
    expect(alpha?.comparable).toBe(true);
  });

  it('keeps a tool page on an unrelated business out of the business competitor set', () => {
    const lexicon = candidateFor('lexicon.test');
    expect(lexicon?.kind).toBe('competing_tool_or_section');
    expect(lexicon?.business_evidence).toBe('section_only');
    expect(lexicon?.blockers).toContain('business_root_is_not_product');
    // The page still competes, so it is kept and comparable on intent and content.
    expect(lexicon?.comparable).toBe(true);
    expect(lexicon?.qualified).toBe(true);
  });

  it('reads the domain root exactly once per competitor', () => {
    const roots = data.competitor_profiles.filter((profile) => profile.role === 'home');
    expect(roots.length).toBeGreaterThan(0);
    expect(new Set(roots.map((profile) => profile.domain)).size).toBe(roots.length);
  });

  it('never spends further pages on a domain whose business was not confirmed', () => {
    const lexicon = candidateFor('lexicon.test')!;
    // The ranking page and the front page, and nothing else.
    expect(lexicon.pages_fetched).toBeLessThanOrEqual(2);
    expect(
      data.competitor_profiles.filter(
        (profile) => profile.domain === 'lexicon.test' && profile.role === 'pricing',
      ),
    ).toHaveLength(0);
  });
});

describe('CP4 calibration: an unreadable domain is not a failing domain', () => {
  it('keeps a 401 domain as a candidate and out of every comparison', () => {
    const locked = candidateFor('locked.test');
    // It is still in the audit as SERP evidence — its presence was never in doubt.
    expect(locked).toBeDefined();
    expect(locked?.appearances).toBeGreaterThan(0);
    expect(locked?.evidence_state).toBe('inaccessible');
    expect(locked?.comparable).toBe(false);
    expect(locked?.blockers).toContain('page_inaccessible');
    expect(locked?.skip_reason).toBe('HTTP_401');
  });

  it('never counts it in a gap denominator', () => {
    for (const gap of data.gaps) {
      expect(gap.competitor_domains).not.toContain('locked.test');
    }
    expect(data.summary.inaccessible).toBeGreaterThan(0);
  });
});

describe('CP4 calibration: a JavaScript-only product is rendered, not dismissed', () => {
  it('rescues the empty ranking page with a budgeted render', () => {
    const spa = candidateFor('spa.test');
    expect(renderCalls.some((url) => url.includes('/app/create'))).toBe(true);
    expect(spa?.comparable).toBe(true);
    expect(spa?.blockers).not.toContain('page_signals_contradict');

    const ranking = data.competitor_profiles.find(
      (profile) => profile.domain === 'spa.test' && profile.role === 'ranking',
    );
    expect(ranking?.from_rendered).toBe(true);
    expect(ranking?.text_chars).toBeGreaterThan(200);
  });

  it('stays inside the render budget and reports what it spent', () => {
    const allowed = getCompetitorBudget('quick').maxRenderedCompetitorProbes;
    expect(data.budget.rendered_probes_allowed).toBe(allowed);
    expect(data.budget.rendered_probes_used).toBeGreaterThan(0);
    expect(data.budget.rendered_probes_used).toBeLessThanOrEqual(allowed);
  });
});

describe('CP4 calibration: denominators and dedup', () => {
  it('counts only competitors whose pages were actually read', () => {
    const comparable = new Set(
      data.candidates.filter((candidate) => candidate.comparable).map((c) => c.domain),
    );
    for (const gap of data.gaps) {
      for (const domain of gap.competitor_domains) expect(comparable.has(domain)).toBe(true);
      expect(gap.competitor_count).toBeLessThanOrEqual(comparable.size);
      expect(gap.competitor_present).toBeLessThanOrEqual(gap.competitor_count);
    }
  });

  it('measures commercial and trust factors over business competitors alone', () => {
    const business = new Set(
      data.candidates
        .filter(
          (candidate) =>
            candidate.comparable &&
            (candidate.kind === 'direct_product_competitor' ||
              candidate.kind === 'adjacent_product_competitor'),
        )
        .map((candidate) => candidate.domain),
    );
    for (const gap of data.gaps) {
      if (gap.provenance.scope !== 'domain') continue;
      for (const domain of gap.competitor_domains) expect(business.has(domain)).toBe(true);
    }
  });

  it('states each observation once and keeps its provenance', () => {
    const keys = data.gaps.map(
      (gap) => `${gap.dimension}|${gap.factor}|${gap.target_state}|${gap.target_url ?? ''}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const gap of data.gaps) {
      expect(gap.cluster_ids.length).toBeGreaterThan(0);
      expect(gap.provenance.merged_observations).toBeGreaterThanOrEqual(1);
      expect(gap.cluster_ids.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('stays inside the competitor budgets', () => {
    const budget = getCompetitorBudget('quick');
    expect(data.budget.total_pages_fetched).toBeLessThanOrEqual(budget.maxTotalPages);
    for (const candidate of data.candidates) {
      expect(candidate.pages_fetched).toBeLessThanOrEqual(budget.maxPagesPerDomain);
    }
  });

  it('stays schema-valid on disk with the new fields', () => {
    const reopened = new ArtifactStore(dataDir).readAuditResult(auditId);
    const stored = reopened.competitor_intelligence.data!;
    expect(stored.candidates.some((candidate) => candidate.evidence_state === 'inaccessible')).toBe(
      true,
    );
    expect(
      stored.candidates.some((candidate) => candidate.kind === 'competing_tool_or_section'),
    ).toBe(true);
  });
});
