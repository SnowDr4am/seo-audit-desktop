import { parseAuditResult, type AuditResult } from '@scanner/report-schema';
import { findingWith, minimalAuditResult } from '../../report-schema/test/fixtures.js';

const URL = 'https://example.com/';

const geoSignals = {
  version: 'geo_signals@1',
  questions: 2,
  questions_direct: 1,
  questions_long: 0,
  questions_unanswered: 1,
  faq_schema_questions: 0,
  lead_summary: true,
  schema_types: ['SoftwareApplication'],
  author_named: false,
  date_stated: false,
  organization_schema: false,
  tables: 0,
  ordered_lists: 0,
  definition_lists: 0,
  numeric_facts: 1,
  formats_named: 2,
  fact_topics: ['pricing_info'],
};

/**
 * The content audit above plus a measured GEO/AEO section: one landing with a question left
 * unanswered, a benchmark over three measured domains, and the finding that states it.
 */
export const geoAuditResult = (): AuditResult => {
  const base = contentAuditResult();
  return parseAuditResult({
    ...base,
    geo_aeo: {
      status: 'ok',
      data: {
        version: 'geo_aeo@1',
        signals_version: 'geo_signals@1',
        pages: [
          {
            url: URL,
            template_id: null,
            page_type: 'landing',
            cluster_id: 'c1',
            cluster_label: 'аренда велосипеда',
            signals: geoSignals,
            questions: [
              {
                text: 'Сколько стоит аренда?',
                source: 'heading',
                answer: 'direct',
                answer_excerpt: 'От 500 ₽ в сутки.',
                answer_words: 4,
              },
              {
                text: 'Можно ли вернуть деньги?',
                source: 'heading',
                answer: 'none',
                answer_words: 0,
              },
            ],
            cluster_questions: [
              {
                query: 'как арендовать велосипед',
                cluster_label: 'аренда велосипеда',
                status: 'not_found',
              },
            ],
            entities: [{ types: ['SoftwareApplication'], name: 'Велопрокат', missing_fields: [] }],
            expects: { authorship: false, schema_types: [] },
            benchmark: null,
            scope: 'page_only',
          },
        ],
        site: {
          organization_names: [],
          pages_with_organization: 0,
          about_link: true,
          contact_link: false,
        },
        benchmark_reason_code: 'competitor_pages_not_read',
        summary: {
          pages_analyzed: 1,
          pages_benchmarked: 0,
          questions_total: 2,
          questions_direct: 1,
          pages_with_faq_schema: 0,
          pages_with_structured_data: 1,
          cluster_questions_total: 1,
          cluster_questions_answered: 0,
          findings_total: 1,
        },
        disclaimer_code: 'GEO_SIGNALS_ARE_NOT_AI_VISIBILITY',
      },
      stage: 'GEO_AEO',
      completed_at: '2026-09-04T10:00:05.000Z',
    },
    findings: [
      ...base.findings,
      findingWith({
        id: 'fg1',
        code: 'GEO.ANSWERS.NO_DIRECT_ANSWER',
        section: 'geo_aeo',
        severity: 'low',
        confidence: 'medium',
        facts: [
          {
            kind: 'VERIFIED_FACT',
            code: 'geo.questions_without_direct_answer',
            value: [
              { url: URL, questions: [{ text: 'Можно ли вернуть деньги?', answer: 'none' }] },
            ],
            measured_by: 'analyzer',
            evidence_ids: ['ev-http'],
          },
        ],
        inferences: [
          {
            kind: 'SEO_INFERENCE',
            code: 'geo.answer_not_stated_under_its_question',
            confidence: 'medium',
            based_on_fact_codes: ['geo.questions_without_direct_answer'],
            knowledge_refs: [],
            contested: true,
          },
        ],
        recommendation: { code: 'geo.state_the_answer_first' },
        impact: { axis: 'geo_aeo', estimate: 'low', rationale_code: 'impact.x' },
        effort: { size: 'S', who: 'content' },
      }),
    ],
  });
};

/**
 * A stored audit whose content stage ran: one benchmarked page with a page plan that keeps its
 * Title, cannot word its H1 and lists a missing block, one content finding with a contested
 * reading, and the action group that carries it. Parsed, so every default is the schema's own.
 */
