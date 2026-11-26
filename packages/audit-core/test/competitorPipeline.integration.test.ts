import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ArtifactStore,
  AuditRepository,
  StageRepository,
  openDatabase,
  type Db,
} from '@scanner/persistence';
import { defaultSearchSettings } from '@scanner/config';
import { nullLogger, type ReportRendererPort, type SearchProviderSession } from '@scanner/shared';
import { createAuditCore } from '../src/pipeline.js';

let server: http.Server;
let origin: string;
let port: number;
let dataDir: string;
let db: Db;
let fetchCounts: Record<string, number>;

const fakeRenderer: ReportRendererPort = {
  async renderPdf({ destinationPath }) {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, '%PDF-1.4 stub');
    return destinationPath;
  },
};

/**
 * Every fixture host resolves to the loopback server, so the competitor domains stay
 * genuinely distinct domains while the whole test runs offline. The connection is still
 * pinned by `safeFetch` to the address this returns.
 */
const loopbackLookup = async (): Promise<{ address: string; family: 4 }[]> => [
  { address: '127.0.0.1', family: 4 },
];

const page = (title: string, body: string): string =>
  `<html lang="ru"><head><title>${title}</title><meta name="description" content="${title}"></head><body>${body}</body></html>`;

/** A product competitor: an offer, a price, requirements and limitations, plus its own links. */
const productSite = (name: string): Record<string, string> => ({
  // A business competitor's front page has to exist: CP4 reads it before claiming the
  // *business* competes, not only the page that ranked (CP4 calibration § 1).
  '/': page(
    `${name} — ИИ фотосессия онлайн`,
    `<h1>ИИ фотосессия</h1>
     <script type="application/ld+json">{"@type":"Product","name":"ИИ фотосессия"}</script>
     <form action="/upload"><input type="file" name="photo"><button>Начать бесплатно</button></form>
     <p>Сервис ${name} собирает портреты нейросетью: загрузите десять фотографий и получите готовые образы для соцсетей, резюме и мессенджеров. Пакет из 100 портретов — от 490 ₽, оплата картой.</p>
     <a href="/ai-fotosessiya">ИИ фотосессия</a><a href="/pricing">Тарифы и цены</a>`,
  ),
  '/ai-fotosessiya': page(
    `${name} — ИИ фотосессия онлайн`,
    `<h1>ИИ фотосессия</h1>
     <script type="application/ld+json">{"@type":"Product","name":"ИИ фотосессия"}</script>
     <h2>Как это работает</h2><p>Загружаете фотографии, нейросеть генерирует портреты в разных образах и стилях для соцсетей и резюме.</p>
     <h2>Требования к фото</h2><p>Нужно 10 фотографий, формат jpg или png, минимальное разрешение 512 пикселей.</p>
     <h2>Ограничения</h2><p>Нельзя загружать чужие фотографии, лимит — 3 генерации в сутки.</p>
     <h2>Тарифы</h2><p>Пакет из 100 портретов — от 490 ₽. Оформить заказ можно онлайн.</p>
     <h2>Частые вопросы</h2><p>Собрали ответы на вопросы клиентов о сроках и качестве.</p>
     <p>ООО «${name}», ИНН 7700000000. Написать нам: help@${name}.test</p>
     <a href="/pricing">Тарифы и цены</a>
     <a href="/oferta">Публичная оферта</a>
     <a href="/kontakty">Контакты и поддержка</a>
     <a href="/otzyvy">Отзывы клиентов</a>
     <a href="/blog/post-1">Блог</a>
     <a href="/start">Попробовать бесплатно</a>`,
  ),
  '/pricing': page(
    `${name} — тарифы`,
    `<h1>Тарифы</h1><p>Стартовый — 490 ₽, расширенный — 1 200 ₽. Способы оплаты: Visa, Mastercard, МИР.</p>`,
  ),
  '/oferta': page(
    `${name} — оферта`,
    `<h1>Публичная оферта</h1><p>Условия оказания услуг, возврат денег в течение 14 дней. ИНН 7700000000.</p>`,
  ),
  '/kontakty': page(
    `${name} — контакты`,
    `<h1>Контакты</h1><p>Служба поддержки: help@${name}.test, +7 495 000 00 00.</p>`,
  ),
  '/otzyvy': page(
    `${name} — отзывы`,
    `<h1>Отзывы клиентов</h1><p>Оценка 4.8 из 5 по отзывам пользователей сервиса.</p>`,
  ),
  '/blog/post-1': page(`${name} — блог`, `<h1>Заметка</h1><p>Текст заметки.</p>`),
  '/start': page(`${name} — начать`, `<h1>Начать</h1><p>Форма загрузки.</p>`),
});

