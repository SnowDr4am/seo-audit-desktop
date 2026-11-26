import {
  analyzeSerpIntent,
  buildBrandFindings,
  buildIndexFindings,
  buildLandingDemandFindings,
  buildSerpIntentFindings,
  buildVisibilityFindings,
  buildWordingFindings,
  SERP_INTENT_VERSION,
  stableSnapshotOf,
  type IntentCluster,
  type IntentSerpResult,
} from '@scanner/analyzers';
import type {
  CompetitorIntelligenceData,
  Evidence,
  Finding,
  KeywordCluster,
  PageRecord,
  SearchIntelligenceData,
  SerpIntentRelation,
  TemplateCluster,
} from '@scanner/report-schema';

/**
 * R4. The SERP intent layer, attached to a search section that is otherwise finished.
 *
 * It runs *after* the competitor block rather than inside the search block for one measured
 * reason: the only place the audit holds a document type for a result URL is the competitor
 * pages CP4 downloaded and `classify@1` read. Running earlier would leave
 * `page_type_agreement` permanently `unknown` and the mixed-SERP guard permanently silent —
 * two policy rules that would exist only on paper. Nothing here costs a provider call: both
 * inputs are already in the result.
 *
 * The step is additive. It does not touch a cluster, a mapping or a coverage status;
 * `refineBySerpOverlap` keeps deciding what is one cluster, and this keeps deciding what is
 * one landing page. Those are different questions, and the audit is now able to answer them
 * differently — two clusters may stay two rows of the report while the SERP says one page
 * serves both.
 */
export type SerpIntentAttachInput = {
  search: SearchIntelligenceData;
  competitors: CompetitorIntelligenceData | null;
  pages: PageRecord[];
};

/**
 * The document type of a result URL, but only where the audit actually classified the page:
 * the competitor pages CP4 downloaded and the site's own pages. Everything else answers
 * `null`, which is what keeps `page_type_agreement` at `unknown` instead of at a guess made
 * from the shape of a URL.
 */
function pageTypeIndex(input: SerpIntentAttachInput): (url: string) => string | null {
  const byUrl = new Map<string, string>();
  for (const page of input.pages) {
    if (page.page_type === 'unknown') continue;
    byUrl.set(page.normalized_url, page.page_type);
    byUrl.set(page.final_url, page.page_type);
  }
  for (const profile of input.competitors?.competitor_profiles ?? []) {
    if (profile.page_type === 'unknown') continue;
    byUrl.set(profile.url, profile.page_type);
  }
  for (const profile of input.competitors?.target_profiles ?? []) {
    if (profile.page_type === 'unknown') continue;
    byUrl.set(profile.url, profile.page_type);
  }
  return (url) => byUrl.get(url) ?? null;
}

const primaryLandingOf = (cluster: KeywordCluster): string | null =>
  cluster.landing !== null && cluster.landing.status === 'primary'
    ? cluster.landing.primary_url
    : null;

export function attachSerpIntent(input: SerpIntentAttachInput): SearchIntelligenceData {
  const { search } = input;

  const ownPageType = new Map(
    input.pages
      .filter((page) => page.page_type !== 'unknown')
      .map((page) => [page.normalized_url, page.page_type] as const),
  );
  const ownLead = new Map(
    input.pages.flatMap((page) => {
      const snapshot = stableSnapshotOf(page);
      if (snapshot === null) return [];
      const lead = [
        snapshot.title ?? '',
        ...(snapshot.h1s.length > 0 ? snapshot.h1s : [snapshot.h1 ?? '']),
      ]
        .join(' ')
        .trim();
      return lead === '' ? [] : [[page.normalized_url, lead] as const];
    }),
  );

  const byCluster = new Map<string, SearchIntelligenceData['serp']>();
  for (const query of search.serp) {
    if (query.cluster_id === null) continue;
    byCluster.set(query.cluster_id, [...(byCluster.get(query.cluster_id) ?? []), query]);
  }

  const clusters: IntentCluster[] = search.clusters.map((cluster) => {
    const queries = byCluster.get(cluster.cluster_id) ?? [];
    // One result set per cluster: the union of its checked queries, deduplicated by URL and
    // kept at the best rank each URL reached. Two queries of one cluster put to one engine are
    // two views of one demand, and counting a URL twice would inflate the overlap.
    const best = new Map<string, IntentSerpResult>();
    for (const query of queries) {
      for (const result of query.results) {
        const existing = best.get(result.url);
        if (existing === undefined || result.rank < existing.rank) {
          best.set(result.url, { rank: result.rank, url: result.url, domain: result.domain });
        }
      }
    }
    const landing = primaryLandingOf(cluster);

    return {
      clusterId: cluster.cluster_id,
      label: cluster.label,
      headQuery: cluster.primary_keyword,
      intent: cluster.intent,
      demand: cluster.demand.primary_query_frequency,
      queries: queries.map((query) => query.query),
      serpChecked: queries.length > 0,
      results: [...best.values()].sort((a, b) => a.rank - b.rank || (a.url < b.url ? -1 : 1)),
      collectedAt:
        queries
          .map((query) => query.collected_at)
          .sort()
          .at(-1) ?? null,
      landingUrl: landing,
      landingPageType: landing === null ? null : (ownPageType.get(landing) ?? null),
      landingLead: landing === null ? null : (ownLead.get(landing) ?? null),
      observedCannibalization: cluster.cannibalization?.kind === 'observed_cannibalization',
    } satisfies IntentCluster;
  });

  const relations = analyzeSerpIntent({
    clusters,
    provider: search.serp[0]?.engine ?? null,
    pageTypeOf: pageTypeIndex(input),
  });

  return withRelations(search, relations);
}

