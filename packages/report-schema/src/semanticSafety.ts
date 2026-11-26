import { serpIntentPolicy } from '@scanner/config';
import type { AuditResult } from './auditResult.js';
import { canonicalCandidatesOf, clientActionsOf } from './clientActions.js';
import { isUnsupportedCluster } from './pageRetargeting.js';
import type { KeywordCluster } from './searchIntelligence.js';

const normalize = (url: string): string => url.replace(/\/+$/, '').toLowerCase();

const PRODUCT_SERP: ReadonlySet<string> = new Set(['product_tool', 'category_content']);

const clusterMaps = (result: AuditResult) => {
  const clusters = result.search_intelligence.data?.clusters ?? [];
  return {
    clusters,
    byId: new Map(clusters.map((cluster) => [cluster.cluster_id, cluster] as const)),
    byLabel: new Map(clusters.map((cluster) => [cluster.label, cluster] as const)),
  };
};

/**
 * `semantic_action_safety`: nothing a reader is told to do rests on demand the audit itself did
 * not accept, and nothing that moves or renames a page rests on less than the evidence such a
 * move needs. Checked over the printed action layer and the opportunities behind it, after the
 * withholding filter — so a violation here is an unsafe instruction that would reach the client.
 */
export function semanticActionSafetyViolationsOf(result: AuditResult): string[] {
  const { byId, byLabel } = clusterMaps(result);
  const search = result.search_intelligence.data;
  const violations: string[] = [];

  for (const opportunity of result.opportunities) {
    const cluster = byId.get(opportunity.cluster_id);
    if (cluster === undefined) continue;
    if (isUnsupportedCluster(cluster) || !cluster.relevance.recommendation_eligible) {
      violations.push(`opportunity:${opportunity.id}:cluster_not_actionable`);
    }
  }

  const pageRole = new Map(
    (result.content.data?.pages ?? []).map((page) => [page.url, page.page_type] as const),
  );
  for (const action of clientActionsOf(result).actions) {
    if (action.status === 'withheld') continue;
    const labels = [
      ...(action.landing?.cluster_labels ?? []),
      ...action.metadata.flatMap((entry) => entry.clusters),
    ];
    for (const label of new Set(labels)) {
      const cluster = byLabel.get(label);
      if (cluster !== undefined && isUnsupportedCluster(cluster)) {
        violations.push(`${action.id}:cluster_not_actionable:${label}`);
      }
    }

    for (const entry of action.metadata) {
      if (entry.proposed === null) continue;
      const cluster = byLabel.get(entry.clusters[0] ?? '');
      const serpClass = cluster?.relevance.serp_content?.class ?? null;
      if (
        cluster === undefined ||
        !cluster.relevance.recommendation_eligible ||
        cluster.serp_queries.length === 0 ||
        (serpClass !== null && !PRODUCT_SERP.has(serpClass))
      ) {
        violations.push(`${action.id}:${entry.field}:rewrite_without_validated_target`);
      }
      const type = pageRole.get(entry.url) ?? null;
      if (type === 'article' || type === 'blog_listing') {
        violations.push(`${action.id}:${entry.field}:rewrite_replaces_article_topic`);
      }
    }

    if (action.type === 'landing_consolidation' || action.destructive) {
      if (action.type === 'metadata') continue;
      const relations = search?.intent_relations ?? [];
      const backed = relations.some(
        (relation) =>
          relation.recommendation.action === 'merge_landings' &&
          relation.confidence >= serpIntentPolicy.actionableConfidence &&
          (action.landing?.candidate_urls ?? action.urls).every((url) =>
            relation.recommendation.landing_urls.some(
              (landing) => normalize(landing) === normalize(url),
            ),
          ),
      );
      if (!backed) violations.push(`${action.id}:merge_without_high_confidence`);
    }
  }

  for (const cluster of search?.clusters ?? []) {
    if (!cluster.relevance.recommendation_eligible) continue;
    if (cluster.coverage === 'no_dedicated_landing' && cluster.landing?.state === 'mapped') {
      violations.push(`${cluster.cluster_id}:no_landing_despite_mapping`);
    }
  }
  return violations;
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const left = new Set(a.map(normalize));
  const right = new Set(b.map(normalize));
  return left.size === right.size && [...left].every((url) => right.has(url));
};

/**
 * `landing_mapping_single_source`: one cluster, one list of candidate pages, wherever the report
 * names them — the cluster table, the overlap table, the opportunity and the plan of work.
 */
export function landingMappingSourceViolationsOf(result: AuditResult): string[] {
  const search = result.search_intelligence.data;
  if (search === null) return [];
  const { byId, byLabel } = clusterMaps(result);
  const violations: string[] = [];

  const stored = new Map(search.landing_mappings.map((mapping) => [mapping.cluster_id, mapping]));
  for (const cluster of search.clusters) {
    const landing = cluster.landing;
    if (landing === null || landing.candidate_urls === undefined) continue;
    const canonical = canonicalCandidatesOf(cluster);
    const record = stored.get(cluster.cluster_id);
    if (record !== undefined && !sameSet(record.candidate_urls ?? [], canonical)) {
      violations.push(`${cluster.cluster_id}:stored_mapping_differs`);
    }
    if (landing.primary_url !== null && !canonical.some((url) => url === landing.primary_url)) {
      violations.push(`${cluster.cluster_id}:primary_outside_candidates`);
    }
    for (const url of cluster.cannibalization?.urls ?? []) {
      if (!canonical.includes(url))
        violations.push(`${cluster.cluster_id}:overlap_outside_candidates`);
    }
  }

  for (const opportunity of result.opportunities) {
    const cluster = byId.get(opportunity.cluster_id);
    if (cluster === undefined || opportunity.landing_url === null) continue;
    if (cluster.landing?.candidate_urls === undefined) continue;
    if (!canonicalCandidatesOf(cluster).includes(opportunity.landing_url)) {
      violations.push(`opportunity:${opportunity.id}:landing_outside_candidates`);
    }
  }

  for (const action of clientActionsOf(result).actions) {
    if (action.landing === null || action.status === 'withheld') continue;
    const clusters = action.landing.cluster_labels
      .map((label) => byLabel.get(label))
      .filter((cluster): cluster is KeywordCluster => cluster !== undefined);
    if (clusters.some((cluster) => cluster.landing?.candidate_urls === undefined)) continue;
    const union = new Set(clusters.flatMap(canonicalCandidatesOf).map(normalize));
    const outside = action.landing.candidate_urls.filter((url) => !union.has(normalize(url)));
    if (outside.length > 0) violations.push(`${action.id}:candidates_differ_from_mapping`);
  }
  return violations;
}
