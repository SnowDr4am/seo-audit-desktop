import {
  discoverCompetitors,
  refineBySerpOverlap,
  type SerpSelectionPriority,
} from '@scanner/analyzers';
import type {
  DiscoveredCompetitor,
  Evidence,
  SerpQueryRecord,
  SerpRun,
  SerpRunReason,
  SerpSkipReason,
  Warning,
} from '@scanner/report-schema';
import { AppError, ulid, type ProviderBudgetRefusal } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import { normalizeDomain, type SearchContext } from './context.js';
import type { WorkingCluster } from './model.js';
import { planSerpWave, type SerpSkip } from './serpSelection.js';

/** The clusters, plus how the preliminary pass ranked them (R2). */
export type SerpInput = {
  clusters: WorkingCluster[];
  priorities: Map<string, SerpSelectionPriority>;
};

export type SerpOutput = {
  queries: SerpQueryRecord[];
  competitors: DiscoveredCompetitor[];
  clusters: WorkingCluster[];
  evidence: Evidence[];
  oldestEvidenceAt: string | null;
  newestEvidenceAt: string | null;
  fromCache: boolean;
  mode: 'sync' | 'deferred';
  /** Why each unchecked cluster went unchecked, so the report can say so instead of guessing. */
  skipped: SerpSkip[];
  run: SerpRun;
};

const RATE_LIMIT_CODES = new Set(['PROVIDER_RATE_LIMITED', 'PROVIDER_QUOTA_EXCEEDED']);

const skipReasonOfRefusal = (refusal: ProviderBudgetRefusal | null): SerpSkipReason =>
  refusal === 'stage_deadline_exhausted'
    ? 'stage_deadline_exhausted'
    : refusal === 'global_deadline'
      ? 'not_started_due_to_global_cancel'
      : 'query_budget_exhausted';

const WARNING_OF_SKIP: Partial<Record<SerpSkipReason, { code: string; message: string }>> = {
  stage_deadline_exhausted: {
    code: 'SEARCH_SERP_STAGE_DEADLINE',
    message: 'SERP checks stopped at the SERP stage deadline',
  },
  not_started_due_to_global_cancel: {
    code: 'SEARCH_GLOBAL_DEADLINE',
    message: 'SERP checks stopped because the search block reached its overall deadline',
  },
  query_budget_exhausted: {
    code: 'SEARCH_BUDGET_LIMIT_REACHED',
    message: 'SERP checks stopped at the configured budget',
  },
};

/** Domains of the audited site are stripped before a result becomes competitor evidence. */
const domainOf = (url: string): string => {
  try {
    return normalizeDomain(new URL(url).hostname);
  } catch {
    return '';
  }
};