const contentSite: Record<string, string> = {
  '/articles/9001/': page(
    'Как работает ИИ фотосессия: разбор',
    `<h1>Как работает ИИ фотосессия</h1>
     <script type="application/ld+json">{"@type":"NewsArticle","headline":"Как работает ИИ фотосессия"}</script>
     <p>Редакция разбирает, как устроены нейросети для портретов. Читайте подробный обзор технологий и историю развития генеративных моделей.</p>
     <a href="/articles/9002/">Ещё статья</a>`,
  ),
};

const targetSite: Record<string, string> = {
  '/': page(
    'Фикстура — ИИ фотосессия и генерация фото',
    `<h1>ИИ фотосессия</h1>
     <p>Сервис делает фотосессию нейросетью: загрузите снимки и получите набор портретов в разных образах. Мы работаем онлайн, без студии и фотографа, и подходим тем, кому нужны аккуратные снимки для профиля быстро.</p>
     <p>Кроме портретов сервис умеет оживлять старые снимки и собирать короткие видео из фотографий.</p>
     <a href="/ai-fotosessiya">ИИ фотосессия</a><a href="/video">Генерация видео</a>`,
  ),
  '/ai-fotosessiya': page(
    'ИИ фотосессия онлайн',
    `<h1>ИИ фотосессия</h1>
     <h2>Как это работает</h2>
     <p>Загрузите свои фотографии в личном кабинете и получите готовые портреты, сгенерированные нейросетью в выбранном стиле. Подойдёт для соцсетей, резюме и мессенджеров: мы собираем несколько образов сразу, чтобы можно было выбрать понравившийся. Обработка занимает от нескольких минут до часа в зависимости от загрузки серверов.</p>
     <h2>Что получится</h2>
     <p>Готовые портреты приходят в личный кабинет, откуда их можно скачать по одному или целым архивом. Мы храним результаты и позволяем вернуться к ним позже.</p>`,
  ),
  '/video': page(
    'Генерация видео нейросетью',
    `<h1>Генерация видео</h1>
     <p>Соберите короткое видео из загруженных фотографий: сервис подберёт переходы и музыку, а результат можно скачать в вертикальном или горизонтальном формате для соцсетей.</p>`,
  ),
};

const siteFor = (host: string): Record<string, string> | null => {
  if (host.startsWith('alpha.test')) return productSite('alpha');
  if (host.startsWith('beta.test')) return productSite('beta');
  if (host.startsWith('journal.test')) return contentSite;
  if (host.startsWith('127.0.0.1')) return targetSite;
  return null;
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const host = req.headers.host ?? '';
    const url = (req.url ?? '/').split('?')[0]!;
    fetchCounts[`${host.split(':')[0]}${url}`] =
      (fetchCounts[`${host.split(':')[0]}${url}`] ?? 0) + 1;

    if (url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }

    const site = siteFor(host);
    const body = site?.[url];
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
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp4-pipe-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));
  fetchCounts = {};
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const serpDocuments = () => [
  {
    rank: 1,
    url: `http://alpha.test:${port}/ai-fotosessiya`,
    domain: 'alpha.test',
    title: 'ИИ фотосессия онлайн — тарифы',
    snippet: 'Онлайн-сервис. Тариф от 490 ₽, оформить заказ онлайн.',
  },
  {
    rank: 2,
    url: `http://alpha.test:${port}/pricing`,
    domain: 'alpha.test',
    title: 'ИИ фотосессия — тарифы',
    snippet: 'Стоимость фотосессии, подписка и оплата картой.',
  },
  {
    rank: 3,
    url: `http://beta.test:${port}/ai-fotosessiya`,
    domain: 'beta.test',
    title: 'Нейросеть для фотосессии — купить',
    snippet: 'Заказать ИИ фотосессию, тариф от 590 ₽.',
  },
  {
    rank: 4,
    url: `http://beta.test:${port}/pricing`,
    domain: 'beta.test',
    title: 'Нейросеть для фотосессии — стоимость',
    snippet: 'Подписка и тарифы на генерацию портретов.',
  },
  {
    rank: 5,
    url: `http://journal.test:${port}/articles/9001/`,
    domain: 'journal.test',
    title: 'Как работает ИИ фотосессия: разбор',
    snippet: 'Читайте обзор редакции о генеративных нейросетях.',
  },
  {
    rank: 6,
    url: `http://journal.test:${port}/articles/9002/`,
    domain: 'journal.test',
    title: 'История генеративных моделей',
    snippet: 'Редакция рассказывает, как развивались нейросети.',
  },
  {
    rank: 7,
    url: 'https://yandex.ru/images/search?text=ии+фотосессия',
    domain: 'yandex.ru',
    title: 'ИИ фотосессия — картинки',
    snippet: null,
  },
  {
    rank: 8,
    url: `${origin}/ai-fotosessiya`,
    domain: `127.0.0.1:${port}`,
    title: 'ИИ фотосессия онлайн',
    snippet: 'Сервис делает фотосессию нейросетью.',
  },
];

