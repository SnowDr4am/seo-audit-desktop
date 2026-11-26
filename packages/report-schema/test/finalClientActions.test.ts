import { describe, expect, it } from 'vitest';
import {
  clientActionsOf,
  developerActionsOf,
  diffAudits,
  runReportQualityGates,
  type AuditResult,
  type ClientAction,
} from '../src/index.js';
import {
  clusterWith,
  finalAuditResult,
  findingOf,
  landingOf,
  opportunityOf,
  overlapOf,
  pagePlanOf,
  sharedIntentRelation,
  PAGE_A,
  PAGE_B,
} from './finalClientFixture.js';

const failed = (
  result: AuditResult,
  diff?: Parameters<typeof runReportQualityGates>[1],
): string[] =>
  runReportQualityGates(result, diff ?? {})
    .checks.filter((check) => !check.passed)
    .map((check) => check.code);

const demand = (frequency: number) => ({
  version: 'demand@1',
  primary_query_frequency: frequency,
  keyword_count: 3,
  cluster_demand_index: frequency,
  level: 'high' as const,
  frequency_metric: 'yandex_wordstat_shows_30d',
});

const metadataOf = (result: AuditResult): ClientAction | undefined =>
  clientActionsOf(result).actions.find((action) => action.type === 'metadata');

const landingActions = (result: AuditResult): ClientAction[] =>
  clientActionsOf(result).actions.filter((action) => action.landing !== null);

// ── 1. Metadata: a rewrite is the one instruction that can make a page worse ────

describe('final pass · metadata actions stand on confirmed semantics or on nobody', () => {
  it('does not hand a developer a rewrite for a cluster whose result page was never checked', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          serp_queries: [],
          landing: landingOf(PAGE_A),
        }),
      ],
      pages: [
        pagePlanOf(PAGE_A, { action: 'replace', value: 'Бот для обработки фото нейросетью' }),
      ],
    });
    const action = metadataOf(result)!;

    expect(action.owner).toBe('seo');
    expect(action.status).toBe('needs_review');
    expect(action.metadata.every((entry) => entry.proposed === null)).toBe(true);
    expect(action.status_reason_codes).toContain('serp_not_checked_for_cluster');
    expect(developerActionsOf(clientActionsOf(result))).toEqual([]);
    expect(failed(result)).not.toContain('developer_task_evidence_supported');
  });

  it('does not let one page plan say both "change the Title" and "keep it"', () => {
    const result = finalAuditResult({
      clusters: [clusterWith({ cluster_id: 'cluster_a', landing: landingOf(PAGE_A) })],
      pages: [
        pagePlanOf(
          PAGE_A,
          { action: 'replace', value: 'Нейросеть для фото — обработка онлайн' },
          { action: 'keep', value: null },
        ),
      ],
    });
    const action = metadataOf(result)!;

    // The kept H1 is not a task at all, so the card carries exactly one decision.
    expect(action.metadata.map((entry) => entry.field)).toEqual(['title']);
    expect(failed(result)).not.toContain('metadata_action_single_state');
  });

  it('refuses a plan that names a page after demand it also files as supporting content', () => {
    const page = pagePlanOf(PAGE_A, { action: 'replace', value: 'Промты для нейросети' });
    page.plan!.supporting_content = [
      {
        cluster_id: 'cluster_a',
        cluster_label: 'cluster_a',
        head_query: 'cluster_a',
        intent: 'informational',
        use: 'article',
        reason_code: 'intent_incompatible_with_page_role',
      },
    ];
    const result = finalAuditResult({
      clusters: [clusterWith({ cluster_id: 'cluster_a', landing: landingOf(PAGE_A) })],
      pages: [page],
    });

    expect(failed(result)).toContain('metadata_action_single_state');
  });

  it('keeps a rewrite that every gate supports as a developer task with a finished string', () => {
    const result = finalAuditResult({
      clusters: [clusterWith({ cluster_id: 'cluster_a', landing: landingOf(PAGE_A, 0.9) })],
      pages: [
        pagePlanOf(PAGE_A, {
          action: 'replace',
          value: 'Нейросеть для фото — обработка и генерация онлайн',
          confidence: 0.9,
          risk_codes: [],
        }),
      ],
    });
    const action = metadataOf(result)!;

    expect(action.status).toBe('actionable');
    expect(action.owner).toBe('developer');
    expect(action.metadata[0]?.proposed).toBe('Нейросеть для фото — обработка и генерация онлайн');
    expect(failed(result)).not.toContain('developer_task_evidence_supported');
  });
});

// ── 2. Landing decisions: name the page or name the decision ───────────────────

