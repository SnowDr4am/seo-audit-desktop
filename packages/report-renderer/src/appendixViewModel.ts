import { landingDemandPolicy } from '@scanner/config';
import type { AuditResult, ReportFacts } from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import type { ActionPlanView } from './actionPlanViewModel.js';
import type { CompetitorView } from './competitorViewModel.js';
import type { SearchClusterView, SearchView } from './searchViewModel.js';
import type { FindingView } from './viewModel.js';
import { directionsOf } from './mainViewModel.js';

export type AppendixTableView = {
  title: string;
  intro: string | null;
  head: string[];
  rows: { key: string; cells: string[]; sub: (string | null)[] }[];
  note: string | null;
};

/**
 * Everything after «Приложение» in the client PDF. It holds only what an executor — a person or
 * a model doing the SEO work — needs to carry the plan out: which page answers which demand,
 * what competitors have that the site lacks, the minor findings with the task that closes each,
 * and how the data was gathered. Internal scores, confidence levels and collection budgets stay
 * in the view model for the desktop screen and never reach this block.
 */
export type ClientAppendixView = {
  demandMap: AppendixTableView | null;
  competitorGaps: AppendixTableView | null;
  remaining: AppendixTableView | null;
  method: { title: string; checked: string[]; notChecked: string[] };
};

const DEMAND_MAP_ROWS = 12;

const fill = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

const dateOnly = (iso: string | null): string | null => {
  if (iso === null) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
};

function pageCellOf(cluster: SearchClusterView, t: Translate): [string, string | null] {
  if (cluster.landingPath !== null) {
    return [cluster.landingPath, t(`appendix.demand.state.${cluster.coverage}`, '') || null];
  }
  if (cluster.candidatePaths.length === 0) return [t('appendix.demand.no_page'), null];
  const more = cluster.candidateMore > 0 ? ` +${cluster.candidateMore}` : '';
  return [
    t('appendix.demand.not_chosen'),
    fill(t('appendix.demand.candidates'), { paths: `${cluster.candidatePaths.join(', ')}${more}` }),
  ];
}

function positionOf(cluster: SearchClusterView, depth: number | null, t: Translate): string {
  if (cluster.bestRank !== null) return fill(t('appendix.demand.rank'), { rank: cluster.bestRank });
  if (cluster.positionLabel === t('search.position.not_checked')) {
    return t('appendix.demand.not_checked');
  }
  return depth === null
    ? t('appendix.demand.not_found')
    : fill(t('appendix.demand.not_found_depth'), { depth });
}

