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
import { defaultSearchSettings, SEARCH_STAGE_IDS } from '@scanner/config';
import {
  AppError,
  nullLogger,
  type ReportRendererPort,
  type SearchProviderSession,
} from '@scanner/shared';
import { createAuditCore } from '../src/pipeline.js';

let server: http.Server;
let origin: string;
let dataDir: string;
let db: Db;

const fakeRenderer: ReportRendererPort = {
  async renderPdf({ destinationPath }) {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, '%PDF-1.4 stub');
    return destinationPath;
  },
};

const html = (title: string, h1: string, body: string): string =>
  `<html lang="ru"><head><title>${title}</title><meta name="description" content="${h1}"></head><body><h1>${h1}</h1>${body}</body></html>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    const html200 = (): void => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    };

    if (url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }
    if (url === '/') {
      html200();
      res.end(
        html(
          'Фикстура — ИИ фотосессия и генерация фото',
          'ИИ фотосессия',
          '<p>Сервис делает фотосессию нейросетью.</p><a href="/ozhivit-foto">Оживить фото</a><a href="/video">Генерация видео</a>',
        ),
      );
      return;
    }
    if (url === '/ozhivit-foto') {
      html200();
      res.end(html('Оживить фото онлайн', 'Оживить фото', '<p>Анимация фотографии.</p>'));
      return;
    }
    if (url === '/video') {
      html200();
      res.end(html('Генерация видео нейросетью', 'Генерация видео', '<p>Видео из текста.</p>'));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end('<html><body>404</body></html>');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp3-pipe-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** A provider session with no network behind it, so the pipeline assertions stay about the pipeline. */
const fakeSession = (
  overrides: Partial<SearchProviderSession> = {},
  counters = { expand: 0, serp: 0 },
): SearchProviderSession => {
  const usage: SearchProviderSession['usage'] = {
    record: () => undefined,
    totals: () => [
      {
        provider: 'yandex',
        operation: 'wordstat.topRequests',
        requested: counters.expand,
        executed: counters.expand,
        cacheHits: 0,
        failures: 0,
        estimatedCostRub: counters.expand * 0.02,
        estimatedCostUsd: (counters.expand * 0.02) / 95,
        latencyMsTotal: counters.expand * 100,
      },
    ],
    estimatedCostUsd: () => 0.001,
    estimatedCostRub: () => 0.1,
    pricingSnapshotVersion: 'yandex_pricing@test',
  };

  const allowed = true;
  const budget: SearchProviderSession['budget'] = {
    allows: () => allowed,
    consume: () => undefined,
    remaining: () => (allowed ? 10 : 0),
    note: () => undefined,
    state: () => ({
      callsUsed: {},
      costUsd: 0,
      elapsedMs: 0,
      limitReached: !allowed,
      stoppedBy: allowed ? [] : ['serp_budget'],
    }),
  };

  return {
    demand: {
      meta: { id: 'fake.demand', label: 'Fake', apiVersion: 'test' },
      frequencyMetric: 'fake_shows_30d',
      async expandSeed(request) {
        counters.expand += 1;
        return {
          phrase: request.phrase,
          totalCount: 46770,
          phrases: [
            { phrase: `${request.phrase} онлайн`, count: 8120, association: false },
            { phrase: `${request.phrase} бесплатно`, count: 5310, association: false },
            { phrase: 'нейросеть для фото', count: 31220, association: true },
            { phrase: 'купить холодильник', count: 90000, association: true },
          ],
          cacheHit: false,
          collectedAt: '2026-09-08T09:00:00.000Z',
          latencyMs: 100,
        };
      },
      async getDynamics(request) {
        return {
          phrase: request.phrase,
          period: 'monthly',
          points: Array.from({ length: 8 }, (_, index) => ({
            date: `2025-0${(index % 9) + 1}-01T00:00:00Z`,
            count: 1000 + index * 200,
            share: null,
          })),
          cacheHit: false,
          collectedAt: '2026-09-08T09:00:00.000Z',
          latencyMs: 50,
        };
      },
      async getRegionDistribution(request) {
        return {
          phrase: request.phrase,
          regions: [],
          cacheHit: false,
          collectedAt: '2026-09-08T09:00:00.000Z',
          latencyMs: 10,
        };
      },
      async getRegions() {
        return [];
      },
    },
    serp: {
      meta: { id: 'fake.serp', label: 'Fake SERP', apiVersion: 'test' },
      maxDepth: 50,
      supportsDeferred: false,
      async search(request) {
        counters.serp += 1;
        const host = new URL(origin).hostname;
        return {
          query: request.query,
          mode: 'sync',
          documents: [
            {
              rank: 1,
              url: 'https://competitor.example/a',
              domain: 'competitor.example',
              title: 'Конкурент',
              snippet: null,
            },
            {
              rank: 2,
              url: `${origin}/ozhivit-foto`,
              domain: host,
              title: 'Оживить фото',
              snippet: null,
            },
          ],
          foundTotal: 1200,
          depthChecked: 2,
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
    ...overrides,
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
    fetchOptions: { allowPrivateTargets: true },
    createSearchSession: () => session,
  });

describe('CP3 search pipeline', () => {
  it('runs the whole search block and stores a schema-valid section', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({
      inputUrl: `${origin}/`,
      searchSettings: defaultSearchSettings,
    });

    const data = outcome.result.search_intelligence.data;
    expect(outcome.result.search_intelligence.status).toBe('ok');
    expect(data?.topics.length).toBeGreaterThan(0);
    expect(data?.seeds.length).toBeGreaterThan(0);
    expect(data?.clusters.length).toBeGreaterThan(0);
    expect(data?.serp.length).toBeGreaterThan(0);
    expect(data?.settings.region.id).toBe('225');
  });

  it('filters the off-topic keyword the provider threw in', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    const data = outcome.result.search_intelligence.data!;

    const fridge = data.keywords.find((keyword) => keyword.normalized === 'купить холодильник');
    expect(fridge?.relevance).toBe('irrelevant');
    // Filtered, but still recorded: the report can show what was excluded and why.
    expect(data.clusters.every((cluster) => !cluster.keywords.includes('купить холодильник'))).toBe(
      true,
    );
  });

  it('finds the site in the checked window and maps it to a landing', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    const data = outcome.result.search_intelligence.data!;

    const ranked = data.serp.find((query) => query.best_rank !== null);
    expect(ranked?.best_rank).toBe(2);
    expect(ranked?.not_found_within_top).toBeNull();
    expect(ranked?.site_positions[0]?.url).toContain('/ozhivit-foto');

    expect(data.landing_mappings.some((mapping) => mapping.primary_url !== null)).toBe(true);
  });

  it('discovers competitor domains without including the audited site', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    const data = outcome.result.search_intelligence.data!;

    expect(data.competitors.map((entry) => entry.domain)).toContain('competitor.example');
    expect(data.competitors.map((entry) => entry.domain)).not.toContain('127.0.0.1');
  });

  it('does not recommend acting on a cluster it could not confirm is on topic', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    const data = outcome.result.search_intelligence.data!;

    const ambiguousHeads = new Set(
      data.clusters
        .filter((cluster) => {
          const head = data.keywords.find((keyword) => keyword.query === cluster.primary_keyword);
          return head !== undefined && head.relevance !== 'relevant';
        })
        .map((cluster) => cluster.cluster_id),
    );

    // Ambiguous clusters stay visible as demand…
    expect(data.clusters.length).toBeGreaterThan(0);
    // …but never turn into a recommendation the evidence does not support.
    for (const opportunity of data.opportunities) {
      expect(ambiguousHeads.has(opportunity.cluster_id)).toBe(false);
    }
    expect(data.coverage_score!.clusters_scored).toBeLessThanOrEqual(data.clusters.length);
  });

  it('produces opportunities and a versioned Search Coverage score', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.opportunities.length).toBeGreaterThan(0);
    const coverage = outcome.result.search_intelligence.data?.coverage_score;
    expect(coverage?.version).toBe('search_coverage@3');
    expect(coverage?.sufficiency).not.toBeNull();
    // A number is published only when the evidence behind it was sufficient.
    if (coverage?.value === null) {
      expect(outcome.result.scores.axes.search_coverage).toBeUndefined();
    } else {
      expect(outcome.result.scores.axes.search_coverage?.value).toBe(coverage?.value);
    }
    // Technical Health survives untouched alongside it.
    expect(outcome.result.scores.axes.technical).toBeDefined();
  });

  it('accounts for what the providers were asked to do', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    expect(outcome.result.provider_usage.length).toBeGreaterThan(0);
    expect(outcome.result.provider_usage[0]?.cost_basis).toBe('estimated');
    expect(outcome.result.cost.basis).toBe('estimated');
  });

  it('stores the SERP evidence next to the audit', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    const ref = outcome.result.search_intelligence.data?.serp[0]?.evidence_ref;
    expect(ref).toContain('artifacts/search/');
    expect(fs.existsSync(path.join(dataDir, 'audits', outcome.auditId, ref!))).toBe(true);
  });

  it('keeps the technical audit intact when no provider is configured', async () => {
    const outcome = await makeCore(null).runAudit({ inputUrl: `${origin}/` });

    // PARTIAL here is the pre-existing "no Chromium" degradation, not a search failure.
    expect(outcome.result.metadata.status).not.toBe('FAILED');
    expect(outcome.result.technical.data).not.toBeNull();
    expect(outcome.result.search_intelligence.status).toBe('not_analyzed');
    expect(outcome.result.search_intelligence.data).toBeNull();
    expect(outcome.result.search_intelligence.reason_code).toBe('provider_not_configured');
    expect(outcome.pdfPath).not.toBeNull();
  });

  /**
   * The composition root never returns `null`: a machine with no key still gets a session
   * object whose providers are absent. That path used to file the competitor section under
   * `not_in_profile` — "not part of this audit's profile" — for a section that was very much
   * in the profile and simply had no SERP to qualify anybody out of.
   */
  it('blames the missing search provider, not the profile, for the competitor section', async () => {
    const withoutProviders = fakeSession({
      demand: null,
      serp: null,
      unavailableReason: 'provider_not_configured',
    });
    const outcome = await makeCore(withoutProviders).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.search_intelligence.reason_code).toBe('provider_not_configured');
    expect(outcome.result.competitor_intelligence.status).toBe('not_analyzed');
    expect(outcome.result.competitor_intelligence.reason_code).toBe('provider_not_configured');
    expect(outcome.result.competitors.reason_code).toBe('provider_not_configured');
    expect(
      outcome.result.incomplete_sections.find((entry) => entry.section === 'competitors')
        ?.reason_code,
    ).toBe('provider_not_configured');
    for (const entry of outcome.result.incomplete_sections) {
      if (entry.section === 'competitors') expect(entry.reason_code).not.toBe('not_in_profile');
    }
  });

  it('keeps the technical audit intact when the demand provider refuses every seed', async () => {
    const failing = fakeSession({
      demand: {
        meta: { id: 'fake.demand', label: 'Fake', apiVersion: 'test' },
        frequencyMetric: 'fake_shows_30d',
        async expandSeed() {
          throw new AppError('PROVIDER_PERMISSION_DENIED', 'denied');
        },
        async getDynamics() {
          throw new AppError('PROVIDER_PERMISSION_DENIED', 'denied');
        },
        async getRegionDistribution() {
          throw new AppError('PROVIDER_PERMISSION_DENIED', 'denied');
        },
        async getRegions() {
          return [];
        },
      },
    });

    const outcome = await makeCore(failing).runAudit({ inputUrl: `${origin}/` });
    expect(outcome.result.technical.data).not.toBeNull();
    expect(outcome.result.search_intelligence.data).toBeNull();
    expect(outcome.result.metadata.status).not.toBe('FAILED');
  });

  it('keeps demand valid and marks coverage partial when the SERP provider fails', async () => {
    const noSerp = fakeSession({
      serp: {
        meta: { id: 'fake.serp', label: 'Fake SERP', apiVersion: 'test' },
        maxDepth: 50,
        supportsDeferred: false,
        async search() {
          throw new AppError('PROVIDER_UNAVAILABLE', 'nope');
        },
        async searchBatch() {
          return [];
        },
      },
    });

    const outcome = await makeCore(noSerp).runAudit({ inputUrl: `${origin}/` });
    const data = outcome.result.search_intelligence.data;

    expect(data?.clusters.length).toBeGreaterThan(0);
    expect(data?.serp).toEqual([]);
    expect(outcome.result.search_intelligence.status).toBe('partial');
    // A cluster nobody checked says so, rather than reporting "not ranking".
    expect(data?.clusters.every((cluster) => cluster.best_rank === null)).toBe(true);
    expect(data?.clusters.every((cluster) => cluster.not_found_within_top === null)).toBe(true);
  });

  it('stops at the budget and still returns a valid audit', async () => {
    const exhausted = fakeSession({
      budget: {
        allows: (operation: string) => !operation.startsWith('search.web'),
        consume: () => undefined,
        remaining: () => 0,
        note: () => undefined,
        state: () => ({
          callsUsed: {},
          costUsd: 0,
          elapsedMs: 0,
          limitReached: true,
          stoppedBy: ['serp_budget'],
        }),
      },
    });

    const outcome = await makeCore(exhausted).runAudit({ inputUrl: `${origin}/` });
    expect(outcome.result.metadata.status).not.toBe('FAILED');
    expect(outcome.result.search_intelligence.data?.limits.budget_limit_reached).toBe(true);
    expect(outcome.result.search_intelligence.data?.limits.stopped_by).toContain('serp_budget');
    expect(outcome.result.search_intelligence.data?.clusters.length).toBeGreaterThan(0);
  });

  it('reopens the stored audit with its search data and no provider call', async () => {
    const counters = { expand: 0, serp: 0 };
    const session = fakeSession({}, counters);
    const first = await makeCore(session).runAudit({ inputUrl: `${origin}/` });

    const callsAfterAudit = { ...counters };
    const store = new ArtifactStore(dataDir);
    const reopened = store.readAuditResult(first.auditId);

    expect(reopened.search_intelligence.data?.clusters.length).toBe(
      first.result.search_intelligence.data?.clusters.length,
    );
    expect(reopened.opportunities).toEqual(first.result.opportunities);
    // Reading a stored audit must not cost a provider call (CHECKPOINTS.md § 9).
    expect(counters).toEqual(callsAfterAudit);
  });

  /**
   * R2 runs the mapping and the opportunity model twice around one SERP purchase. The two
   * runs of each must be two stage records: `StageRecord` is what a resume reads, so a second
   * write under the same id would leave the second attempt's bookkeeping over the first
   * attempt's work and lose the fact that the first wave had finished.
   */
  describe('two-wave SERP', () => {
    it('records each wave under its own stage', async () => {
      const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
      const stages = new StageRepository(db).listFor(outcome.auditId);
      const at = (stage: string) => stages.find((record) => record.stage === stage);

      for (const stage of [
        'LANDING_MAPPING',
        'SEARCH_OPPORTUNITIES_PRELIMINARY',
        'SEARCH_SERP',
        'LANDING_MAPPING_REFINE',
        'SEARCH_OPPORTUNITIES',
      ]) {
        expect(at(stage)?.status, stage).toBe('completed');
        expect(at(stage)?.attempt, stage).toBe(1);
      }

      // Each wave owns its own artifact, so the finished one is still readable afterwards.
      expect(at('LANDING_MAPPING')?.output_ref).toContain('LANDING_MAPPING.json');
      expect(at('LANDING_MAPPING_REFINE')?.output_ref).toContain('LANDING_MAPPING_REFINE.json');
      expect(Date.parse(at('LANDING_MAPPING')!.completed_at!)).toBeLessThanOrEqual(
        Date.parse(at('SEARCH_SERP')!.started_at!),
      );
    });

    it('leaves the finished wave intact when the run breaks between the waves', async () => {
      const cutOff = fakeSession({
        serp: {
          meta: { id: 'fake.serp', label: 'Fake SERP', apiVersion: 'test' },
          maxDepth: 50,
          supportsDeferred: false,
          async search() {
            throw new AppError('PROVIDER_AUTH_FAILED', 'key revoked mid-run');
          },
          async searchBatch() {
            return [];
          },
        },
      });

      const outcome = await makeCore(cutOff).runAudit({ inputUrl: `${origin}/` });
      const stages = new StageRepository(db).listFor(outcome.auditId);
      const at = (stage: string) => stages.find((record) => record.stage === stage);

      // A provider refusing every page is a measured outcome of the stage, recorded as such.
      expect(at('SEARCH_SERP')?.status).toBe('completed');
      expect(outcome.result.search_intelligence.data?.serp_run.status).toBe('not_measured');
      // The first wave's record is what a resume would start from; it survives the failure.
      expect(at('LANDING_MAPPING')?.status).toBe('completed');
      expect(at('LANDING_MAPPING')?.output_ref).toContain('LANDING_MAPPING.json');
      expect(at('SEARCH_OPPORTUNITIES_PRELIMINARY')?.status).toBe('completed');

      // And the audit still stands on what it did measure.
      const data = outcome.result.search_intelligence.data!;
      expect(data.clusters.length).toBeGreaterThan(0);
      expect(data.summary.serp_clusters_checked).toBe(0);
      expect(data.summary.serp_clusters_skipped).toBe(data.summary.clusters);
    });

    it('does not pay for the same result page twice when the audit is run again', async () => {
      const counters = { expand: 0, serp: 0 };
      const session = fakeSession({}, counters);
      // The provider cache, in miniature: a repeated query is answered from the store, and
      // `counters.serp` only moves when a call actually goes out (providers/src/cache.ts).
      const uncached = session.serp!.search.bind(session.serp);
      const cache = new Map<string, Awaited<ReturnType<typeof uncached>>>();
      session.serp!.search = async (request) => {
        const hit = cache.get(request.query);
        if (hit !== undefined) return { ...hit, cacheHit: true };
        const response = await uncached(request);
        cache.set(request.query, response);
        return response;
      };

      const first = await makeCore(session).runAudit({ inputUrl: `${origin}/` });
      const paidFirstRun = counters.serp;
      counters.serp = 0;

      const second = await makeCore(session).runAudit({ inputUrl: `${origin}/` });

      expect(paidFirstRun).toBeGreaterThan(0);
      expect(counters.serp).toBe(0);
      expect(second.result.search_intelligence.data?.serp.length).toBe(
        first.result.search_intelligence.data?.serp.length,
      );
      expect(second.result.search_intelligence.data?.index).toEqual(
        first.result.search_intelligence.data?.index,
      );
    });

    it('says what it checked, what it skipped and why', async () => {
      const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
      const data = outcome.result.search_intelligence.data!;
      const summary = data.summary;

      expect(data.serp.every((query) => query.selection_reason !== null)).toBe(true);
      expect(summary.serp_clusters_checked + summary.serp_clusters_skipped).toBe(summary.clusters);
      // Both breakdowns are counted per cluster, so each adds up to the number it explains.
      expect(summary.serp_selection.reduce((sum, row) => sum + row.clusters, 0)).toBe(
        summary.serp_clusters_checked,
      );
      expect(summary.serp_skipped_reasons.reduce((sum, row) => sum + row.clusters, 0)).toBe(
        summary.serp_clusters_skipped,
      );
    });
  });

  it('records the search stages with their outputs', async () => {
    const outcome = await makeCore(fakeSession()).runAudit({ inputUrl: `${origin}/` });
    const stages = new StageRepository(db).listFor(outcome.auditId);

    // Named rather than matched by prefix: not every stage id starting with SEARCH
    // belongs to this block.
    const search = stages.filter((record) => SEARCH_STAGE_IDS.includes(record.stage as never));
    expect(search.every((record) => record.status === 'completed')).toBe(true);
    expect(stages.find((record) => record.stage === 'WORDSTAT_EXPANSION')?.output_ref).toContain(
      'WORDSTAT_EXPANSION.json',
    );
  });
});
