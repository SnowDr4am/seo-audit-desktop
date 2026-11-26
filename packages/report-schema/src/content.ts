import { z } from 'zod';
import { pageType } from './page.js';

/**
 * `content@1`. What one page says, told apart from what that means. Everything under
 * `measured` was counted off the markup the crawl already holds; everything under
 * `benchmark` was counted off competitor pages CP4 already downloaded; nothing here is a
 * verdict. The verdicts live in `findings` as `CONTENT.*` codes, each with the fact codes
 * below under it (DATA_MODEL.md § 3).
 */
export const contentSignal = z.enum([
  'faq_schema',
  'faq_headings',
  'question_headings',
  'author_named',
  'date_stated',
  'sources_cited',
  'examples_shown',
  'lists_used',
  'tables_used',
  'media_used',
  'cta_present',
  'form_present',
]);
export type ContentSignal = z.infer<typeof contentSignal>;

export const contentEntity = z.object({
  /** Normalized term as it appears on the page, never a model's paraphrase. */
  term: z.string(),
  count: z.number().int().positive(),
  /** Where it was read: `h1`, `h2`, `h3`, `body`. */
  sources: z.array(z.string()),
});
export type ContentEntity = z.infer<typeof contentEntity>;

export const contentCtaAction = z.object({
  label: z.string(),
  kind: z.enum(['button', 'submit', 'role_button', 'anchor']),
  /** False when the element sits in header, navigation, footer or aside chrome. */
  in_body: z.boolean().default(true),
  source: z.enum(['static', 'rendered']).default('static'),
});
export type ContentCtaAction = z.infer<typeof contentCtaAction>;

export const contentOutline = z.object({
  h1: z.string().nullable(),
  h1_count: z.number().int().nonnegative(),
  h2_count: z.number().int().nonnegative(),
  h3_count: z.number().int().nonnegative(),
  /** `h2_missing`, `h3_before_h2`, `h2_labels_only`, `duplicate_h2` — codes, never prose. */
  issue_codes: z.array(z.string()).default([]),
  /** H2/H3 text as the page printed it, trimmed. The outline a reader would see. */
  subheadings: z.array(z.object({ level: z.number().int().min(2).max(3), text: z.string() })),
});
export type ContentOutline = z.infer<typeof contentOutline>;

export const contentMeasurement = z.object({
  /** The document's own Title, as the markup states it. */
  title: z.string().nullable().default(null),
  /** Words in the page's own body: chrome that repeats across the template is excluded. */
  content_word_count: z.number().int().nonnegative(),
  /** Words in the whole document, kept so the two definitions never get confused. */
  document_word_count: z.number().int().nonnegative(),
  /** True when the page declared `<main>`; otherwise the body is "outside header/nav/footer". */
  body_from_main: z.boolean(),
  outline: contentOutline,
  paragraphs: z.number().int().nonnegative(),
  lists: z.number().int().nonnegative(),
  list_items: z.number().int().nonnegative(),
  tables: z.number().int().nonnegative(),
  figures: z.number().int().nonnegative(),
  images: z.number().int().nonnegative(),
  forms: z.number().int().nonnegative(),
  /** Headings phrased as a question — the deterministic half of "does it answer questions". */
  question_headings: z.array(z.string()).default([]),
  signals: z.array(contentSignal).default([]),
  /** Labels of the page's calls to action, as the page wrote them (`cta_actions` below). */
  cta_anchors: z.array(z.string()).default([]),
  /**
   * `content_signals@2`. The elements behind `cta_anchors`: what kind of element carried the
   * label and whether it was read from the fetched HTML or only from the rendered DOM. Empty on
   * an older audit, which recorded the labels alone.
   */
  cta_actions: z.array(contentCtaAction).default([]),
  entities: z.array(contentEntity).default([]),
});
export type ContentMeasurement = z.infer<typeof contentMeasurement>;

/** One subtopic the compared Top pages share, with the count that makes it a consensus. */
export const contentTopicExpectation = z.object({
  topic: z.string(),
  /** Competitor domains whose page of this type has a section about it. */
  present_on: z.number().int().nonnegative(),
  /** …out of this many compared domains. Always printed together. */
  of: z.number().int().nonnegative(),
  evidence_urls: z.array(z.string()).default([]),
  /** True when the audited page has it — measured on its headings *and* its body text. */
  covered: z.boolean(),
});
export type ContentTopicExpectation = z.infer<typeof contentTopicExpectation>;

/**
 * What the read Top of the same page type looks like. `null` whenever CP4 read too few pages
 * of the type for a consensus: the honest answer to "what is expected here" is then that the
 * audit does not know, and no gap is stated (R6).
 */