export const contentAuditResult = (): AuditResult => {
  const base = minimalAuditResult();
  return parseAuditResult({
    ...base,
    content: {
      status: 'ok',
      data: {
        version: 'content@1',
        signals_version: 'content_signals@1',
        plan_version: 'page_plan@2',
        pages: [
          {
            url: URL,
            template_id: null,
            page_type: 'landing',
            cluster_id: 'c1',
            cluster_label: 'аренда велосипеда',
            selection_reason: 'mapped_landing',
            measured: {
              title: 'Велосипеды в аренду — ВелоШоп',
              content_word_count: 240,
              document_word_count: 400,
              body_from_main: true,
              outline: {
                h1: 'Каталог',
                h1_count: 1,
                h2_count: 2,
                h3_count: 0,
                subheadings: [],
              },
              paragraphs: 4,
              lists: 0,
              list_items: 0,
              tables: 0,
              figures: 0,
              images: 1,
              forms: 0,
            },
            benchmark: {
              basis: 'cluster_ranking_pages',
              page_type: 'landing',
              pages_measured: 6,
              domains: 4,
              content_words: { median: 900, p25: 600, p75: 1200 },
              question_prevalence: 0.75,
              list_prevalence: 1,
              table_prevalence: 0.25,
              expectations: [
                {
                  topic: 'Доставка и оплата',
                  present_on: 3,
                  of: 4,
                  evidence_urls: ['https://a.example/card'],
                  covered: false,
                },
              ],
            },
            scope: 'benchmarked',
            plan: {
              version: 'page_plan@2',
              url: URL,
              title: {
                action: 'keep',
                value: null,
                source_codes: [],
                current: 'Велосипеды в аренду — ВелоШоп',
                reason_code: 'current_names_the_cluster',
                clusters: ['аренда велосипеда'],
                intent: 'commercial',
              },
              h1: {
                action: 'refine',
                value: null,
                source_codes: [],
                current: 'Каталог',
                reason_code: 'evidence_insufficient_for_wording',
                clusters: ['аренда велосипеда'],
                intent: 'commercial',
                risk_codes: ['neighbour_claims_same_demand'],
              },
              blocks_to_add: [
                {
                  topic: 'Доставка и оплата',
                  reason_code: 'topic_present_on_read_top',
                  present_on: 3,
                  of: 4,
                },
              ],
              finding_codes: ['CONTENT.TOPICS.UNCOVERED_SUBTOPICS'],
            },
          },
        ],
        summary: {
          pages_analyzed: 1,
          pages_benchmarked: 1,
          page_plans: 1,
          findings_total: 1,
        },
      },
      stage: 'CONTENT',
      completed_at: '2026-09-04T10:00:05.000Z',
    },
    findings: [
      findingWith({
        id: 'fc1',
        code: 'CONTENT.TOPICS.QUERY_TERMS_MISSING',
        section: 'content',
        severity: 'low',
        confidence: 'medium',
        facts: [
          {
            kind: 'VERIFIED_FACT',
            code: 'content.head_query_terms_absent',
            value: [{ url: URL, terms: ['аренда'], subject_terms: 2 }],
            measured_by: 'analyzer',
            evidence_ids: ['ev-http'],
          },
        ],
        inferences: [
          {
            kind: 'SEO_INFERENCE',
            code: 'content.page_may_not_address_the_subject_it_is_mapped_to',
            confidence: 'medium',
            based_on_fact_codes: ['content.head_query_terms_absent'],
            knowledge_refs: [],
            contested: true,
          },
        ],
        recommendation: { code: 'content.confirm_subject_in_own_words' },
        effort: { size: 'M', who: 'content' },
      }),
    ],
    action_plan: {
      version: 'action_plan@2',
      groups: [
        {
          id: 'ag_01',
          kind: 'page',
          title_code: 'action_group.remediation.content_query_wording',
          remediation_code: 'content_query_wording',
          who: 'content',
          finding_ids: ['fc1'],
          finding_codes: ['CONTENT.TOPICS.QUERY_TERMS_MISSING'],
          affected_urls: [URL],
          affected_pages: 1,
          severity: 'low',
          combined_effort: 'medium',
          horizon: 'later',
          confidence: 'medium',
          order: 1,
          order_reason_codes: [],
        },
      ],
      ungrouped_findings: 0,
    },
  });
};

const labMetric = (code: string, value: number | null, rating: string | null) => ({
  code,
  source: 'lab',
  status: value === null ? 'not_measured' : 'measured',
  value,
  rating,
  reason_code: value === null ? 'lab_has_no_interaction' : null,
  diagnostic: code === 'fcp' || code === 'tbt',
});

