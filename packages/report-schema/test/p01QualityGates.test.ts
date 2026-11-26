import { describe, expect, it } from 'vitest';
import {
  findingDefinition,
  reconcileIntentActions,
  runReportQualityGates,
  withholdUnsafeRecommendations,
  type AuditResult,
  type Finding,
  type PerformanceData,
  type SerpIntentRelation,
} from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';
import { cp4AuditResult } from './cp4Fixture.js';

const failedChecks = (result: AuditResult) =>
  runReportQualityGates(result).checks.filter((check) => !check.passed);
const failed = (result: AuditResult): string[] => failedChecks(result).map((check) => check.code);
const detailOf = (result: AuditResult, code: string): string =>
  failedChecks(result).find((check) => check.code === code)?.detail ?? '';

const CLUSTER = 'c_aaaaaaaaaaaa';

const FILLER = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'].map((name, index) => ({
  rank: index + 2,
  url: `https://${name}.example/ai-photo`,
  domain: `${name}.example`,
  title: 'Нейросеть для фотосессии онлайн',
  snippet: null,
  is_target: false,
}));

const withResults = (
  result: AuditResult,
  extra: { domain: string; title: string }[],
): AuditResult => {
  const record = result.search_intelligence.data!.serp[0]!;
  record.results = [
    ...record.results,
    ...FILLER,
    ...extra.map((entry, index) => ({
      rank: 20 + index,
      url: `https://${entry.domain}/x${index}`,
      domain: entry.domain,
      title: entry.title,
      snippet: null,
      is_target: false,
    })),
  ];
  return result;
};

const relation = (b: string, status: SerpIntentRelation['status']) =>
  ({ cluster_a_id: CLUSTER, cluster_b_id: b, status }) as SerpIntentRelation;

const withIntent = (result: AuditResult, relations: SerpIntentRelation[]): AuditResult => {
  const search = result.search_intelligence.data!;
  search.versions.serp_intent = 'serp_intent@1';
  search.intent_relations = relations;
  return result;
};

const separating = (result: AuditResult): AuditResult => {
  result.opportunities = result.opportunities.map((opportunity) => ({
    ...opportunity,
    type: 'separate_landing_intents',
  }));
  result.search_intelligence.data!.opportunities = result.opportunities;
  return result;
};

describe('P0.1 · foreign_brand_in_client_semantics', () => {
  const branded = () =>
    withResults(cp3AuditResult(), [
      { domain: 'topazlabs.com', title: 'Topaz Photo AI – Topaz Labs' },
      { domain: 'topazlabs.com', title: 'Enhance photos with AI | Topaz Labs' },
    ]);

  it('catches a member query the results show to be another product, and withholds it', () => {
    const result = branded();
    result.search_intelligence.data!.clusters[0]!.keywords.push('topaz ии фотосессия');
    expect(detailOf(result, 'foreign_brand_in_client_semantics')).toContain('topaz@topazlabs.com');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.search_intelligence.data!.clusters[0]!.keywords).toEqual(['ии фотосессия']);
    expect(withheld.opportunities).toHaveLength(1);
    expect(failed(withheld)).not.toContain('foreign_brand_in_client_semantics');
  });

  it('withholds the recommendation when the head itself names the product', () => {
    const result = branded();
    const cluster = result.search_intelligence.data!.clusters[0]!;
    cluster.primary_keyword = 'topaz ии фотосессия';
    cluster.keywords = ['topaz ии фотосессия'];
    expect(failed(result)).toContain('foreign_brand_in_client_semantics');

    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.opportunities).toEqual([]);
    expect(withheld.search_intelligence.data!.clusters[0]!.relevance).toMatchObject({
      recommendation_eligible: false,
    });
    expect(
      withheld.search_intelligence.data!.clusters[0]!.relevance.recommendation_blockers,
    ).toContain('head_query_names_a_competitor');
  });
});