export const contentBenchmarkRef = z.object({
  /**
   * What made these pages comparable. `cluster_ranking_pages` — they are the pages that
   * actually rank for the demand this page is mapped to, which is the closest thing to a
   * like-for-like set the audit can produce. `page_type` — no cluster, so pages of the same
   * document type were used instead.
   */
  basis: z.enum(['cluster_ranking_pages', 'page_type']),
  page_type: pageType,
  pages_measured: z.number().int().nonnegative(),
  domains: z.number().int().nonnegative(),
  content_words: z.object({
    median: z.number(),
    p25: z.number(),
    p75: z.number(),
  }),
  /** Share of compared domains whose page of this type answers questions. */
  question_prevalence: z.number().min(0).max(1),
  list_prevalence: z.number().min(0).max(1),
  table_prevalence: z.number().min(0).max(1),
  expectations: z.array(contentTopicExpectation).default([]),
});
export type ContentBenchmarkRef = z.infer<typeof contentBenchmarkRef>;

/**
 * R7. The page plan: what to write, derived from what was measured. Every element carries the
 * reason it is proposed and the evidence behind it — a suggested Title is built from the
 * cluster's own head query and the page's own H1, never from a fact neither of them states.
 *
 * `page_plan@2` separates three answers a Title or H1 can get. `keep` — the current wording
 * already names the demand the page is mapped to, and rewriting it to the head query verbatim
 * would change nothing but the wording. `replace` — a ready string, only where the mapping is
 * confident, the page answers one cluster, and no neighbouring page claims or already names
 * that demand. `refine` — no string at all: the evidence cannot say what the page should be
 * called, so the plan names the clusters and the intent to keep, and the reasons it stopped.
 * A `page_plan@1` element carries no `action` and reads as `replace`, which is what it was.
 *
 * `page_plan@3` (R4) adds `cover_on_this_page` and stops treating "several clusters on one
 * page" as a reason to withhold a wording when the search engine answers those clusters the
 * same way. That was the failure the SERP intent layer exists to remove: a keyword split the
 * audit made itself was vetoing a Title the evidence supported.
 */
export const pagePlanTitle = z.object({
  action: z.enum(['keep', 'replace', 'refine']).default('replace'),
  /** The proposed wording. `null` on `keep` and `refine`: nothing is to be pasted. */
  value: z.string().nullable(),
  /** `cluster_head_query`, `page_h1`, `page_title` — where each part came from. */
  source_codes: z.array(z.string()),
  current: z.string().nullable(),
  /** `current_names_the_cluster`, `evidence_insufficient_for_wording`, … */
  reason_code: z.string().nullable().default(null),
  /** Labels of the clusters the page is mapped to, strongest demand first. */
  clusters: z.array(z.string()).default([]),
  /** Search intent of the strongest cluster — what a refined wording has to keep. */
  intent: z.string().nullable().default(null),
  /**
   * Why no ready string: `several_clusters_on_page`, `neighbour_claims_same_demand`,
   * `neighbour_title_names_query`, `mapping_uncertain`, `mapping_subject_conflict`,
   * `intent_differs_from_page_type`, `intent_unknown`.
   */
  risk_codes: z.array(z.string()).default([]),
  /** Landing-mapping confidence of the cluster a replacement is named after (`page_retargeting@1`). */
  confidence: z.number().nullable().optional(),
  /** `action`, `information`, `listing`, `other` — what the page is for, read off the page itself. */
  page_role: z.string().nullable().optional(),
});
export type PagePlanTitle = z.infer<typeof pagePlanTitle>;

/**
 * P1.1. Demand relevant to the site but of another intent than the page's own role: a reading
 * query mapped to a working tool page. It is not a name for the page; it is material for a FAQ,
 * a section or an article.
 */
export const pagePlanSupporting = z.object({
  cluster_id: z.string().nullable(),
  cluster_label: z.string(),
  head_query: z.string(),
  intent: z.string().nullable(),
  use: z.enum(['faq', 'section', 'article']),
  /** `intent_incompatible_with_page_role`. */
  reason_code: z.string(),
});
export type PagePlanSupporting = z.infer<typeof pagePlanSupporting>;

export const pagePlanBlock = z.object({
  /** The subtopic to add, in the Top's own words. */
  topic: z.string(),
  reason_code: z.string(),
  present_on: z.number().int().nonnegative(),
  of: z.number().int().nonnegative(),
  evidence_urls: z.array(z.string()).default([]),
});

export const pagePlanQuestion = z.object({
  text: z.string(),
  /** `top_headings` or `cluster_queries` — a question nobody asked is not carried. */
  source_code: z.string(),
  evidence_urls: z.array(z.string()).default([]),
});

export const pagePlanLink = z.object({
  /** The page that should link here, or that this page should link to. */
  url: z.string(),
  direction: z.enum(['inbound', 'outbound']),
  reason_code: z.string(),
  anchor_hint: z.string().nullable().default(null),
});