const fakeSession = (): SearchProviderSession => {
  const usage: SearchProviderSession['usage'] = {
    record: () => undefined,
    totals: () => [],
    estimatedCostUsd: () => 0,
    estimatedCostRub: () => 0,
    pricingSnapshotVersion: 'yandex_pricing@test',
  };

  const budget: SearchProviderSession['budget'] = {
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
  };

  return {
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
            { phrase: 'нейросеть фотосессия', count: 5_400, association: false },
            { phrase: 'сделать ии фотосессию', count: 2_300, association: false },
          ],
          cacheHit: false,
          collectedAt: '2026-09-08T09:00:00.000Z',
          latencyMs: 100,
        };
      },
      async getDynamics(request) {
        return {
          phrase: request.phrase,
          period: request.period,
          points: [],
          cacheHit: false,
          collectedAt: '2026-09-08T09:00:00.000Z',
          latencyMs: 20,
        };
      },
      async getRegionDistribution(request) {
        return {
          phrase: request.phrase,
          regions: [],
          cacheHit: false,
          collectedAt: '2026-09-08T09:00:00.000Z',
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
          depthChecked: 8,
          raw: '<yandexsearch/>',
          cacheHit: false,
          collectedAt: '2026-09-08T09:05:00.000Z',
          latencyMs: 300,
        };
      },
      async searchBatch(requests) {
        return await Promise.allSettled(requests.map((request) => this.search(request)));
      },
    },
    llm: null,
    usage,
    budget,
    unavailableReason: null,
  };
};

const makeCore = (session: SearchProviderSession | null) =>
  createAuditCore({
    audits: new AuditRepository(db),
    stages: new StageRepository(db),
    artifacts: new ArtifactStore(dataDir),
    reportRenderer: fakeRenderer,
    createPageRenderer: () => null,
    logger: nullLogger,
    appVersion: '0.1.0-test',
    guard: { allowPrivateTargets: true },
    fetchOptions: { allowPrivateTargets: true, lookup: loopbackLookup },
    createSearchSession: () => session,
  });

const run = () =>
  makeCore(fakeSession()).runAudit({
    inputUrl: `${origin}/`,
    searchSettings: defaultSearchSettings,
  });