export function buildClientAppendixView(input: {
  result: AuditResult;
  facts: ReportFacts;
  t: Translate;
  n: (value: number) => string;
  search: SearchView;
  competitors: CompetitorView;
  plan: ActionPlanView;
  remainingFindings: FindingView[];
  /** Audit status line, set only when the run did not complete. */
  statusLine: string | null;
  /** Sections the collection left partial or empty, already worded for a reader. */
  sectionGaps: string[];
}): ClientAppendixView {
  const { result, facts, t, n, search, competitors, plan, remainingFindings } = input;
  const data = result.search_intelligence.data;
  const depth = facts.search.serp.depth ?? data?.limits.serp_depth ?? null;

  // The same deduplicated directions the demand section counts, so the two tables agree on
  // what a direction is and on its monthly number.
  const confirmed = (data?.clusters ?? []).filter(
    (cluster) => cluster.relevance.status === 'confirmed',
  );
  const confirmedFrequency = new Map(
    confirmed.map(
      (cluster) => [cluster.cluster_id, cluster.demand.primary_query_frequency] as const,
    ),
  );
  const viewById = new Map(search.clusters.map((cluster) => [cluster.id, cluster] as const));
  const directions = directionsOf(confirmed)
    .map((cluster) => viewById.get(cluster.cluster_id))
    .filter((cluster): cluster is SearchClusterView => cluster !== undefined);
  // A direction below the landing threshold is not worth a page of its own; listing it here
  // would ask the executor to aim a page at it.
  const shownDirections = directions
    .filter(
      (cluster) =>
        (confirmedFrequency.get(cluster.id) ?? 0) >= landingDemandPolicy.landingMinDemand,
    )
    .slice(0, DEMAND_MAP_ROWS);
  const demandMap: AppendixTableView | null =
    shownDirections.length === 0
      ? null
      : {
          title: t('appendix.demand.title'),
          intro: t('appendix.demand.intro'),
          head: [
            t('appendix.demand.head.direction'),
            t('appendix.demand.head.shows'),
            t('appendix.demand.head.page'),
            t('appendix.demand.head.position'),
          ],
          rows: shownDirections.map((cluster) => {
            const [page, pageNote] = pageCellOf(cluster, t);
            return {
              key: cluster.id,
              cells: [
                cluster.primaryKeyword,
                cluster.frequency,
                page,
                positionOf(cluster, depth, t),
              ],
              sub: [null, null, pageNote, null],
            };
          }),
          note:
            directions.length > shownDirections.length
              ? fill(t('appendix.demand.more'), {
                  count: n(directions.length - shownDirections.length),
                  min: n(landingDemandPolicy.landingMinDemand),
                })
              : null,
        };

  const gaps = competitors.available ? competitors.gaps : [];
  // Evidence merged across clusters can name more domains than the count it backs; a list that
  // disagrees with «есть у N» beside it is left out rather than printed.
  const domainsOf = (gap: CompetitorView['gaps'][number]): string | null => {
    const domains = [...new Set(gap.evidence.map((entry) => entry.domain))];
    return domains.length > 0 && domains.length === gap.competitorPresent
      ? domains.join(', ')
      : null;
  };
  const competitorGaps: AppendixTableView | null =
    gaps.length === 0
      ? null
      : {
          title: t('appendix.gaps.title'),
          intro: t('appendix.gaps.intro'),
          head: [
            t('appendix.gaps.head.factor'),
            t('appendix.gaps.head.who'),
            t('appendix.gaps.head.ours'),
            t('appendix.gaps.head.todo'),
          ],
          rows: gaps.map((gap) => ({
            key: gap.id,
            cells: [
              gap.factorLabel,
              fill(t('appendix.gaps.who'), {
                present: gap.competitorPresent,
                total: gap.competitorCount,
              }),
              gap.targetPath === null
                ? t('appendix.gaps.ours_site')
                : fill(t('appendix.gaps.ours_page'), { path: gap.targetPath }),
              gap.recommendation,
            ],
            sub: [null, domainsOf(gap), null, null],
          })),
          note: null,
        };

  const planNumberOf = (findingId: string): number | null => {
    for (const horizon of plan.horizons) {
      for (const group of horizon.groups) {
        if (group.findingIds.includes(findingId)) return group.order;
      }
    }
    return plan.decisions.find((group) => group.findingIds.includes(findingId))?.order ?? null;
  };
  const remaining: AppendixTableView | null =
    remainingFindings.length === 0
      ? null
      : {
          title: t('main.remaining.title'),
          intro: t('main.remaining.note'),
          head: [
            t('appendix.remaining.head.finding'),
            t('appendix.remaining.head.where'),
            t('appendix.remaining.head.todo'),
            t('appendix.remaining.head.task'),
          ],
          rows: remainingFindings.map((finding) => {
            const task = planNumberOf(finding.id);
            const where =
              finding.samplePath ??
              finding.templateRows[0]?.templateLabel ??
              t('appendix.remaining.site');
            return {
              key: finding.id,
              cells: [
                finding.title,
                where,
                finding.recommendation ??
                  (task === null ? '—' : fill(t('appendix.remaining.see_task'), { task })),
                task === null ? '—' : `№${task}`,
              ],
              sub: [
                null,
                finding.totalCount > 0
                  ? fill(t('appendix.remaining.affected'), {
                      affected: n(finding.affectedCount),
                      total: n(finding.totalCount),
                    })
                  : null,
                null,
                null,
              ],
            };
          }),
          note: null,
        };

  return {
    demandMap,
    competitorGaps,
    remaining,
    method: methodOf({ result, facts, t, n, depth }, input.statusLine, input.sectionGaps),
  };
}

