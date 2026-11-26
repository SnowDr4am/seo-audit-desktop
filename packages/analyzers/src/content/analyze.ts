import {
  CONTENT_SIGNAL_VERSION,
  contentPolicy,
  ctaPolicy,
  templatePolicy,
  type SearchIntent,
  type QueryQualityClass,
} from '@scanner/config';
import {
  domainBrandLabel,
  evidenceFamiliesOf,
  subjectWordsOf,
  type CompetitorPageProfile,
  type ContentBenchmarkRef,
  type ContentData,
  type ContentMeasurement,
  type ContentPageAnalysis,
  type Finding,
  type PageRecord,
  type PageType,
  type TemplateCluster,
} from '@scanner/report-schema';
import type { HtmlExtraction } from '../html/extract.js';
import {
  contentTokens,
  isFunctionModifier,
  normalizeQuery,
  stemIndex,
} from '../search/normalize.js';
import {
  buildContentExpectations,
  comparableProfiles,
  coversTopic,
  expectationsFor,
  subtopicRelatesTo,
} from './benchmark.js';
import { analyzerFact, createFindingEmitter, SAMPLE_SIZE } from './emit.js';
import { ctaActionsOf, measureContent, topicTokens } from './measure.js';
import { buildPagePlan, CONTENT_PLAN_VERSION } from './plan.js';

export const CONTENT_ANALYSIS_VERSION = contentPolicy.version;

/** One landing the search stages mapped, with the demand it was mapped to. */
export type ContentCluster = {
  clusterId: string;
  label: string;
  headQuery: string;
  queries: string[];
  landingUrl: string | null;
  /** Neighbouring landings claimed for the same demand — R4/CP3 overlap evidence. */
  overlapWith: { url: string; evidenceUrls: string[] }[];
  /**
   * R4. Clusters the search engine answers with the same result pages as this one. The page
   * has to *cover* them, not be split from them: their queries belong in the outline, and no
   * separate landing is proposed for them however differently they are worded.
   */
  sharedIntentWith: {
    clusterId: string;
    label: string;
    headQuery: string;
    queries: string[];
    /** The neighbour's own mapped landing, when it has one. `null` when it has none. */
    landingUrl: string | null;
  }[];
  /**
   * R4. Clusters the engine demonstrably answers differently, that this page is nonetheless
   * mapped to as well. Only these may argue for a second page.
   */
  separateIntentWith: { clusterId: string; label: string; headQuery: string }[];
  intent: SearchIntent;
  /** Frequency of the head query: orders several clusters mapped to one page. */
  demand: number;
  /** Landing-mapping confidence, `null` when the page was not mapped. */
  mappingConfidence: number | null;
  /** The mapped page misses a term the query discriminates on and leads with its own. */
  subjectConflict: boolean;
  /**
   * Whether the cluster's result page was checked. `false` blocks a ready Title/H1 replacement:
   * renaming a working page is not done on demand the search engine was never asked about.
   * Absent when the caller does not know.
   */
  serpChecked?: boolean;
  /** The cluster passed the recommendation gate. Absent when the caller does not know. */
  recommendationEligible?: boolean;
  /** `query_quality@1` class of the head query. Absent when the caller does not know. */
  queryClass?: QueryQualityClass | null;
};

