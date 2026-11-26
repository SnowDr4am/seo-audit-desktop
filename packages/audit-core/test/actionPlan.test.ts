import { describe, expect, it } from 'vitest';
import type { AnalystPriority, Finding, TemplateCluster } from '@scanner/report-schema';
import { buildActionPlan } from '../src/actionPlan.js';

const finding = (id: string, code: string, overrides: Partial<Finding> = {}): Finding => ({
  id,
  code,
  section: 'technical',
  severity: 'medium',
  confidence: 'high',
  scope: {
    type: 'template',
    template_id: 'tpl_a',
    affected: { count: 3, total: 10, sample_urls: [] },
  },
  template_breakdown: [],
  systemic: true,
  facts: [],
  inferences: [],
  recommendation: null,
  evidence_ids: [],
  impact: { axis: 'technical', estimate: 'medium', rationale_code: 'impact' },
  effort: { size: 'S', who: 'dev' },
  priority: { rank: 0, score: 1, inputs: {} },
  provenance: {
    produced_by: 'analyzer:test@1',
    ruleset_version: 'ruleset@1',
    generated_at: '2026-09-10T00:00:00.000Z',
  },
  ...overrides,
});

const template = (id: string, label: string): TemplateCluster =>
  ({
    template_id: id,
    fingerprint: id,
    algorithm_version: 'fingerprint@1',
    label,
    page_type: 'product',
    page_type_confidence: 0.8,
    page_type_reasons: [],
    url_patterns: [label],
    coverage: { observed: 10, discovered: 10, ratio: 1, rendered: 0, screenshots: 0 },
    indexable: 10,
    depth: { min: 1, max: 2, avg: 1.5 },
    inlinks: { min: 1, max: 4, avg: 2 },
    outlinks: { min: 3, max: 9, avg: 5 },
    characteristics: [],
    urls: [],
    representatives: [],
    findings: [],
    outliers: [],
    evidence_ids: [],
  }) as TemplateCluster;

const priority = (rank: number, overrides: Partial<AnalystPriority> = {}): AnalystPriority => ({
  rank,
  title: `Приоритет ${rank}`,
  action: 'сделать',
  why_now: 'потому что',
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
  ...overrides,
});

