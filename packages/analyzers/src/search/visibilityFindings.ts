import { searchVisibilityPolicy as P } from '@scanner/config';
import {
  searchIndexVerdictOf,
  type Evidence,
  type Finding,
  type SearchIntelligenceData,
  type TemplateCluster,
} from '@scanner/report-schema';
import { analyzerFact, createFindingEmitter } from '../content/emit.js';

export type VisibilityFindingInput = {
  search: SearchIntelligenceData;
  seedUrl: string;
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

/**
 * `SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP`. Counted over the result pages of confirmed
 * demand only: a site not ranking for a song it was never about says nothing about the site.
 * The finding states what was measured — N queries, depth D, found in none — and asks for the
 * check that separates "not indexed" from "indexed and outranked"; it never states which of the
 * two it is.
 */
export function buildVisibilityFindings(input: VisibilityFindingInput): {
  findings: Finding[];
  evidence: Evidence[];
} {
  const { search } = input;
  if (search.serp_run.status === 'not_measured') return { findings: [], evidence: [] };
  // A site the index check found absent cannot rank: `SEARCH.INDEX.NOT_INDEXED` carries this.
  if (searchIndexVerdictOf(search.index).verdict === 'not_indexed') {
    return { findings: [], evidence: [] };
  }

  const confirmed = new Map(
    search.clusters
      .filter((cluster) => cluster.relevance.status === 'confirmed')
      .map((cluster) => [cluster.cluster_id, cluster] as const),
  );
  const checked = search.serp.filter(
    (record) =>
      record.cluster_id !== null && confirmed.has(record.cluster_id) && record.results.length > 0,
  );
  if (checked.length < P.minCheckedQueries) return { findings: [], evidence: [] };
  if (checked.some((record) => record.best_rank !== null)) return { findings: [], evidence: [] };

  const depth = Math.max(...checked.map((record) => record.depth_checked));
  const indexed = ['indexed', 'partial'].includes(searchIndexVerdictOf(search.index).verdict);
  const landings = [
    ...new Set(
      checked
        .map((record) => confirmed.get(record.cluster_id!)?.landing ?? null)
        .map((landing) => (landing?.status === 'primary' ? landing.primary_url : null))
        .filter((url): url is string => url !== null),
    ),
  ]
    .sort()
    .slice(0, P.maxQuotedUrls);
  const urls = landings.length > 0 ? landings : [input.seedUrl];

  const id = input.nextId();
  const evidence: Evidence = {
    id,
    type: 'serp_result',
    source: `provider:${checked[0]?.engine ?? 'serp'}`,
    observed_at:
      checked
        .map((record) => record.collected_at)
        .sort()
        .at(-1) ?? input.generatedAt,
    value: {
      queries_checked: checked.length,
      queries_found: 0,
      depth_checked: depth,
      queries: checked.map((record) => record.query).slice(0, 50),
    },
  };

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: () => [id],
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => urls.length,
  });
  emit(
    indexed
      ? 'SEARCH.VISIBILITY.INDEXED_NOT_RANKING'
      : 'SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP',
    {
      urls,
      siteWide: true,
      confidence: 'high',
      facts: [
        analyzerFact(
          'search.visibility_not_found',
          { queries_checked: checked.length, queries_found: 0, depth_checked: depth },
          [id],
        ),
      ],
      ...(indexed
        ? {}
        : {
            inference: {
              code: 'search.visibility_not_found_is_not_deindexing',
              basedOn: ['search.visibility_not_found'],
            },
            recommendation: {
              code: 'search.check_indexing_and_visibility',
              params: { queries: checked.length, depth },
            },
          }),
    },
  );
  return { findings, evidence: findings.length === 0 ? [] : [evidence] };
}
