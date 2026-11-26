import { landingDemandPolicy as P } from '@scanner/config';
import type {
  Evidence,
  Finding,
  PageRecord,
  SearchIntelligenceData,
  TemplateCluster,
  VerifiedFact,
} from '@scanner/report-schema';
import { analyzerFact, createFindingEmitter } from '../content/emit.js';
import { keyPageKindOf } from '../site/keyPages.js';

export type LandingDemandFindingInput = {
  search: SearchIntelligenceData;
  pages: PageRecord[];
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

const keyOf = (url: string): string => url.replace(/\/+$/, '').toLowerCase();

const wordsOf = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');

/** A URL shaped like a landing is one only where the page itself did not read as something else. */
const LANDING_SHAPED_TYPES: ReadonlySet<string> = new Set(['landing', 'unknown']);

const isLanding = (page: PageRecord): boolean =>
  page.page_type === 'landing' ||
  (keyPageKindOf(page.normalized_url)?.kind === 'seo_landing' &&
    LANDING_SHAPED_TYPES.has(page.page_type));

/**
 * `SEARCH.LANDING.NO_DEMAND`: a landing no confirmed cluster is mapped to, or whose clusters are
 * asked too rarely to pay for a page. Stated only where the mapping itself worked — at least one
 * confirmed cluster found its landing — because a run whose demand collection failed would
 * otherwise call every landing of the site demandless. A page any cluster still names as a
 * candidate is left to the overlap decisions, which say what to do with it.
 */
export function buildLandingDemandFindings(input: LandingDemandFindingInput): {
  findings: Finding[];
  evidence: Evidence[];
} {
  const confirmed = input.search.clusters.filter(
    (cluster) => cluster.relevance.status === 'confirmed',
  );
  const mapped = confirmed.filter(
    (cluster) => cluster.landing?.status === 'primary' && cluster.landing.primary_url !== null,
  );
  if (mapped.length === 0) return { findings: [], evidence: [] };

  const demandByLanding = new Map<string, { query: string; frequency: number }[]>();
  for (const cluster of mapped) {
    const key = keyOf(cluster.landing!.primary_url!);
    demandByLanding.set(key, [
      ...(demandByLanding.get(key) ?? []),
      { query: cluster.primary_keyword, frequency: cluster.demand.primary_query_frequency },
    ]);
  }
  const contested = new Set(
    input.search.clusters.flatMap((cluster) =>
      [
        ...(cluster.landing?.candidate_urls ?? []),
        ...(cluster.landing?.secondary_urls ?? []),
        ...(cluster.cannibalization?.urls ?? []),
      ].map(keyOf),
    ),
  );

  const neighbours = confirmed
    .filter((cluster) => cluster.relevance.recommendation_eligible)
    .filter((cluster) => cluster.landing?.status !== 'primary')
    .filter((cluster) => cluster.demand.primary_query_frequency >= P.landingMinDemand)
    .sort(
      (a, b) =>
        b.demand.primary_query_frequency - a.demand.primary_query_frequency ||
        (a.cluster_id < b.cluster_id ? -1 : 1),
    )
    .slice(0, P.maxNeighbourClusters)
    .map((cluster) => ({
      query: cluster.primary_keyword,
      frequency: cluster.demand.primary_query_frequency,
    }));

  // The mapping may leave a cluster without a confident landing while a page plainly names it;
  // such a page is aimed at live demand, the mapping just could not choose.
  const liveHeads = confirmed
    .filter((cluster) => cluster.demand.primary_query_frequency >= P.landingMinDemand)
    .map((cluster) => wordsOf(cluster.primary_keyword))
    .filter((words) => words.length > 0);
  const namesLiveDemand = (page: PageRecord): boolean => {
    const snapshot = page.raw ?? page.rendered;
    if (snapshot === null || snapshot === undefined) return false;
    const words = new Set(wordsOf([snapshot.title ?? '', snapshot.h1 ?? ''].join(' ')));
    return liveHeads.some((head) => head.every((word) => words.has(word)));
  };

  const rows: {
    url: string;
    reason: 'no_confirmed_cluster' | 'low_demand';
    clusters: { query: string; frequency: number }[];
  }[] = [];
  const seen = new Set<string>();
  for (const page of input.pages) {
    if (page.error_code !== null || page.http_status !== 200 || !page.indexable.value) continue;
    if (!isLanding(page)) continue;
    const key = keyOf(page.normalized_url);
    if (seen.has(key)) continue;
    seen.add(key);
    const demand = demandByLanding.get(key);
    if (demand === undefined) {
      if (contested.has(key) || namesLiveDemand(page)) continue;
      rows.push({ url: page.normalized_url, reason: 'no_confirmed_cluster', clusters: [] });
      continue;
    }
    if (Math.max(...demand.map((entry) => entry.frequency)) < P.landingMinDemand) {
      rows.push({ url: page.normalized_url, reason: 'low_demand', clusters: demand });
    }
  }
  if (rows.length === 0) return { findings: [], evidence: [] };

  const id = input.nextId();
  const evidence: Evidence = {
    id,
    type: 'keyword',
    source: `provider:${input.search.settings.engine}`,
    observed_at: input.search.freshness.collected_at ?? input.generatedAt,
    value: {
      check: 'landing_demand',
      min_demand: P.landingMinDemand,
      landings: rows,
      neighbours,
    },
  };

  const facts: VerifiedFact[] = [
    ...rows.map((row) =>
      analyzerFact(
        'search.landing_without_demand',
        {
          url: row.url,
          reason: row.reason,
          clusters: row.clusters,
          min_demand: P.landingMinDemand,
        },
        [id],
      ),
    ),
    ...(neighbours.length === 0
      ? []
      : [analyzerFact('search.landing_neighbour_demand', neighbours, [id])]),
  ];

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: () => [id],
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => seen.size,
  });
  emit('SEARCH.LANDING.NO_DEMAND', {
    urls: rows.map((row) => row.url),
    confidence: 'medium',
    facts,
    recommendation: { code: 'search.repurpose_landing' },
  });
  return { findings, evidence: findings.length === 0 ? [] : [evidence] };
}
