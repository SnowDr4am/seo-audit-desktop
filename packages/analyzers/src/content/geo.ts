import {
  contentPolicy,
  CRITICAL_SCHEMA_FIELDS,
  EXPECTED_SCHEMA_BY_PAGE_TYPE,
  GEO_POLICY_VERSION,
  geoPolicy,
  OFFER_CRITICAL_FIELDS,
  ORGANIZATION_TYPES,
  QUESTION_WORDS,
} from '@scanner/config';
import type {
  CompetitorPageProfile,
  ContentPageAnalysis,
  Finding,
  GeoAeoData,
  GeoBenchmark,
  GeoBenchmarkSignal,
  GeoClusterQuestion,
  GeoEntity,
  GeoPageAnalysis,
  GeoPageSignals,
  GeoQuestion,
  PageRecord,
  PageType,
  TemplateCluster,
} from '@scanner/report-schema';
import type { ExtractedJsonLdEntity, HtmlExtraction } from '../html/extract.js';
import { roleOfLink } from '../competitors/profile.js';
import {
  containmentFolded,
  contentTokens,
  isFunctionModifier,
  normalizeQuery,
  stemIndex,
} from '../search/normalize.js';
import type { ContentCluster } from './analyze.js';
import { comparableProfiles } from './benchmark.js';
import { analyzerFact as fact, createFindingEmitter, SAMPLE_SIZE } from './emit.js';
import { GEO_SIGNALS_VERSION, hasFactualBlocks, measureGeo } from './geoMeasure.js';
import { isQuestion, topicTokens } from './measure.js';

export const GEO_ANALYSIS_VERSION = GEO_POLICY_VERSION;