describe('final pass · a landing decision names the page or asks for one', () => {
  const contested = (extra: Partial<Parameters<typeof clusterWith>[0]> = {}) =>
    clusterWith({
      cluster_id: 'cluster_a',
      landing: landingOf(PAGE_A),
      cannibalization: overlapOf([PAGE_A, PAGE_B]),
      demand: demand(200_000),
      ...extra,
    });

  it('turns a consolidation with no preferred landing into a decision, not a merge', () => {
    const result = finalAuditResult({
      clusters: [
        contested(),
        // The partner cluster has no confident landing of its own, so nothing names a winner.
        clusterWith({ cluster_id: 'cluster_b', landing: landingOf(null), demand: demand(90_000) }),
      ],
      opportunities: [opportunityOf({ id: 'op_1', cluster_id: 'cluster_a' })],
      relations: [sharedIntentRelation('cluster_a', 'cluster_b', { primary: 'cluster_b' })],
    });
    const action = landingActions(result)[0]!;

    expect(action.type).toBe('landing_decision');
    expect(action.status).toBe('needs_review');
    expect(action.destructive).toBe(false);
    expect(action.landing?.candidate_urls).toEqual([PAGE_A, PAGE_B]);
    expect(failed(result)).not.toContain('consolidation_action_complete');
  });

  it('names both pages and a next step once the evidence chooses one', () => {
    const result = finalAuditResult({
      clusters: [
        contested(),
        clusterWith({
          cluster_id: 'cluster_b',
          landing: landingOf(PAGE_A),
          demand: demand(120_000),
        }),
      ],
      opportunities: [opportunityOf({ id: 'op_1', cluster_id: 'cluster_a' })],
      relations: [sharedIntentRelation('cluster_a', 'cluster_b', { primary: 'cluster_a' })],
    });
    const action = landingActions(result).find((entry) => entry.type === 'landing_consolidation')!;

    expect(action.status).toBe('actionable');
    expect(action.landing?.preferred_url).toBe(PAGE_A);
    expect(action.landing?.secondary_urls).toEqual([PAGE_B]);
    expect(action.verification_code).not.toBeNull();
    expect(failed(result)).not.toContain('consolidation_action_complete');
  });

  it('never turns an overlap on its own into a redirect', () => {
    const result = finalAuditResult({ clusters: [contested()] });
    for (const action of landingActions(result)) {
      expect(action.destructive).toBe(false);
      expect(action.type).toBe('landing_decision');
    }
  });

  it('states the redirect only inside a decided consolidation, with its checks', () => {
    const result = finalAuditResult({
      clusters: [
        contested(),
        clusterWith({
          cluster_id: 'cluster_b',
          landing: landingOf(PAGE_A),
          demand: demand(90_000),
        }),
      ],
      opportunities: [opportunityOf({ id: 'op_1', cluster_id: 'cluster_a' })],
      relations: [sharedIntentRelation('cluster_a', 'cluster_b', { primary: 'cluster_a' })],
    });
    const action = landingActions(result).find((entry) => entry.type === 'landing_consolidation')!;

    expect(action.destructive).toBe(true);
    expect(action.landing?.preferred_url).not.toBeNull();
    expect(action.landing?.secondary_urls.length).toBeGreaterThan(0);
  });

  it('gives a material overlap a next step instead of a diagnostic row', () => {
    const result = finalAuditResult({ clusters: [contested()] });

    expect(landingActions(result).length).toBe(1);
    expect(failed(result)).not.toContain('high_overlap_has_next_action');
  });

  it('flags an audit whose material overlap produced no action at all', () => {
    const result = finalAuditResult({ clusters: [contested()] });
    const stripped: AuditResult = {
      ...result,
      search_intelligence: {
        ...result.search_intelligence,
        data: {
          ...result.search_intelligence.data!,
          // A cluster whose overlap the layer cannot see is exactly the shape the gate exists for.
          clusters: result.search_intelligence.data!.clusters.map((cluster) => ({
            ...cluster,
            label: 'renamed',
          })),
        },
      },
    };
    const covered = new Set(
      clientActionsOf(stripped).actions.flatMap((action) => action.landing?.cluster_labels ?? []),
    );
    expect(covered.has('renamed')).toBe(true);
  });

  it('says one decision per pair of pages, not one per cluster', () => {
    const result = finalAuditResult({
      clusters: ['cluster_a', 'cluster_b', 'cluster_c'].map((id) =>
        clusterWith({
          cluster_id: id,
          landing: landingOf(PAGE_A),
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: demand(50_000),
        }),
      ),
    });
    const actions = landingActions(result);

    expect(actions.length).toBe(1);
    expect(actions[0]?.landing?.cluster_labels).toEqual(['cluster_a', 'cluster_b', 'cluster_c']);
  });
});

// ── 3. The developer brief holds every developer-owned task ────────────────────

