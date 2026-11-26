import type { AuditResult, Finding, PageRecord, TechnicalData } from '../src/index.js';
import {
  emptyLlmsTxtReport,
  emptyTrailingSlashReport,
  emptyDomainReport,
  emptyExternalLinksReport,
  emptyHeadingsReport,
  emptyHostReport,
  emptyHreflangReport,
  emptyImagesReport,
  emptyRedirectLoopsReport,
  emptySocialReport,
  emptyTlsReport,
} from '../src/index.js';
import { minimalAuditResult } from './fixtures.js';

const LONG_URL = `https://example.com/${'очень-длинный-сегмент-адреса/'.repeat(6)}страница?filter=${'a'.repeat(120)}`;

const basePage = (): PageRecord => minimalAuditResult().page_inventory.pages[0]!;

const pageAt = (url: string, overrides: Partial<PageRecord> = {}): PageRecord => {
  const page = basePage();
  return {
    ...page,
    url,
    final_url: url,
    normalized_url: url,
    depth: 1,
    discovered_via: ['link'],
    discovered_from: 'https://example.com/',
    page_type: 'unknown',
    canonical: { raw: url, resolved: url, state: 'self', target_status: 200 },
    ...overrides,
  };
};

const finding = (
  id: string,
  code: string,
  severity: Finding['severity'],
  urls: string[],
): Finding => ({
  id,
  code,
  section: 'technical',
  severity,
  confidence: 'high',
  scope: { type: 'site', affected: { count: urls.length, total: 12, sample_urls: urls } },
  facts: [
    {
      kind: 'VERIFIED_FACT',
      code: 'meta.title_missing_urls',
      value: urls,
      measured_by: 'analyzer',
      evidence_ids: ['ev-http'],
    },
  ],
  inferences: [],
  template_breakdown: [],
  systemic: false,
  recommendation: null,
  evidence_ids: ['ev-http'],
  impact: { axis: 'technical', estimate: 'medium', rationale_code: `impact.${code}` },
  effort: { size: 'S', who: 'dev' },
  priority: { rank: 1, score: 1, inputs: { severity: 3 } },
  provenance: {
    produced_by: 'analyzer:test@1',
    ruleset_version: 'ruleset@1',
    generated_at: '2026-09-07T10:00:05.000Z',
  },
});

export const technicalDataFixture = (): TechnicalData => ({
  ruleset_version: 'ruleset@1',
  crawl: {
    seed_url: 'https://example.com/',
    host: 'example.com',
    started_at: '2026-09-07T10:00:00.000Z',
    finished_at: '2026-09-07T10:01:30.000Z',
    duration_ms: 90_000,
    pages_requested: 12,
    pages_fetched: 11,
    pages_failed: 1,
    pages_blocked_by_robots: 1,
    urls_discovered: 34,
    urls_not_visited: 22,
    max_depth_reached: 3,
    retries: 2,
    limited_by: 'profile_max_pages',
    limits: {
      policy_version: 'crawl@1',
      max_pages: 40,
      safety_max_pages: 20000,
      max_depth: 3,
      max_render_pages: 5,
      concurrency: 4,
      request_timeout_ms: 15_000,
      max_response_bytes: 5_242_880,
      max_redirects: 5,
      wall_clock_ms: 300_000,
      per_host_delay_ms: 120,
      retry_max_attempts: 3,
    },
  },
  robots: {
    url: 'https://example.com/robots.txt',
    status: 200,
    available: true,
    fetched_at: '2026-09-07T10:00:00.000Z',
    user_agent_token: 'seoauditbot',
    matched_user_agent: '*',
    crawl_delay_ms: 1000,
    group_count: 1,
    rule_count: 2,
    sitemap_declarations: ['https://example.com/sitemap.xml'],
    parse_notes: [],
    error_code: null,
    states: { allowed: 10, disallowed: 1, unknown: 1 },
  },
  sitemaps: {
    documents: [
      {
        url: 'https://example.com/sitemap.xml',
        status: 200,
        kind: 'urlset',
        discovered_via: 'robots',
        available: true,
        fetched_at: '2026-09-07T10:00:01.000Z',
        url_count: 9,
        child_count: 0,
        bytes: 4096,
        gzip: false,
        parse_notes: [],
        error_code: null,
      },
    ],
    total_urls: 9,
    limited: false,
    urls_crawled: 8,
    urls_not_crawled: 1,
    crawled_urls_missing_from_sitemap: 2,
    lastmod: null,
  },
  status_distribution: { '200': 10, '301': 1, '404': 1 },
  indexability: {
    indexable: 8,
    noindex: 1,
    robots_blocked: 1,
    canonicalized_away: 1,
    non_html: 0,
    error: 1,
  },
  canonical: {
    self: 8,
    other: 1,
    missing: 2,
    invalid: 0,
    clusters: [{ canonical: 'https://example.com/', urls: ['https://example.com/', LONG_URL] }],
  },
  duplicates: {
    titles: [
      { value: 'Одинаковый заголовок', count: 3, urls: ['https://example.com/a', LONG_URL] },
    ],
    descriptions: [],
    h1: [],
    url_variants: [
      {
        value: 'example.com/a',
        count: 2,
        urls: ['https://example.com/a', 'https://example.com/a/'],
      },
    ],
  },
  link_graph: {
    nodes: 12,
    edges: 40,
    internal_links_total: 40,
    external_links_total: 7,
    nofollow_internal: 2,
    broken_internal: 1,
    redirecting_internal: 3,
    depth_histogram: { '0': 1, '1': 6, '2': 4, unlinked: 1 },
    without_internal_inlinks: ['https://example.com/lonely'],
    most_linked: [{ url: 'https://example.com/', inlinks: 11 }],
    pages_observed_no_inlinks_in_measured_graph: 1,
    pages_reached_only_via_sitemap: 1,
    sitemap_inlinks: null,
  },
  render: {
    available: true,
    budget: 5,
    selected: 3,
    rendered: 2,
    failed: 1,
    error_code: null,
    comparisons: [
      {
        url: LONG_URL,
        reason_code: 'low_raw_text',
        status: 'rendered',
        error_code: null,
        duration_ms: 1800,
        raw: {
          text_chars: 55,
          title: 'Главная',
          h1: null,
          canonical: null,
          internal_links: 2,
          structured_data_types: [],
          meta_robots: null,
          heading_count: null,
        },
        rendered: {
          text_chars: 4500,
          title: 'Реальный заголовок',
          h1: 'Заголовок после JS',
          canonical: 'https://example.com/',
          internal_links: 24,
          structured_data_types: ['Product'],
          meta_robots: null,
          heading_count: null,
        },
        diff_codes: ['text_only_after_render', 'h1_only_after_render', 'canonical_differs'],
      },
      {
        url: 'https://example.com/failed-render',
        reason_code: 'representative_sample',
        status: 'failed',
        error_code: 'RENDER_TIMEOUT',
        duration_ms: null,
        raw: {
          text_chars: 900,
          title: 'Страница',
          h1: 'H1',
          canonical: null,
          internal_links: 5,
          structured_data_types: [],
          meta_robots: null,
          heading_count: null,
        },
        rendered: null,
        diff_codes: [],
      },
    ],
  },
  on_page: {
    titles_missing: 2,
    titles_duplicated: 3,
    descriptions_missing: 4,
    descriptions_duplicated: 0,
    h1_missing: 2,
    h1_multiple: 1,
    hreflang_pages: 3,
    structured_data_pages: 6,
  },
  hreflang: emptyHreflangReport,
  social: emptySocialReport,
  images: emptyImagesReport,
  headings: emptyHeadingsReport,
  external_links: emptyExternalLinksReport,
  redirect_loops: emptyRedirectLoopsReport,
  host: emptyHostReport,
  tls: emptyTlsReport,
  domain: emptyDomainReport,
  trailing_slash: emptyTrailingSlashReport,
  llms_txt: emptyLlmsTxtReport,
});