describe('P0.1 · excluded_vertical_in_client_semantics', () => {
  it('catches adult demand in a client cluster and withholds it', () => {
    const result = cp3AuditResult();
    result.search_intelligence.data!.clusters[0]!.keywords.push('ии фотосессия nude');
    expect(failed(result)).toContain('excluded_vertical_in_client_semantics');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.search_intelligence.data!.clusters[0]!.keywords).toEqual(['ии фотосессия']);
    expect(failed(withheld)).not.toContain('excluded_vertical_in_client_semantics');
  });
});

describe('P0.1 · intent_action_consistency', () => {
  it('forbids "separate the landings" where the SERP answers one intent, and consolidates instead', () => {
    const result = separating(
      withIntent(cp3AuditResult(), [relation('c_bbbbbbbbbbbb', 'shared_intent')]),
    );
    expect(detailOf(result, 'intent_action_consistency')).toContain(
      'separate_landing_intents+shared_intent',
    );
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const reconciled = reconcileIntentActions({
      search: result.search_intelligence.data,
      opportunities: result.opportunities,
    });
    expect(reconciled.opportunities[0]?.type).toBe('consolidate_landing');
    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.opportunities[0]?.type).toBe('consolidate_landing');
    expect(failed(withheld)).not.toContain('intent_action_consistency');
  });

  it('leaves the split in place where the SERP shows two intents', () => {
    const result = separating(
      withIntent(cp3AuditResult(), [relation('c_bbbbbbbbbbbb', 'separate_intent')]),
    );
    expect(failed(result)).not.toContain('intent_action_consistency');
    expect(
      reconcileIntentActions({
        search: result.search_intelligence.data,
        opportunities: result.opportunities,
      }).changes,
    ).toEqual([]);
  });

  it('makes no categorical move where the SERP settled nothing', () => {
    const result = separating(
      withIntent(cp3AuditResult(), [relation('c_bbbbbbbbbbbb', 'insufficient_serp_evidence')]),
    );
    expect(detailOf(result, 'intent_action_consistency')).toContain(
      'separate_without_separate_intent',
    );
    const reconciled = reconcileIntentActions({
      search: result.search_intelligence.data,
      opportunities: result.opportunities,
    });
    expect(reconciled.opportunities[0]?.type).toBe('clarify_landing_targeting');
  });

  it('catches an analyst priority that splits shared demand', () => {
    const result = withIntent(cp3AuditResult(), [relation('c_bbbbbbbbbbbb', 'shared_intent')]);
    result.strategic_analysis = {
      status: 'ok',
      stage: 'AI_ANALYST',
      completed_at: null,
      data: {
        priorities: [
          {
            rank: 1,
            title: 'Развести запросы по разным страницам',
            action: 'Разделить спрос «ии фотосессия» между двумя посадочными.',
            why_now: 'Спрос высокий.',
            expected_direction: 'unknown',
            effort: 'medium',
            confidence: 'medium',
            evidence_refs: [],
            dependencies: [],
            root_cause_ids: [],
            affected_urls: [],
            affected_clusters: [CLUSTER],
            horizon: 'now',
            group_id: null,
          },
        ],
      },
    } as unknown as AuditResult['strategic_analysis'];
    expect(detailOf(result, 'intent_action_consistency')).toContain(
      'priority:1:split+shared_intent',
    );
    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.strategic_analysis.data!.priorities).toEqual([]);
  });
});

describe('P0.1 · content_gap_evidence_valid', () => {
  it('catches a gap read only off application screens', () => {
    const result = cp4AuditResult();
    const gap = result.competitor_intelligence.data!.gaps[0]!;
    gap.competitor_present = 2;
    gap.evidence_urls = [
      'https://pagecraft.example/ru/app/pictures/create/a',
      'https://metricbird.example/ru/app/pictures/create/b',
    ];
    expect(detailOf(result, 'content_gap_evidence_valid')).toContain('app_screen_evidence_only');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.competitor_intelligence.data!.gaps.map((entry) => entry.id)).not.toContain(
      gap.id,
    );
    expect(failed(withheld)).not.toContain('content_gap_evidence_valid');
  });

  it('catches a content block commissioned on a blog listing', () => {
    const result = cp4AuditResult();
    result.competitor_intelligence.data!.target_profiles[0]!.page_type = 'category';
    expect(detailOf(result, 'content_gap_evidence_valid')).toContain('target_type_not_actionable');
  });
});