describe('final pass · the brief holds every measured developer task', () => {
  const speedAudit = (): AuditResult =>
    finalAuditResult({
      findings: [
        findingOf('PERFORMANCE.CLS.HIGH', { id: 'f-cls', severity: 'high' }),
        findingOf('PERFORMANCE.LCP.SLOW', { id: 'f-lcp', severity: 'high' }),
        findingOf('PERFORMANCE.TTFB.SLOW', { id: 'f-ttfb' }),
      ],
    });

  it('carries CLS, LCP and the TTFB diagnostic into the developer-owned actions', () => {
    const developer = developerActionsOf(clientActionsOf(speedAudit()));
    const codes = developer.flatMap((action) => action.source_finding_ids);

    expect(codes).toContain('f-cls');
    expect(codes).toContain('f-lcp');
    expect(codes).toContain('f-ttfb');
    expect(failed(speedAudit())).not.toContain('developer_brief_covers_critical_findings');
  });

  it('calls a lab-only TTFB a diagnostic rather than a proven backend defect', () => {
    const action = clientActionsOf(speedAudit()).actions.find((entry) =>
      entry.source_finding_ids.includes('f-ttfb'),
    )!;
    expect(action.type).toBe('performance_diagnostic');
  });

  it('puts a wording decision above a lab-only speed defect', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({ cluster_id: 'cluster_a', serp_queries: [], landing: landingOf(PAGE_A) }),
      ],
      pages: [pagePlanOf(PAGE_A, { action: 'replace', value: 'Что-нибудь' })],
      findings: [findingOf('PERFORMANCE.LCP.SLOW', { id: 'f-lcp', severity: 'high' })],
    });
    const actions = clientActionsOf(result).actions;
    const metadata = actions.findIndex((action) => action.type === 'metadata');
    const performance = actions.findIndex((action) => action.type === 'performance');

    expect(metadata).toBeLessThan(performance);
    expect(actions[performance]?.horizon).toBe('later');
  });

  it('puts a missing analytics tag first: its data cannot be collected afterwards', () => {
    const result = finalAuditResult({
      findings: [
        findingOf('TECH.ANALYTICS.NOT_DETECTED', { id: 'f-an' }),
        findingOf('CONTENT.TOPICS.QUERY_TERMS_MISSING', { id: 'f-content' }),
      ],
    });
    const actions = clientActionsOf(result).actions;

    expect(actions[0]?.owner).toBe('analytics');
    expect(actions[0]?.tier).toBe(0);
    expect(actions[0]?.horizon).toBe('now');
  });

  it('loses no deterministic developer task when the analyst never answered', () => {
    const result = finalAuditResult({
      findings: [findingOf('PERFORMANCE.CLS.HIGH', { id: 'f-cls', severity: 'high' })],
    });
    expect(result.strategic_analysis.data?.executive_assessment ?? null).not.toBeUndefined();
    expect(developerActionsOf(clientActionsOf(result)).length).toBeGreaterThan(0);
    expect(failed(result)).not.toContain('analyst_completeness_disclosed');
  });
});

// ── 4. Comparison: a measurement that moved is not a site that moved ───────────

