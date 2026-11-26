import { describe, expect, it } from 'vitest';
import {
  diffAudits,
  diffInvariantViolations,
  parseAuditResult,
  parseStoredAuditResult,
  type AuditResult,
  type SearchIntelligenceData,
} from '../src/index.js';
import { technicalDataFixture } from './cp1Fixture.js';
import { searchIntelligenceFixture } from './cp3Fixture.js';
import { findingWith, minimalAuditResult } from './fixtures.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const page = (url: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  url,
  final_url: url,
  normalized_url: url,
  http_status: 200,
  redirect_chain: [],
  depth: 1,
  discovered_via: ['link'],
  discovered_from: null,
  template_id: 'tpl-a',
  page_type: 'product',
  page_type_confidence: 0.8,
  page_type_reasons: [],
  screenshot_ref: null,
  raw: null,
  rendered: null,
  indexable: { value: true, blocked_by: [], reason_code: null },
  robots: { state: 'allowed', rule: null, matched_user_agent: null },
  x_robots_tag: null,
  canonical: { raw: null, resolved: null, state: 'self', target_status: null },
  inlink_count: 1,
  outlink_count: 1,
  render: {
    state: 'not_selected',
    reason_code: null,
    diff_codes: [],
    error_code: null,
    duration_ms: null,
  },
  attempts: 1,
  duration_ms: 10,
  error_code: null,
  selection_reason: null,
  ...overrides,
});

const template = (id: string, label: string, urls: string[]): Record<string, unknown> => ({
  template_id: id,
  fingerprint: id,
  algorithm_version: 'fingerprint@1',
  label,
  page_type: 'product',
  page_type_confidence: 0.8,
  page_type_reasons: [],
  url_patterns: [label],
  coverage: {
    observed: urls.length,
    discovered: urls.length,
    ratio: 1,
    rendered: 0,
    screenshots: 0,
  },
  indexable: urls.length,
  depth: { min: 1, max: 1, avg: 1 },
  inlinks: { min: 1, max: 1, avg: 1 },
  outlinks: { min: 1, max: 1, avg: 1 },
  characteristics: [],
  urls,
  representatives: [],
  findings: [],
  outliers: [],
  evidence_ids: [],
});

/** The CP3 fixture's own cluster, re-labelled: the schema is the fixture's problem, not ours. */
const cluster = (
  id: string,
  label: string,
  keywords: string[],
): SearchIntelligenceData['clusters'][number] => {
  const base = searchIntelligenceFixture().clusters[0]!;
  return {
    ...base,
    cluster_id: id,
    label,
    primary_keyword: keywords[0] ?? label,
    keywords,
    serp_queries: [],
    landing: null,
  };
};

const searchSection = (
  clusters: SearchIntelligenceData['clusters'],
  options: { collected?: string[]; clustering?: string } = {},
): Record<string, unknown> => {
  const data = searchIntelligenceFixture();
  const keyword = data.keywords[0]!;
  return {
    status: 'ok',
    stage: 'KEYWORD_CLUSTERING',
    completed_at: '2026-09-04T10:00:05.000Z',
    data: {
      ...data,
      versions: { ...data.versions, clustering: options.clustering ?? data.versions.clustering },
      keywords: (options.collected ?? []).map((query) => ({
        ...keyword,
        query,
        normalized: query,
        cluster_id: null,
      })),
      clusters,
      landing_mappings: [],
      serp: [],
      opportunities: [],
      coverage_score: null,
      summary: {
        ...data.summary,
        clusters: clusters.length,
        clusters_confirmed: clusters.length,
        clusters_high_demand: 0,
        clusters_ambiguous: 0,
        clusters_rejected: 0,
        clusters_recommendation_eligible: 0,
      },
    },
  };
};