/**
 * `versions.serp_intent` is set here and nowhere else, so it is set exactly when the analysis
 * ran. That is what lets a reader tell an audit whose demand genuinely does not overlap from
 * one that never compared any pair: the two produce the same empty list, and only the version
 * separates them.
 */
function withRelations(
  search: SearchIntelligenceData,
  relations: SerpIntentRelation[],
): SearchIntelligenceData {
  const count = (status: SerpIntentRelation['status']): number =>
    relations.filter((relation) => relation.status === status).length;
  return {
    ...search,
    versions: { ...search.versions, serp_intent: SERP_INTENT_VERSION },
    intent_relations: relations,
    summary: {
      ...search.summary,
      shared_intent_pairs: count('shared_intent'),
      separate_intent_pairs: count('separate_intent'),
      insufficient_intent_pairs: count('insufficient_serp_evidence'),
    },
  };
}

export const SEARCH_INTENT_RULESET_VERSION = 'ruleset@1';

export type FinalizeSearchIntentInput = {
  search: SearchIntelligenceData;
  pages: PageRecord[];
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
  /** Quoted as the page to inspect when no confirmed cluster has a landing. */
  seedUrl?: string;
};

/**
 * R4. The last word on the intent layer: the relations are decided, and the findings that
 * rest on them are emitted here rather than at `attachSerpIntent`, so the plan of work is
 * built from the final confidence rather than from a number that was about to change.
 */
export function finalizeSearchIntent(input: FinalizeSearchIntentInput): {
  search: SearchIntelligenceData;
  findings: Finding[];
  evidence: Evidence[];
} {
  const labels = new Map(
    input.search.clusters.map((cluster) => [cluster.cluster_id, cluster.label] as const),
  );
  const { findings, evidence } = buildSerpIntentFindings({
    relations: input.search.intent_relations,
    labelOf: (id) => labels.get(id) ?? id,
    templates: input.templates,
    nextId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    clusterCount: input.search.clusters.length,
  });

  const visibility = buildVisibilityFindings({
    search: input.search,
    seedUrl: input.seedUrl ?? input.pages[0]?.normalized_url ?? '',
    templates: input.templates,
    nextId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
  });

  const indexed = buildIndexFindings({
    search: input.search,
    seedUrl: input.seedUrl ?? input.pages[0]?.normalized_url ?? '',
    templates: input.templates,
    nextId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
  });

  const brand = buildBrandFindings({
    search: input.search,
    seedUrl: input.seedUrl ?? input.pages[0]?.normalized_url ?? '',
    templates: input.templates,
    nextId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
  });

  const wording = buildWordingFindings({
    search: input.search,
    pages: input.pages,
    templates: input.templates,
    nextId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
  });

  const landingDemand = buildLandingDemandFindings({
    search: input.search,
    pages: input.pages,
    templates: input.templates,
    nextId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
  });

  return {
    search: input.search,
    findings: [
      ...findings,
      ...visibility.findings,
      ...indexed.findings,
      ...brand.findings,
      ...wording.findings,
      ...landingDemand.findings,
    ],
    evidence: [
      ...evidence,
      ...visibility.evidence,
      ...indexed.evidence,
      ...brand.evidence,
      ...wording.evidence,
      ...landingDemand.evidence,
    ],
  };
}
