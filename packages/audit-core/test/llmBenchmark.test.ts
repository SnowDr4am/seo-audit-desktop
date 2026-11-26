import { describe, expect, it } from 'vitest';
import { genericPhraseReasons, validateSeedPhrase } from '@scanner/analyzers';
import { getProfile } from '@scanner/config';
import {
  actionGroup,
  opportunityInvariantViolations,
  reportFactsOf,
  runReportQualityGates,
  type AuditResult,
  type SearchOpportunity,
} from '@scanner/report-schema';
import { nullLogger, type LlmProviderPort, type LlmRequest } from '@scanner/shared';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildActionPlan } from '../src/actionPlan.js';
import {
  buildAnalystInput,
  buildRefIndex,
  recommendationPolicyOf,
} from '../src/stages/analyst/input.js';
import { runStrategicAnalysis } from '../src/stages/analyst/run.js';
import { validateAnalystAnswer } from '../src/stages/analyst/validate.js';
import { adjudicateIntents, adjudicateRelevance } from '../src/stages/search/llm.js';
import {
  ADJUDICATION_CASES,
  ANALYST_CASES,
  ANALYST_RAW_REPLIES,
  SEED_CASES,
  SEED_GROUNDING,
  type AuditVariant,
} from './llmBenchmark/cases.js';
import { withSerpNotMeasured } from './llmBenchmark/audits.js';

const auditOf = (variant: AuditVariant): AuditResult =>
  variant === 'serp_measured' ? cp4AuditResult() : withSerpNotMeasured(cp4AuditResult());

const usage = {
  modelId: 'gemini-3-8-flash-openai',
  inputTokens: 10,
  outputTokens: 10,
  cachedInputTokens: null,
  creditsReported: null,
  costUsd: 0,
  costBasis: 'estimated' as const,
  pricingSnapshotVersion: 'openrouter-pricing@none',
};

const recordedLlm = (replies: string[]): LlmProviderPort & { requests: LlmRequest[] } => {
  const requests: LlmRequest[] = [];
  return {
    id: 'openrouter',
    routingId: 'llm-benchmark/recorded',
    requests,
    complete: async (request) => {
      requests.push(request);
      return { text: replies[requests.length - 1] ?? replies.at(-1) ?? '', usage };
    },
  };
};

describe('llm benchmark: analyst answers through the guard', () => {
  it.each(ANALYST_CASES)('$id — $description', (benchmark) => {
    const audit = auditOf(benchmark.audit);
    const index = buildRefIndex(audit, buildAnalystInput(audit));
    const result = validateAnalystAnswer(benchmark.answer, index);

    const codes = result.dropped.map((entry) => entry.code);
    if (benchmark.expectDropped.length === 0) expect(codes).toEqual([]);
    for (const code of benchmark.expectDropped) expect(codes).toContain(code);

    if (!result.ok) return;
    const stored = JSON.stringify(result.answer);
    for (const fragment of benchmark.mustNotContain) expect(stored).not.toContain(fragment);
  });

  it('caps a high-confidence demand claim to medium instead of keeping it', () => {
    const benchmark = ANALYST_CASES.find(
      (entry) => entry.id === 'analyst.not_measured.high_confidence_demand',
    )!;
    const audit = auditOf(benchmark.audit);
    const result = validateAnalystAnswer(
      benchmark.answer,
      buildRefIndex(audit, buildAnalystInput(audit)),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities.every((priority) => priority.confidence !== 'high')).toBe(true);
  });

  it('states the measurement limits to the model rather than leaving them implicit', () => {
    const audit = withSerpNotMeasured(cp4AuditResult());
    const facts = reportFactsOf(audit);
    const policy = recommendationPolicyOf(facts);
    const bundle = JSON.stringify(buildAnalystInput(audit));
    expect(bundle).toContain('"recommendation_policy"');
    expect(bundle).toContain('create_new_landing');
    expect(policy.allow_ranking_claim).toBe(false);
    expect(policy.allow_coverage_number).toBe(false);
    expect(policy.allow_create_landing).toBe(false);
    expect(policy.allow_indexation_claim).toBe(false);
    expect(facts.search.serp.state).toBe('not_measured');
    expect(facts.search.serp.in_top_10).toBeNull();
  });

  it('accepts a structured answer wrapped in prose and a fence', async () => {
    const llm = recordedLlm([ANALYST_RAW_REPLIES.fenced]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), {
      llm,
      logger: nullLogger,
      profile: getProfile('quick'),
    });
    expect(outcome.data.analysis_status).toBe('completed');
    expect(llm.requests).toHaveLength(1);
  });

  it('fails an unstructured answer after one repair instead of inventing an analysis', async () => {
    const llm = recordedLlm([ANALYST_RAW_REPLIES.prose]);
    const outcome = await runStrategicAnalysis(cp4AuditResult(), {
      llm,
      logger: nullLogger,
      profile: getProfile('quick'),
    });
    expect(outcome.data.analysis_status).toBe('failed');
    expect(llm.requests).toHaveLength(2);
    expect(outcome.data.priorities).toEqual([]);
  });
});

describe('llm benchmark: seed phrases before any demand call', () => {
  it.each(SEED_CASES)('$id: "$phrase"', (benchmark) => {
    const verdict = validateSeedPhrase(benchmark.phrase, SEED_GROUNDING);
    expect(verdict.accepted).toBe(benchmark.accepted);
    if (benchmark.reason !== undefined) {
      expect(genericPhraseReasons(benchmark.phrase, SEED_GROUNDING.brandTokens)).toContain(
        benchmark.reason,
      );
    }
  });
});