export function createSearchSerpStage(
  search: SearchContext,
  writeEvidence: (relativePath: string, content: string) => string,
): Stage<SerpInput, SerpOutput> {
  return {
    id: 'SEARCH_SERP',
    required: false,
    labelCode: 'stage.search_serp',
    async run(ctx: StageContext, input: SerpInput) {
      const clusters = input.clusters;
      const provider = search.session.serp;
      if (provider === null) {
        return {
          status: 'skipped',
          reasonCode: search.session.unavailableReason ?? 'provider_not_configured',
        };
      }
      const stageStartedAt = Date.now();
      search.session.budget.startStage?.('serp', search.budget.serpStageDeadlineMs);

      const warnings: Warning[] = [];
      const evidence: Evidence[] = [];
      const records: SerpQueryRecord[] = [];

      // SERP is by far the most expensive call in the audit, so it is spent on a bounded set
      // of representative queries, never on every keyword (CP3 § 19).
      const depth = Math.min(search.budget.serpResultsPerQuery, provider.maxDepth);
      const mode: 'sync' | 'deferred' =
        search.profile.id === 'deep' && provider.supportsDeferred ? 'deferred' : 'sync';

      /**
       * Which clusters are worth the money, decided by the preliminary opportunity pass
       * rather than by how sure the keyword filter was about a head query (R2). A cluster
       * whose head only *might* belong to this site is still kept in the semantic core and
       * in the report; it just does not outrank a cluster the confirmation model tied to the
       * product (CP3 § 19).
       */
      const plan = planSerpWave({
        clusters,
        priorities: input.priorities,
        budget: search.budget,
      });
      const planned = plan.entries;
      const skipped: SerpSkip[] = [...plan.skipped];

      let done = 0;
      let oldest: string | null = null;
      let newest: string | null = null;
      let fromCache = false;
      let executed = 0;
      let emptyResults = 0;
      let failed = 0;
      let rateLimited = 0;
      let stoppedBy: SerpSkipReason | null = null;
      const operation = `search.web.${mode}`;

      for (const item of planned) {
        ctx.reportProgress({
          current: done,
          total: planned.length,
          labelCode: 'stage.search_serp.checking',
        });
        done += 1;

        if (!search.session.budget.allows(operation)) {
          const reason = skipReasonOfRefusal(search.session.budget.refusalOf?.(operation) ?? null);
          stoppedBy = reason;
          const warning = WARNING_OF_SKIP[reason]!;
          warnings.push({
            code: warning.code,
            stage: 'SEARCH_SERP',
            message: warning.message,
            details: { checked: done - 1, planned: planned.length, reason },
          });
          for (const rest of planned.slice(done - 1)) {
            skipped.push({ clusterId: rest.cluster.clusterId, reason });
          }
          break;
        }

        try {
          const response = await provider.search({
            query: item.query,
            regionId: search.settings.region.id,
            language: search.settings.language,
            depth,
            mode,
          });
          search.session.budget.consume(operation);
          executed += 1;

          fromCache = fromCache || response.cacheHit;
          if (oldest === null || response.collectedAt < oldest) oldest = response.collectedAt;
          if (newest === null || response.collectedAt > newest) newest = response.collectedAt;

          if (response.documents.length === 0) {
            // An empty page is the engine's answer, not a window the site was absent from:
            // attributing it to the cluster would read as "not found in the Top-0".
            emptyResults += 1;
            skipped.push({
              clusterId: item.cluster.clusterId,
              reason: 'provider_returned_no_results',
            });
            continue;
          }

          const results = response.documents.map((document) => {
            const domain = normalizeDomain(
              document.domain === '' ? domainOf(document.url) : document.domain,
            );
            return {
              rank: document.rank,
              url: document.url,
              domain,
              title: document.title,
              snippet: document.snippet,
              is_target: search.ownDomains.has(domain),
            };
          });

          const sitePositions = results
            .filter((result) => result.is_target)
            .map((result) => ({ rank: result.rank, url: result.url }));

          // A public audit sees a window, not the whole index. "Not in the checked top N" is
          // the only honest thing to say about a site that did not appear — never rank 0
          // and never "not ranked" (CP3 § 21).
          const bestRank = sitePositions.length === 0 ? null : sitePositions[0]!.rank;

          const artifactRef =
            response.raw === null
              ? null
              : writeEvidence(`search/serp-${records.length + 1}.xml`, response.raw);

          records.push({
            query: item.query,
            normalized: item.cluster.primaryNormalized,
            cluster_id: item.cluster.clusterId,
            selection_reason: item.reason,
            engine: search.settings.engine,
            region_id: search.settings.region.id,
            mode: response.mode,
            collected_at: response.collectedAt,
            cache_hit: response.cacheHit,
            depth_checked: response.depthChecked,
            found_total: response.foundTotal,
            results,
            site_positions: sitePositions,
            best_rank: bestRank,
            not_found_within_top: bestRank === null ? response.depthChecked : null,
            evidence_ref: artifactRef,
          });

          evidence.push({
            id: ulid(),
            type: 'serp_result',
            source: `provider:${provider.meta.id}`,
            observed_at: response.collectedAt,
            keyword: item.query,
            value: {
              api_version: provider.meta.apiVersion,
              mode: response.mode,
              region: search.settings.region.id,
              depth_checked: response.depthChecked,
              best_rank: bestRank,
              cache_hit: response.cacheHit,
            },
            ...(artifactRef === null ? {} : { artifact_ref: artifactRef }),
          });
        } catch (error) {
          const appError = AppError.from(error);
          failed += 1;
          const throttled = RATE_LIMIT_CODES.has(appError.code);
          if (throttled) rateLimited += 1;
          warnings.push({
            code: appError.code,
            stage: 'SEARCH_SERP',
            message: 'A result page could not be checked',
          });
          skipped.push({
            clusterId: item.cluster.clusterId,
            reason: throttled ? 'rate_limited' : 'provider_error',
          });
          if (
            appError.code === 'PROVIDER_AUTH_FAILED' ||
            appError.code === 'PROVIDER_PERMISSION_DENIED' ||
            appError.code === 'PROVIDER_NOT_CONFIGURED' ||
            appError.code === 'PROVIDER_QUOTA_EXCEEDED'
          ) {
            for (const rest of planned.slice(done)) {
              skipped.push({
                clusterId: rest.cluster.clusterId,
                reason: throttled ? 'rate_limited' : 'provider_error',
              });
            }
            break;
          }
        }
      }

      const run = serpRunOf({
        planned: planned.length,
        executed,
        withResults: records.length,
        emptyResults,
        failed,
        rateLimited,
        stoppedBy,
        deadlineMs: search.budget.serpStageDeadlineMs,
        elapsedMs: Date.now() - stageStartedAt,
      });

      if (records.length === 0) {
        ctx.reportProgress({
          current: planned.length,
          total: Math.max(1, planned.length),
          labelCode: 'stage.search_serp.done',
        });
        return {
          status: 'completed',
          warnings,
          data: {
            queries: [],
            competitors: [],
            clusters,
            evidence,
            oldestEvidenceAt: null,
            newestEvidenceAt: null,
            fromCache: false,
            mode,
            skipped,
            run,
          },
        };
      }

      const byCluster = new Map<string, SerpQueryRecord[]>();
      for (const record of records) {
        if (record.cluster_id === null) continue;
        byCluster.set(record.cluster_id, [...(byCluster.get(record.cluster_id) ?? []), record]);
      }

      for (const cluster of clusters) {
        const checked = byCluster.get(cluster.clusterId) ?? [];
        if (checked.length === 0) continue;
        cluster.serpQueries = checked.map((record) => record.query);
        const ranks = checked
          .map((record) => record.best_rank)
          .filter((rank): rank is number => rank !== null);
        cluster.bestRank = ranks.length === 0 ? null : Math.min(...ranks);
        cluster.rankingUrls = [
          ...new Set(checked.flatMap((record) => record.site_positions.map((p) => p.url))),
        ];
        cluster.notFoundWithinTop =
          cluster.bestRank === null
            ? Math.max(...checked.map((record) => record.depth_checked))
            : null;
      }

      // Two head queries that return the same domains are the same question, whatever the
      // wording said. This is free: it reuses result pages already paid for (CP3 § 23).
      const serpDomains = new Map<string, string[]>();
      for (const record of records) {
        const existing = serpDomains.get(record.normalized) ?? [];
        serpDomains.set(record.normalized, [
          ...existing,
          ...record.results.slice(0, 10).map((result) => result.domain),
        ]);
      }

      const byId = new Map(clusters.map((cluster) => [cluster.clusterId, cluster] as const));
      const refined = refineBySerpOverlap(
        clusters.map((cluster) => ({
          clusterId: cluster.clusterId,
          primary: {
            normalized: cluster.primaryNormalized,
            original: cluster.primaryKeyword,
            frequency: cluster.demand.primary_query_frequency,
            intent: cluster.intent,
            intentConfidence: cluster.intentConfidence,
          },
          members: cluster.keywords.map((keyword) => ({
            normalized: keyword.normalized,
            original: keyword.query,
            frequency: keyword.frequency,
            intent: keyword.intent,
            intentConfidence: keyword.intent_confidence,
          })),
          intent: cluster.intent,
          intentConfidence: cluster.intentConfidence,
          evidenceCodes: cluster.evidenceCodes,
          confidence: cluster.confidence,
        })),
        serpDomains,
      );

      const survivors = new Set(refined.map((group) => group.clusterId));
      const merged: WorkingCluster[] = [];
      for (const group of refined) {
        const cluster = byId.get(group.clusterId);
        if (cluster === undefined) continue;
        const absorbed = group.members
          .map((member) => member.normalized)
          .filter((normalized) => normalized !== cluster.primaryNormalized);
        const extra = clusters
          .filter((other) => !survivors.has(other.clusterId))
          .filter((other) => absorbed.includes(other.primaryNormalized));
        for (const other of extra) {
          cluster.keywords = [...cluster.keywords, ...other.keywords];
          for (const keyword of other.keywords) keyword.cluster_id = cluster.clusterId;
        }
        cluster.evidenceCodes = group.evidenceCodes;
        merged.push(cluster);
      }

      ctx.reportProgress({
        current: planned.length,
        total: planned.length,
        labelCode: 'stage.search_serp.done',
      });

      return {
        status: 'completed',
        warnings,
        data: {
          queries: records,
          competitors: discoverCompetitors(records, {
            ownDomains: search.ownDomains,
            maxDomains: 25,
          }),
          clusters: merged.length === 0 ? clusters : merged,
          evidence,
          oldestEvidenceAt: oldest,
          newestEvidenceAt: newest,
          fromCache,
          mode,
          skipped,
          run,
        },
      };
    },
  };
}