export type ContentAnalysisInput = {
  pages: PageRecord[];
  extractions: Map<string, HtmlExtraction>;
  /**
   * The rendered DOM of the pages RENDER_SAMPLE rendered. A call to action a script inserts
   * is still one the visitor sees, so its absence is only stated when neither side has it.
   */
  renderedExtractions?: Map<string, HtmlExtraction>;
  templates: TemplateCluster[];
  seedUrl: string;
  clusters: ContentCluster[];
  competitorProfiles: CompetitorPageProfile[];
  /** `from → to` internal edges, used to see which pages already link to a landing. */
  links: { from: string; to: string; anchor: string | null }[];
  evidenceForPage: (url: string) => string[];
  nextFindingId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

export type ContentAnalysis = { data: ContentData; findings: Finding[] };

const fact = analyzerFact;

/**
 * R6 CONTENT. The deterministic half: every page is measured off markup the crawl already
 * holds, and every statement about what is *missing* is measured against competitor pages
 * CP4 already downloaded. Where that Top was not read, the page is analysed on its own and
 * the section says so — a page with no reference is never given an invented gap.
 *
 * Findings are emitted once per code with a per-template breakdown, exactly as the technical
 * analysis does: one missing FAQ block on a template of 153 cards is one finding about the
 * template, not 153 findings about cards (AUDIT_PIPELINE.md § 5.3).
 */
export function analyzeContent(input: ContentAnalysisInput): ContentAnalysis {
  const analyses: ContentPageAnalysis[] = [];

  /**
   * Every cluster mapped to a landing, strongest demand first. A page can be the answer to
   * several clusters, and a plan that saw only the first one would propose a Title that
   * drops the rest.
   */
  const clustersByLanding = new Map<string, ContentCluster[]>();
  for (const cluster of [...input.clusters].sort(
    (a, b) => b.demand - a.demand || (a.clusterId < b.clusterId ? -1 : 1),
  )) {
    if (cluster.landingUrl === null) continue;
    clustersByLanding.set(cluster.landingUrl, [
      ...(clustersByLanding.get(cluster.landingUrl) ?? []),
      cluster,
    ]);
  }

  const selected = selectPages(input, clustersByLanding);

  /**
   * What counts as "a comparable page" (`comparableProfiles`). Both bases are recorded on the
   * benchmark, because "8 of 10 pages that rank for this query" and "8 of 10 cards" are
   * different claims and the report must not print one as the other.
   */
  const cache = new Map<string, ReturnType<typeof buildContentExpectations>>();
  const families = evidenceFamiliesOf(input.competitorProfiles);
  const expectationsOf = (
    pageType: PageType,
    clusterId: string | null,
  ): ReturnType<typeof buildContentExpectations> => {
    const key = `${clusterId ?? ''}|${pageType}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    const chosen = comparableProfiles(input.competitorProfiles, { pageType, clusterId });
    const resolved =
      chosen === null
        ? { benchmark: null, topics: [] }
        : buildContentExpectations({
            basis: chosen.basis,
            pageType,
            competitorProfiles: chosen.profiles,
            families,
          });
    cache.set(key, resolved);
    return resolved;
  };

  for (const entry of selected) {
    const extraction = input.extractions.get(entry.page.normalized_url);
    if (extraction === undefined) continue;

    const measured = withRenderedCta(
      measureContent(extraction),
      input.renderedExtractions?.get(entry.page.normalized_url),
    );
    const cluster = clustersByLanding.get(entry.page.normalized_url)?.[0] ?? null;

    const { benchmark: base, topics } = expectationsOf(
      entry.page.page_type,
      cluster?.clusterId ?? null,
    );

    const headingTokenSets = extraction.headings
      .filter((heading) => !heading.empty)
      .map((heading) => topicTokens(heading.text));
    const bodyTokens = new Set(
      contentTokens(normalizeQuery(extraction.visibleText.slice(0, 40_000))),
    );

    // What the page is for: its cluster's queries, or its own Title and H1 when no demand was
    // mapped to it. A Top subtopic on anything else is not a gap in this page.
    const subject =
      cluster === null
        ? subjectWordsOf(`${measured.title ?? ''} ${measured.outline.h1 ?? ''}`)
        : [...new Set([cluster.headQuery, ...cluster.queries].flatMap(subjectWordsOf))];
    const related = topics.filter((topic) => subtopicRelatesTo(topic.label, subject));

    const benchmark: ContentBenchmarkRef | null =
      base === null
        ? null
        : {
            ...base,
            expectations: expectationsFor(related, base.domains, (tokens) =>
              coversTopic(tokens, headingTokenSets, bodyTokens),
            ),
          };

    analyses.push({
      url: entry.page.normalized_url,
      template_id: entry.page.template_id,
      page_type: entry.page.page_type,
      cluster_id: cluster?.clusterId ?? null,
      cluster_label: cluster?.label ?? null,
      selection_reason: entry.reason,
      measured,
      benchmark,
      scope: benchmark === null ? 'page_only' : 'benchmarked',
      plan: null,
    });
  }

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: input.evidenceForPage,
    nextFindingId: input.nextFindingId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => analyses.length,
  });

  const evidenceOf = (urls: string[]): string[] => [
    ...new Set(urls.flatMap((url) => input.evidenceForPage(url))),
  ];

  // ── Structure ───────────────────────────────────────────────────────────────
  const wallOfText = analyses.filter(
    (row) =>
      row.measured.content_word_count >= contentPolicy.wallOfTextWords &&
      row.measured.outline.h2_count === 0,
  );
  emit('CONTENT.STRUCTURE.NO_SUBHEADINGS', {
    urls: wallOfText.map((row) => row.url),
    facts: [
      fact(
        'content.no_h2_on_long_page',
        wallOfText
          .map((row) => ({ url: row.url, words: row.measured.content_word_count }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(wallOfText.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.unstructured_text_is_hard_to_scan',
      basedOn: ['content.no_h2_on_long_page'],
    },
    recommendation: { code: 'content.add_subheadings' },
  });

  const brokenOutline = analyses.filter(
    (row) =>
      row.measured.content_word_count >= contentPolicy.minWordsForStructure &&
      row.measured.outline.issue_codes.length > 0 &&
      row.measured.outline.h2_count > 0,
  );
  emit('CONTENT.STRUCTURE.OUTLINE_BROKEN', {
    urls: brokenOutline.map((row) => row.url),
    facts: [
      fact(
        'content.outline_issue_codes',
        brokenOutline
          .map((row) => ({ url: row.url, codes: row.measured.outline.issue_codes }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(brokenOutline.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.outline_does_not_read_as_a_hierarchy',
      basedOn: ['content.outline_issue_codes'],
    },
    recommendation: { code: 'content.fix_outline' },
  });

  // ── Volume against the read Top ─────────────────────────────────────────────
  const thin = analyses.filter(
    (row) =>
      row.benchmark !== null && row.measured.content_word_count < row.benchmark.content_words.p25,
  );
  emit('CONTENT.VOLUME.BELOW_TOP', {
    urls: thin.map((row) => row.url),
    facts: [
      fact(
        'content.words_below_top_p25',
        thin
          .map((row) => ({
            url: row.url,
            words: row.measured.content_word_count,
            top_p25: row.benchmark!.content_words.p25,
            top_median: row.benchmark!.content_words.median,
            top_pages: row.benchmark!.pages_measured,
            top_domains: row.benchmark!.domains,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(thin.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.less_material_than_the_read_top',
      basedOn: ['content.words_below_top_p25'],
      // Volume is a symptom of coverage, not a ranking factor. Saying it plainly here is what
      // keeps the recommendation from becoming "write 2 000 words".
      contested: true,
    },
    recommendation: { code: 'content.expand_to_top_range' },
  });

  // ── Formatting ──────────────────────────────────────────────────────────────
  const plainText = analyses.filter(
    (row) =>
      row.measured.content_word_count >= contentPolicy.minWordsForFormatting &&
      row.measured.lists === 0 &&
      row.measured.tables === 0 &&
      row.measured.figures === 0 &&
      row.benchmark !== null &&
      row.benchmark.list_prevalence + row.benchmark.table_prevalence >=
        contentPolicy.topicPrevalence,
  );
  emit('CONTENT.FORMAT.PLAIN_TEXT_ONLY', {
    urls: plainText.map((row) => row.url),
    facts: [
      fact(
        'content.no_lists_tables_or_figures',
        plainText
          .map((row) => ({
            url: row.url,
            words: row.measured.content_word_count,
            top_list_share: row.benchmark!.list_prevalence,
            top_table_share: row.benchmark!.table_prevalence,
            top_domains: row.benchmark!.domains,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(plainText.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.unformatted_against_the_read_top',
      basedOn: ['content.no_lists_tables_or_figures'],
    },
    recommendation: { code: 'content.add_lists_or_tables' },
  });

  // ── Questions ───────────────────────────────────────────────────────────────
  const noAnswers = analyses.filter(
    (row) =>
      row.benchmark !== null &&
      row.benchmark.question_prevalence >= contentPolicy.topicPrevalence &&
      row.measured.question_headings.length === 0 &&
      !row.measured.signals.includes('faq_schema'),
  );
  emit('CONTENT.QUESTIONS.NOT_ANSWERED', {
    urls: noAnswers.map((row) => row.url),
    facts: [
      fact(
        'content.no_question_block_while_top_has_one',
        noAnswers
          .map((row) => ({
            url: row.url,
            top_share: row.benchmark!.question_prevalence,
            top_domains: row.benchmark!.domains,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(noAnswers.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.questions_left_to_the_top',
      basedOn: ['content.no_question_block_while_top_has_one'],
    },
    recommendation: { code: 'content.add_faq_block' },
  });

  // ── Subtopic coverage ───────────────────────────────────────────────────────
  const uncovered = analyses.filter(
    (row) => row.benchmark !== null && row.benchmark.expectations.some((topic) => !topic.covered),
  );
  emit('CONTENT.TOPICS.UNCOVERED_SUBTOPICS', {
    urls: uncovered.map((row) => row.url),
    facts: [
      fact(
        'content.subtopics_missing_against_top',
        uncovered
          .map((row) => ({
            url: row.url,
            missing: row
              .benchmark!.expectations.filter((topic) => !topic.covered)
              .map((topic) => ({
                topic: topic.topic,
                present_on: topic.present_on,
                of: topic.of,
              })),
            top_pages: row.benchmark!.pages_measured,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(uncovered.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.top_answers_more_of_the_question',
      basedOn: ['content.subtopics_missing_against_top'],
    },
    recommendation: { code: 'content.cover_missing_subtopics' },
  });

  // ── Query terms on the mapped landing ───────────────────────────────────────
  /**
   * Which subject words of the head query the page never uses, in any inflection. Function
   * modifiers ("купить", "онлайн", "для") are not the subject and are not looked for, and a
   * word counts as present when any word of the page shares its stem — «нейросетью» on the page
   * answers «нейросеть» in the query.
   *
   * What a rule cannot see is a synonym: a page about «ИИ для видео» does address «нейросеть
   * для видео». So the fact is only "these words are not on the page", the reading of it is
   * `contested`, and the recommendation is to check the subject — never to paste the phrase.
   */
  const missingTerms: { url: string; terms: string[]; subject_terms: number }[] = [];
  for (const row of analyses) {
    if (row.cluster_id === null) continue;
    const cluster = input.clusters.find((entry) => entry.clusterId === row.cluster_id);
    if (cluster === undefined) continue;
    const extraction = input.extractions.get(row.url);
    if (extraction === undefined) continue;
    const onPage = stemIndex([
      ...contentTokens(normalizeQuery(extraction.visibleText.slice(0, 40_000))),
      ...contentTokens(normalizeQuery(extraction.title ?? '')),
      ...contentTokens(normalizeQuery(extraction.h1 ?? '')),
    ]);
    const wanted = topicTokens(cluster.headQuery).filter((token) => !isFunctionModifier(token));
    const absent = wanted.filter((token) => !onPage(token));
    if (wanted.length > 0 && absent.length > 0) {
      missingTerms.push({ url: row.url, terms: absent, subject_terms: wanted.length });
    }
  }
  emit('CONTENT.TOPICS.QUERY_TERMS_MISSING', {
    urls: missingTerms.map((row) => row.url),
    severity: 'low',
    confidence: 'medium',
    facts: [
      // One row per page. Where the words were looked for — Title, H1 and body, stems
      // folded — is part of what this fact code means, not a field of every row.
      fact(
        'content.head_query_terms_absent',
        missingTerms.slice(0, SAMPLE_SIZE),
        evidenceOf(missingTerms.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.page_may_not_address_the_subject_it_is_mapped_to',
      basedOn: ['content.head_query_terms_absent'],
      contested: true,
    },
    recommendation: { code: 'content.confirm_subject_in_own_words' },
  });

  // ── Attribution on article-shaped pages ─────────────────────────────────────
  const unattributed = analyses.filter(
    (row) =>
      (row.page_type === 'article' || row.page_type === 'blog_listing') &&
      row.measured.content_word_count >= contentPolicy.minWordsForStructure &&
      !row.measured.signals.includes('author_named') &&
      !row.measured.signals.includes('date_stated'),
  );
  emit('CONTENT.TRUST.UNATTRIBUTED', {
    urls: unattributed.map((row) => row.url),
    facts: [
      fact(
        'content.no_author_and_no_date',
        unattributed.map((row) => row.url).slice(0, SAMPLE_SIZE),
        evidenceOf(unattributed.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.reader_cannot_tell_who_wrote_it_or_when',
      basedOn: ['content.no_author_and_no_date'],
    },
    recommendation: { code: 'content.state_author_and_date' },
  });

  // ── Call to action ──────────────────────────────────────────────────────────
  const ctaExpected = new Set<PageType>(ctaPolicy.requiredPageTypes);
  const noCta = analyses.filter(
    (row) =>
      ctaExpected.has(row.page_type) &&
      row.measured.content_word_count >= contentPolicy.minWordsForStructure &&
      row.measured.cta_actions.length === 0 &&
      row.measured.forms === 0,
  );
  emit('CONTENT.CTA.MISSING', {
    urls: noCta.map((row) => row.url),
    facts: [
      fact(
        'content.no_action_anchor_or_form',
        noCta.map((row) => ({ url: row.url, page_type: row.page_type })).slice(0, SAMPLE_SIZE),
        evidenceOf(noCta.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'content.visitor_is_not_offered_a_next_step',
      basedOn: ['content.no_action_anchor_or_form'],
    },
    recommendation: { code: 'content.add_primary_cta' },
  });

  // ── R7: the page plan, for the pages a finding actually landed on ───────────
  const findingsByUrl = new Map<string, string[]>();
  for (const found of findings) {
    for (const url of found.scope.affected.sample_urls) {
      findingsByUrl.set(url, [...(findingsByUrl.get(url) ?? []), found.code]);
    }
    for (const row of found.template_breakdown) {
      for (const url of row.sample_urls) {
        findingsByUrl.set(url, [...(findingsByUrl.get(url) ?? []), found.code]);
      }
    }
  }

  const planned = analyses
    .filter((row) => (findingsByUrl.get(row.url) ?? []).length > 0)
    .sort(
      (a, b) =>
        (findingsByUrl.get(b.url)?.length ?? 0) - (findingsByUrl.get(a.url)?.length ?? 0) ||
        (a.cluster_id === null ? 1 : 0) - (b.cluster_id === null ? 1 : 0) ||
        (a.url < b.url ? -1 : 1),
    )
    .slice(0, contentPolicy.maxPagePlans);

  const ownBrand = (() => {
    try {
      return domainBrandLabel(new URL(input.seedUrl).hostname);
    } catch {
      return null;
    }
  })();
  const brands = {
    ownBrands: ownBrand === null ? [] : [ownBrand],
    foreignBrands: input.competitorProfiles
      .filter((profile) => !profile.is_target)
      .map((profile) => domainBrandLabel(profile.domain))
      .filter((label): label is string => label !== null && label !== ownBrand),
  };

  for (const row of planned) {
    row.plan = buildPagePlan({
      analysis: row,
      clusters: clustersByLanding.get(row.url) ?? [],
      findingCodes: [...new Set(findingsByUrl.get(row.url) ?? [])].sort(),
      links: input.links,
      pages: input.pages,
      brands,
    });
  }

  const pagesByType: Partial<Record<PageType, number>> = {};
  for (const row of analyses) {
    pagesByType[row.page_type] = (pagesByType[row.page_type] ?? 0) + 1;
  }

  const benchmarked = analyses.filter((row) => row.scope === 'benchmarked').length;
  const readableCompetitors = input.competitorProfiles.filter((profile) => !profile.is_target);

  return {
    data: {
      version: CONTENT_ANALYSIS_VERSION,
      signals_version: CONTENT_SIGNAL_VERSION,
      plan_version: CONTENT_PLAN_VERSION,
      pages: analyses,
      benchmark_reason_code:
        benchmarked > 0
          ? null
          : readableCompetitors.length === 0
            ? 'competitor_pages_not_read'
            : 'top_sample_too_small',
      summary: {
        pages_analyzed: analyses.length,
        pages_by_type: pagesByType,
        pages_benchmarked: benchmarked,
        page_plans: planned.length,
        findings_total: findings.length,
        llm_requests: 0,
        // The deterministic core answered everything this section states. The model is only
        // worth its cost where a rule cannot decide, and no such rule fired here.
        llm_reason_code: 'deterministic_analysis_sufficient',
      },
    },
    findings,
  };
}

/** Calls to action only the rendered DOM shows, added to what the fetched HTML had. */
function withRenderedCta(
  measured: ContentMeasurement,
  rendered: HtmlExtraction | undefined,
): ContentMeasurement {
  if (rendered === undefined) return measured;
  const known = new Set(measured.cta_actions.map((action) => action.label.toLowerCase()));
  const added = ctaActionsOf(rendered, 'rendered').filter(
    (action) => !known.has(action.label.toLowerCase()),
  );
  if (added.length === 0) return measured;
  const actions = [...measured.cta_actions, ...added].slice(0, ctaPolicy.maxActions);
  return {
    ...measured,
    cta_actions: actions,
    cta_anchors: actions.map((action) => action.label),
    signals: measured.signals.includes('cta_present')
      ? measured.signals
      : [...measured.signals, 'cta_present'],
  };
}

/**
 * Which pages are worth analysing at all. A mapped landing first — it is the page a demand
 * was matched to; then the entry page; then one representative per template, because a
 * template's content problem is the template's, and reading its 153 pages would say the same
 * thing 153 times.
 */
function selectPages(
  input: ContentAnalysisInput,
  clusterByLanding: Map<string, ContentCluster[]>,
): { page: PageRecord; reason: string }[] {
  const byUrl = new Map(input.pages.map((page) => [page.normalized_url, page] as const));
  const chosen = new Map<string, { page: PageRecord; reason: string }>();

  const take = (url: string, reason: string): void => {
    if (chosen.has(url)) return;
    const page = byUrl.get(url);
    if (page === undefined || page.raw === null) return;
    if (page.http_status < 200 || page.http_status >= 300) return;
    chosen.set(url, { page, reason });
  };

  for (const url of [...clusterByLanding.keys()].sort()) take(url, 'mapped_landing');
  take(input.seedUrl, 'seed');
  for (const template of input.templates) {
    for (const representative of template.representatives.slice(
      0,
      Math.max(1, Math.min(templatePolicy.maxRepresentatives, 2)),
    )) {
      take(representative.url, 'template_representative');
    }
  }

  // Whatever budget is left goes to the rest of what the crawl read, in URL order. More pages
  // of a template do not mean more findings — those are aggregated per code — they mean the
  // per-template denominator describes more of what was actually opened.
  for (const page of [...input.pages].sort((a, b) =>
    a.normalized_url < b.normalized_url ? -1 : 1,
  )) {
    if (chosen.size >= contentPolicy.maxPagesAnalyzed) break;
    take(page.normalized_url, 'crawled_page');
  }

  return [...chosen.values()].slice(0, contentPolicy.maxPagesAnalyzed);
}
