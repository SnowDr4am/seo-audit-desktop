import { ACTIONABLE_QUERY_CLASSES, contentPolicy, pageRetargetingPolicy } from '@scanner/config';
import type {
  ContentPageAnalysis,
  PageRecord,
  PagePlan,
  PagePlanTitle,
} from '@scanner/report-schema';
import {
  clusterFitOf,
  isAnswerableQuestion,
  pageRoleOf,
  supportingUseOf,
  unsafeWordingReasons,
  type BrandContext,
  type ClusterFit,
  type PageRole,
} from '@scanner/report-schema';
import { INTENT_PAGE_TYPES } from '../search/landing.js';
import {
  contentTokens,
  expandedIndex,
  isFunctionModifier,
  jaccard,
  matchPartsOf,
  normalizeQuery,
  stemIndex,
} from '../search/normalize.js';
import { subjectTermsOf } from '../search/seedValidation.js';
import { topicTokens } from './measure.js';
import type { ContentCluster } from './analyze.js';

export const CONTENT_PLAN_VERSION = 'page_plan@5';

const fitOfCluster = (role: PageRole, cluster: ContentCluster): ClusterFit => {
  const byHead = clusterFitOf(role, cluster.intent, cluster.headQuery);
  const byLabel = clusterFitOf(role, cluster.intent, cluster.label);
  if (byHead === 'incompatible' || byLabel === 'incompatible') return 'incompatible';
  return byHead === 'uncertain' || byLabel === 'uncertain' ? 'uncertain' : 'compatible';
};

const TITLE_MAX = 65;
const H1_MAX = 70;

/** Trims on a word boundary, so a proposed title never ends mid-word. */
const clip = (value: string, max: number): string => {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
};

const capitalize = (value: string): string =>
  value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1);

/**
 * R7. The page plan, assembled from what was already measured — never a second recommendation
 * engine. Every element points at its own source: a Title or H1 is kept, rebuilt from the
 * page's own wording and the cluster, or left as a refinement (`namingOf`), blocks come from
 * subtopics the read Top shares, questions
 * come from headings the Top actually asks, links come from the crawl's own link graph, and a
 * page is only ever asked to give something up where two landings were observed competing for
 * the same demand.
 *
 * Nothing is invented: when a page has no mapped cluster there is no proposed Title, because
 * the audit has no evidence of what the page should be called.
 */