describe('P0.1 · landing_mapping_consistency', () => {
  it('catches a listing mapped for a tool query while a landing stood beside it unweighed', () => {
    const result = cp3AuditResult();
    const cluster = result.search_intelligence.data!.clusters[0]!;
    const listing = 'https://demo.example/blog/category/photo';
    const landing = cluster.landing!.primary_url!;
    const pages = result.page_inventory.pages;
    const template = pages[0]!;
    pages.push(
      {
        ...template,
        url: listing,
        normalized_url: listing,
        final_url: listing,
        page_type: 'category',
      },
      {
        ...template,
        url: landing,
        normalized_url: landing,
        final_url: landing,
        page_type: 'landing',
      },
    );
    cluster.landing = {
      ...cluster.landing!,
      primary_url: listing,
      runner_up_url: landing,
      runner_up_score: 0.55,
    };
    expect(detailOf(result, 'landing_mapping_consistency')).toContain('/blog/category/photo<');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    cluster.landing.signals = [
      ...cluster.landing.signals,
      { code: 'off_intent_document', weight: 0.75, contribution: 0, detail: 'category' },
    ];
    expect(failed(result)).not.toContain('landing_mapping_consistency');
  });
});

const performance = (templates: string[]): PerformanceData =>
  ({
    version: 'performance@1',
    policy_version: 'performance@1',
    thresholds_version: 'web_dev_cwv@2024',
    thresholds_source: 'web.dev',
    lab: {
      provider: 'lab:chromium',
      status: 'measured',
      reason_code: null,
      conditions: null,
      runs: templates.map((templateId, index) => ({
        url: `https://demo.example/p${index}`,
        final_url: `https://demo.example/p${index}`,
        http_status: 200,
        selection_reason: 'landing',
        template_id: templateId,
        page_type: 'landing',
        status: 'measured',
        error_code: null,
        measured_at: '2026-09-15T00:00:00.000Z',
        metrics: [
          {
            code: 'cls',
            source: 'lab',
            status: 'measured',
            value: 0.43,
            rating: 'poor',
            reason_code: null,
            diagnostic: false,
          },
        ],
        resources: [],
        total_bytes: 0,
        requests: 0,
        largest_images: [],
        largest_scripts: [],
        render_blocking: [],
        lcp_element: null,
        blocked_requests: 0,
        evidence_id: null,
      })),
    },
    field: {
      provider: null,
      status: 'provider_not_configured',
      reason_code: 'provider_not_configured',
      no_data_keys: [],
      records: [],
    },
    sampling: {
      budget: 3,
      candidates: 3,
      selected: templates.length,
      measured: templates.length,
      failed: 0,
      not_started: 0,
      unmeasured_pages: 0,
      by_reason: { landing: templates.length },
    },
    summary: {
      lab_pages_measured: templates.length,
      field_records: 0,
      findings_total: 1,
      provider_requests: 0,
    },
    disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
  }) as PerformanceData;

const clsFinding = (): Finding => {
  const definition = findingDefinition('PERFORMANCE.CLS.HIGH');
  return {
    id: 'perf-cls',
    code: 'PERFORMANCE.CLS.HIGH',
    section: definition.section,
    severity: 'high',
    confidence: 'high',
    systemic: true,
    scope: {
      type: 'site',
      affected: {
        count: 2,
        total: 2,
        sample_urls: ['https://demo.example/p0', 'https://demo.example/p1'],
      },
    },
    template_breakdown: [],
    facts: [],
    inferences: [],
    recommendation: null,
    evidence_ids: [],
    impact: { axis: definition.axis, estimate: definition.impact, rationale_code: 'impact.cls' },
    effort: definition.effort,
    priority: {
      rank: 0,
      score: 1,
      inputs: { severity: 1, confidence: 1, affected_ratio: 1, effort: 1 },
    },
    provenance: {
      produced_by: definition.producedBy,
      ruleset_version: 'ruleset@1',
      generated_at: '2026-09-15T00:00:00.000Z',
    },
  } as Finding;
};

