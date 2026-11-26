import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPerformanceBudget, quickProfile } from '@scanner/config';
import type { PerformanceData, TemplateCluster } from '@scanner/report-schema';
import type {
  FieldPerformanceAnswer,
  LabPageBudget,
  LabPerformanceMeasurement,
  LabPerformancePort,
  PerformanceProviders,
} from '@scanner/shared';
import { page, template, withRaw } from '../../analyzers/test/contentFixtures.js';
import { createPerformanceStage } from '../src/stages/performance.js';
import type { CrawlRawOutput } from '../src/stages/crawlRaw.js';
import type { TechnicalOutput } from '../src/stages/technical.js';

const budget = getPerformanceBudget('quick');
const SEED = 'https://example.com/';

const measurement = (url: string, budgetMs: number): LabPerformanceMeasurement => ({
  url,
  finalUrl: url,
  status: 200,
  measuredAt: '2026-09-14T00:00:00.000Z',
  conditions: {
    profile: 'mobile_slow_4g',
    viewport: { width: 412, height: 823 },
    deviceScaleFactor: 1.75,
    cpuSlowdown: 4,
    downloadKbps: 1638,
    uploadKbps: 750,
    latencyMs: 150,
    cache: 'cold',
    observedAfterLoadMs: Math.min(budget.settleMs, budgetMs),
  },
  metrics: {
    lcpMs: 1800,
    cls: 0.02,
    fcpMs: 1200,
    ttfbMs: 300,
    tbtMs: 120,
    domContentLoadedMs: 1500,
    loadMs: 2000,
  },
  lcpElement: null,
  resources: [],
  totalBytes: 100_000,
  requests: 10,
  largestImages: [],
  largestScripts: [],
  renderBlocking: [],
  blockedRequests: 0,
  durationMs: budgetMs,
});

/**
 * A lab on a clock the test owns. `honourBudget: false` is the page that overruns its slice
 * anyway — the stage must still stop at its own deadline rather than at a page boundary.
 */
const clockLab = (
  spendMs: number,
  seen: LabPageBudget[],
  honourBudget = true,
): LabPerformancePort => ({
  meta: { id: 'lab:test', version: 'test@1' },
  measure: async (url, pageBudget) => {
    seen.push(pageBudget ?? { budgetMs: Number.POSITIVE_INFINITY });
    const spent = honourBudget ? Math.min(spendMs, pageBudget?.budgetMs ?? spendMs) : spendMs;
    vi.setSystemTime(Date.now() + spent);
    return measurement(url, spent);
  },
  close: async () => undefined,
});

const crawl = (urls: string[]): CrawlRawOutput =>
  ({
    pages: urls.map((url) => withRaw(page(url, { normalized_url: url }), 'Заголовок')),
  }) as unknown as CrawlRawOutput;

/** One template per extra URL, so the sample reaches the whole page budget. */
const technical = (urls: string[]): TechnicalOutput =>
  ({
    templates: urls.map((url, index): TemplateCluster => ({
      ...template,
      template_id: `tpl-${index}`,
      coverage: { ...template.coverage, observed: urls.length - index },
      urls: [url],
      representatives: [],
    })),
  }) as unknown as TechnicalOutput;

const ctx = {
  auditId: 'audit-1',
  profile: quickProfile,
  logger: {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  },
  reportProgress: () => undefined,
};

let ids = 0;
const run = async (providers: PerformanceProviders, urls: string[]) => {
  ids = 0;
  const outcome = await createPerformanceStage(providers).run(ctx as never, {
    crawl: crawl(urls),
    technical: technical(urls.slice(1)),
    search: null,
    seedUrl: SEED,
    nextId: () => `ev-${++ids}`,
    now: () => '2026-09-14T00:00:00.000Z',
  });
  return outcome;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-14T00:00:00.000Z'));
});
afterEach(() => vi.useRealTimers());

describe('PERFORMANCE stage budget (R9 hardening)', () => {
  it('hands every page a slice of the stage deadline, never its own full timeout', async () => {
    const seen: LabPageBudget[] = [];
    const started = Date.now();
    const outcome = await run(
      { createLab: () => clockLab(budget.perPageBudgetMs, seen), field: null },
      [SEED, 'https://example.com/a', 'https://example.com/b'],
    );

    expect(outcome.status).toBe('completed');
    expect(seen).toHaveLength(3);
    for (const slice of seen) expect(slice.budgetMs).toBeLessThanOrEqual(budget.perPageBudgetMs);
    expect(Date.now() - started).toBeLessThanOrEqual(budget.stageDeadlineMs);
  });

  it('keeps what it measured and calls the rest budget_exhausted instead of failing', async () => {
    const seen: LabPageBudget[] = [];
    const started = Date.now();
    const outcome = await run(
      { createLab: () => clockLab(budget.perPageBudgetMs * 1.5, seen, false), field: null },
      [SEED, 'https://example.com/a', 'https://example.com/b'],
    );

    expect(outcome.status).toBe('completed');
    const data = (outcome as { data: { data: PerformanceData } }).data.data;
    expect(data.lab.status).toBe('partial');
    expect(data.lab.reason_code).toBe('budget_exhausted');
    expect(data.sampling.measured).toBeGreaterThan(0);
    expect(data.sampling.not_started).toBeGreaterThan(0);
    expect(data.lab.runs.filter((lab) => lab.error_code === 'BUDGET_EXHAUSTED').length).toBe(
      data.sampling.not_started,
    );
    expect(Date.now() - started).toBeLessThanOrEqual(budget.stageDeadlineMs);
  });

  it('stops asking the field source once its own deadline passes', async () => {
    const answers: FieldPerformanceAnswer[] = [];
    let asked = 0;
    const outcome = await run(
      {
        createLab: null,
        field: {
          meta: { id: 'field:test', version: 'test@1' },
          query: async () => {
            asked += 1;
            vi.setSystemTime(Date.now() + budget.fieldDeadlineMs);
            const answer: FieldPerformanceAnswer = { state: 'no_data' };
            answers.push(answer);
            return answer;
          },
          usage: () => ({ requests: asked, failures: 0, latencyMsTotal: 0 }),
        },
      },
      [SEED, 'https://example.com/a', 'https://example.com/b'],
    );

    expect(asked).toBe(1);
    const data = (outcome as { data: { data: PerformanceData } }).data.data;
    expect(data.field.status).toBe('failed');
    expect(data.field.reason_code).toBe('budget_exhausted');
  });
});