export function buildPagePlan(input: {
  analysis: ContentPageAnalysis;
  /** Every cluster mapped to this page, strongest demand first. */
  clusters: ContentCluster[];
  findingCodes: string[];
  links: { from: string; to: string; anchor: string | null }[];
  pages: PageRecord[];
  /** Competitor and own brand names, so a wording never carries somebody else's. */
  brands?: BrandContext;
}): PagePlan {
  const { analysis } = input;
  const cluster = input.clusters[0] ?? null;
  const head = cluster === null ? null : cluster.headQuery.trim();

  /**
   * P1.1. What the page is for decides which mapped demand may name it. Demand of another intent —
   * a reading query on a working tool page — is kept, as supporting content, and never becomes
   * the Title or H1 the page ranks and converts with.
   */
  const role = pageRoleOf({
    page_type: analysis.page_type,
    title: analysis.measured.title,
    h1: analysis.measured.outline.h1,
  });
  const fitting = input.clusters.filter((entry) => fitOfCluster(role, entry) !== 'incompatible');
  const supporting: NonNullable<PagePlan['supporting_content']> = input.clusters
    .filter((entry) => fitOfCluster(role, entry) === 'incompatible')
    .slice(0, contentPolicy.maxExpectedTopics)
    .map((entry) => ({
      cluster_id: entry.clusterId,
      cluster_label: entry.label,
      head_query: entry.headQuery,
      intent: entry.intent,
      use: supportingUseOf(`${entry.label} ${entry.headQuery}`),
      reason_code: 'intent_incompatible_with_page_role',
    }));

  const { title, h1 } =
    fitting.length === 0 && input.clusters.length > 0
      ? preservedNaming(analysis, role)
      : namingOf({ ...input, clusters: fitting }, role);

  const missing = (analysis.benchmark?.expectations ?? []).filter((topic) => !topic.covered);
  const blocks = missing.slice(0, contentPolicy.maxExpectedTopics).map((topic) => ({
    topic: topic.topic,
    reason_code: 'topic_present_on_read_top',
    present_on: topic.present_on,
    of: topic.of,
    evidence_urls: topic.evidence_urls,
  }));

  /**
   * Questions worth answering: the ones the Top asks that this page does not, plus the
   * cluster's own long-tail queries phrased as questions. Both are things somebody actually
   * wrote down — the model is not asked to imagine what a reader might wonder.
   */
  const answered = analysis.measured.question_headings.map((text) => topicTokens(text));
  const questions: PagePlan['questions_to_answer'] = [];
  for (const topic of missing) {
    if (!isAnswerableQuestion(topic.topic)) continue;
    if (answered.some((tokens) => jaccard(tokens, topicTokens(topic.topic)) >= 0.6)) continue;
    questions.push({
      text: topic.topic,
      source_code: 'top_headings',
      evidence_urls: topic.evidence_urls,
    });
  }
  for (const query of cluster?.queries ?? []) {
    if (questions.length >= contentPolicy.maxQuestions) break;
    if (!isAnswerableQuestion(query)) continue;
    if (questions.some((entry) => jaccard(topicTokens(entry.text), topicTokens(query)) >= 0.6)) {
      continue;
    }
    if (answered.some((tokens) => jaccard(tokens, topicTokens(query)) >= 0.6)) continue;
    questions.push({ text: query.trim(), source_code: 'cluster_queries', evidence_urls: [] });
  }

  /**
   * Internal links, read off the crawl's own graph: pages that already talk about this
   * subject and do not yet point here. No link is proposed from a page the crawl never
   * opened, and none from a page that already links here.
   */
  const linkedFrom = new Set(
    input.links.filter((edge) => edge.to === analysis.url).map((edge) => edge.from),
  );
  const subject = topicTokens(head ?? analysis.measured.outline.h1 ?? '');
  const internalLinks: PagePlan['internal_links'] =
    subject.length === 0
      ? []
      : input.pages
          .filter((candidate) => candidate.normalized_url !== analysis.url)
          .filter((candidate) => !linkedFrom.has(candidate.normalized_url))
          .filter((candidate) => candidate.raw !== null && candidate.indexable.value)
          .map((candidate) => ({
            candidate,
            overlap: jaccard(subject, topicTokens(candidate.raw?.title ?? '')),
          }))
          .filter((entry) => entry.overlap >= 0.34)
          .sort(
            (a, b) =>
              b.overlap - a.overlap ||
              (a.candidate.normalized_url < b.candidate.normalized_url ? -1 : 1),
          )
          .slice(0, contentPolicy.maxInternalLinks)
          .map((entry) => ({
            url: entry.candidate.normalized_url,
            direction: 'inbound' as const,
            reason_code: 'page_shares_the_subject_and_does_not_link_here',
            anchor_hint: head === null ? null : clip(head, 60),
          }));

  /**
   * What to take off a neighbouring page. Only where the overlap was *observed* — two of the
   * site's own landings claimed for the same demand — never as a guess from URL similarity.
   *
   * R4 adds the second half of the rule. Two pages claimed for one cluster is a reason to
   * separate them only while the search engine still answers the two demands differently. If
   * the SERP says the two clusters are one intent, taking a subject off the neighbour splits
   * a page the engine treats as one answer — the opposite of what the evidence supports — so
   * a shared-intent neighbour is dropped from this list and picked up by `blocks_to_add`
   * below instead.
   */
  const sharedIntentLandings = new Set(
    (cluster?.sharedIntentWith ?? [])
      .map((entry) => entry.landingUrl)
      .filter((url): url is string => url !== null),
  );
  const separateFrom: PagePlan['separate_from'] = (cluster?.overlapWith ?? [])
    .filter((entry) => entry.url !== analysis.url)
    .filter((entry) => !sharedIntentLandings.has(entry.url))
    .slice(0, contentPolicy.maxInternalLinks)
    .map((entry) => ({
      url: entry.url,
      reason_code: 'both_pages_claimed_for_the_same_demand',
      cluster_label: cluster?.label ?? '',
      evidence_urls: entry.evidenceUrls.slice(0, 4),
    }));

  /**
   * R4. Demand to answer here rather than on a page of its own. Only the neighbours the SERP
   * showed to be one intent with this page's cluster, and only those that do not already have
   * a landing elsewhere — a cluster with its own confident page is not a gap in this one.
   */
  const coverHere: PagePlan['cover_on_this_page'] = (cluster?.sharedIntentWith ?? [])
    .filter((entry) => entry.landingUrl === null || entry.landingUrl === analysis.url)
    .filter((entry) => entry.clusterId !== cluster?.clusterId)
    .slice(0, contentPolicy.maxExpectedTopics)
    .map((entry) => ({
      cluster_id: entry.clusterId,
      cluster_label: entry.label,
      head_query: entry.headQuery,
      queries: entry.queries.slice(0, 8),
      reason_code: 'serp_shared_intent',
      evidence_urls: [],
    }));

  return {
    version: CONTENT_PLAN_VERSION,
    url: analysis.url,
    title,
    h1,
    blocks_to_add: blocks,
    questions_to_answer: questions.slice(0, contentPolicy.maxQuestions),
    internal_links: internalLinks,
    separate_from: separateFrom,
    cover_on_this_page: coverHere,
    supporting_content: supporting,
    finding_codes: input.findingCodes,
  };
}

