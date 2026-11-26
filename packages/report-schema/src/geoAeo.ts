import { z } from 'zod';
import { pageType } from './page.js';

/**
 * `geo_signals@1` — what one page shows that helps a machine understand it and lift an answer
 * from it, counted off its markup. The same record is kept for the audited pages and for the
 * competitor pages CP4 read, so a benchmark compares like with like. Every field is a count
 * or a presence; nothing here says how any search engine or assistant will treat the page.
 */
export const geoPageSignals = z.object({
  version: z.string(),
  /** Headings phrased as questions, accordion questions and `FAQPage` questions, deduplicated. */
  questions: z.number().int().nonnegative(),
  /** …of which the first block under the question states an answer of a readable length. */
  questions_direct: z.number().int().nonnegative(),
  /** …of which the answer is there but buried in a long first paragraph. */
  questions_long: z.number().int().nonnegative(),
  /** …of which nothing follows the question before the next heading. */
  questions_unanswered: z.number().int().nonnegative(),
  faq_schema_questions: z.number().int().nonnegative(),
  /** The body opens with a short paragraph that summarises the page. */
  lead_summary: z.boolean(),
  /** Types of the root JSON-LD entities, sorted. */
  schema_types: z.array(z.string()).default([]),
  author_named: z.boolean(),
  date_stated: z.boolean(),
  organization_schema: z.boolean(),
  tables: z.number().int().nonnegative(),
  ordered_lists: z.number().int().nonnegative(),
  definition_lists: z.number().int().nonnegative(),
  /** Numbers with a unit, prices and sizes in the body text. */
  numeric_facts: z.number().int().nonnegative(),
  /** Distinct file formats the body names. */
  formats_named: z.number().int().nonnegative(),
  /** Factual blocks the page has a section for: `how_it_works`, `limitations`, `requirements`… */
  fact_topics: z.array(z.string()).default([]),
});
export type GeoPageSignals = z.infer<typeof geoPageSignals>;

export const geoAnswerState = z.enum(['direct', 'long', 'none']);
export type GeoAnswerState = z.infer<typeof geoAnswerState>;

export const geoQuestion = z.object({
  text: z.string(),
  source: z.enum(['heading', 'accordion', 'faq_schema']),
  answer: geoAnswerState,
  /** The opening of the answer as the page printed it, so the reader can judge it. */
  answer_excerpt: z.string().nullable().default(null),
  answer_words: z.number().int().nonnegative(),
});
export type GeoQuestion = z.infer<typeof geoQuestion>;

/**
 * A question from the confirmed search cluster this page is the landing for. `not_found` means
 * no question on the page asks it — not that the page never mentions the subject: matching is
 * against the page's own questions, never against scattered query words.
 */
export const geoClusterQuestion = z.object({
  query: z.string(),
  cluster_label: z.string(),
  status: z.enum(['answered_directly', 'answered_without_direct_answer', 'not_found']),
  matched_question: z.string().nullable().default(null),
});
export type GeoClusterQuestion = z.infer<typeof geoClusterQuestion>;

export const geoEntity = z.object({
  types: z.array(z.string()),
  name: z.string().nullable(),
  /** Critical properties the entity leaves empty (`name`, `offers.price`, …). */
  missing_fields: z.array(z.string()).default([]),
  /** The name the markup claims appears in the page's Title, H1 or text. */
  name_on_page: z.boolean().nullable().default(null),
});
export type GeoEntity = z.infer<typeof geoEntity>;

/** One signal of the compared Top, counted by domain: `present_on` of `of` read domains. */
export const geoBenchmarkSignal = z.object({
  code: z.enum([
    'faq',
    'direct_answers',
    'lead_summary',
    'authorship',
    'factual_blocks',
    'numeric_facts',
    'structured_data',
    'organization_schema',
  ]),
  present_on: z.number().int().nonnegative(),
  of: z.number().int().nonnegative(),
});
export type GeoBenchmarkSignal = z.infer<typeof geoBenchmarkSignal>;

export const geoBenchmark = z.object({
  /** Same comparability rule as the content benchmark: the cluster's ranking pages first. */
  basis: z.enum(['cluster_ranking_pages', 'page_type']),
  page_type: pageType,
  /** Competitor pages whose GEO signals were actually measured — the only denominator. */
  pages_measured: z.number().int().nonnegative(),
  domains: z.number().int().nonnegative(),
  signals: z.array(geoBenchmarkSignal).default([]),
  schema_types: z
    .array(z.object({ type: z.string(), present_on: z.number().int().nonnegative() }))
    .default([]),
});
export type GeoBenchmark = z.infer<typeof geoBenchmark>;

export const geoPageAnalysis = z.object({
  url: z.string(),
  template_id: z.string().nullable(),
  page_type: pageType,
  cluster_id: z.string().nullable().default(null),
  cluster_label: z.string().nullable().default(null),
  signals: geoPageSignals,
  questions: z.array(geoQuestion).default([]),
  cluster_questions: z.array(geoClusterQuestion).default([]),
  entities: z.array(geoEntity).default([]),
  /**
   * Which expectations apply to a page of this type. A product landing is not expected to
   * name an author the way an article is; the section says so rather than counting the
   * absence against it.
   */
  expects: z.object({
    authorship: z.boolean(),
    schema_types: z.array(z.string()).default([]),
  }),
  benchmark: geoBenchmark.nullable().default(null),
  scope: z.enum(['benchmarked', 'page_only']),
});
export type GeoPageAnalysis = z.infer<typeof geoPageAnalysis>;

export const geoAeoData = z.object({
  version: z.string(),
  signals_version: z.string(),
  pages: z.array(geoPageAnalysis).default([]),
  /** What the analysed pages say about who stands behind the site. */
  site: z.object({
    organization_names: z.array(z.string()).default([]),
    pages_with_organization: z.number().int().nonnegative(),
    about_link: z.boolean(),
    contact_link: z.boolean(),
  }),
  /**
   * Why no page could be compared against the Top: `competitor_pages_not_read`,
   * `top_sample_too_small`, or `competitor_signals_not_measured` for profiles read by a build
   * that did not measure them. A missing benchmark is silence, never a gap.
   */
  benchmark_reason_code: z.string().nullable().default(null),
  summary: z.object({
    pages_analyzed: z.number().int().nonnegative(),
    pages_benchmarked: z.number().int().nonnegative(),
    questions_total: z.number().int().nonnegative(),
    questions_direct: z.number().int().nonnegative(),
    pages_with_faq_schema: z.number().int().nonnegative(),
    pages_with_structured_data: z.number().int().nonnegative(),
    cluster_questions_total: z.number().int().nonnegative(),
    cluster_questions_answered: z.number().int().nonnegative(),
    findings_total: z.number().int().nonnegative(),
    /** Always 0 for the deterministic core; kept so a later model layer has to say it ran. */
    llm_requests: z.number().int().nonnegative().default(0),
    network_requests: z.number().int().nonnegative().default(0),
  }),
  disclaimer_code: z.literal('GEO_SIGNALS_ARE_NOT_AI_VISIBILITY'),
});
export type GeoAeoData = z.infer<typeof geoAeoData>;