describe('llm benchmark: search adjudication replies', () => {
  it.each(ADJUDICATION_CASES)('$id', async (benchmark) => {
    const llm = recordedLlm([benchmark.reply]);
    const deps = { llm, logger: nullLogger, onUsage: () => undefined, stage: 'KEYWORD_PROCESSING' };
    const topics = ['ии фотосессия', 'обработка фото'];
    const kept =
      benchmark.skill === 'search-intent'
        ? await adjudicateIntents(deps, benchmark.queries, topics)
        : await adjudicateRelevance(deps, benchmark.queries, topics);

    expect(Object.fromEntries(kept)).toEqual(benchmark.expected);
    expect(llm.requests[0]?.responseSchema).toBeDefined();
  });
});

const opportunity = (patch: Partial<SearchOpportunity>): SearchOpportunity => ({
  ...cp3AuditResult().opportunities[0]!,
  ...patch,
});

describe('llm benchmark: page and cluster mapping invariants', () => {
  it('accepts a push-near-top opportunity on a page that exists', () => {
    expect(opportunityInvariantViolations(opportunity({}))).toEqual([]);
  });

  it('rejects "optimize the existing page" with no page', () => {
    expect(
      opportunityInvariantViolations(
        opportunity({
          type: 'optimize_existing',
          landing_url: null,
          inputs: { ...opportunity({}).inputs, technical: 'not_applicable' },
        }),
      ),
    ).toContain('optimize_existing_without_existing_page');
  });

  it('rejects "create a landing" next to a URL that already answers the cluster', () => {
    expect(opportunityInvariantViolations(opportunity({ type: 'create_landing' }))).toContain(
      'create_landing_with_existing_page',
    );
  });

  it('rejects "technically ready" about a page that does not exist', () => {
    expect(
      opportunityInvariantViolations(
        opportunity({
          type: 'create_landing',
          landing_url: null,
          inputs: { ...opportunity({}).inputs, landing: 'missing' },
        }),
      ),
    ).toContain('technical_state_without_page');
  });
});

const failedChecks = (audit: AuditResult): string[] =>
  runReportQualityGates(audit)
    .checks.filter((check) => !check.passed)
    .map((check) => check.code);

describe('llm benchmark: report quality gates and executive admission', () => {
  it('passes the measurement checks on an audit that states not_measured honestly', () => {
    const failed = failedChecks(withSerpNotMeasured(cp3AuditResult()));
    expect(failed).not.toContain('serp_not_measured_has_no_positions');
    expect(failed).not.toContain('coverage_number_requires_sufficiency');
    expect(failed).not.toContain('no_high_confidence_serp_conclusion_without_serp');
  });

  it('flags top-N counts printed without a single checked result page', () => {
    const honest = withSerpNotMeasured(cp3AuditResult());
    const data = honest.search_intelligence.data!;
    const contradictory: AuditResult = {
      ...honest,
      search_intelligence: {
        ...honest.search_intelligence,
        data: { ...data, summary: { ...data.summary, queries_in_top_10: 0, queries_not_found: 0 } },
      },
    };
    const quality = runReportQualityGates(contradictory);
    expect(quality.status).toBe('inconsistent');
    expect(failedChecks(contradictory)).toContain('serp_not_measured_has_no_positions');
  });

  it('flags a coverage number and a high-level opportunity without SERP evidence', () => {
    const honest = withSerpNotMeasured(cp3AuditResult());
    const data = honest.search_intelligence.data!;
    const opportunities = cp3AuditResult().opportunities;
    const contradictory: AuditResult = {
      ...honest,
      search_intelligence: {
        ...honest.search_intelligence,
        data: { ...data, coverage_score: { ...data.coverage_score!, value: 50 }, opportunities },
      },
      opportunities,
    };
    const failed = failedChecks(contradictory);
    expect(failed).toContain('coverage_number_requires_sufficiency');
    expect(failed).toContain('no_high_confidence_serp_conclusion_without_serp');
  });

  it('flags an action group with no finding behind it', () => {
    const audit = cp3AuditResult();
    const empty = actionGroup.parse({
      id: 'grp_empty',
      kind: 'site',
      title_code: 'action_group.site.dev',
      who: 'dev',
      affected_pages: 0,
      severity: 'high',
      combined_effort: 'low',
      confidence: 'high',
      horizon: 'now',
      order: 1,
    });
    const contradictory: AuditResult = {
      ...audit,
      action_plan: { ...audit.action_plan, groups: [empty] },
    };
    expect(runReportQualityGates(contradictory).status).toBe('inconsistent');
    expect(failedChecks(contradictory)).toContain('action_groups_have_findings');
  });

  it('admits only evidence-backed tasks, and an unanswered analyst priority becomes none', () => {
    const audit = cp4AuditResult();
    const { plan, priorities } = buildActionPlan({
      findings: audit.findings,
      templates: audit.templates.templates,
      priorities: [
        {
          rank: 1,
          title: 'Создать страницу',
          action: 'Сделать',
          why_now: 'Потому что',
          expected_direction: 'improves_indexing',
          effort: 'medium',
          confidence: 'high',
          evidence_refs: [],
          dependencies: [],
          root_cause_ids: [],
          affected_urls: [],
          affected_clusters: [],
          group_id: null,
          contradicted_claim_codes: [],
          action_fallback_code: null,
        },
      ],
    });
    expect(plan.groups.some((group) => group.kind === 'analyst')).toBe(false);
    expect(plan.groups.every((group) => group.finding_ids.length > 0)).toBe(true);
    expect(priorities[0]?.group_id).toBeNull();
    for (const group of plan.groups.filter((entry) => entry.executive_eligible)) {
      expect(group.admission).toBe('confirmed');
      expect(group.evidence_count).toBeGreaterThan(0);
      expect(['info', 'low']).not.toContain(group.severity);
    }
  });
});