/** Every mapped cluster is of another intent than the page: the current Title and H1 stay. */
function preservedNaming(
  analysis: ContentPageAnalysis,
  role: PageRole,
): { title: PagePlanTitle | null; h1: PagePlanTitle | null } {
  const preserved = (current: string | null): PagePlanTitle => ({
    action: 'keep',
    value: null,
    source_codes: [],
    current,
    reason_code: 'primary_intent_preserved',
    clusters: [],
    intent: null,
    risk_codes: [],
    confidence: null,
    page_role: role,
  });
  return {
    title: preserved(analysis.measured.title),
    h1: preserved(analysis.measured.outline.h1),
  };
}

const TITLE_SEPARATOR = /\s+[—–|·]\s+|\s+\|\s+/;

/**
 * The site's own brand suffix, as its Title already writes it. Reused rather than invented,
 * so a proposed Title never renames the company.
 */
function brandSuffixOf(title: string | null): string | null {
  if (title === null) return null;
  const parts = title.split(TITLE_SEPARATOR).map((part) => part.trim());
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1]!;
  return last.length > 0 && last.length <= 30 ? last : null;
}

/** The subject words of a query: what a wording has to name, modifiers aside. */
const subjectOf = (query: string): string[] =>
  topicTokens(query).filter((token) => !isFunctionModifier(token));

/** Whether a text names every subject word of the query, in any inflection. */
const names = (text: string | null, query: string): boolean => {
  const wanted = subjectOf(query);
  if (text === null || wanted.length === 0) return false;
  const present = stemIndex(contentTokens(normalizeQuery(text)));
  return wanted.every((token) => present(token));
};

/**
 * The Title and H1 lines of the plan. The head query is evidence of what the page should be
 * *about*, not a string to paste: a Title that already names the cluster is kept as it is, and
 * a ready replacement is only offered when nothing the audit measured argues against it — one
 * cluster on the page, a confident mapping without a subject conflict, an intent the page type
 * serves, and no neighbouring page that claims the demand or already carries it in its own
 * Title. Otherwise the line says what to refine and why no wording is proposed.
 *
 * A replacement reuses the page's own wording before the query's: a Title that is missing the
 * cluster takes the H1 when the H1 names it, and the H1 takes the Title's subject part.
 */
