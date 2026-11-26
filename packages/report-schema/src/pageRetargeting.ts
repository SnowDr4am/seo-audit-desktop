import { pageRetargetingPolicy as P } from '@scanner/config';
import type { AuditResult } from './auditResult.js';
import type {
  ContentPageAnalysis,
  PagePlan,
  PagePlanSupporting,
  PagePlanTitle,
} from './content.js';
import type { KeywordCluster } from './searchIntelligence.js';

export type PageRole = 'action' | 'information' | 'listing' | 'other';
export type ClusterFit = 'compatible' | 'uncertain' | 'incompatible';

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');

/** The research or reading markers a query or a heading carries: «лучшие», «промты», «как». */
export function researchMarkersIn(text: string | null | undefined): string[] {
  if (text === null || text === undefined) return [];
  const found = new Set<string>();
  for (const word of wordsOf(text)) {
    for (const stem of P.researchStems) if (word.startsWith(stem)) found.add(stem);
    if ((P.researchWords as readonly string[]).includes(word)) found.add(word);
  }
  return [...found];
}

/**
 * What a page is for, read off the page rather than off the demand mapped to it: its type, and —
 * for a landing — whether its own Title and H1 already present it as a list or a review.
 */
export function pageRoleOf(page: {
  page_type: string;
  title: string | null;
  h1: string | null;
}): PageRole {
  const type = page.page_type;
  if ((P.informationPageTypes as readonly string[]).includes(type)) return 'information';
  if ((P.listingPageTypes as readonly string[]).includes(type)) return 'listing';
  if ((P.actionPageTypes as readonly string[]).includes(type)) {
    return researchMarkersIn(page.title).length > 0 && researchMarkersIn(page.h1).length > 0
      ? 'information'
      : 'action';
  }
  return 'other';
}

/**
 * Whether a page of this role may carry a cluster in its primary Title/H1. A reading query on an
 * action page is incompatible whatever the classifier's intent label: «лучшая нейросеть для
 * обработки фото онлайн» is a comparison, not the tool.
 */
export function clusterFitOf(role: PageRole, intent: string | null, query: string): ClusterFit {
  if (role === 'other') return 'uncertain';
  const research = researchMarkersIn(query).length > 0;
  if (role === 'action' && research) return 'incompatible';
  if (role === 'information' && research) return 'compatible';
  const label = intent ?? 'unknown';
  if ((P.uncertainIntents as readonly string[]).includes(label)) return 'uncertain';
  return (P.compatibleIntents[role] as readonly string[]).includes(label)
    ? 'compatible'
    : 'incompatible';
}

const ARTICLE_STEMS = [
  'лучш',
  'рейтинг',
  'сравнен',
  'обзор',
  'отзыв',
  'аналог',
  'альтернатив',
  'список',
  'review',
  'compare',
];
const ARTICLE_WORDS = ['топ', 'best', 'top', 'vs'];
const QUESTION_STEMS = ['какой', 'какая', 'какие', 'каким', 'выбрать'];
const QUESTION_WORDS = ['как', 'how'];

/** How supporting demand is best used: a comparison is an article, a question is a FAQ entry. */
export function supportingUseOf(query: string): PagePlanSupporting['use'] {
  const markers = researchMarkersIn(query);
  if (markers.some((marker) => ARTICLE_STEMS.includes(marker) || ARTICLE_WORDS.includes(marker))) {
    return 'article';
  }
  if (
    markers.some((marker) => QUESTION_STEMS.includes(marker) || QUESTION_WORDS.includes(marker))
  ) {
    return 'faq';
  }
  return 'section';
}

type Field = 'title' | 'h1';

export type RetargetingIssue = {
  url: string;
  field: Field;
  problems: string[];
  /** Cluster labels the entry names that the page's role cannot carry. */
  incompatible: string[];
  /**
   * Cluster labels that are not demand anybody may act on at all — rejected, or a head query that
   * is a fragment, a title of a work, an adult query. They are dropped, not moved to supporting
   * content: an article is not commissioned on a song lyric either.
   */
  unsupported: string[];
};

const ACTIONABLE_CLASSES: ReadonlySet<string> = new Set([
  'product_relevant',
  'informational_relevant',
]);

/** A cluster no Title, H1 or supporting text may be written for. */
export const isUnsupportedCluster = (cluster: KeywordCluster | undefined): boolean =>
  cluster !== undefined &&
  (cluster.relevance.status !== 'confirmed' ||
    (cluster.relevance.query_class !== undefined &&
      cluster.relevance.query_class !== null &&
      !ACTIONABLE_CLASSES.has(cluster.relevance.query_class)));

const roleOfPage = (page: ContentPageAnalysis): PageRole => {
  // Hand-built results carry only the plan; its entries still hold the current wording.
  const measured = (page as Partial<ContentPageAnalysis>).measured;
  return pageRoleOf({
    page_type: page.page_type,
    title: measured?.title ?? page.plan?.title?.current ?? null,
    h1: measured?.outline?.h1 ?? page.plan?.h1?.current ?? null,
  });
};