export const pagePlanSeparation = z.object({
  url: z.string(),
  reason_code: z.string(),
  /** The cluster both pages are claimed for — the overlap that has to be resolved. */
  cluster_label: z.string(),
  /** Result-page URLs both pages were seen against, when the overlap was observed. */
  evidence_urls: z.array(z.string()).default([]),
});

/**
 * R4 × R7. Demand that belongs on *this* page rather than on a page of its own: a cluster the
 * search engine answers with the same result set as this page's own cluster.
 *
 * It is the opposite instruction to `separate_from`, and the two can never both be given for
 * one neighbour — which is the point. Before the SERP intent layer existed, a differently
 * worded query with its own cluster produced a recommendation to build a second landing, and
 * the audit had no evidence either way. Now it does, and where the evidence says one intent,
 * the plan says "cover it here" and names the result pages it read that from.
 */
export const pagePlanCoverage = z.object({
  cluster_id: z.string(),
  cluster_label: z.string(),
  /** The neighbour's head query — what this page has to answer as well as its own. */
  head_query: z.string(),
  /** Further queries of that cluster, so the outline has something to be written against. */
  queries: z.array(z.string()).default([]),
  /** `serp_shared_intent`. */
  reason_code: z.string(),
  /** Result-page URLs both clusters were seen against — the evidence for "one intent". */
  evidence_urls: z.array(z.string()).default([]),
});
export type PagePlanCoverage = z.infer<typeof pagePlanCoverage>;

export const pagePlan = z.object({
  version: z.string(),
  url: z.string(),
  title: pagePlanTitle.nullable().default(null),
  h1: pagePlanTitle.nullable().default(null),
  blocks_to_add: z.array(pagePlanBlock).default([]),
  questions_to_answer: z.array(pagePlanQuestion).default([]),
  internal_links: z.array(pagePlanLink).default([]),
  /** What to take off a neighbouring page, only where the overlap was actually observed. */
  separate_from: z.array(pagePlanSeparation).default([]),
  /**
   * R4. Demand to cover here instead of on a page of its own. Empty on a plan written before
   * `page_plan@3`, which is the true reading of those runs: they had no SERP intent layer, so
   * they never established that two clusters were one intent.
   */
  cover_on_this_page: z.array(pagePlanCoverage).default([]),
  /** Mapped demand the page's Title/H1 must not be renamed after; absent before `page_plan@4`. */
  supporting_content: z.array(pagePlanSupporting).optional(),
  /** Codes of the `CONTENT.*` findings this plan answers, so nothing is proposed twice. */
  finding_codes: z.array(z.string()).default([]),
});
export type PagePlan = z.infer<typeof pagePlan>;

export const contentPageAnalysis = z.object({
  url: z.string(),
  template_id: z.string().nullable(),
  page_type: pageType,
  /** The demand cluster this page was mapped to by CP3, when it was mapped to one. */
  cluster_id: z.string().nullable().default(null),
  cluster_label: z.string().nullable().default(null),
  /** Why this page was analysed: `mapped_landing`, `template_representative`, `seed`. */
  selection_reason: z.string(),
  measured: contentMeasurement,
  benchmark: contentBenchmarkRef.nullable().default(null),
  /** `benchmarked` when a Top of this type was read, `page_only` when it was not. */
  scope: z.enum(['benchmarked', 'page_only']),
  plan: pagePlan.nullable().default(null),
});
export type ContentPageAnalysis = z.infer<typeof contentPageAnalysis>;

export const contentData = z.object({
  version: z.string(),
  signals_version: z.string(),
  plan_version: z.string(),
  pages: z.array(contentPageAnalysis).default([]),
  /**
   * Why the Top could not be used as a reference, when it could not. A section that says
   * `competitor_pages_not_read` is a section that measured pages and refused to invent an
   * expectation for them, which is not the same as a site with no content gaps.
   */
  benchmark_reason_code: z.string().nullable().default(null),
  summary: z.object({
    pages_analyzed: z.number().int().nonnegative(),
    pages_by_type: z.record(pageType, z.number().int().nonnegative()).default({}),
    /** Of those, the ones a read Top of their type could be compared against. */
    pages_benchmarked: z.number().int().nonnegative(),
    page_plans: z.number().int().nonnegative(),
    findings_total: z.number().int().nonnegative(),
    /**
     * Model calls this stage made. `0` is the normal case: the deterministic core answers
     * everything the section states, and the model is only asked where it cannot.
     */
    llm_requests: z.number().int().nonnegative().default(0),
    llm_reason_code: z.string().nullable().default(null),
  }),
});
export type ContentData = z.infer<typeof contentData>;