describe('CP4 competitor pipeline', () => {
  it('qualifies the product domains and keeps the article site out of the comparison', async () => {
    const outcome = await run();
    const data = outcome.result.competitor_intelligence.data;

    expect(outcome.result.competitor_intelligence.status).not.toBe('not_analyzed');
    expect(data).not.toBeNull();

    const qualified = data!.candidates.filter((candidate) => candidate.qualified);
    expect(qualified.map((candidate) => candidate.domain).sort()).toEqual([
      'alpha.test',
      'beta.test',
    ]);

    const journal = data!.candidates.find((candidate) => candidate.domain === 'journal.test');
    expect(journal?.qualified).toBe(false);
    expect(journal?.kind).toBe('content_competitor');

    const engine = data!.candidates.find((candidate) => candidate.domain === 'yandex.ru');
    expect(engine?.qualified).toBe(false);
  });

  it('never treats the audited site as its own competitor', async () => {
    const outcome = await run();
    const data = outcome.result.competitor_intelligence.data!;
    expect(data.candidates.map((candidate) => candidate.domain)).not.toContain('127.0.0.1');
  });

  it('downloads competitor pages through the guarded transport and stays inside the budget', async () => {
    const outcome = await run();
    const data = outcome.result.competitor_intelligence.data!;

    expect(data.budget.total_pages_fetched).toBeGreaterThan(0);
    expect(data.budget.total_pages_fetched).toBeLessThanOrEqual(data.budget.total_pages_allowed);
    for (const candidate of data.candidates) {
      expect(candidate.pages_fetched).toBeLessThanOrEqual(data.budget.pages_per_domain_allowed);
    }
    // robots.txt of each competitor was read before its pages were.
    expect(fetchCounts['alpha.test/robots.txt']).toBeGreaterThan(0);
    // The article site was never crawled: it is SERP evidence, not a benchmark.
    expect(fetchCounts['journal.test/articles/9001/']).toBeUndefined();
  });

  it('follows only the linked pages the comparison needs', async () => {
    await run();
    expect(fetchCounts['alpha.test/pricing']).toBe(1);
    expect(fetchCounts['alpha.test/oferta']).toBe(1);
    // A blog post carries no comparable fact and is never requested.
    expect(fetchCounts['alpha.test/blog/post-1']).toBeUndefined();
  });

  it('states the gaps as counted comparisons with evidence URLs', async () => {
    const outcome = await run();
    const data = outcome.result.competitor_intelligence.data!;

    expect(data.gaps.length).toBeGreaterThan(0);
    for (const gap of data.gaps) {
      expect(gap.competitor_count).toBeGreaterThanOrEqual(2);
      expect(gap.competitor_present).toBeLessThanOrEqual(gap.competitor_count);
      expect(gap.target_state).toBe('absent');
      if (gap.competitor_present > 0) expect(gap.evidence_urls.length).toBeGreaterThan(0);
    }

    const pricing = data.gaps.find((gap) => gap.factor === 'public_pricing');
    expect(pricing?.dimension).toBe('commercial');
    expect(pricing?.competitor_present).toBe(2);
  });

  it('classifies every result of the checked pages and reports the breakdown', async () => {
    const outcome = await run();
    const data = outcome.result.competitor_intelligence.data!;

    expect(data.summary.serp_results_classified).toBeGreaterThan(0);
    expect(data.summary.kind_counts.search_engine_owned).toBeGreaterThan(0);
    expect(data.representative_queries.length).toBeGreaterThan(0);
    expect(data.representative_queries.every((entry) => entry.source === 'cp3_serp')).toBe(true);
  });

  it('classifies every competitor page it read and counts the types it may compare inside', async () => {
    const outcome = await run();
    const data = outcome.result.competitor_intelligence.data!;

    const readable = data.competitor_profiles.filter(
      (profile) => profile.error_code === null && profile.text_chars >= 200,
    );
    expect(readable.length).toBeGreaterThan(0);

    // Every page carries a verdict, and the per-type counters are exactly the readable pages
    // — a page the crawl could not open must not appear in a denominator (R5).
    const counted = Object.values(data.summary.pages_by_type).reduce((sum, n) => sum + n, 0);
    expect(counted).toBe(readable.length);

    for (const gap of data.gaps) {
      if (gap.page_type === null) {
        expect(gap.provenance.page_type_scope).toBe('mixed');
        continue;
      }
      expect(gap.provenance.page_type_scope).toBe('page_type');
      expect(gap.competitor_count).toBeLessThanOrEqual(
        data.summary.pages_by_type[gap.page_type] ?? 0,
      );
    }

    // A distribution is only printed where enough pages of one type, across enough domains,
    // were actually read.
    for (const benchmark of data.content_benchmarks) {
      expect(benchmark.pages_measured).toBeGreaterThanOrEqual(3);
      expect(benchmark.domains.length).toBeGreaterThanOrEqual(2);
      expect(benchmark.page_type).not.toBe('unknown');
    }
  });

  it('leaves the rest of the audit untouched and stays schema-valid on disk', async () => {
    const outcome = await run();
    expect(outcome.result.search_intelligence.status).not.toBe('not_analyzed');
    expect(outcome.result.technical.status).not.toBe('not_analyzed');

    const store = new ArtifactStore(dataDir);
    const reopened = store.readAuditResult(outcome.auditId);
    expect(reopened.competitor_intelligence.data?.candidates.length).toBe(
      outcome.result.competitor_intelligence.data?.candidates.length,
    );
  });

  it('reports the competitor section as not analyzed when there is no provider at all', async () => {
    const outcome = await makeCore(null).runAudit({ inputUrl: `${origin}/` });
    expect(outcome.result.competitor_intelligence.status).toBe('not_analyzed');
    expect(outcome.result.competitor_intelligence.data).toBeNull();
    expect(outcome.result.technical.status).not.toBe('not_analyzed');
  });
});