describe('action_plan@2 (R13)', () => {
  it('folds every symptom of one broken hreflang set into one task', () => {
    const findings = [
      finding('f1', 'TECH.HREFLANG.MISSING_SELF'),
      finding('f2', 'TECH.HREFLANG.MISSING_RECIPROCAL'),
      finding('f3', 'TECH.HREFLANG.NO_X_DEFAULT'),
    ];
    const { plan } = buildActionPlan({
      findings,
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]?.finding_ids).toEqual(['f1', 'f2', 'f3']);
    expect(plan.groups[0]?.kind).toBe('template');
    expect(plan.groups[0]?.remediation_code).toBe('hreflang_set');
    expect(plan.groups[0]?.template_label).toBe('/catalog/*');
  });

  it('folds many pages of one image fix into one task and keeps its reach', () => {
    const urls = Array.from({ length: 38 }, (_, index) => `https://a/p${index}`);
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.IMAGES.NO_DIMENSIONS', {
          scope: {
            type: 'template',
            template_id: 'tpl_a',
            affected: { count: 38, total: 40, sample_urls: urls.slice(0, 5) },
          },
        }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]?.remediation_code).toBe('image_dimensions');
    expect(plan.groups[0]?.affected_pages).toBe(38);
  });

  it('does not fold three unrelated edits on one template into one task', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.HREFLANG.MISSING_SELF'),
        finding('f2', 'TECH.ROBOTS.NO_SITEMAP_DECLARATION', {
          scope: { type: 'site', affected: { count: 1, total: 1, sample_urls: [] } },
        }),
        finding('f3', 'TECH.IMAGES.NO_DIMENSIONS'),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    expect(plan.groups).toHaveLength(3);
    expect(new Set(plan.groups.map((group) => group.remediation_code))).toEqual(
      new Set(['hreflang_set', 'robots_txt_sitemap_line', 'image_dimensions']),
    );
  });

  it('keeps a too-long title apart from the heading hierarchy, both being content work', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.META.TITLE_TOO_LONG', { effort: { size: 'S', who: 'content' } }),
        finding('f2', 'TECH.HEADINGS.SKIPPED_LEVEL', { effort: { size: 'S', who: 'content' } }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    expect(plan.groups).toHaveLength(2);
    expect(new Set(plan.groups.map((group) => group.remediation_code))).toEqual(
      new Set(['title_tag', 'heading_outline']),
    );
  });

  it('keeps a developer edit and a content rewrite on the same template as two tasks', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.META.TITLE_MISSING'),
        finding('f2', 'CONTENT.TOPICS.UNCOVERED_SUBTOPICS', {
          section: 'content',
          effort: { size: 'L', who: 'content' },
        }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    expect(plan.groups).toHaveLength(2);
    expect(new Set(plan.groups.map((group) => group.who))).toEqual(new Set(['dev', 'content']));
  });

  it('never puts one finding into two groups', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.META.TITLE_MISSING'),
        finding('f2', 'TECH.INDEXABILITY.NOINDEX', {
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: ['https://a/x'] } },
        }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [priority(1, { evidence_refs: [{ kind: 'finding', ref: 'f1', label: '' }] })],
    });

    const seen = plan.groups.flatMap((group) => group.finding_ids);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('produces the same plan twice over the same audit', () => {
    const input = {
      findings: [
        finding('f1', 'TECH.META.TITLE_MISSING'),
        finding('f2', 'TECH.HEADINGS.H1_MISSING', { severity: 'high' as const }),
        finding('f3', 'CONTENT.CTA.MISSING', {
          section: 'content' as const,
          effort: { size: 'S' as const, who: 'content' as const },
        }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [priority(1), priority(2)],
    };

    expect(buildActionPlan(input).plan).toEqual(buildActionPlan(input).plan);
  });

  it('explains why a group sits where it does', () => {
    const { plan } = buildActionPlan({
      findings: [finding('f1', 'TECH.META.TITLE_MISSING', { severity: 'high' })],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    expect(plan.groups[0]?.order).toBe(1);
    expect(plan.groups[0]?.order_reason_codes).toContain('high_severity');
    expect(plan.groups[0]?.order_reason_codes).toContain('one_edit_many_pages');
  });

  it('puts the indexing fix before the rewrite of the same pages, and says so', () => {
    const url = 'https://a/x';
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'CONTENT.TOPICS.UNCOVERED_SUBTOPICS', {
          section: 'content',
          severity: 'high',
          effort: { size: 'L', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
        finding('f2', 'TECH.INDEXABILITY.NOINDEX', {
          severity: 'high',
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
      ],
      templates: [],
      priorities: [],
    });

    const content = plan.groups.find((group) => group.who === 'content')!;
    const dev = plan.groups.find((group) => group.who === 'dev')!;
    expect(content.depends_on).toContain(dev.id);
    expect(content.order).toBeGreaterThan(dev.order);
    expect(content.order_reason_codes).toContain('blocked_until_indexable');
    expect(dev.order_reason_codes).toContain('unblocks_group');
  });

  it('never schedules a blocker later than the work that waits on it', () => {
    const url = 'https://a/x';
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'CONTENT.CTA.MISSING', {
          section: 'content',
          severity: 'high',
          effort: { size: 'S', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
        // A contested reading keeps the indexing fix out of «Сейчас»; the content work on the
        // same URL still cannot be scheduled before it.
        finding('f2', 'TECH.INDEXABILITY.ROBOTS_BLOCKED', {
          severity: 'low',
          confidence: 'low',
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
      ],
      templates: [],
      priorities: [],
    });

    const blocker = plan.groups.find((group) => group.who === 'dev')!;
    const waiting = plan.groups.find((group) => group.who === 'content')!;
    expect(waiting.horizon).toBe('next');
    expect(blocker.horizon).toBe('next');
    expect(blocker.order).toBeLessThan(waiting.order);
  });

  it('links an analyst priority to the group its own evidence names', () => {
    const { plan, priorities } = buildActionPlan({
      findings: [finding('f1', 'TECH.META.TITLE_MISSING')],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [priority(1, { evidence_refs: [{ kind: 'finding', ref: 'f1', label: '' }] })],
    });

    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]?.priority_ranks).toEqual([1]);
    expect(priorities[0]?.group_id).toBe(plan.groups[0]?.id);
  });

  it('leaves a priority nothing points at ungrouped rather than inventing a task for it', () => {
    const { plan, priorities } = buildActionPlan({
      findings: [finding('f1', 'TECH.META.TITLE_MISSING')],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [priority(1)],
    });

    expect(plan.groups.some((group) => group.kind === 'analyst')).toBe(false);
    expect(plan.groups.every((group) => group.finding_ids.length > 0)).toBe(true);
    expect(priorities[0]?.group_id).toBeNull();
  });

  it('invents no dependency between a content rewrite and a fix that does not block indexing', () => {
    const url = 'https://a/x';
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'CONTENT.TOPICS.UNCOVERED_SUBTOPICS', {
          section: 'content',
          effort: { size: 'L', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
        // Same page, and not a reason to postpone writing on it: the page is in the index
        // either way. Before the hardening every CANONICAL/ROBOTS/HTTP code counted.
        finding('f2', 'TECH.CANONICAL.MISSING', {
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
        finding('f3', 'TECH.IMAGES.NO_DIMENSIONS', {
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
      ],
      templates: [],
      priorities: [],
    });

    for (const group of plan.groups) {
      expect(group.depends_on).toEqual([]);
      expect(group.order_reason_codes).not.toContain('blocked_until_indexable');
    }
  });

  it('does not block a rewrite on a noindex found on a different page of the same template', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'CONTENT.CTA.MISSING', {
          section: 'content',
          effort: { size: 'S', who: 'content' },
          scope: {
            type: 'template',
            template_id: 'tpl_a',
            affected: { count: 1, total: 10, sample_urls: ['https://a/x'] },
          },
        }),
        finding('f2', 'TECH.INDEXABILITY.NOINDEX', {
          scope: {
            type: 'template',
            template_id: 'tpl_a',
            affected: { count: 1, total: 10, sample_urls: ['https://a/y'] },
          },
        }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [],
    });

    const content = plan.groups.find((group) => group.who === 'content')!;
    expect(content.depends_on).toEqual([]);
  });

  it('honours an analyst dependency between two priorities of one named root cause', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.META.TITLE_MISSING'),
        finding('f2', 'CONTENT.TOPICS.UNCOVERED_SUBTOPICS', {
          section: 'content',
          effort: { size: 'L', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: ['https://a/x'] } },
        }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [
        priority(1, {
          dependencies: ['2'],
          root_cause_ids: ['rc_1'],
          evidence_refs: [{ kind: 'finding', ref: 'f2', label: '' }],
        }),
        priority(2, {
          title: 'Сначала это',
          root_cause_ids: ['rc_1'],
          evidence_refs: [{ kind: 'finding', ref: 'f1', label: '' }],
        }),
      ],
    });

    const first = plan.groups.find((group) => group.priority_ranks.includes(2))!;
    const second = plan.groups.find((group) => group.priority_ranks.includes(1))!;
    expect(second.depends_on).toContain(first.id);
    expect(second.order).toBeGreaterThan(first.order);
  });

  it('drops an analyst dependency nothing in the audit supports', () => {
    const { plan } = buildActionPlan({
      findings: [],
      templates: [],
      priorities: [priority(1, { dependencies: ['2'] }), priority(2)],
    });

    for (const group of plan.groups) expect(group.depends_on).toEqual([]);
  });

  it('does not make a Title rewrite wait for image dimensions on the same template', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.IMAGES.NO_DIMENSIONS'),
        finding('f2', 'TECH.META.TITLE_TOO_LONG', { effort: { size: 'S', who: 'content' } }),
      ],
      templates: [template('tpl_a', '/catalog/*')],
      priorities: [
        priority(1, {
          title: 'Переписать Title',
          evidence_refs: [{ kind: 'finding', ref: 'f2', label: '' }],
          dependencies: ['2'],
        }),
        priority(2, {
          title: 'Проставить размеры',
          evidence_refs: [{ kind: 'finding', ref: 'f1', label: '' }],
        }),
      ],
    });

    for (const group of plan.groups) {
      expect(group.depends_on).toEqual([]);
      expect(group.order_reason_codes).not.toContain('depends_on_group');
    }
  });

  it('keeps an analyst dependency on an indexing fix of the very pages it rewrites', () => {
    const url = 'https://a/x';
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.CANONICAL.POINTS_TO_OTHER', {
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
        finding('f2', 'CONTENT.CTA.MISSING', {
          section: 'content',
          effort: { size: 'S', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
        }),
      ],
      templates: [],
      priorities: [
        priority(1, {
          evidence_refs: [{ kind: 'finding', ref: 'f2', label: '' }],
          dependencies: ['2'],
        }),
        priority(2, { evidence_refs: [{ kind: 'finding', ref: 'f1', label: '' }] }),
      ],
    });

    const content = plan.groups.find((group) => group.who === 'content')!;
    const canonical = plan.groups.find((group) => group.remediation_code === 'canonical_tag')!;
    expect(content.depends_on).toEqual([canonical.id]);
  });

  it('folds the cluster’s questions into the same question block the Top asks for', () => {
    const page = {
      type: 'url' as const,
      affected: { count: 1, total: 1, sample_urls: ['https://a/x'] },
    };
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'CONTENT.QUESTIONS.NOT_ANSWERED', {
          section: 'content',
          effort: { size: 'M', who: 'content' },
          scope: page,
        }),
        finding('f2', 'GEO.ANSWERS.CLUSTER_QUESTIONS_UNANSWERED', {
          section: 'geo_aeo',
          effort: { size: 'M', who: 'content' },
          scope: page,
        }),
        // FAQ markup is a developer's edit to JSON-LD: a separate task on the same page.
        finding('f3', 'GEO.FAQ.SCHEMA_NOT_VISIBLE', { section: 'geo_aeo', scope: page }),
      ],
      templates: [],
      priorities: [],
    });

    expect(plan.groups).toHaveLength(2);
    const questions = plan.groups.find((group) => group.remediation_code === 'content_questions');
    expect(questions?.finding_ids).toEqual(['f1', 'f2']);
    expect(plan.groups.find((group) => group.remediation_code === 'faq_markup')?.who).toBe('dev');
    for (const group of plan.groups) expect(group.depends_on).toEqual([]);
  });

  it('groups heavy images with too many images, and keeps LCP and CLS as their own edits', () => {
    const page = {
      type: 'url' as const,
      affected: { count: 1, total: 1, sample_urls: ['https://a/x'] },
    };
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'PERFORMANCE.IMAGE.HEAVY', {
          section: 'performance',
          scope: page,
          effort: { size: 'M', who: 'dev' },
        }),
        finding('f2', 'TECH.IMAGES.EXCESSIVE_COUNT', {
          scope: page,
          effort: { size: 'M', who: 'dev' },
        }),
        finding('f3', 'PERFORMANCE.LCP.SLOW', {
          section: 'performance',
          scope: page,
          effort: { size: 'L', who: 'dev' },
        }),
        finding('f4', 'PERFORMANCE.CLS.HIGH', {
          section: 'performance',
          scope: page,
          effort: { size: 'M', who: 'dev' },
        }),
        finding('f5', 'TECH.IMAGES.NO_DIMENSIONS', {
          scope: page,
          effort: { size: 'M', who: 'dev' },
        }),
      ],
      templates: [],
      priorities: [],
    });

    const byFamily = Object.fromEntries(
      plan.groups.map((group) => [group.remediation_code, group.finding_ids]),
    );
    expect(byFamily['image_payload']).toEqual(['f1', 'f2']);
    expect(byFamily['largest_paint_path']).toEqual(['f3']);
    expect(byFamily['layout_stability']).toEqual(['f4']);
    expect(byFamily['image_dimensions']).toEqual(['f5']);
    // Speed work blocks nothing: no invented order between these edits.
    for (const group of plan.groups) expect(group.depends_on).toEqual([]);
  });

  /**
   * R4. Three decisions a content editor makes about the same pages — merge them, split them,
   * or work out what each is for — are three tasks with three different "done"s. Collapsing
   * them because one person holds all three would hand that person one checkbox covering
   * decisions that contradict each other.
   */
  it('keeps the three landing-intent decisions in three groups', () => {
    const at = (url: string) => ({
      section: 'search_demand' as const,
      effort: { size: 'M', who: 'content' } as const,
      scope: { type: 'url' as const, affected: { count: 1, total: 2, sample_urls: [url] } },
    });
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS', at('https://a/one')),
        finding('f2', 'SEARCH.INTENT.SEPARATE_ON_ONE_LANDING', at('https://a/two')),
        finding('f3', 'SEARCH.INTENT.TARGETING_UNCLEAR', at('https://a/three')),
      ],
      templates: [],
      priorities: [],
    });

    expect(plan.groups.map((group) => group.remediation_code).sort()).toEqual([
      'landing_intent_merge',
      'landing_intent_separation',
      'landing_targeting_clarification',
    ]);
    // They are alternative answers about the same kind of page, so none waits on another.
    for (const group of plan.groups) expect(group.depends_on).toEqual([]);
  });

  it('makes content work on a page wait for the decision that may remove it', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS', {
          section: 'search_demand',
          effort: { size: 'M', who: 'content' },
          scope: {
            type: 'url',
            affected: { count: 2, total: 2, sample_urls: ['https://a/one', 'https://a/two'] },
          },
        }),
        finding('f2', 'CONTENT.VOLUME.BELOW_TOP', {
          section: 'content',
          effort: { size: 'M', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 2, sample_urls: ['https://a/two'] } },
        }),
        // A page the merge decision does not name: nothing to wait for.
        finding('f3', 'CONTENT.CTA.MISSING', {
          section: 'content',
          effort: { size: 'S', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 2, sample_urls: ['https://a/far'] } },
        }),
      ],
      templates: [],
      priorities: [],
    });

    const byFamily = Object.fromEntries(
      plan.groups.map((group) => [group.remediation_code, group] as const),
    );
    expect(byFamily['content_depth']?.depends_on).toEqual([byFamily['landing_intent_merge']!.id]);
    expect(byFamily['content_depth']?.order_reason_codes).toContain('waits_for_landing_decision');
    expect(byFamily['content_cta']?.depends_on).toEqual([]);
  });

  it('does not carry an analyst dependency across pages that share nothing', () => {
    const { plan } = buildActionPlan({
      findings: [
        finding('f1', 'TECH.INDEXABILITY.NOINDEX', {
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: ['https://a/y'] } },
        }),
        finding('f2', 'CONTENT.CTA.MISSING', {
          section: 'content',
          effort: { size: 'S', who: 'content' },
          scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: ['https://a/x'] } },
        }),
      ],
      templates: [],
      priorities: [
        priority(1, {
          evidence_refs: [{ kind: 'finding', ref: 'f2', label: '' }],
          dependencies: ['2'],
        }),
        priority(2, { evidence_refs: [{ kind: 'finding', ref: 'f1', label: '' }] }),
      ],
    });

    for (const group of plan.groups) expect(group.depends_on).toEqual([]);
  });
});