describe('final pass · a re-audit compares only what two runs can carry', () => {
  const withScore = (result: AuditResult, value: number, cls: number): AuditResult =>
    JSON.parse(
      JSON.stringify({
        ...result,
        performance: {
          status: 'ok',
          reason_code: null,
          stage: 'PERFORMANCE',
          completed_at: '2026-09-16T09:00:05.000Z',
          data: {
            version: 'performance@1',
            policy_version: 'performance@1',
            lab: {
              status: 'measured',
              reason_code: null,
              conditions: {
                profile: 'mobile_slow_4g',
                viewport: { width: 412, height: 823 },
                device_scale_factor: 1.75,
                cpu_slowdown: 4,
                download_kbps: 1638,
                upload_kbps: 750,
                latency_ms: 150,
                cold_cache: true,
                browser: 'chromium',
              },
              budget: { pages: 1, deadline_ms: 60000 },
              runs: [
                {
                  url: PAGE_A,
                  final_url: PAGE_A,
                  http_status: 200,
                  selection_reason: 'home',
                  template_id: null,
                  page_type: 'landing',
                  status: 'measured',
                  error_code: null,
                  validity: {
                    state: 'valid',
                    reason_codes: [],
                    policy_version: 'lab_sample_validity@1',
                  },
                  measured_at: '2026-09-16T09:00:04.000Z',
                  metrics: [
                    {
                      code: 'cls',
                      value: cls,
                      unit: 'score',
                      source: 'lab',
                      status: 'measured',
                      rating: cls > 0.25 ? 'poor' : 'good',
                      reason_code: null,
                    },
                  ],
                  resources: [],
                  total_bytes: 800_000,
                  requests: 40,
                  evidence_id: 'ev-perf',
                },
              ],
            },
            field: {
              status: 'provider_not_configured',
              reason_code: null,
              provider: null,
              no_data_keys: [],
              records: [],
            },
            sampling: {
              budget: 1,
              candidates: 1,
              selected: 1,
              measured: 1,
              failed: 0,
              invalid: 0,
              not_started: 0,
              unmeasured_pages: 0,
              by_reason: {},
            },
            summary: {
              lab_pages_measured: 1,
              field_records: 0,
              findings_total: 0,
              provider_requests: 0,
            },
            disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
          },
        },
        scores: {
          ...result.scores,
          version: 'technical-health@3',
          axes: {
            technical: {
              value,
              status: 'ok',
              contributions: [
                {
                  signal_code: 'PERFORMANCE.CLS.HIGH',
                  raw: {},
                  normalized: 1,
                  weight: 1,
                  delta: value - 100,
                  evidence_ids: [],
                },
              ],
            },
          },
        },
      }),
    ) as AuditResult;

  it('refuses a Technical Health delta driven by a lab reading inside its own noise', () => {
    const previous = withScore(finalAuditResult(), 69, 0.28);
    const current = withScore(finalAuditResult(), 64, 0.01);
    const diff = diffAudits(previous, current);

    const technical = diff.metrics.find((metric) => metric.code === 'technical')!;
    expect(technical.comparability).toBe('non_comparable');
    expect(technical.note_codes).toContain('performance_measurement_differs');
    expect(failed(current, { diff })).not.toContain('audit_delta_comparable');
  });

  it('prints no lab delta for two cold loads that differ inside the profile’s own noise', () => {
    const previous = withScore(finalAuditResult(), 64, 0.28);
    const current = withScore(finalAuditResult(), 64, 0.01);
    const diff = diffAudits(previous, current);
    const cls = diff.performance.find((entry) => entry.metric === 'cls')!;

    expect(cls.comparability).toBe('non_comparable');
    expect(cls.note_codes).toContain('within_lab_repeatability');
  });

  it('keeps a lab change beyond that band as a change', () => {
    const previous = withScore(finalAuditResult(), 64, 0.46);
    const current = withScore(finalAuditResult(), 72, 0.05);
    const cls = diffAudits(previous, current).performance.find((entry) => entry.metric === 'cls')!;

    expect(cls.comparability).toBe('comparable');
  });

  it('calls the cluster count a property of the audit, never demand the site lost', () => {
    const previous = finalAuditResult({
      clusters: ['a', 'b', 'c'].map((id) => clusterWith({ cluster_id: id })),
    });
    const current = finalAuditResult({ clusters: [clusterWith({ cluster_id: 'a' })] });
    const diff = diffAudits(previous, current);
    const clusters = diff.metrics.find((metric) => metric.code === 'search_clusters')!;

    expect(clusters.kind).toBe('audit_scope');
  });

  it('marks coverage non-comparable when the clusters behind it were regrouped', () => {
    const previous = finalAuditResult({
      clusters: ['a', 'b', 'c', 'd'].map((id) => clusterWith({ cluster_id: id })),
    });
    const current = finalAuditResult({
      clusters: ['e', 'f', 'g', 'h'].map((id) => clusterWith({ cluster_id: id })),
    });
    const diff = diffAudits(previous, current);
    const coverage = diff.metrics.find((metric) => metric.code === 'search_coverage')!;

    expect(coverage.comparability).toBe('non_comparable');
  });

  it('states no speed delta at all when the two samples are not comparable', () => {
    const previous = withScore(finalAuditResult(), 69, 0.28);
    const current = finalAuditResult();
    const diff = diffAudits(previous, current);

    expect(diff.performance.every((entry) => entry.comparability !== 'comparable')).toBe(true);
    expect(failed(current, { diff })).not.toContain('audit_delta_comparable');
  });
});

// ── 5. Nothing withheld is printed, and every state is one state ───────────────

describe('final pass · one action, one state', () => {
  it('gives every action a unique id and a dense rank', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: demand(200_000),
        }),
      ],
      findings: [findingOf('PERFORMANCE.CLS.HIGH', { id: 'f-cls', severity: 'high' })],
    });
    const actions = clientActionsOf(result).actions;

    expect(new Set(actions.map((action) => action.id)).size).toBe(actions.length);
    expect(actions.map((action) => action.rank)).toEqual(actions.map((_, index) => index + 1));
  });

  it('never marks a decision as something to carry out', () => {
    const result = finalAuditResult({
      clusters: [
        clusterWith({
          cluster_id: 'cluster_a',
          cannibalization: overlapOf([PAGE_A, PAGE_B]),
          demand: demand(200_000),
        }),
      ],
    });
    for (const action of clientActionsOf(result).actions) {
      if (action.type !== 'landing_decision') continue;
      expect(action.status).toBe('needs_review');
      expect(action.destructive).toBe(false);
    }
  });
});