export type GeoAnalysisInput = {
  /** The pages the content stage chose and measured — GEO reads the same set. */
  contentPages: ContentPageAnalysis[];
  pages: PageRecord[];
  extractions: Map<string, HtmlExtraction>;
  templates: TemplateCluster[];
  clusters: ContentCluster[];
  competitorProfiles: CompetitorPageProfile[];
  seedUrl: string;
  /** `site_profile.kind` of the site signals; only a commercial site is asked for an offer. */
  siteKind?: 'commercial' | 'informational' | 'unknown';
  /**
   * `COMMERCIAL.OFFER_SCHEMA.MISSING` already asks for the same markup on the priced pages;
   * the site-level finding would then be a second task for one edit.
   */
  offerMarkupReported?: boolean;
  evidenceForPage: (url: string) => string[];
  nextFindingId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

export type GeoAnalysis = { data: GeoAeoData; findings: Finding[] };

/** Entities whose name should be something the page itself says. */
const NAMED_SUBJECT_TYPES = new Set([
  'Product',
  'ProductGroup',
  'SoftwareApplication',
  'WebApplication',
  'Service',
]);

/** What a site sells, as markup can declare it — with a price only through `offers`. */
const OFFERING_TYPES = new Set([
  'Product',
  'ProductGroup',
  'SoftwareApplication',
  'WebApplication',
  'MobileApplication',
  'Service',
]);
const OFFER_TYPES = new Set(['Offer', 'AggregateOffer']);
const KEY_PAGE_TYPES = new Set(['home', 'landing', 'pricing', 'product']);

const QUESTION_WORD_SET = new Set(QUESTION_WORDS);

/** What a question is about: its subject words, with question words and modifiers dropped. */
const questionSubject = (text: string): string[] =>
  topicTokens(text).filter((token) => !QUESTION_WORD_SET.has(token) && !isFunctionModifier(token));

const organizationName = (entity: ExtractedJsonLdEntity): string | null =>
  entity.role === 'root' && entity.types.some((type) => ORGANIZATION_TYPES.includes(type))
    ? entity.name
    : null;

/** Critical properties an entity leaves empty; each group in the policy is "one of these". */
function missingFieldsOf(entity: ExtractedJsonLdEntity): string[] {
  const missing: string[] = [];
  const fields = new Set(entity.fields);
  for (const type of entity.types) {
    for (const group of CRITICAL_SCHEMA_FIELDS[type] ?? []) {
      if (!group.some((field) => fields.has(field))) missing.push(group.join('|'));
    }
  }
  if (fields.has('offers')) {
    const offer = new Set(entity.offerFields);
    for (const group of OFFER_CRITICAL_FIELDS) {
      if (!group.some((field) => offer.has(field))) missing.push(`offers.${group.join('|')}`);
    }
  }
  if (entity.types.includes('FAQPage')) {
    const unanswered = entity.questions.filter(
      (question) => question.name === null || !question.answered,
    );
    if (unanswered.length > 0) missing.push('mainEntity.acceptedAnswer');
  }
  return [...new Set(missing)].sort();
}

/**
 * R8 GEO/AEO. Signals that help a machine understand a page and lift an answer from it —
 * direct answers under questions, FAQ, named entities, quotable facts, who stands behind the
 * site, markup that matches the page — measured on the pages the content stage already chose,
 * with no network and no model.
 *
 * What it deliberately does not say: whether any page will or will not be shown or cited by an
 * AI search. The section measures; its readings say "may" and are marked contested where they
 * reach beyond the markup. A signal that is absent is reported as absent, never as a verdict,
 * and a page type that does not call for a signal (an author on a product landing) is not
 * held to it.
 */
export function analyzeGeo(input: GeoAnalysisInput): GeoAnalysis {
  const analyses: GeoPageAnalysis[] = [];
  const pageRecord = new Map(input.pages.map((page) => [page.normalized_url, page] as const));

  const clustersByLanding = new Map<string, ContentCluster[]>();
  for (const cluster of input.clusters) {
    if (cluster.landingUrl === null) continue;
    clustersByLanding.set(cluster.landingUrl, [
      ...(clustersByLanding.get(cluster.landingUrl) ?? []),
      cluster,
    ]);
  }

  const measuredTop = (profile: CompetitorPageProfile): boolean => profile.geo !== null;
  const benchmarkCache = new Map<string, GeoBenchmark | null>();
  const benchmarkOf = (pageType: PageType, clusterId: string | null): GeoBenchmark | null => {
    const key = `${clusterId ?? ''}|${pageType}`;
    if (!benchmarkCache.has(key)) {
      const chosen = comparableProfiles(
        input.competitorProfiles,
        { pageType, clusterId },
        measuredTop,
      );
      benchmarkCache.set(
        key,
        chosen === null ? null : buildGeoBenchmark(chosen.basis, pageType, chosen.profiles),
      );
    }
    return benchmarkCache.get(key) ?? null;
  };

  const extractionOf = new Map<string, HtmlExtraction>();
  for (const page of input.contentPages) {
    const extraction = input.extractions.get(page.url);
    if (extraction === undefined) continue;
    extractionOf.set(page.url, extraction);

    const { signals, questions } = measureGeo(extraction);
    const pageText = stemIndex(
      contentTokens(
        normalizeQuery(
          `${extraction.title ?? ''} ${extraction.h1 ?? ''} ${extraction.visibleText.slice(0, 40_000)}`,
        ),
      ),
    );

    const entities: GeoEntity[] = extraction.structuredData.entities
      .filter((entity) => entity.role === 'root')
      .slice(0, geoPolicy.maxEntitiesPerPage)
      .map((entity) => {
        const nameTokens = entity.name === null ? [] : topicTokens(entity.name);
        const named = entity.types.some((type) => NAMED_SUBJECT_TYPES.has(type));
        return {
          types: entity.types,
          name: entity.name,
          missing_fields: missingFieldsOf(entity),
          name_on_page:
            !named || nameTokens.length === 0
              ? null
              : nameTokens.filter((token) => pageText(token)).length / nameTokens.length >=
                geoPolicy.questionMatch,
        };
      });

    const benchmark = benchmarkOf(page.page_type, page.cluster_id);
    analyses.push({
      url: page.url,
      template_id: page.template_id,
      page_type: page.page_type,
      cluster_id: page.cluster_id,
      cluster_label: page.cluster_label,
      signals,
      questions,
      cluster_questions: clusterQuestionsOf(clustersByLanding.get(page.url) ?? [], questions),
      entities,
      expects: {
        authorship: page.page_type === 'article' || page.page_type === 'blog_listing',
        schema_types: [...(EXPECTED_SCHEMA_BY_PAGE_TYPE[page.page_type] ?? [])],
      },
      benchmark,
      scope: benchmark === null ? 'page_only' : 'benchmarked',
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

  // ── Answers under questions ─────────────────────────────────────────────────
  const buried = analyses.filter((row) =>
    row.questions.some((question) => question.answer !== 'direct'),
  );
  /**
   * The finding is «на этой странице есть вопрос без прямого ответа», and a page count alone
   * was read as «на 29 страницах прямых ответов нет» — on a site where 233 of 331 questions
   * are answered directly. The aggregate goes on the finding so every retelling of it has the
   * four numbers to hand: how many questions, how many answered, how many not, and the share
   * (review § 5.3).
   */
  const questionsTotal = analyses.reduce((sum, row) => sum + row.questions.length, 0);
  const questionsDirect = analyses.reduce(
    (sum, row) => sum + row.questions.filter((question) => question.answer === 'direct').length,
    0,
  );
  emit('GEO.ANSWERS.NO_DIRECT_ANSWER', {
    urls: buried.map((row) => row.url),
    confidence: 'medium',
    facts: [
      fact(
        'geo.answer_coverage',
        {
          pages_with_unanswered: buried.length,
          pages_analyzed: analyses.length,
          questions_total: questionsTotal,
          questions_with_direct_answer: questionsDirect,
          questions_without_direct_answer: questionsTotal - questionsDirect,
          direct_answer_share:
            questionsTotal === 0 ? null : Number((questionsDirect / questionsTotal).toFixed(3)),
        },
        evidenceOf(buried.map((row) => row.url)),
      ),
      fact(
        'geo.questions_without_direct_answer',
        buried
          .map((row) => ({
            url: row.url,
            questions: row.questions
              .filter((question) => question.answer !== 'direct')
              .map((question) => ({ text: question.text, answer: question.answer }))
              .slice(0, SAMPLE_SIZE),
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(buried.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.answer_not_stated_under_its_question',
      basedOn: ['geo.questions_without_direct_answer'],
      contested: true,
    },
    recommendation: { code: 'geo.state_the_answer_first' },
  });

  // ── Cluster questions with no question on the page ──────────────────────────
  const unasked = analyses.filter((row) =>
    row.cluster_questions.some((question) => question.status === 'not_found'),
  );
  emit('GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED', {
    urls: unasked.map((row) => row.url),
    confidence: 'medium',
    facts: [
      fact(
        'geo.cluster_questions_not_asked_on_page',
        unasked
          .map((row) => ({
            url: row.url,
            questions: row.cluster_questions
              .filter((question) => question.status === 'not_found')
              .map((question) => question.query)
              .slice(0, SAMPLE_SIZE),
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(unasked.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.page_may_not_answer_its_cluster_questions',
      basedOn: ['geo.cluster_questions_not_asked_on_page'],
      contested: true,
    },
    recommendation: { code: 'geo.answer_cluster_questions' },
  });

  // ── FAQ markup the page does not show ───────────────────────────────────────
  const hiddenFaq: { url: string; hidden: string[]; declared: number }[] = [];
  for (const row of analyses) {
    const extraction = extractionOf.get(row.url)!;
    const questions = extraction.structuredData.entities.flatMap((entity) => entity.questions);
    if (questions.length === 0) continue;
    const visible = normalizeQuery(extraction.visibleText);
    const hidden = questions
      .map((question) => question.name)
      .filter((name): name is string => name !== null)
      .filter((name) => !visible.includes(normalizeQuery(name)));
    if (hidden.length > 0) {
      hiddenFaq.push({
        url: row.url,
        hidden: hidden.slice(0, SAMPLE_SIZE),
        declared: questions.length,
      });
    }
  }
  emit('GEO.FAQ.SCHEMA_NOT_VISIBLE', {
    urls: hiddenFaq.map((row) => row.url),
    facts: [
      fact(
        'geo.faq_schema_questions_not_in_visible_text',
        hiddenFaq.slice(0, SAMPLE_SIZE),
        evidenceOf(hiddenFaq.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.faq_markup_must_describe_visible_content',
      basedOn: ['geo.faq_schema_questions_not_in_visible_text'],
    },
    recommendation: { code: 'geo.show_or_remove_faq_markup' },
  });

  // ── Markup the page type calls for ──────────────────────────────────────────
  const undeclared = analyses.filter((row) => {
    if (row.expects.schema_types.length === 0) return false;
    // Markup a script adds after load is TECH.RENDER's finding, not a missing type.
    const record = pageRecord.get(row.url);
    if (record?.render.diff_codes.includes('structured_data_only_after_render')) return false;
    const declared = extractionOf.get(row.url)!.structuredData.types;
    return !row.expects.schema_types.some((type) => declared.includes(type));
  });
  emit('GEO.STRUCTURED_DATA.EXPECTED_TYPE_MISSING', {
    urls: undeclared.map((row) => row.url),
    facts: [
      fact(
        'geo.page_type_without_its_schema_type',
        undeclared
          .map((row) => ({
            url: row.url,
            page_type: row.page_type,
            expected: row.expects.schema_types.slice(0, 2),
            declared: row.signals.schema_types,
          }))
          .slice(0, SAMPLE_SIZE),
        evidenceOf(undeclared.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.markup_does_not_name_what_the_page_is',
      basedOn: ['geo.page_type_without_its_schema_type'],
    },
    recommendation: { code: 'geo.declare_page_entity' },
  });

  // ── What a commercial site sells, in markup ────────────────────────────────
  const offersInMarkup = analyses.some((row) =>
    extractionOf
      .get(row.url)!
      .structuredData.entities.some(
        (entity) =>
          entity.types.some((type) => OFFERING_TYPES.has(type)) && entity.fields.includes('offers'),
      ),
  );
  const markupAfterRender = analyses.some((row) =>
    pageRecord.get(row.url)?.render.diff_codes.includes('structured_data_only_after_render'),
  );
  if (
    input.siteKind === 'commercial' &&
    input.offerMarkupReported !== true &&
    analyses.length > 0 &&
    !offersInMarkup &&
    !markupAfterRender
  ) {
    const keyPages = analyses
      .filter((row) => KEY_PAGE_TYPES.has(row.page_type))
      .map((row) => row.url);
    const urls = keyPages.length > 0 ? keyPages : [analyses[0]!.url];
    const competitors = [
      ...new Set(
        input.competitorProfiles
          .filter(
            (profile) =>
              profile.schema_types.some((type) => OFFERING_TYPES.has(type)) &&
              profile.schema_types.some((type) => OFFER_TYPES.has(type)),
          )
          .map((profile) => profile.domain),
      ),
    ].sort();
    const read = new Set(input.competitorProfiles.map((profile) => profile.domain)).size;
    emit('GEO.PRODUCT_SCHEMA.MISSING', {
      urls,
      siteWide: true,
      confidence: 'medium',
      facts: [
        fact(
          'geo.product_offer_markup_absent',
          { pages_checked: analyses.length, key_pages: keyPages.length },
          evidenceOf(urls),
        ),
        ...(competitors.length === 0
          ? []
          : [
              fact(
                'geo.competitors_with_product_offer',
                {
                  domains: competitors.slice(0, SAMPLE_SIZE),
                  with_markup: competitors.length,
                  read,
                },
                evidenceOf(urls),
              ),
            ]),
      ],
      recommendation: { code: 'geo.declare_product_offer' },
    });
  }

  const incomplete = analyses.filter((row) =>
    row.entities.some((entity) => entity.missing_fields.length > 0),
  );
  emit('GEO.STRUCTURED_DATA.INCOMPLETE_ENTITY', {
    urls: incomplete.map((row) => row.url),
    facts: [
      fact(
        'geo.entity_critical_fields_missing',
        incomplete
          .flatMap((row) =>
            row.entities
              .filter((entity) => entity.missing_fields.length > 0)
              .map((entity) => ({
                url: row.url,
                type: entity.types.join(', '),
                missing: entity.missing_fields,
              })),
          )
          .slice(0, SAMPLE_SIZE),
        evidenceOf(incomplete.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.entity_without_identity',
      basedOn: ['geo.entity_critical_fields_missing'],
    },
    recommendation: { code: 'geo.complete_entity_fields' },
  });

  // ── Entities: who the site says it is ──────────────────────────────────────
  const organizations = new Map<string, { name: string; urls: string[] }>();
  for (const row of analyses) {
    for (const entity of extractionOf.get(row.url)!.structuredData.entities) {
      const name = organizationName(entity);
      if (name === null) continue;
      const key = normalizeQuery(name);
      const entry = organizations.get(key) ?? { name, urls: [] };
      if (!entry.urls.includes(row.url)) entry.urls.push(row.url);
      organizations.set(key, entry);
    }
  }
  const namings = [...organizations.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  if (namings.length > 1) {
    emit('GEO.ENTITY.CONFLICTING_NAMES', {
      urls: namings.flatMap((entry) => entry.urls),
      facts: [
        fact(
          'geo.organization_names_declared',
          namings.map((entry) => ({ name: entry.name, urls: entry.urls.slice(0, 3) })),
          evidenceOf(namings.flatMap((entry) => entry.urls)),
        ),
      ],
      inference: {
        code: 'geo.site_names_itself_in_several_ways',
        basedOn: ['geo.organization_names_declared'],
      },
      recommendation: { code: 'geo.one_organization_name' },
    });
  }

  const offPage = analyses.filter((row) =>
    row.entities.some((entity) => entity.name_on_page === false),
  );
  emit('GEO.ENTITY.MARKUP_NAME_NOT_ON_PAGE', {
    urls: offPage.map((row) => row.url),
    facts: [
      fact(
        'geo.entity_name_not_on_page',
        offPage
          .flatMap((row) =>
            row.entities
              .filter((entity) => entity.name_on_page === false)
              .map((entity) => ({
                url: row.url,
                type: entity.types.join(', '),
                name: entity.name,
              })),
          )
          .slice(0, SAMPLE_SIZE),
        evidenceOf(offPage.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.markup_names_what_the_page_does_not',
      basedOn: ['geo.entity_name_not_on_page'],
    },
    recommendation: { code: 'geo.align_entity_name' },
  });

  // ── Quotable facts, against the read Top ────────────────────────────────────
  const factPoor = analyses.filter((row) => {
    const top = row.benchmark?.signals.find((signal) => signal.code === 'numeric_facts');
    if (top === undefined || top.of === 0 || top.present_on / top.of < geoPolicy.prevalence) {
      return false;
    }
    const measured = input.contentPages.find((page) => page.url === row.url)?.measured;
    return (
      (measured?.content_word_count ?? 0) >= contentPolicy.minWordsForStructure &&
      row.signals.numeric_facts < geoPolicy.minNumericFacts
    );
  });
  emit('GEO.CITABILITY.FEWER_FACTS_THAN_TOP', {
    urls: factPoor.map((row) => row.url),
    confidence: 'medium',
    facts: [
      fact(
        'geo.numeric_facts_against_top',
        factPoor
          .map((row) => {
            const top = row.benchmark!.signals.find((signal) => signal.code === 'numeric_facts')!;
            return {
              url: row.url,
              numeric_facts: row.signals.numeric_facts,
              top_present_on: top.present_on,
              top_of: top.of,
            };
          })
          .slice(0, SAMPLE_SIZE),
        evidenceOf(factPoor.map((row) => row.url)),
      ),
    ],
    inference: {
      code: 'geo.fewer_quotable_facts_than_top',
      basedOn: ['geo.numeric_facts_against_top'],
      contested: true,
    },
    recommendation: { code: 'geo.state_concrete_facts' },
  });

  // ── Who stands behind the site ──────────────────────────────────────────────
  const seed = input.extractions.get(input.seedUrl);
  const seedRoles = new Set(
    (seed?.links ?? []).map((link) => {
      try {
        return roleOfLink(new URL(link.href, input.seedUrl).toString(), link.anchor);
      } catch {
        return 'other';
      }
    }),
  );
  const site = {
    organization_names: namings.map((entry) => entry.name),
    pages_with_organization: analyses.filter((row) => row.signals.organization_schema).length,
    about_link: seedRoles.has('about'),
    contact_link: seedRoles.has('contacts'),
  };
  if (
    seed !== undefined &&
    analyses.length > 0 &&
    site.pages_with_organization === 0 &&
    !site.about_link &&
    !site.contact_link
  ) {
    emit('GEO.TRUST.NO_ORGANIZATION_IDENTITY', {
      urls: [input.seedUrl],
      confidence: 'medium',
      facts: [
        fact(
          'geo.organization_identity_not_found',
          {
            pages_checked: analyses.length,
            organization_markup_pages: 0,
            about_link_on_entry_page: false,
            contact_link_on_entry_page: false,
          },
          evidenceOf([input.seedUrl]),
        ),
      ],
      inference: {
        code: 'geo.site_owner_not_stated',
        basedOn: ['geo.organization_identity_not_found'],
        contested: true,
      },
      recommendation: { code: 'geo.state_organization_identity' },
    });
  }

  const benchmarked = analyses.filter((row) => row.scope === 'benchmarked').length;
  const readable = input.competitorProfiles.filter((profile) => !profile.is_target);
  const clusterQuestions = analyses.flatMap((row) => row.cluster_questions);

  return {
    data: {
      version: GEO_ANALYSIS_VERSION,
      signals_version: GEO_SIGNALS_VERSION,
      pages: analyses,
      site,
      benchmark_reason_code:
        benchmarked > 0
          ? null
          : readable.length === 0
            ? 'competitor_pages_not_read'
            : readable.every((profile) => profile.geo === null)
              ? 'competitor_signals_not_measured'
              : 'top_sample_too_small',
      summary: {
        pages_analyzed: analyses.length,
        pages_benchmarked: benchmarked,
        questions_total: analyses.reduce((sum, row) => sum + row.signals.questions, 0),
        questions_direct: analyses.reduce((sum, row) => sum + row.signals.questions_direct, 0),
        pages_with_faq_schema: analyses.filter((row) => row.signals.faq_schema_questions > 0)
          .length,
        pages_with_structured_data: analyses.filter((row) => row.signals.schema_types.length > 0)
          .length,
        cluster_questions_total: clusterQuestions.length,
        cluster_questions_answered: clusterQuestions.filter(
          (question) => question.status !== 'not_found',
        ).length,
        findings_total: findings.length,
        llm_requests: 0,
        network_requests: 0,
      },
      disclaimer_code: 'GEO_SIGNALS_ARE_NOT_AI_VISIBILITY',
    },
    findings,
  };
}

/**
 * The questions a confirmed cluster asks, matched against the questions the page itself asks.
 * A match needs the subject of the query inside the subject of a page question; words of the
 * query scattered through the body are not an answer to it.
 */
function clusterQuestionsOf(
  clusters: ContentCluster[],
  questions: GeoQuestion[],
): GeoClusterQuestion[] {
  const out: GeoClusterQuestion[] = [];
  const seen = new Set<string>();
  const asked = questions.map((question) => ({
    question,
    subject: questionSubject(question.text),
  }));

  for (const cluster of clusters) {
    for (const query of cluster.queries) {
      if (out.length >= geoPolicy.maxClusterQuestions) return out;
      if (!isQuestion(query)) continue;
      const key = normalizeQuery(query);
      if (seen.has(key)) continue;
      seen.add(key);

      const subject = questionSubject(query);
      if (subject.length === 0) continue;
      const match = asked
        .map((entry) => ({ ...entry, score: containmentFolded(subject, entry.subject) }))
        .filter((entry) => entry.score >= geoPolicy.questionMatch)
        .sort((a, b) => b.score - a.score || (a.question.text < b.question.text ? -1 : 1))[0];

      out.push({
        query,
        cluster_label: cluster.label,
        status:
          match === undefined
            ? 'not_found'
            : match.question.answer === 'direct'
              ? 'answered_directly'
              : 'answered_without_direct_answer',
        matched_question: match?.question.text ?? null,
      });
    }
  }
  return out;
}

/**
 * The compared Top's GEO signals, counted by domain like every other consensus in the audit:
 * five pages of one site that all carry an FAQ are one site's habit. Only pages whose signals
 * were measured are in the denominator (`accept` in `comparableProfiles`).
 */
function buildGeoBenchmark(
  basis: GeoBenchmark['basis'],
  pageType: PageType,
  profiles: CompetitorPageProfile[],
): GeoBenchmark {
  const measured = profiles.filter(
    (profile): profile is CompetitorPageProfile & { geo: GeoPageSignals } => profile.geo !== null,
  );
  const domains = [...new Set(measured.map((profile) => profile.domain))];
  const byDomain = (test: (signals: GeoPageSignals) => boolean): number =>
    new Set(measured.filter((profile) => test(profile.geo)).map((profile) => profile.domain)).size;

  const signal = (
    code: GeoBenchmarkSignal['code'],
    test: (signals: GeoPageSignals) => boolean,
  ): GeoBenchmarkSignal => ({ code, present_on: byDomain(test), of: domains.length });

  const typeCounts = new Map<string, Set<string>>();
  for (const profile of measured) {
    for (const type of profile.geo.schema_types) {
      const set = typeCounts.get(type) ?? new Set<string>();
      set.add(profile.domain);
      typeCounts.set(type, set);
    }
  }

  return {
    basis,
    page_type: pageType,
    pages_measured: measured.length,
    domains: domains.length,
    signals: [
      signal('faq', (s) => s.faq_schema_questions > 0 || s.questions >= 2),
      signal('direct_answers', (s) => s.questions_direct > 0),
      signal('lead_summary', (s) => s.lead_summary),
      signal('authorship', (s) => s.author_named || s.date_stated),
      signal('factual_blocks', hasFactualBlocks),
      signal('numeric_facts', (s) => s.numeric_facts >= geoPolicy.minNumericFacts),
      signal('structured_data', (s) => s.schema_types.length > 0),
      signal('organization_schema', (s) => s.organization_schema),
    ],
    schema_types: [...typeCounts.entries()]
      .map(([type, set]) => ({ type, present_on: set.size }))
      .sort((a, b) => b.present_on - a.present_on || (a.type < b.type ? -1 : 1))
      .slice(0, 8),
  };
}
