import { getPerformanceBudget } from '@scanner/config';
import {
  analyzePerformance,
  selectPerformanceSample,
  type FieldOutcome,
  type LabOutcome,
} from '@scanner/analyzers';
import type {
  Evidence,
  Finding,
  PerformanceData,
  SearchIntelligenceData,
} from '@scanner/report-schema';
import { AppError, type PerformanceProviders } from '@scanner/shared';
import type { Stage, StageContext } from '../stage.js';
import type { CrawlRawOutput } from './crawlRaw.js';
import type { TechnicalOutput } from './technical.js';

const PERFORMANCE_RULESET_VERSION = 'ruleset@1';

export type PerformanceStageInput = {
  crawl: CrawlRawOutput;
  technical: TechnicalOutput;
  search: SearchIntelligenceData | null;
  seedUrl: string;
  /** The baseline audit's performance section, when there is a baseline. */
  previous?: PerformanceData | null;
  nextId: () => string;
  now: () => string;
};

export type PerformanceStageOutput = {
  data: PerformanceData;
  findings: Finding[];
  evidence: Evidence[];
  providerRequests: number;
  providerFailures: number;
  providerLatencyMs: number;
};

/** Landings in the order their demand ranks them: the pages a search visitor lands on first. */
const landingsOf = (search: SearchIntelligenceData | null): string[] =>
  (search?.clusters ?? [])
    .filter(
      (cluster) =>
        cluster.relevance.status === 'confirmed' &&
        cluster.landing?.status === 'primary' &&
        cluster.landing.primary_url !== null,
    )
    .sort(
      (a, b) =>
        b.demand.primary_query_frequency - a.demand.primary_query_frequency ||
        (a.cluster_id < b.cluster_id ? -1 : 1),
    )
    .map((cluster) => cluster.landing!.primary_url!);

/**
 * R9 PERFORMANCE. A small, chosen sample of pages gets one throttled lab load each, within a
 * stated budget and deadline; the field source, when bound, is asked for the origin and those
 * pages. Neither source is required: with no Chromium and no field key the stage is skipped and
 * the section says why, and the rest of the audit is exactly as it was.
 */