const labRun = (url: string, lcp: number) => ({
  url,
  final_url: url,
  http_status: 200,
  selection_reason: 'home',
  template_id: null,
  page_type: 'home',
  status: 'measured',
  error_code: null,
  measured_at: '2026-09-04T10:00:05.000Z',
  metrics: [
    {
      code: 'lcp',
      source: 'lab',
      status: 'measured',
      value: lcp,
      rating: 'good',
      reason_code: null,
      diagnostic: false,
    },
    ...(['cls', 'fcp'] as const).map((code) => ({
      code,
      source: 'lab',
      status: 'measured',
      value: code === 'cls' ? 0.05 : 1200,
      rating: 'good',
      reason_code: null,
      diagnostic: code === 'fcp',
    })),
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
});

const performanceSection = (
  profile: string,
  cpu: number,
  lcp: number,
): Record<string, unknown> => ({
  status: 'ok',
  stage: 'PERFORMANCE',
  completed_at: '2026-09-04T10:00:05.000Z',
  data: {
    version: 'performance@1',
    policy_version: 'performance@1',
    thresholds_version: 'web_dev_cwv@2024',
    thresholds_source: 'web.dev',
    lab: {
      provider: 'lab:chromium',
      status: 'measured',
      reason_code: null,
      conditions: {
        profile,
        viewport: { width: 412, height: 823 },
        device_scale_factor: 1.75,
        cpu_slowdown: cpu,
        download_kbps: 1638,
        upload_kbps: 750,
        latency_ms: 150,
        cache: 'cold',
        observed_after_load_ms: 3000,
      },
      runs: [labRun('https://example.com/', lcp)],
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
      candidates: 2,
      selected: 1,
      measured: 1,
      failed: 0,
      not_started: 0,
      unmeasured_pages: 1,
      by_reason: { home: 1 },
    },
    summary: {
      lab_pages_measured: 1,
      field_records: 0,
      findings_total: 0,
      provider_requests: 0,
    },
    disclaimer_code: 'LAB_AND_FIELD_ARE_DIFFERENT_SOURCES',
  },
});

type Build = {
  pages?: string[];
  templates?: Record<string, unknown>[];
  clusters?: SearchIntelligenceData['clusters'];
  collected?: string[];
  clustering?: string;
  findings?: Record<string, unknown>[];
  limitedBy?: string;
  auditId?: string;
  host?: string;
  performance?: Record<string, unknown>;
  actionPlan?: Record<string, unknown>;
};

let counter = 0;
const audit = (build: Build = {}): AuditResult => {
  const urls = build.pages ?? ['https://example.com/', 'https://example.com/a'];
  const base = clone(minimalAuditResult()) as unknown as Record<string, unknown>;
  counter += 1;
  const result = {
    ...base,
    audit_id: build.auditId ?? `01J000000000000000000000${String(counter).padStart(2, '0')}`,
    target: { ...(base['target'] as Record<string, unknown>), host: build.host ?? 'example.com' },
    crawl_summary: {
      ...(base['crawl_summary'] as Record<string, unknown>),
      pages_fetched: urls.length,
      limited_by: build.limitedBy ?? 'not_limited',
    },
    page_inventory: { pages: urls.map((url) => page(url)) },
    // The technical section has to carry data, or every finding on it would read as "this
    // audit did not check" — which is exactly the rule under test.
    technical: {
      status: 'ok',
      data: technicalDataFixture(),
      stage: 'TECHNICAL',
      completed_at: '2026-09-04T10:00:05.000Z',
    },
    templates: { templates: build.templates ?? [template('tpl-a', '/a/*', urls)] },
    ...(build.clusters === undefined
      ? {}
      : {
          search_intelligence: searchSection(build.clusters, {
            ...(build.collected === undefined ? {} : { collected: build.collected }),
            ...(build.clustering === undefined ? {} : { clustering: build.clustering }),
          }),
        }),
    ...(build.performance === undefined ? {} : { performance: build.performance }),
    ...(build.actionPlan === undefined ? {} : { action_plan: build.actionPlan }),
    findings: build.findings ?? [],
    evidence: [
      {
        id: 'ev-http',
        type: 'http_observation',
        source: 'raw',
        observed_at: '2026-09-04T10:00:01.000Z',
        value: {},
      },
    ],
  };
  return parseAuditResult(result);
};

const titleFinding = (url: string, overrides: Record<string, unknown> = {}) =>
  findingWith({
    id: `f-${url}`,
    scope: { type: 'url', affected: { count: 1, total: 1, sample_urls: [url] } },
    ...overrides,
  });

describe('R12 — audit diff', () => {
  it('refuses to compare two different sites', () => {
    const diff = diffAudits(audit({ host: 'other.example' }), audit());

    expect(diff.relation).toBe('different_host');
    expect(diff.findings).toEqual([]);
    expect(diff.note_codes).toContain('different_host');
  });

  it('calls a finding resolved only when its scope was checked again', () => {
    const previous = audit({ findings: [titleFinding('https://example.com/a')] });
    const current = audit({ pages: ['https://example.com/', 'https://example.com/a'] });

    const diff = diffAudits(previous, current);

    expect(diff.findings[0]).toMatchObject({ verdict: 'resolved', not_rechecked_reason: null });
    expect(diff.finding_totals.resolved).toBe(1);
  });

  it('calls it not_rechecked when the page never entered this crawl', () => {
    const previous = audit({ findings: [titleFinding('https://example.com/a')] });
    const current = audit({ pages: ['https://example.com/'], limitedBy: 'profile_max_pages' });

    const diff = diffAudits(previous, current);

    expect(diff.findings[0]).toMatchObject({
      verdict: 'not_rechecked',
      not_rechecked_reason: 'url_outside_current_crawl',
    });
    expect(diff.finding_totals.resolved).toBe(0);
    expect(diff.note_codes).toContain('some_findings_not_rechecked');
  });

  it('tells a changed finding from an unchanged one', () => {
    const previous = audit({ findings: [titleFinding('https://example.com/a')] });
    const current = audit({
      findings: [titleFinding('https://example.com/a', { severity: 'medium' })],
    });

    const diff = diffAudits(previous, current);

    expect(diff.findings[0]?.verdict).toBe('changed');
    expect(diff.findings[0]?.changes).toEqual([
      { code: 'TECH.TITLE.MISSING', field: 'severity', previous: 'high', current: 'medium' },
    ]);
  });

  it('shows a cluster merge as one merge, not two disappearances and a new one', () => {
    const previous = audit({
      clusters: [
        cluster('c1', 'окна пвх', ['окна пвх', 'пластиковые окна']),
        cluster('c2', 'окна цена', ['окна цена', 'стоимость окон']),
      ],
    });
    const current = audit({
      clusters: [
        cluster('c9', 'окна', ['окна пвх', 'пластиковые окна', 'окна цена', 'стоимость окон']),
      ],
    });

    const diff = diffAudits(previous, current);
    const states = diff.clusters.map((entry) => entry.state);

    expect(states).not.toContain('disappeared');
    expect(states.filter((state) => state === 'merged').length).toBeGreaterThan(0);
    expect(diff.clusters.find((entry) => entry.state === 'merged')?.previous_ids).toEqual([
      'c1',
      'c2',
    ]);
  });

  it('says the measurement widened rather than that the site got worse', () => {
    const previous = audit({ pages: ['https://example.com/'] });
    const current = audit({
      pages: [
        'https://example.com/',
        'https://example.com/a',
        'https://example.com/b',
        'https://example.com/c',
      ],
    });

    const diff = diffAudits(previous, current);
    const coverage = diff.metrics.find((entry) => entry.code === 'search_coverage')!;

    expect(diff.note_codes).toContain('coverage_widened');
    expect(coverage.comparability).toBe('non_comparable');
    expect(coverage.note_codes).toContain('denominator_changed');
    expect(coverage.previous_denominator).toBe('pages_fetched:1');
    expect(coverage.current_denominator).toBe('pages_fetched:4');
  });

  it('produces an empty semantic diff for two identical audits', () => {
    const one = audit({ findings: [titleFinding('https://example.com/a')] });
    const two = { ...clone(one), audit_id: '01J0000000000000000000000B' } as AuditResult;

    const diff = diffAudits(one, two);

    expect(diff.finding_totals).toMatchObject({
      new: 0,
      resolved: 0,
      changed: 0,
      not_rechecked: 0,
    });
    expect(diff.finding_totals.persistent).toBe(1);
    expect(diff.pages.every((entry) => entry.state === 'still_present')).toBe(true);
    expect(diff.templates.every((entry) => entry.state === 'persisted')).toBe(true);
    expect(diff.note_codes).toEqual([]);
  });

  it('compares across schema versions after both sides are migrated', () => {
    const stored = clone(minimalAuditResult()) as unknown as Record<string, unknown>;
    stored['schema_version'] = '1.13.0';
    const migrated = parseStoredAuditResult(stored);

    const diff = diffAudits(migrated, audit());

    expect(diff.relation).toBe('same_host');
    expect(diff.previous.schema_version).toBe(diff.current.schema_version);
    expect(() => diffAudits(migrated, audit())).not.toThrow();
  });

  it('does not call a page gone when the crawl simply stopped early', () => {
    const previous = audit({ pages: ['https://example.com/', 'https://example.com/a'] });
    const current = audit({ pages: ['https://example.com/'], limitedBy: 'wall_clock' });

    const diff = diffAudits(previous, current);
    const missing = diff.pages.find((entry) => entry.url === 'https://example.com/a')!;

    expect(missing.state).toBe('not_rechecked');
    expect(missing.not_rechecked_reason).toBe('url_outside_current_crawl');
  });

  it('reports a page as gone when the crawl was not limited at all', () => {
    const previous = audit({ pages: ['https://example.com/', 'https://example.com/a'] });
    const current = audit({ pages: ['https://example.com/'], limitedBy: 'not_limited' });

    expect(
      diffAudits(previous, current).pages.find((entry) => entry.url === 'https://example.com/a')
        ?.state,
    ).toBe('disappeared');
  });

  it('refuses to compare two lab runs made under different conditions', () => {
    const previous = audit({ performance: performanceSection('desktop_no_throttle', 1, 1800) });
    const current = audit({ performance: performanceSection('mobile_slow_4g', 4, 5200) });

    const entry = diffAudits(previous, current).performance.find(
      (row) => row.source === 'lab' && row.metric === 'lcp',
    )!;

    expect(entry.comparability).toBe('non_comparable');
    expect(entry.note_codes).toContain('lab_profile_differs');
  });

  it('compares two lab runs made under the same conditions', () => {
    const previous = audit({ performance: performanceSection('mobile_slow_4g', 4, 5200) });
    const current = audit({ performance: performanceSection('mobile_slow_4g', 4, 3100) });

    expect(
      diffAudits(previous, current).performance.find((row) => row.source === 'lab'),
    ).toMatchObject({ comparability: 'comparable', previous: 5200, current: 3100 });
  });

  it('carries the previous plan forward by finding, not by group id', () => {
    const plan = {
      version: 'action_plan@2',
      ungrouped_findings: 0,
      groups: [
        {
          id: 'g1',
          kind: 'page',
          template_id: null,
          template_label: null,
          title_code: 'title_tags',
          remediation_code: 'title_tag',
          who: 'content',
          finding_ids: ['f-https://example.com/a', 'f-https://example.com/b'],
          finding_codes: ['TECH.TITLE.MISSING'],
          priority_ranks: [],
          root_cause_ids: [],
          affected_urls: [],
          affected_pages: 2,
          severity: 'high',
          combined_effort: 'low',
          horizon: 'now',
          confidence: 'high',
          order: 1,
          order_reason_codes: [],
          depends_on: [],
        },
      ],
    };
    const previous = audit({
      pages: ['https://example.com/', 'https://example.com/a', 'https://example.com/b'],
      findings: [titleFinding('https://example.com/a'), titleFinding('https://example.com/b')],
      actionPlan: plan,
    });
    // One page fixed, the other left out of this crawl: the group is partially done, and the
    // page nobody looked at is not counted as progress.
    const current = audit({
      pages: ['https://example.com/', 'https://example.com/a'],
      limitedBy: 'profile_max_pages',
    });

    expect(diffAudits(previous, current).actions[0]).toMatchObject({
      state: 'partially_resolved',
      findings_resolved: 1,
      findings_not_rechecked: 1,
      findings_open: 0,
    });
  });

  it('names a template split instead of calling the old template gone', () => {
    const urls = [
      'https://example.com/a',
      'https://example.com/b',
      'https://example.com/c',
      'https://example.com/d',
    ];
    const previous = audit({ pages: urls, templates: [template('t1', '/x/*', urls)] });
    const current = audit({
      pages: urls,
      templates: [
        template('t2', '/x/one/*', urls.slice(0, 2)),
        template('t3', '/x/two/*', urls.slice(2)),
      ],
    });

    const states = diffAudits(previous, current).templates.map((entry) => entry.state);

    expect(states).toContain('split');
    expect(states).not.toContain('disappeared');
  });
  it('reads a rule that moved from site to page scope as changed, never as resolved and new', () => {
    const login = 'https://example.com/login';
    const signup = 'https://example.com/signup';
    const pages = ['https://example.com/', login, signup];
    const robots = (scope: Record<string, unknown>) =>
      findingWith({
        id: `r-${String(scope['type'])}`,
        code: 'TECH.INDEXABILITY.ROBOTS_BLOCKED',
        scope,
      });
    const previous = audit({
      pages,
      findings: [
        robots({ type: 'site', affected: { count: 2, total: 3, sample_urls: [login, signup] } }),
      ],
    });
    const current = audit({
      pages,
      findings: [robots({ type: 'url', affected: { count: 1, total: 3, sample_urls: [login] } })],
    });

    const diff = diffAudits(previous, current);

    expect(diff.finding_totals).toMatchObject({ new: 0, resolved: 0, changed: 1 });
    expect(diff.findings[0]?.changes).toContainEqual({
      code: 'TECH.INDEXABILITY.ROBOTS_BLOCKED',
      field: 'scope',
      previous: 'site',
      current: 'url',
    });
    expect(diffInvariantViolations(diff)).toEqual([]);
  });

  it('does not call a finding resolved on a page that was fetched but not read', () => {
    const url = 'https://example.com/a';
    const previous = audit({ pages: ['https://example.com/', url], findings: [titleFinding(url)] });
    const current = audit({ pages: ['https://example.com/', url] });
    const broken = clone(current) as AuditResult;
    broken.page_inventory.pages[1] = { ...broken.page_inventory.pages[1]!, error_code: 'TIMEOUT' };

    expect(diffAudits(previous, broken).findings[0]).toMatchObject({
      verdict: 'not_rechecked',
      not_rechecked_reason: 'url_not_measured_in_current_crawl',
    });
  });

  it('holds a site-wide finding to re-measuring enough of its pages', () => {
    const urls = ['a', 'b', 'c', 'd'].map((slug) => `https://example.com/${slug}`);
    const wide = findingWith({
      id: 'wide',
      scope: { type: 'site', affected: { count: 4, total: 4, sample_urls: urls } },
    });
    const previous = audit({ pages: urls, findings: [wide] });

    const thin = diffAudits(previous, audit({ pages: urls.slice(0, 1), limitedBy: 'wall_clock' }));
    expect(thin.findings[0]).toMatchObject({
      verdict: 'not_rechecked',
      not_rechecked_reason: 'insufficient_recheck_coverage',
    });

    const enough = diffAudits(previous, audit({ pages: urls.slice(0, 3) }));
    expect(enough.findings[0]).toMatchObject({ verdict: 'resolved', not_rechecked_reason: null });
  });

  it('holds a template finding to its pages, not to the template label alone', () => {
    const urls = ['a', 'b', 'c', 'd'].map((slug) => `https://example.com/p/${slug}`);
    const onTemplate = findingWith({
      id: 'tpl',
      scope: {
        type: 'template',
        template_id: 'tpl-a',
        affected: { count: 2, total: 4, sample_urls: urls.slice(2) },
      },
    });
    const previous = audit({
      pages: urls,
      templates: [template('tpl-a', '/p/*', urls)],
      findings: [onTemplate],
    });
    const current = audit({
      pages: urls.slice(0, 2),
      templates: [template('tpl-b', '/p/*', urls.slice(0, 2))],
      limitedBy: 'profile_max_pages',
    });

    expect(diffAudits(previous, current).findings[0]).toMatchObject({
      verdict: 'not_rechecked',
      not_rechecked_reason: 'insufficient_recheck_coverage',
    });
  });

  it('does not report a cluster gone when its queries were never asked again', () => {
    const previous = audit({
      clusters: [cluster('c1', 'окна пвх', ['окна пвх', 'пластиковые окна'])],
      collected: ['окна пвх', 'пластиковые окна'],
    });
    const current = audit({
      clusters: [cluster('c2', 'двери', ['двери входные'])],
      collected: ['двери входные'],
    });

    const states = diffAudits(previous, current).clusters.map((entry) => entry.state);

    expect(states).not.toContain('disappeared');
    expect(states).not.toContain('new');
    expect(states).toEqual(['non_comparable', 'non_comparable']);
  });

  it('reports a cluster gone only when the same queries were collected and left unclustered', () => {
    const previous = audit({
      clusters: [cluster('c1', 'окна пвх', ['окна пвх', 'пластиковые окна'])],
      collected: ['окна пвх', 'пластиковые окна'],
    });
    const current = audit({ clusters: [], collected: ['окна пвх', 'пластиковые окна'] });

    expect(diffAudits(previous, current).clusters[0]?.state).toBe('disappeared');
  });

  it('does not compare cluster appearance across clustering versions', () => {
    const queries = ['окна пвх', 'пластиковые окна'];
    const previous = audit({
      clusters: [cluster('c1', 'окна пвх', queries)],
      collected: queries,
      clustering: 'keyword_cluster@1',
    });
    const current = audit({ clusters: [], collected: queries, clustering: 'keyword_cluster@2' });

    const diff = diffAudits(previous, current);

    expect(diff.clusters[0]?.state).toBe('non_comparable');
    expect(diff.note_codes).toContain('cluster_algorithm_differs');
  });

  it('refuses to compare Search Coverage when one side has no numeric score', () => {
    const diff = diffAudits(audit(), audit());
    const coverage = diff.metrics.find((entry) => entry.code === 'search_coverage')!;

    expect(coverage.comparability).toBe('non_comparable');
    expect(coverage.note_codes).toEqual(
      expect.arrayContaining(['not_measured_before', 'not_measured_now']),
    );
  });

  it('keeps verdicts disjoint across many scope and crawl combinations', () => {
    const urls = ['a', 'b', 'c'].map((slug) => `https://example.com/${slug}`);
    const codes = ['TECH.TITLE.MISSING', 'TECH.INDEXABILITY.ROBOTS_BLOCKED'];
    const scopes = (subset: string[]): Record<string, unknown>[] => [
      { type: 'site', affected: { count: subset.length, total: 3, sample_urls: subset } },
      { type: 'url', affected: { count: 1, total: 3, sample_urls: subset.slice(0, 1) } },
      { type: 'site', affected: { count: 0, total: 3, sample_urls: [] } },
    ];
    const subsets = [urls, urls.slice(0, 1), urls.slice(1)];

    let checked = 0;
    for (const [left, right] of [
      [0, 1],
      [1, 0],
      [2, 0],
      [0, 2],
      [1, 2],
    ] as const) {
      for (const pages of [urls, urls.slice(0, 2), urls.slice(0, 1)]) {
        const build = (side: number, prefix: string) =>
          codes.flatMap((code, codeIndex) =>
            scopes(subsets[(side + codeIndex) % subsets.length]!).map((scope, index) =>
              findingWith({ id: `${prefix}-${codeIndex}-${index}`, code, scope }),
            ),
          );
        const previous = audit({ pages: urls, findings: build(left, 'p').slice(0, 3 + left) });
        const current = audit({
          pages,
          findings: build(right, 'c').slice(1 + right),
          limitedBy: 'profile_max_pages',
        });
        const diff = diffAudits(previous, current);
        expect(diffInvariantViolations(diff)).toEqual([]);
        checked += 1;
      }
    }
    expect(checked).toBe(15);
  });
});