describe('P0.1 · cwv_scope_supported', () => {
  const withCls = (templates: string[]): AuditResult => {
    const result = cp3AuditResult();
    result.performance = {
      status: 'partial',
      reason_code: 'render_failed',
      data: performance(templates),
      stage: 'PERFORMANCE',
      completed_at: null,
    };
    result.findings = [...result.findings, clsFinding()];
    return result;
  };

  it('catches "site" on a pattern measured on one template, and narrows it', () => {
    const result = withCls(['tpl-landing', 'tpl-landing']);
    expect(detailOf(result, 'cwv_scope_supported')).toContain('cls:site_scope_on_one_template');
    expect(runReportQualityGates(result).status).toBe('inconsistent');

    const withheld = withholdUnsafeRecommendations(result);
    const narrowed = withheld.findings.find((finding) => finding.id === 'perf-cls')!;
    expect(narrowed.scope).toMatchObject({ type: 'template', template_id: 'tpl-landing' });
    expect(narrowed.confidence).toBe('high');
    expect(failed(withheld)).not.toContain('cwv_scope_supported');
  });

  it('keeps "site" when the poor pages span templates', () => {
    expect(failed(withCls(['tpl-home', 'tpl-landing']))).not.toContain('cwv_scope_supported');
  });
});

describe('P0.1 · eligibility_consistency', () => {
  it('flags a loud odd phrase while a short category query sat out on one family alone', () => {
    const result = cp3AuditResult();
    const search = result.search_intelligence.data!;
    const odd = 'архив с местами улучшенной картинкой нейросети';
    search.clusters[0]!.primary_keyword = odd;
    search.keywords[0]!.query = odd;
    search.keywords[0]!.normalized = odd;
    search.keywords[0]!.relevance_reasons = ['partial_overlap'];
    result.opportunities[0]!.primary_keyword = odd;
    search.clusters.push({
      ...search.clusters[0]!,
      cluster_id: 'c_bbbbbbbbbbbb',
      label: 'Ии фоторедактор',
      primary_keyword: 'ии фоторедактор',
      keywords: ['ии фоторедактор'],
      opportunity_id: null,
      demand: { ...search.clusters[0]!.demand, primary_query_frequency: 49_977 },
      relevance: {
        ...search.clusters[0]!.relevance,
        recommendation_eligible: false,
        recommendation_blockers: ['single_strong_signal'],
      },
    });
    search.keywords.push({
      ...search.keywords[0]!,
      query: 'ии фоторедактор',
      normalized: 'ии фоторедактор',
      relevance_reasons: [],
    });

    expect(detailOf(result, 'eligibility_consistency')).toContain('ии фоторедактор');
    const quality = runReportQualityGates(result);
    expect(quality.checks.find((check) => check.code === 'eligibility_consistency')?.severity).toBe(
      'major',
    );
  });
});

describe('P0.1 · the filter keeps what is safe', () => {
  it('removes nothing from a report none of the new gates flag', () => {
    const result = cp4AuditResult();
    expect(failed(result)).toEqual([]);
    const withheld = withholdUnsafeRecommendations(result);
    expect(withheld.opportunities).toEqual(result.opportunities);
    expect(withheld.search_intelligence.data!.clusters).toEqual(
      result.search_intelligence.data!.clusters,
    );
    expect(withheld.competitor_intelligence.data!.gaps).toEqual(
      result.competitor_intelligence.data!.gaps,
    );
    expect(withheld.findings).toEqual(result.findings);
  });
});