function methodOf(
  input: {
    result: AuditResult;
    facts: ReportFacts;
    t: Translate;
    n: (value: number) => string;
    depth: number | null;
  },
  statusLine: string | null,
  sectionGaps: string[],
): ClientAppendixView['method'] {
  const { result, facts, t, n, depth } = input;
  const checked: string[] = [];
  const notChecked: string[] = [...(statusLine === null ? [] : [statusLine]), ...sectionGaps];
  const crawl = facts.crawl;

  const auditDate = dateOnly(result.metadata.finished_at ?? result.metadata.created_at);
  if (auditDate !== null) checked.push(fill(t('appendix.method.date'), { date: auditDate }));

  checked.push(
    fill(t(crawl.cut_short ? 'appendix.method.crawl_cut' : 'appendix.method.crawl'), {
      fetched: n(crawl.pages_fetched),
      discovered: n(crawl.urls_discovered ?? crawl.pages_fetched),
    }),
  );
  if (crawl.rendered > 0) {
    checked.push(fill(t('appendix.method.rendered'), { rendered: n(crawl.rendered) }));
  }
  if (crawl.excluded_total > 0) {
    notChecked.push(fill(t('appendix.method.excluded'), { count: n(crawl.excluded_total) }));
  }
  const renderMissed = (crawl.render_selected ?? crawl.rendered) - crawl.rendered;
  if (renderMissed > 0) {
    const noBrowser = result.warnings.some((warning) => warning.code === 'BROWSER_UNAVAILABLE');
    notChecked.push(
      fill(t('appendix.method.render_missed'), {
        count: n(renderMissed),
        reason: noBrowser ? t('appendix.method.render_no_browser') : '',
      }).trim(),
    );
  }

  const search = result.search_intelligence.data;
  if (search !== null) {
    const collected = dateOnly(
      search.freshness.oldest_evidence_at ?? search.freshness.collected_at ?? null,
    );
    checked.push(
      fill(t('appendix.method.demand'), {
        region: search.settings.region.label,
        queries: n(search.summary.keywords_relevant),
      }),
    );
    const serp = facts.search.serp;
    if (serp.state !== 'not_measured' && serp.checked_queries > 0) {
      checked.push(
        fill(t('appendix.method.serp'), {
          queries: n(serp.checked_queries),
          depth: depth ?? '—',
        }),
      );
      if (serp.unchecked_clusters !== null && serp.unchecked_clusters > 0) {
        notChecked.push(
          fill(t('appendix.method.serp_partial'), { count: n(serp.unchecked_clusters) }),
        );
      }
    } else {
      notChecked.push(t('appendix.method.serp_none'));
    }
    if (collected !== null && collected !== auditDate) {
      checked.push(fill(t('appendix.method.collected'), { date: collected }));
    }
    const index = search.index;
    if (index !== null && index.status === 'checked') {
      checked.push(fill(t('appendix.method.index'), { checked: n(index.checked_urls) }));
    }
  } else {
    notChecked.push(t('appendix.method.search_none'));
  }

  const ci = result.competitor_intelligence.data;
  if (ci !== null && ci.summary.competitor_pages_fetched > 0) {
    checked.push(
      fill(t('appendix.method.competitors'), {
        pages: n(ci.summary.competitor_pages_fetched),
        domains: n(ci.summary.comparable),
      }),
    );
  }

  const performance = result.performance.data;
  const measured = performance?.sampling.measured ?? 0;
  const fieldMeasured = (performance?.field.records.length ?? 0) > 0;
  if (measured > 0) {
    checked.push(
      fill(t(fieldMeasured ? 'appendix.method.speed_field' : 'appendix.method.speed_lab'), {
        pages: n(measured),
      }),
    );
  } else {
    notChecked.push(t('appendix.method.speed_none'));
  }

  notChecked.push(t('appendix.method.private_data'));
  return { title: t('appendix.method.title'), checked, notChecked };
}