/**
 * One stated cause for a stage that measured less than it planned. A stop imposed by our own
 * clock or budget outranks what the provider did before it: had the stage continued, the
 * provider's answers would have been different.
 */
export function serpRunOf(input: {
  planned: number;
  executed: number;
  withResults: number;
  emptyResults: number;
  failed: number;
  rateLimited: number;
  stoppedBy: SerpSkipReason | null;
  deadlineMs: number | null;
  elapsedMs: number | null;
}): SerpRun {
  const status: SerpRun['status'] =
    input.planned > 0 && input.withResults === input.planned
      ? 'measured'
      : input.withResults > 0
        ? 'partial'
        : 'not_measured';

  let reason: SerpRunReason | null = null;
  if (status !== 'measured') {
    if (input.planned === 0) reason = 'no_eligible_clusters';
    else if (input.stoppedBy === 'stage_deadline_exhausted') reason = 'stage_deadline_exhausted';
    else if (input.stoppedBy === 'not_started_due_to_global_cancel') {
      reason = 'not_started_due_to_global_cancel';
    } else if (input.stoppedBy === 'query_budget_exhausted') reason = 'query_budget_exhausted';
    else if (input.failed > 0 && input.rateLimited === input.failed) reason = 'quota_rate_limited';
    else if (input.failed > 0) reason = 'provider_error';
    else if (input.emptyResults > 0) reason = 'provider_returned_no_results';
  }

  return {
    status,
    reason,
    planned: input.planned,
    executed: input.executed,
    with_results: input.withResults,
    empty_results: input.emptyResults,
    failed: input.failed,
    stage_deadline_ms: input.deadlineMs,
    elapsed_ms: input.elapsedMs === null ? null : Math.max(0, Math.round(input.elapsedMs)),
  };
}