export function createPerformanceStage(
  providers: PerformanceProviders,
): Stage<PerformanceStageInput, PerformanceStageOutput> {
  return {
    id: 'PERFORMANCE',
    required: false,
    labelCode: 'stage.performance',
    async run(ctx: StageContext, input: PerformanceStageInput) {
      const budget = getPerformanceBudget(ctx.profile.id);
      const lab =
        providers.createLab?.({
          navigationTimeoutMs: budget.navigationTimeoutMs,
          settleMs: budget.settleMs,
          maxSubresources: budget.maxSubresources,
        }) ?? null;
      const field = providers.field;
      if (lab === null && field === null) {
        return { status: 'skipped', reasonCode: 'renderer_unavailable' };
      }

      const sample = selectPerformanceSample({
        pages: input.crawl.pages,
        templates: input.technical.templates,
        landings: landingsOf(input.search),
        seedUrl: input.seedUrl,
        budget: budget.maxLabPages,
      });
      // Three deadlines, not one timeout: the loop stops handing out work at `labDeadline`,
      // and each page gets at most what is left of it, so the stage cannot overrun by a page.
      const labDeadline = Date.now() + budget.stageDeadlineMs;

      const outcomes: LabOutcome[] = [];
      let labStatus: PerformanceData['lab']['status'] =
        lab === null ? 'renderer_unavailable' : 'measured';
      let labReason: string | null = lab === null ? 'renderer_unavailable' : null;
      let exhausted = false;
      try {
        for (const [index, page] of sample.selected.entries()) {
          const remaining = labDeadline - Date.now();
          const unavailable = lab === null || labStatus === 'renderer_unavailable';
          if (unavailable || remaining < budget.minPageSliceMs) {
            if (!unavailable) exhausted = true;
            outcomes.push({
              page,
              measurement: null,
              errorCode: null,
              started: false,
              skipCode: unavailable ? 'RENDERER_UNAVAILABLE' : 'BUDGET_EXHAUSTED',
            });
            continue;
          }
          ctx.reportProgress({
            current: index,
            total: sample.selected.length,
            labelCode: 'stage.performance.measuring',
          });
          try {
            outcomes.push({
              page,
              measurement: await lab.measure(page.url, {
                budgetMs: Math.min(budget.perPageBudgetMs, remaining),
              }),
              errorCode: null,
              started: true,
            });
          } catch (error) {
            const code = AppError.from(error).code;
            if (code === 'BROWSER_UNAVAILABLE') {
              labStatus = 'renderer_unavailable';
              labReason = 'renderer_unavailable';
              outcomes.push({
                page,
                measurement: null,
                errorCode: null,
                started: false,
                skipCode: 'RENDERER_UNAVAILABLE',
              });
              continue;
            }
            outcomes.push({ page, measurement: null, errorCode: code, started: true });
          }
        }
      } finally {
        // The browser dies with the stage: a lab run never outlives the audit.
        await lab?.close().catch(() => undefined);
      }
      if (labStatus !== 'renderer_unavailable') {
        const measured = outcomes.filter((outcome) => outcome.measurement !== null).length;
        labStatus = measured === 0 ? 'failed' : measured < outcomes.length ? 'partial' : 'measured';
        labReason =
          labStatus === 'measured' ? null : exhausted ? 'budget_exhausted' : 'render_failed';
      }

      const fieldOutcomes: FieldOutcome[] = [];
      let fieldStatus: PerformanceData['field']['status'] =
        field === null ? 'provider_not_configured' : 'measured';
      let fieldReason: string | null = field === null ? 'provider_not_configured' : null;
      if (field !== null) {
        const origin = new URL(input.seedUrl).origin;
        const keys = [
          { key: origin, query: { origin } },
          ...sample.selected.map((page) => ({ key: page.url, query: { url: page.url } })),
        ].slice(0, budget.maxFieldQueries);
        const fieldDeadline = Date.now() + budget.fieldDeadlineMs;
        let failures = 0;
        let skipped = 0;
        for (const entry of keys) {
          if (Date.now() >= fieldDeadline) {
            skipped += 1;
            continue;
          }
          try {
            fieldOutcomes.push({ key: entry.key, answer: await field.query(entry.query) });
          } catch {
            failures += 1;
          }
        }
        const answered = fieldOutcomes.filter((outcome) => outcome.answer.state === 'ok').length;
        const incomplete = failures > 0 || skipped > 0;
        fieldStatus =
          answered === 0
            ? incomplete
              ? 'failed'
              : 'no_data'
            : incomplete
              ? 'partial'
              : 'measured';
        fieldReason =
          fieldStatus === 'failed' || fieldStatus === 'partial'
            ? failures > 0
              ? 'provider_error'
              : 'budget_exhausted'
            : fieldStatus === 'no_data'
              ? 'no_field_data'
              : null;
      }

      const usage = field?.usage() ?? { requests: 0, failures: 0, latencyMsTotal: 0 };
      const analysis = analyzePerformance({
        sample,
        budget: budget.maxLabPages,
        lab: { provider: lab?.meta.id ?? null, status: labStatus, reasonCode: labReason, outcomes },
        field: {
          provider: field?.meta.id ?? null,
          status: fieldStatus,
          reasonCode: fieldReason,
          outcomes: fieldOutcomes,
        },
        providerRequests: usage.requests,
        templates: input.technical.templates,
        seedUrl: input.seedUrl,
        previous: input.previous ?? null,
        crawlWords: new Map(
          input.crawl.pages
            .filter((page) => page.raw !== null)
            .map((page) => [page.normalized_url, page.raw!.word_count] as const),
        ),
        nextId: input.nextId,
        generatedAt: input.now(),
        rulesetVersion: PERFORMANCE_RULESET_VERSION,
      });

      ctx.reportProgress({
        current: sample.selected.length,
        total: Math.max(1, sample.selected.length),
        labelCode: 'stage.performance.done',
      });
      return {
        status: 'completed',
        data: {
          ...analysis,
          providerRequests: usage.requests,
          providerFailures: usage.failures,
          providerLatencyMs: usage.latencyMsTotal,
        },
      };
    },
  };
}
