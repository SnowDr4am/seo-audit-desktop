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
} from '@scanner/persistence';
import { parseAuditResult } from '@scanner/report-schema';
import {
  AppError,
  nullLogger,
  type LabPerformanceMeasurement,
  type PageRendererPort,
  type PerformanceProviders,
  type ReportRendererPort,
} from '@scanner/shared';
import type { Db } from '@scanner/persistence';
import { createAuditCore } from '../src/pipeline.js';

let server: http.Server;
let origin: string;
let dataDir: string;
let db: Db;

const renderedPdfs: string[] = [];

// PDF rendering has its own integration test; here it is a port double so the pipeline
// assertions stay about the pipeline (ARCHITECTURE.md § 4).
const fakeRenderer: ReportRendererPort = {
  async renderPdf({ destinationPath }) {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, '%PDF-1.4 stub');
    renderedPdfs.push(destinationPath);
    return destinationPath;
  },
};

const failingRenderer: ReportRendererPort = {
  async renderPdf() {
    throw new Error('chromium is missing');
  },
};

const page = (body: string): string =>
  `<html lang="ru"><head><title>Фикстура</title>${body}</html>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;

    if (url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`User-agent: *\nDisallow: /private\nSitemap: ${origin}/sitemap.xml\n`);
      return;
    }
    if (url === '/sitemap.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(
        `<?xml version="1.0"?><urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/orphan</loc></url><url><loc>${origin}/gone</loc></url></urlset>`,
      );
      return;
    }
    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        page(
          `<link rel="canonical" href="${origin}/"><meta name="description" content="Описание главной"></head><body><h1>Заголовок фикстуры</h1><p>Текст страницы для подсчёта.</p><a href="/about">О нас</a><a href="/dup">Дубль</a><a href="/private">Закрыто</a><a href="/broken">Битая</a><a href="https://example.com/">Внешняя</a></body>`,
        ),
      );
      return;
    }
    if (url === '/about' || url === '/dup') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page('</head><body><p>Одинаковый текст на двух страницах.</p></body>'));
      return;
    }
    if (url === '/orphan') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page('</head><body><h1>Из sitemap</h1><p>Текст.</p></body>'));
      return;
    }
    if (url === '/private') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page('</head><body><h1>Приватно</h1></body>'));
      return;
    }
    if (url === '/moved') {
      res.writeHead(301, { location: '/' });
      res.end();
      return;
    }
    if (url === '/gone') {
      res.writeHead(410, { 'content-type': 'text/html' });
      res.end('gone');
      return;
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end('nope');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-core-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));
  renderedPdfs.length = 0;
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const makeCore = (
  renderer: ReportRendererPort = fakeRenderer,
  pageRenderer: (() => PageRendererPort | null) | undefined = () => null,
) =>
  createAuditCore({
    audits: new AuditRepository(db),
    stages: new StageRepository(db),
    artifacts: new ArtifactStore(dataDir),
    reportRenderer: renderer,
    ...(pageRenderer === undefined ? {} : { createPageRenderer: pageRenderer }),
    logger: nullLogger,
    appVersion: '0.1.0-test',
    guard: { allowPrivateTargets: true },
    fetchOptions: { allowPrivateTargets: true },
  });

describe('CP1 audit pipeline', () => {
  it('crawls beyond the entry URL and persists a schema-valid AuditResult', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.page_inventory.pages.length).toBeGreaterThan(3);
    expect(outcome.result.target.http_status).toBe(200);

    const home = outcome.result.page_inventory.pages.find(
      (candidate) => candidate.normalized_url === `${origin}/`,
    );
    expect(home?.raw?.title).toBe('Фикстура');
    expect(home?.raw?.h1).toBe('Заголовок фикстуры');
    expect(home?.canonical.state).toBe('self');
    expect(outcome.pdfPath).not.toBeNull();

    const stored = new ArtifactStore(dataDir).readAuditResult(outcome.auditId);
    expect(() => parseAuditResult(stored)).not.toThrow();
    expect(stored.audit_id).toBe(outcome.auditId);
  });

  it('analyzes robots.txt and the declared sitemap', async () => {
    const technical = (await makeCore().runAudit({ inputUrl: `${origin}/` })).result.technical;

    expect(technical.status).not.toBe('not_implemented');
    expect(technical.data?.robots.available).toBe(true);
    expect(technical.data?.robots.sitemap_declarations).toEqual([`${origin}/sitemap.xml`]);
    expect(technical.data?.sitemaps.total_urls).toBe(3);
  });

  it('respects a robots Disallow instead of crawling the URL', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });

    const blocked = outcome.result.page_inventory.pages.find((candidate) =>
      candidate.normalized_url.endsWith('/private'),
    );
    expect(blocked?.robots.state).toBe('disallowed');
    expect(blocked?.raw).toBeNull();
    expect(blocked?.indexable.value).toBe(false);
  });

  it('records crawl depth and the internal link graph', async () => {
    const technical = (await makeCore().runAudit({ inputUrl: `${origin}/` })).result.technical;

    expect(technical.data?.link_graph.internal_links_total).toBeGreaterThan(0);
    expect(technical.data?.link_graph.external_links_total).toBeGreaterThan(0);
    expect(technical.data?.crawl.max_depth_reached).toBeGreaterThan(0);
  });

  it('produces findings that resolve to evidence in the pool', async () => {
    const result = (await makeCore().runAudit({ inputUrl: `${origin}/` })).result;

    expect(result.findings.length).toBeGreaterThan(0);
    const ids = new Set(result.evidence.map((item) => item.id));
    for (const finding of result.findings) {
      for (const id of finding.evidence_ids) expect(ids.has(id)).toBe(true);
      for (const fact of finding.facts) expect(fact.evidence_ids.length).toBeGreaterThan(0);
    }
    expect(result.findings.map((finding) => finding.code)).toContain('TECH.META.TITLE_DUPLICATE');
  });

  it('records evidence for robots, sitemap and every extracted field', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });

    const types = new Set(outcome.result.evidence.map((item) => item.type));
    expect(types.has('http_observation')).toBe(true);
    expect(types.has('extracted_field')).toBe(true);
    expect(types.has('robots')).toBe(true);
    expect(types.has('sitemap')).toBe(true);
  });

  it('follows a redirect and reports the final URL', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/moved` });

    expect(outcome.result.target.final_url).toBe(`${origin}/`);
    expect(outcome.result.target.redirect_chain).toEqual([{ url: `${origin}/moved`, status: 301 }]);
  });

  it('walks the CP5 stage list in order and reports progress', async () => {
    const events: { stage: string | null; percent: number }[] = [];
    const outcome = await makeCore().runAudit({
      inputUrl: `${origin}/`,
      onProgress: (event) => events.push({ stage: event.stage, percent: event.percent }),
    });

    expect(events.length).toBeGreaterThan(4);
    expect(events.at(-1)?.percent).toBe(100);

    const stages = new StageRepository(db).listFor(outcome.auditId);
    expect(stages.map((record) => record.stage)).toEqual([
      'DISCOVERY',
      'CRAWL_RAW',
      'RENDER_SAMPLE',
      'CLASSIFY',
      'SITE_PROBE',
      'TECHNICAL',
      // The CP3 block sits between the technical audit and the report; without a provider
      // session every one of these is skipped and the audit is unaffected (CP3 § 34).
      'SEARCH_TOPIC_DISCOVERY',
      'WORDSTAT_EXPANSION',
      'KEYWORD_PROCESSING',
      'KEYWORD_CLUSTERING',
      'LANDING_MAPPING',
      'SEARCH_OPPORTUNITIES_PRELIMINARY',
      'SEARCH_SERP',
      'SEARCH_INDEX',
      'LANDING_MAPPING_REFINE',
      'SEARCH_OPPORTUNITIES',
      // The CP4 block follows it and is skipped for the same reason: without confirmed
      // semantics there is nobody to compare the site with (CP4 § 1).
      'COMPETITOR_QUALIFICATION',
      'COMPETITOR_CRAWL',
      'COMPETITIVE_GAPS',
      // R6 measures the pages the crawl already read; with no competitor pages it still runs
      // and states no expectation drawn from a Top nobody read.
      'CONTENT',
      // R8 reads the pages content chose; no network, no model.
      'GEO_AEO',
      // R9 is not bound in this core, so the stage is recorded as skipped.
      'PERFORMANCE',
      // CP5 reasons over the finished result; with no model bound it still runs and records
      // that there was nothing to ask (CP5 § 12).
      'AI_ANALYST',
      'REPORT',
    ]);
    expect(stages.find((record) => record.stage === 'CRAWL_RAW')?.output_ref).toContain(
      'artifacts/stages/CRAWL_RAW.json',
    );

    // Measured without a Top: the section is partial and states no gap against one.
    const geo = outcome.result.geo_aeo;
    expect(stages.find((record) => record.stage === 'GEO_AEO')?.status).toBe('completed');
    expect(geo.data?.summary.pages_analyzed).toBeGreaterThan(0);
    expect(geo.data?.summary.network_requests).toBe(0);
    expect(geo.data?.benchmark_reason_code).toBe('competitor_pages_not_read');
    expect(geo.status).toBe('partial');
    expect(
      outcome.result.findings.some(
        (finding) => finding.code === 'GEO.CITABILITY.FEWER_FACTS_THAN_TOP',
      ),
    ).toBe(false);
    // R8 never moves the technical score: its findings sit on their own axis.
    expect(outcome.result.scores.axes.geo_aeo).toBeUndefined();
  });

  it('reports PARTIAL — with a PDF — when rendering is unavailable', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.metadata.status).toBe('PARTIAL');
    expect(outcome.pdfPath).not.toBeNull();
    expect(
      new StageRepository(db).listFor(outcome.auditId).find((r) => r.stage === 'RENDER_SAMPLE')
        ?.status,
    ).toBe('skipped');
  });

  it('compares raw and rendered HTML for the selected sample', async () => {
    const renderer: PageRendererPort = {
      async render(url) {
        return {
          url,
          finalUrl: url,
          status: 200,
          html:
            '<html><head><title>После JS</title><link rel="canonical" href="https://other.example/"></head>' +
            `<body><h1>Заголовок из JS</h1><p>${'Много текста после рендеринга. '.repeat(40)}</p></body></html>`,
          durationMs: 12,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          blockedRequests: 0,
        };
      },
      async close() {},
    };

    const outcome = await makeCore(fakeRenderer, () => renderer).runAudit({
      inputUrl: `${origin}/`,
    });

    const render = outcome.result.technical.data?.render;
    expect(render?.rendered).toBeGreaterThan(0);
    expect(render?.comparisons[0]?.diff_codes).toContain('text_only_after_render');
    expect(outcome.result.findings.map((finding) => finding.code)).toContain(
      'TECH.RENDER.CONTENT_ONLY_IN_DOM',
    );
    expect(outcome.result.crawl_summary.pages_rendered).toBe(render?.rendered);
  });

  it('fails the audit with a readable error when the entry URL answers 4xx', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/gone` });

    expect(outcome.result.metadata.status).toBe('FAILED');
    expect(outcome.result.warnings.map((warning) => warning.code)).toContain('TARGET_HTTP_ERROR');
    expect(outcome.pdfPath).toBeNull();
  });

  it('rejects a blocked target before any audit row is created', async () => {
    const core = createAuditCore({
      audits: new AuditRepository(db),
      stages: new StageRepository(db),
      artifacts: new ArtifactStore(dataDir),
      reportRenderer: fakeRenderer,
      logger: nullLogger,
      appVersion: '0.1.0-test',
    });

    await expect(core.runAudit({ inputUrl: 'file:///etc/passwd' })).rejects.toMatchObject({
      code: 'URL_SCHEME_NOT_ALLOWED',
    });
    const count = db.prepare('SELECT COUNT(*) AS count FROM audits').get() as { count: number };
    expect(count.count).toBe(0);
  });

  it('fails the audit — and says so in the stored result — when the PDF cannot be produced', async () => {
    const outcome = await makeCore(failingRenderer).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.metadata.status).toBe('FAILED');
    expect(new ArtifactStore(dataDir).readAuditResult(outcome.auditId).metadata.status).toBe(
      'FAILED',
    );
    expect(new AuditRepository(db).get(outcome.auditId).status).toBe('FAILED');
  });
});

describe('CP2 site intelligence in the pipeline', () => {
  it('produces templates, page types and a versioned score', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });
    const site = outcome.result.site_intelligence.data;

    expect(outcome.result.site_intelligence.status).toBe('ok');
    expect(site).not.toBeNull();
    expect(site!.fingerprint_version).toBe('fingerprint@1');
    expect(site!.classification_version).toBe('classify@2');
    expect(site!.templates.length).toBeGreaterThan(0);
    expect(outcome.result.templates.templates).toEqual(site!.templates);

    const home = outcome.result.page_inventory.pages.find(
      (page) => page.normalized_url === `${origin}/`,
    )!;
    expect(home.template_id).not.toBeNull();
    expect(home.page_type).toBe('home');
    expect(home.page_type_reasons.length).toBeGreaterThan(0);

    expect(outcome.result.scores.version).toBe('technical-health@3');
    expect(outcome.result.scores.axes.technical?.value).toBeGreaterThanOrEqual(0);
    expect(outcome.result.scores.axes.technical?.value).toBeLessThanOrEqual(100);
  });

  it('reports observed and discovered coverage as different numbers', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });
    const coverage = outcome.result.site_intelligence.data!.coverage;

    expect(coverage.observed).toBe(outcome.result.page_inventory.pages.length);
    expect(coverage.discovered).toBeGreaterThanOrEqual(coverage.observed);
  });

  it('runs the CP2 network probes under their budgets and never fails the audit', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });
    const technical = outcome.result.technical.data!;

    expect(technical.host.checked).toBe(true);
    expect(technical.tls.checked).toBe(true);
    expect(technical.external_links.budget).toBe(25);
    expect(technical.external_links.checked).toBeLessThanOrEqual(technical.external_links.budget);
    // RDAP is deferred, so domain information stays honestly unknown (ADR-0018).
    expect(technical.domain.checked).toBe(false);
    expect(technical.domain.age_days).toBeNull();
    expect(outcome.result.metadata.status).not.toBe('FAILED');
  });

  it('completes without screenshots when the renderer cannot take them', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });
    expect(outcome.result.artifacts.screenshots).toEqual([]);
    expect(outcome.result.site_intelligence.data!.templates.length).toBeGreaterThan(0);
  });

  it('stores the classify and probe stage outputs on disk', async () => {
    const outcome = await makeCore().runAudit({ inputUrl: `${origin}/` });
    const stages = new StageRepository(db).listFor(outcome.auditId);

    expect(stages.find((record) => record.stage === 'CLASSIFY')?.output_ref).toContain(
      'artifacts/stages/CLASSIFY.json',
    );
    expect(stages.find((record) => record.stage === 'SITE_PROBE')?.output_ref).toContain(
      'artifacts/stages/SITE_PROBE.json',
    );
  });
});

/**
 * R9 in the pipeline, with both sources faked: nothing here opens a browser or calls a
 * provider. What is checked is the wiring — the sample, the section verdict, the evidence —
 * and that a missing source degrades the section, never the audit.
 */
describe('R9 performance in the pipeline', () => {
  const measurement = (url: string): LabPerformanceMeasurement => ({
    url,
    finalUrl: url,
    status: 200,
    measuredAt: '2026-09-12T00:00:00.000Z',
    conditions: {
      profile: 'mobile_slow_4g',
      viewport: { width: 412, height: 823 },
      deviceScaleFactor: 1.75,
      cpuSlowdown: 4,
      downloadKbps: 1638,
      uploadKbps: 750,
      latencyMs: 150,
      cache: 'cold',
      observedAfterLoadMs: 3000,
    },
    metrics: {
      lcpMs: 4800,
      cls: 0.01,
      fcpMs: 1500,
      ttfbMs: 200,
      tbtMs: 50,
      domContentLoadedMs: 1400,
      loadMs: 2000,
    },
    lcpElement: { tag: 'h1', url: null },
    resources: [{ type: 'document', requests: 1, bytes: 2_000 }],
    totalBytes: 2_000,
    requests: 1,
    largestImages: [],
    largestScripts: [],
    renderBlocking: [],
    blockedRequests: 0,
    durationMs: 10,
  });

  const coreWith = (performance: PerformanceProviders) =>
    createAuditCore({
      audits: new AuditRepository(db),
      stages: new StageRepository(db),
      artifacts: new ArtifactStore(dataDir),
      reportRenderer: fakeRenderer,
      createPageRenderer: () => null,
      logger: nullLogger,
      appVersion: '0.1.0-test',
      guard: { allowPrivateTargets: true },
      fetchOptions: { allowPrivateTargets: true },
      performance,
    });

  it('measures the chosen sample in the lab and states that field data was not configured', async () => {
    const measured: string[] = [];
    const outcome = await coreWith({
      createLab: () => ({
        meta: { id: 'lab:fake', version: 'test' },
        measure: async (url) => {
          measured.push(url);
          return measurement(url);
        },
        close: async () => undefined,
      }),
      field: null,
    }).runAudit({ inputUrl: `${origin}/` });

    const section = outcome.result.performance;
    expect(measured[0]).toBe(`${origin}/`);
    expect(measured.length).toBeLessThanOrEqual(3);
    expect(section.status).toBe('partial');
    expect(section.reason_code).toBe('provider_not_configured');
    expect(section.data?.field.status).toBe('provider_not_configured');
    expect(section.data?.sampling.measured).toBe(measured.length);
    expect(section.data?.lab.runs[0]?.metrics.find((metric) => metric.code === 'inp')?.status).toBe(
      'not_measured',
    );
    expect(outcome.result.findings.map((finding) => finding.code)).toContain(
      'PERFORMANCE.LCP.SLOW',
    );
    // Speed is its own axis over its own sample, beside Technical Health rather than inside it.
    const performanceAxis = outcome.result.scores.axes.performance;
    expect(performanceAxis?.value).toBeGreaterThan(0);
    expect(performanceAxis?.measurement_coverage?.performance?.valid).toBeGreaterThan(0);
  });

  it('keeps the audit running when the lab browser is not installed', async () => {
    const outcome = await coreWith({
      createLab: () => ({
        meta: { id: 'lab:fake', version: 'test' },
        measure: async () => {
          throw new AppError('BROWSER_UNAVAILABLE', 'no chromium');
        },
        close: async () => undefined,
      }),
      field: null,
    }).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.metadata.status).not.toBe('FAILED');
    expect(outcome.result.performance.status).toBe('not_analyzed');
    expect(outcome.result.performance.reason_code).toBe('renderer_unavailable');
    expect(outcome.result.performance.data?.lab.status).toBe('renderer_unavailable');
    expect(outcome.pdfPath).not.toBeNull();
  });
});
