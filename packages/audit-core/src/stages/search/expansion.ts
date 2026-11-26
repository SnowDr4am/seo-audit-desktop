import { normalizeQuery } from '@scanner/analyzers';
import type { Evidence, SeedQuery, Warning } from '@scanner/report-schema';
import { AppError, ulid } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import type { SearchContext } from './context.js';

/** One phrase as the demand provider reported it, before any of our own judgement. */
export type RawKeyword = {
  query: string;
  normalized: string;
  frequency: number;
  seed: string;
  association: boolean;
  collectedAt: string;
  cacheHit: boolean;
};

export type ExpansionOutput = {
  keywords: RawKeyword[];
  /** Seeds whose expansion failed. One bad seed must not sink the semantic core (CP3 § 34). */
  failedSeeds: { seed: string; code: string }[];
  oldestEvidenceAt: string | null;
  newestEvidenceAt: string | null;
  fromCache: boolean;
  evidence: Evidence[];
  frequencyMetric: string;
};

export function createWordstatExpansionStage(
  search: SearchContext,
): Stage<SeedQuery[], ExpansionOutput> {
  return {
    id: 'WORDSTAT_EXPANSION',
    required: false,
    labelCode: 'stage.wordstat_expansion',
    async run(ctx: StageContext, seeds: SeedQuery[]) {
      const demand = search.session.demand;
      if (demand === null) {
        return {
          status: 'skipped',
          reasonCode: search.session.unavailableReason ?? 'provider_not_configured',
        };
      }
      if (seeds.length === 0) {
        return { status: 'skipped', reasonCode: 'no_seeds' };
      }

      const warnings: Warning[] = [];
      const failedSeeds: { seed: string; code: string }[] = [];
      const byNormalized = new Map<string, RawKeyword>();
      const evidence: Evidence[] = [];
      let oldest: string | null = null;
      let newest: string | null = null;
      let fromCache = false;
      let done = 0;

      const operation = 'wordstat.topRequests';
      search.session.budget.startStage?.('demand', search.budget.demandStageDeadlineMs);

      for (const seed of seeds) {
        ctx.reportProgress({
          current: done,
          total: seeds.length,
          labelCode: 'stage.wordstat_expansion.collecting',
        });
        done += 1;

        if (!search.session.budget.allows(operation)) {
          search.session.budget.note('expansion_budget');
          warnings.push({
            code: 'SEARCH_BUDGET_LIMIT_REACHED',
            stage: 'WORDSTAT_EXPANSION',
            message: 'Keyword expansion stopped at the configured budget',
            details: { seeds_used: done - 1, seeds_total: seeds.length },
          });
          break;
        }

        try {
          const result = await demand.expandSeed({
            phrase: seed.query,
            regionId: search.settings.region.id,
            limit: search.budget.keywordsPerSeed,
          });
          search.session.budget.consume(operation);

          fromCache = fromCache || result.cacheHit;
          if (oldest === null || result.collectedAt < oldest) oldest = result.collectedAt;
          if (newest === null || result.collectedAt > newest) newest = result.collectedAt;

          // The seed itself is a keyword: it is usually the head of its own cluster.
          const entries = [
            ...(result.totalCount === null
              ? []
              : [{ phrase: seed.query, count: result.totalCount, association: false }]),
            ...result.phrases,
          ];

          for (const entry of entries) {
            const normalized = normalizeQuery(entry.phrase);
            if (normalized === '') continue;
            const existing = byNormalized.get(normalized);
            // The same phrase can arrive from several seeds; the higher reported frequency
            // is the broader match and the one worth keeping.
            if (existing !== undefined && existing.frequency >= entry.count) continue;
            byNormalized.set(normalized, {
              query: entry.phrase,
              normalized,
              frequency: entry.count,
              seed: seed.query,
              association: entry.association,
              collectedAt: result.collectedAt,
              cacheHit: result.cacheHit,
            });
          }

          evidence.push({
            id: ulid(),
            type: 'keyword',
            source: `provider:${demand.meta.id}`,
            observed_at: result.collectedAt,
            keyword: seed.query,
            value: {
              api_version: demand.meta.apiVersion,
              region: search.settings.region.id,
              metric: demand.frequencyMetric,
              total_count: result.totalCount,
              returned: result.phrases.length,
              cache_hit: result.cacheHit,
            },
          });
        } catch (error) {
          const appError = AppError.from(error);
          failedSeeds.push({ seed: seed.query, code: appError.code });
          search.logger.warn('seed expansion failed', {
            code: appError.code,
            seed_hash: normalizeQuery(seed.query).length,
          });
          // An auth or permission failure will fail identically for every remaining seed.
          if (
            appError.code === 'PROVIDER_AUTH_FAILED' ||
            appError.code === 'PROVIDER_PERMISSION_DENIED' ||
            appError.code === 'PROVIDER_NOT_CONFIGURED'
          ) {
            warnings.push({
              code: appError.code,
              stage: 'WORDSTAT_EXPANSION',
              message: 'Keyword demand provider refused the request',
            });
            break;
          }
        }
      }

      const keywords = [...byNormalized.values()].sort(
        (a, b) => b.frequency - a.frequency || (a.normalized < b.normalized ? -1 : 1),
      );

      if (keywords.length === 0) {
        return {
          status: 'failed',
          errors: [
            new AppError('PROVIDER_UNAVAILABLE', 'Keyword expansion returned nothing').toJSON(),
          ],
          warnings,
        };
      }

      ctx.reportProgress({
        current: seeds.length,
        total: seeds.length,
        labelCode: 'stage.wordstat_expansion.done',
      });

      return {
        status: 'completed',
        warnings,
        data: {
          keywords,
          failedSeeds,
          oldestEvidenceAt: oldest,
          newestEvidenceAt: newest,
          fromCache,
          evidence,
          frequencyMetric: demand.frequencyMetric,
        },
      };
    },
  };
}