const fitOfLabel = (
  role: PageRole,
  label: string,
  entry: PagePlanTitle,
  clusters: Map<string, KeywordCluster>,
): ClusterFit => {
  const cluster = clusters.get(label);
  const byLabel = clusterFitOf(role, cluster?.intent ?? entry.intent, label);
  if (byLabel === 'incompatible' || cluster === undefined) return byLabel;
  const byHead = clusterFitOf(role, cluster.intent, cluster.primary_keyword);
  return byHead === 'incompatible' ? 'incompatible' : byLabel === 'uncertain' ? byLabel : byHead;
};

function issuesOfPage(
  page: ContentPageAnalysis,
  clusters: Map<string, KeywordCluster>,
): RetargetingIssue[] {
  const plan = page.plan;
  if (plan === null) return [];
  const role = roleOfPage(page);
  return (['title', 'h1'] as const).flatMap((field) => {
    const entry = plan[field];
    if (entry === null || entry.action === 'keep') return [];
    const fits = entry.clusters.map((label) => ({
      label,
      fit: fitOfLabel(role, label, entry, clusters),
    }));
    const unsupported = entry.clusters.filter((label) => isUnsupportedCluster(clusters.get(label)));
    const incompatible = fits
      .filter((row) => row.fit === 'incompatible' && !unsupported.includes(row.label))
      .map((row) => row.label);
    const problems: string[] = [];
    if (unsupported.length > 0) problems.push('cluster_not_actionable');
    if (incompatible.length > 0) problems.push('intent_incompatible');
    if (entry.action === 'replace' && role === 'information') problems.push('page_topic_preserved');
    if (entry.action === 'replace') {
      if (fits.some((row) => row.fit === 'uncertain'))
        problems.push('intent_compatibility_uncertain');
      const confidence = entry.confidence ?? null;
      if (confidence !== null && confidence < P.replaceMinMappingConfidence) {
        problems.push('replace_below_confidence');
      }
    }
    return problems.length === 0
      ? []
      : [{ url: page.url, field, problems, incompatible, unsupported }];
  });
}

const clustersByLabel = (result: AuditResult): Map<string, KeywordCluster> =>
  new Map(
    (result.search_intelligence.data?.clusters ?? []).map((cluster) => [cluster.label, cluster]),
  );

/**
 * `page_retargeting_supported`: every Title/H1 change a plan proposes keeps the page's own role.
 * A refinement or a replacement named after a cluster the page's role cannot carry, or a ready
 * replacement below the retargeting confidence, is an unsafe instruction to the client.
 */
export function pageRetargetingViolationsOf(result: AuditResult): string[] {
  const clusters = clustersByLabel(result);
  return (result.content.data?.pages ?? [])
    .flatMap((page) => issuesOfPage(page, clusters))
    .flatMap((issue) => issue.problems.map((problem) => `${issue.url}:${issue.field}:${problem}`));
}

/**
 * The same rule as a filter in front of the report: an entry retargeting the page after a cluster
 * of another intent keeps the current Title/H1 and hands that demand to supporting content; a
 * replacement without the evidence a destructive change needs becomes a refinement to review.
 */
export function withholdPageRetargeting(
  result: AuditResult,
  page: ContentPageAnalysis,
): PagePlan | null {
  const plan = page.plan;
  if (plan === null) return null;
  const clusters = clustersByLabel(result);
  const issues = issuesOfPage(page, clusters);
  if (issues.length === 0) return plan;

  const supporting = new Map(
    (plan.supporting_content ?? []).map((entry) => [entry.cluster_label, entry] as const),
  );
  const fixed = { title: plan.title, h1: plan.h1 };
  for (const issue of issues) {
    const entry = fixed[issue.field];
    if (entry === null) continue;
    for (const label of issue.incompatible) {
      if (supporting.has(label)) continue;
      const cluster = clusters.get(label);
      const head = cluster?.primary_keyword ?? label;
      supporting.set(label, {
        cluster_id: cluster?.cluster_id ?? null,
        cluster_label: label,
        head_query: head,
        intent: cluster?.intent ?? entry.intent,
        use: supportingUseOf(`${label} ${head}`),
        reason_code: 'intent_incompatible_with_page_role',
      });
    }
    const remaining = entry.clusters.filter(
      (label) => !issue.incompatible.includes(label) && !issue.unsupported.includes(label),
    );
    if (
      (issue.problems.includes('intent_incompatible') ||
        issue.problems.includes('cluster_not_actionable')) &&
      remaining.length === 0
    ) {
      fixed[issue.field] = {
        ...entry,
        action: 'keep',
        value: null,
        source_codes: [],
        clusters: [],
        reason_code: 'primary_intent_preserved',
        risk_codes: [],
      };
      continue;
    }
    fixed[issue.field] = {
      ...entry,
      action: 'refine',
      value: null,
      source_codes: [],
      clusters: remaining,
      reason_code: 'evidence_insufficient_for_wording',
      risk_codes: [
        ...new Set([
          ...entry.risk_codes,
          ...(issue.problems.includes('replace_below_confidence')
            ? ['retargeting_confidence_below_threshold']
            : []),
          ...(issue.problems.includes('intent_compatibility_uncertain')
            ? ['intent_compatibility_uncertain']
            : []),
          ...(issue.problems.includes('page_topic_preserved') ? ['page_topic_preserved'] : []),
        ]),
      ],
    };
  }
  return {
    ...plan,
    title: fixed.title,
    h1: fixed.h1,
    supporting_content: [...supporting.values()],
  };
}