/** A CP1 audit with everything the report renders: long URLs, many findings, a PARTIAL run. */
export const cp1AuditResult = (overrides: Partial<AuditResult> = {}): AuditResult => {
  const base = minimalAuditResult();
  const codes = [
    ['TECH.HTTP.SERVER_ERROR', 'critical'],
    ['TECH.HTTP.CLIENT_ERROR', 'high'],
    ['TECH.INDEXABILITY.NOINDEX', 'high'],
    ['TECH.CANONICAL.POINTS_TO_OTHER', 'high'],
    ['TECH.RENDER.CONTENT_ONLY_IN_DOM', 'high'],
    ['TECH.META.TITLE_DUPLICATE', 'medium'],
    ['TECH.META.DESCRIPTION_MISSING', 'medium'],
    ['TECH.HEADINGS.H1_MISSING', 'medium'],
    ['TECH.SITEMAP.PAGE_NOT_LISTED', 'low'],
    ['TECH.LINKS.NOFOLLOW_INTERNAL', 'low'],
    ['TECH.ROBOTS.UNAVAILABLE', 'info'],
  ] as const;

  return {
    ...base,
    metadata: { ...base.metadata, status: 'PARTIAL' },
    page_inventory: {
      pages: [
        base.page_inventory.pages[0]!,
        pageAt(LONG_URL, {
          render: {
            state: 'rendered',
            reason_code: 'low_raw_text',
            diff_codes: ['text_only_after_render'],
            error_code: null,
            duration_ms: 1800,
          },
        }),
        pageAt('https://example.com/blocked', {
          raw: null,
          http_status: 0,
          error_code: 'ROBOTS_DISALLOWED',
          robots: { state: 'disallowed', rule: 'Disallow: /blocked', matched_user_agent: '*' },
          indexable: { value: false, blocked_by: ['robots'], reason_code: 'robots_disallow' },
        }),
        pageAt('https://example.com/lonely', { depth: null, inlink_count: 0 }),
      ],
    },
    crawl_summary: {
      ...base.crawl_summary,
      pages_requested: 12,
      pages_fetched: 11,
      pages_failed: 1,
      pages_rendered: 2,
      limited_by: 'profile_max_pages',
    },
    technical: {
      status: 'partial',
      data: technicalDataFixture(),
      stage: 'TECHNICAL',
      completed_at: '2026-09-07T10:01:31.000Z',
    },
    findings: codes.map(([code, severity], index) =>
      finding(`f${index}`, code, severity as Finding['severity'], [
        'https://example.com/a',
        LONG_URL,
      ]),
    ),
    warnings: [
      { code: 'BROWSER_UNAVAILABLE', stage: 'RENDER_SAMPLE', message: 'Chromium не запустился' },
    ],
    incomplete_sections: base.incomplete_sections,
    ...overrides,
  };
};

export const CP1_LONG_URL = LONG_URL;