/**
 * The GEO audit above plus a performance section where the two sources disagree: the lab run
 * finds a slow LCP, real users (field, origin) do not. The finding carries both.
 */
export const performanceAuditResult = (): AuditResult => {
  const base = geoAuditResult();
  return parseAuditResult({
    ...base,
    evidence: [
      ...base.evidence,
      {
        id: 'ev-lab',
        type: 'performance_metric',
        source: 'rendered',
        url: URL,
        observed_at: '2026-09-12T00:00:00.000Z',
        value: {},
      },
    ],
    performance: {
      status: 'ok',
      stage: 'PERFORMANCE',
      completed_at: '2026-09-12T00:00:00.000Z',
      data: {
        version: 'performance@1',
        policy_version: 'performance@1',
        thresholds_version: 'web_dev_cwv@2024',
        thresholds_source: 'web.dev',
        lab: {
          provider: 'lab:chromium',
          status: 'measured',
          conditions: {
            profile: 'mobile_slow_4g',
            viewport: { width: 412, height: 823 },
            device_scale_factor: 1.75,
            cpu_slowdown: 4,
            download_kbps: 1638,
            upload_kbps: 750,
            latency_ms: 150,
            cache: 'cold',
            observed_after_load_ms: 3000,
          },
          runs: [
            {
              url: URL,
              final_url: URL,
              http_status: 200,
              selection_reason: 'home',
              template_id: null,
              page_type: 'landing',
              status: 'measured',
              measured_at: '2026-09-12T00:00:00.000Z',
              metrics: [
                labMetric('lcp', 5200, 'poor'),
                labMetric('cls', 0.02, 'good'),
                labMetric('ttfb', 320, 'good'),
                labMetric('fcp', 1900, 'needs_improvement'),
                labMetric('tbt', 450, null),
                labMetric('inp', null, null),
              ],
              resources: [
                { type: 'script', requests: 12, bytes: 640_000 },
                { type: 'image', requests: 8, bytes: 900_000 },
              ],
              total_bytes: 1_600_000,
              requests: 25,
              render_blocking: [{ url: 'https://example.com/app.css', type: 'stylesheet' }],
              evidence_id: 'ev-lab',
            },
          ],
        },
        field: {
          provider: 'crux',
          status: 'measured',
          records: [
            {
              scope: 'origin',
              key: 'https://example.com',
              form_factor: 'PHONE',
              collection_period: { first_date: '2026-08-14', last_date: '2026-09-10' },
              metrics: [
                { code: 'lcp', source: 'field', status: 'measured', value: 2100, rating: 'good' },
                { code: 'inp', source: 'field', status: 'measured', value: 180, rating: 'good' },
                { code: 'cls', source: 'field', status: 'measured', value: 0.04, rating: 'good' },
              ],
            },
          ],
        },
        sampling: {
          budget: 3,
          candidates: 1,
          selected: 1,
          measured: 1,
          failed: 0,
          not_started: 0,
          unmeasured_pages: 0,
          by_reason: { home: 1 },
        },
        summary: {
          lab_pages_measured: 1,
          field_records: 1,
          findings_total: 1,
          provider_requests: 2,
        },
        disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
      },
    },
    findings: [
      ...base.findings,
      findingWith({
        id: 'fp1',
        code: 'PERFORMANCE.LCP.SLOW',
        section: 'performance',
        severity: 'medium',
        confidence: 'medium',
        facts: [
          {
            kind: 'VERIFIED_FACT',
            code: 'performance.lab_lcp',
            value: [{ url: URL, value: 5200, rating: 'poor' }],
            measured_by: 'crawler',
            evidence_ids: ['ev-lab'],
          },
          {
            kind: 'VERIFIED_FACT',
            code: 'performance.field_lcp_p75',
            value: [{ key: 'https://example.com', scope: 'origin', value: 2100, rating: 'good' }],
            measured_by: 'provider',
            evidence_ids: ['ev-lab'],
          },
        ],
        inferences: [
          {
            kind: 'SEO_INFERENCE',
            code: 'performance.field_and_lab_disagree',
            confidence: 'medium',
            based_on_fact_codes: ['performance.lab_lcp', 'performance.field_lcp_p75'],
            knowledge_refs: [],
            contested: true,
          },
        ],
        recommendation: { code: 'performance.fix_lcp' },
        impact: { axis: 'performance', estimate: 'high', rationale_code: 'impact.x' },
        effort: { size: 'L', who: 'dev' },
      }),
    ],
  });
};