function namingOf(
  input: {
    analysis: ContentPageAnalysis;
    clusters: ContentCluster[];
    pages: PageRecord[];
    brands?: BrandContext;
  },
  role: PageRole,
): { title: PagePlanTitle | null; h1: PagePlanTitle | null } {
  const { analysis, clusters } = input;
  const primary = clusters[0];
  if (primary === undefined || primary.headQuery.trim() === '') return { title: null, h1: null };

  const head = primary.headQuery.trim();
  const currentTitle = analysis.measured.title;
  const currentH1 = analysis.measured.outline.h1;
  const brand = brandSuffixOf(currentTitle);
  const titleSubject =
    currentTitle === null
      ? null
      : brand === null
        ? currentTitle.trim()
        : currentTitle.split(TITLE_SEPARATOR).slice(0, -1).join(' — ').trim();

  /**
   * R4. Several clusters on one page is only a reason to withhold a wording while they are
   * several *demands*. Where the SERP showed them to be one intent, the page has one subject
   * said two ways, and refusing to name it because the audit split the keywords into two rows
   * would let a clustering decision veto a wording the evidence supports. A neighbour the
   * engine answers differently is the opposite case, and gets its own code.
   */
  const sharedWith = new Set(primary.sharedIntentWith.map((entry) => entry.clusterId));
  const separateWith = new Set(primary.separateIntentWith.map((entry) => entry.clusterId));
  const others = clusters.slice(1);

  const risks: string[] = [];
  if (others.some((entry) => !sharedWith.has(entry.clusterId))) {
    risks.push('several_clusters_on_page');
  }
  if (others.some((entry) => separateWith.has(entry.clusterId))) {
    risks.push('separate_intent_on_one_page');
  }
  // A neighbouring landing claimed for the same demand stops being a risk once the engine has
  // said the two demands are one: the answer there is to merge, not to word around it (R4).
  const contestedNeighbours = primary.overlapWith.filter(
    (entry) => !primary.sharedIntentWith.some((shared) => shared.landingUrl === entry.url),
  );
  if (contestedNeighbours.length > 0) risks.push('neighbour_claims_same_demand');
  if (primary.subjectConflict) risks.push('mapping_subject_conflict');
  if ((primary.mappingConfidence ?? 0) < contentPolicy.minWordingMappingConfidence) {
    risks.push('mapping_uncertain');
  }
  if (primary.intent === 'unknown') risks.push('intent_unknown');
  else if (!INTENT_PAGE_TYPES[primary.intent].includes(analysis.page_type)) {
    risks.push('intent_differs_from_page_type');
  }
  // Somebody looking for another site is not a name for this page, however the words overlap.
  if (primary.intent === 'navigational') risks.push('navigational_intent');
  if (unsafeWordingReasons(head, input.brands).length > 0) risks.push('head_query_not_nameable');
  const neighbourNamesIt = input.pages.some(
    (page) =>
      page.normalized_url !== analysis.url &&
      page.raw !== null &&
      page.indexable.value &&
      names(page.raw.title, head),
  );
  if (neighbourNamesIt) risks.push('neighbour_title_names_query');
  if (primary.intent !== 'unknown' && fitOfCluster(role, primary) === 'uncertain') {
    risks.push('intent_compatibility_uncertain');
  }
  // A provider query is evidence of demand, not edited English copy. Word order such as
  // "generator photo ai free" may be a real query but is not a defensible ready-made Title/H1.
  // Existing page wording can still be reused; otherwise an editor must phrase it explicitly.
  const latinWords = head.match(/[A-Za-z]+/g) ?? [];
  if (latinWords.length >= 2 && !names(currentTitle, head) && !names(currentH1, head)) {
    risks.push('head_query_requires_editorial_wording');
  }
  // A ready replacement renames a working page: it needs a firmer mapping than a refinement
  // and a result page that was actually checked (`page_retargeting@1`).
  if ((primary.mappingConfidence ?? 0) < pageRetargetingPolicy.replaceMinMappingConfidence) {
    if (!risks.includes('mapping_uncertain')) risks.push('retargeting_confidence_below_threshold');
  }
  if (primary.serpChecked === false) risks.push('retargeting_serp_unchecked');
  if (primary.recommendationEligible === false) risks.push('cluster_not_recommendation_eligible');
  if (
    primary.queryClass !== undefined &&
    primary.queryClass !== null &&
    !ACTIONABLE_QUERY_CLASSES.includes(primary.queryClass)
  ) {
    risks.push('head_query_not_actionable');
  }
  // An article is named after its own topic. Demand mapped to it tells the editor what to cover;
  // a query pasted over its Title turns a piece about one thing into a guess about another.
  if (role === 'information') risks.push('page_topic_preserved');
  // A replacement that keeps fewer than half of the words the page now leads with is not a
  // better name for this page — it is a different page.
  const leadSubjects = subjectTermsOf(titleSubject ?? currentH1 ?? '');
  const inHead = expandedIndex(subjectTermsOf(head));
  const retained = (token: string): boolean =>
    inHead(token) || matchPartsOf(token).some((part) => inHead(part));
  if (leadSubjects.length > 0 && leadSubjects.filter(retained).length / leadSubjects.length < 0.5) {
    risks.push('proposed_wording_drops_page_subject');
  }

  const shared = {
    clusters: clusters.map((entry) => entry.label),
    intent: primary.intent,
    confidence: primary.mappingConfidence,
    page_role: role,
  };
  const keep = (current: string | null): PagePlanTitle => ({
    ...shared,
    action: 'keep',
    value: null,
    source_codes: [],
    current,
    reason_code: 'current_names_the_cluster',
    risk_codes: [],
  });
  const refine = (current: string | null): PagePlanTitle => ({
    ...shared,
    action: 'refine',
    value: null,
    source_codes: [],
    current,
    reason_code: 'evidence_insufficient_for_wording',
    risk_codes: risks,
  });
  const replace = (current: string | null, value: string, sources: string[]): PagePlanTitle => ({
    ...shared,
    action: 'replace',
    value,
    source_codes: sources,
    current,
    reason_code: 'current_does_not_name_the_cluster',
    risk_codes: [],
  });

  const titleNames = names(currentTitle, head);
  const h1Names = names(currentH1, head);
  /**
   * A page whose current wording already names another cluster it serves is a working landing
   * for that demand. Renaming it after the strongest cluster would trade a page that answers one
   * query for a guess at another, so it keeps its wording and the plan says which cluster it names.
   */
  const alsoNamed = (current: string | null): PagePlanTitle | null => {
    const named = clusters.slice(1).filter((entry) => names(current, entry.headQuery));
    return named.length === 0
      ? null
      : {
          ...keep(current),
          clusters: named.map((entry) => entry.label),
          reason_code: 'current_names_another_mapped_cluster',
        };
  };
  const withBrand = (subject: string): string =>
    clip([subject, brand].filter((part) => part !== null && part !== '').join(' — '), TITLE_MAX);
  const brandSource = brand === null ? [] : ['page_title_brand'];

  const titleNamesOther = titleNames ? null : alsoNamed(currentTitle);
  const h1NamesOther = h1Names ? null : alsoNamed(currentH1);

  const title: PagePlanTitle = titleNames
    ? keep(currentTitle)
    : titleNamesOther !== null
      ? titleNamesOther
      : risks.length > 0
        ? refine(currentTitle)
        : h1Names && currentH1 !== null
          ? replace(currentTitle, withBrand(currentH1.trim()), ['page_h1', ...brandSource])
          : replace(currentTitle, withBrand(capitalize(head)), [
              'cluster_head_query',
              ...brandSource,
            ]);

  // The brand belongs in the Title; repeating it in the page's own heading takes room from
  // the subject.
  const h1: PagePlanTitle = h1Names
    ? keep(currentH1)
    : h1NamesOther !== null
      ? h1NamesOther
      : risks.length > 0
        ? refine(currentH1)
        : titleNames && titleSubject !== null && titleSubject !== ''
          ? replace(currentH1, clip(titleSubject, H1_MAX), ['page_title'])
          : replace(currentH1, clip(capitalize(head), H1_MAX), ['cluster_head_query']);

  // The last check is on the string itself, whatever it was built from: a page's own H1 can
  // carry an address or a competitor's name as easily as a query can.
  const guarded = (entry: PagePlanTitle): PagePlanTitle =>
    entry.action === 'replace' &&
    entry.value !== null &&
    unsafeWordingReasons(entry.value, input.brands).length > 0
      ? { ...refine(entry.current), risk_codes: [...risks, 'proposed_wording_unsafe'] }
      : entry;

  return { title: guarded(title), h1: guarded(h1) };
}
