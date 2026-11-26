import { describe, expect, it } from 'vitest';
import { emptyImageSummary } from '@scanner/report-schema';
import type { PageRecord, PageSnapshotSummary, TechnicalData } from '@scanner/report-schema';
import { analyzeTechnical, type TechnicalAnalysisInput } from '../src/technical/analyze.js';
import { classifyPage } from '../src/site/classify.js';

const snapshot = (overrides: Partial<PageSnapshotSummary> = {}): PageSnapshotSummary => ({
  fetched_at: '2026-09-07T10:00:00.000Z',
  http_status: 200,
  content_type: 'text/html',
  bytes: 1000,
  title: 'Заголовок страницы',
  h1: 'H1',
  h1_count: 1,
  text_chars: 900,
  truncated: false,
  title_length: 18,
  meta_description: 'Описание страницы',
  description_length: 17,
  meta_robots: null,
  robots_directives: [],
  canonical: null,
  lang: 'ru',
  h1s: ['H1'],
  heading_counts: { h1: 1, h2: 2, h3: 0, h4: 0, h5: 0, h6: 0 },
  hreflang: [],
  word_count: 120,
  internal_link_count: 2,
  external_link_count: 1,
  nofollow_link_count: 0,
  structured_data: {
    block_count: 1,
    types: ['WebPage'],
    malformed_count: 0,
    malformed_samples: [],
  },
  social: {
    og_title: 'Заголовок страницы',
    og_description: 'Описание страницы',
    og_image: 'https://example.com/og.png',
    og_type: 'website',
    og_url: 'https://example.com/',
    twitter_card: 'summary',
    twitter_title: null,
    twitter_description: null,
    twitter_image: null,
  },
  spa_markers: [],
  script_count: 1,
  noscript_chars: 0,
  headings: [
    { level: 1, text: 'H1', empty: false },
    { level: 2, text: 'H2-a', empty: false },
    { level: 2, text: 'H2-b', empty: false },
  ],
  images: emptyImageSummary,
  ...overrides,
});

const page = (
  url: string,
  overrides: Partial<PageRecord> = {},
  rawOverrides: Partial<PageSnapshotSummary> = {},
): PageRecord => ({
  url,
  final_url: url,
  normalized_url: url,
  http_status: 200,
  redirect_chain: [],
  depth: 1,
  discovered_via: ['link'],
  discovered_from: 'https://example.com/',
  template_id: null,
  page_type: 'unknown',
  page_type_confidence: 0,
  page_type_reasons: [],
  screenshot_ref: null,
  raw: snapshot({
    social: { ...snapshot().social, og_url: url },
    ...rawOverrides,
  }),
  rendered: null,
  indexable: { value: true, blocked_by: [], reason_code: null },
  robots: { state: 'allowed', rule: null, matched_user_agent: '*' },
  x_robots_tag: null,
  canonical: { raw: url, resolved: url, state: 'self', target_status: 200 },
  inlink_count: 1,
  outlink_count: 2,
  render: {
    state: 'not_selected',
    reason_code: null,
    diff_codes: [],
    error_code: null,
    duration_ms: null,
  },
  attempts: 1,
  duration_ms: 100,
  error_code: null,
  selection_reason: null,
  ...overrides,
});

const emptyRender: TechnicalData['render'] = {
  available: false,
  budget: 5,
  selected: 0,
  rendered: 0,
  failed: 0,
  error_code: null,
  comparisons: [],
};

const run = (
  pages: PageRecord[],
  overrides: Partial<TechnicalAnalysisInput> = {},
): ReturnType<typeof analyzeTechnical> => {
  let counter = 0;
  return analyzeTechnical({
    pages,
    links: [],
    externalLinkTotal: 0,
    templates: [],
    normalize: (href, base) => {
      try {
        return new URL(href, base).toString();
      } catch {
        return null;
      }
    },
    redirectFailures: [],
    maxRedirects: 5,
    crawl: {
      seed_url: 'https://example.com/',
      host: 'example.com',
      started_at: '2026-09-07T10:00:00.000Z',
      finished_at: '2026-09-07T10:00:10.000Z',
      duration_ms: 10_000,
      pages_requested: pages.length,
      pages_fetched: pages.length,
      pages_failed: 0,
      pages_blocked_by_robots: 0,
      urls_discovered: pages.length,
      urls_not_visited: 0,
      max_depth_reached: 1,
      retries: 0,
      limited_by: 'not_limited',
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
      crawl_delay_ms: null,
      group_count: 1,
      rule_count: 1,
      sitemap_declarations: ['https://example.com/sitemap.xml'],
      parse_notes: [],
      error_code: null,
      states: { allowed: 0, disallowed: 0, unknown: 0 },
    },
    sitemaps: {
      documents: [
        {
          url: 'https://example.com/sitemap.xml',
          status: 200,
          kind: 'urlset',
          discovered_via: 'robots',
          available: true,
          fetched_at: '2026-09-07T10:00:00.000Z',
          url_count: 1,
          child_count: 0,
          bytes: 200,
          gzip: false,
          parse_notes: [],
          error_code: null,
        },
      ],
      urls: [{ loc: 'https://example.com/', sitemap: 'https://example.com/sitemap.xml' }],
      limited: false,
    },
    render: emptyRender,
    rulesetVersion: 'ruleset@1',
    generatedAt: '2026-09-07T10:00:10.000Z',
    evidenceForPage: () => ['ev-page'],
    robotsEvidenceIds: ['ev-robots'],
    sitemapEvidenceIds: ['ev-sitemap'],
    renderEvidenceFor: () => ['ev-render'],
    nextFindingId: () => `f${(counter += 1)}`,
    ...overrides,
  });
};

const codes = (analysis: ReturnType<typeof analyzeTechnical>): string[] =>
  analysis.findings.map((finding) => finding.code);

/**
 * The probe reaches three different conclusions and only one of them is about the site.
 * A request of ours that did not come back used to be reported as a critical "HTTPS
 * unavailable" over a site the same audit had just crawled over HTTPS.
 */
describe('HTTPS availability is a verdict about the site, not about our request', () => {
  const hostProbe = (
    variants: { url: string; status: number | null; error: string | null }[],
    httpsAvailable: boolean | null,
  ): Partial<TechnicalAnalysisInput> => ({
    probe: {
      host: {
        checked: true,
        canonical_host: 'example.com',
        canonical_scheme: null,
        https_available: httpsAvailable,
        http_redirects_to_https: null,
        multiple_live_variants: false,
        variants: variants.map((variant) => ({
          url: variant.url,
          status: variant.status,
          final_url: variant.status === null ? null : variant.url,
          redirects: 0,
          state: variant.status === null ? ('unverified' as const) : ('ok' as const),
          error_code: variant.error,
          redirect_chain: [],
        })),
      },
    } as TechnicalAnalysisInput['probe'],
  });

  it('says nothing when the HTTPS probe never answered', () => {
    const analysis = run(
      [page('https://example.com/', { depth: 0 })],
      hostProbe([{ url: 'https://example.com/', status: null, error: 'REQUEST_TIMEOUT' }], null),
    );
    expect(codes(analysis)).not.toContain('TECH.HOST.HTTPS_UNAVAILABLE');
  });

  it('does not contradict its own crawl', () => {
    // Even a refused probe cannot outweigh pages the audit read over HTTPS.
    const analysis = run(
      [page('https://example.com/', { depth: 0 })],
      hostProbe([{ url: 'https://example.com/', status: null, error: 'NETWORK_ERROR' }], false),
    );
    expect(codes(analysis)).not.toContain('TECH.HOST.HTTPS_UNAVAILABLE');
  });

  it('still reports a site the crawl only ever reached over HTTP', () => {
    const analysis = run(
      [page('http://example.com/', { depth: 0 })],
      hostProbe([{ url: 'https://example.com/', status: null, error: 'NETWORK_ERROR' }], false),
    );
    expect(codes(analysis)).toContain('TECH.HOST.HTTPS_UNAVAILABLE');
  });
});

describe('technical analysis', () => {
  it('finds nothing to report on a clean single page', () => {
    const analysis = run([page('https://example.com/', { depth: 0 })]);
    expect(codes(analysis)).toEqual([]);
  });

  it('reports 4xx and 5xx separately', () => {
    const analysis = run([
      page('https://example.com/a', { http_status: 404, raw: null }),
      page('https://example.com/b', { http_status: 500, raw: null }),
    ]);
    expect(codes(analysis)).toEqual(
      expect.arrayContaining(['TECH.HTTP.CLIENT_ERROR', 'TECH.HTTP.SERVER_ERROR']),
    );
  });

  it('reports duplicate titles and descriptions as grouped findings', () => {
    const analysis = run([
      page('https://example.com/a'),
      page('https://example.com/b'),
      page('https://example.com/c', {}, { title: 'Уникальный', meta_description: 'Другое' }),
    ]);

    expect(codes(analysis)).toEqual(
      expect.arrayContaining(['TECH.META.TITLE_DUPLICATE', 'TECH.META.DESCRIPTION_DUPLICATE']),
    );
    expect(analysis.data.duplicates.titles[0]).toMatchObject({
      value: 'Заголовок страницы',
      count: 2,
    });
  });

  it('reports missing title, description and H1', () => {
    const analysis = run([
      page(
        'https://example.com/a',
        {},
        { title: null, meta_description: null, h1: null, h1_count: 0, h1s: [] },
      ),
    ]);
    expect(codes(analysis)).toEqual(
      expect.arrayContaining([
        'TECH.META.TITLE_MISSING',
        'TECH.META.DESCRIPTION_MISSING',
        'TECH.HEADINGS.H1_MISSING',
      ]),
    );
  });

  it('reports a canonical that delegates to another URL', () => {
    const analysis = run([
      page('https://example.com/a', {
        canonical: {
          raw: 'https://example.com/',
          resolved: 'https://example.com/',
          state: 'other',
          target_status: 200,
        },
        indexable: {
          value: false,
          blocked_by: ['canonical'],
          reason_code: 'canonicalized_to_other_url',
        },
      }),
    ]);
    expect(codes(analysis)).toContain('TECH.CANONICAL.POINTS_TO_OTHER');
    expect(analysis.data.canonical.other).toBe(1);
  });

  it('does not report a canonical that only drops query parameters', () => {
    const analysis = run([
      page('https://example.com/studio', { depth: 0 }),
      page('https://example.com/studio?tab=x', {
        canonical: {
          raw: 'https://example.com/studio',
          resolved: 'https://example.com/studio',
          state: 'other',
          target_status: 200,
        },
        indexable: {
          value: false,
          blocked_by: ['canonical'],
          reason_code: 'canonicalized_to_other_url',
        },
      }),
    ]);

    expect(codes(analysis)).not.toContain('TECH.CANONICAL.POINTS_TO_OTHER');
    // The relationship is still visible where it belongs — in the canonical clusters.
    expect(analysis.data.canonical.other).toBe(1);
    expect(analysis.data.canonical.clusters).toHaveLength(1);
  });

  describe('a template collapsed by canonical', () => {
    const toHome = (url: string): PageRecord =>
      page(url, {
        canonical: {
          raw: 'https://example.com/',
          resolved: 'https://example.com/',
          state: 'other',
          target_status: 200,
        },
        indexable: {
          value: false,
          blocked_by: ['canonical'],
          reason_code: 'canonicalized_to_other_url',
        },
      });

    it('states the template once instead of five pages pointing elsewhere', () => {
      const analysis = run([
        page('https://example.com/', { page_type: 'home', depth: 0 }),
        ...[1, 2, 3, 4, 5].map((id) => toHome(`https://example.com/preset/${id}`)),
        toHome('https://example.com/about'),
      ]);
      const collapsed = analysis.findings.find(
        (finding) => finding.code === 'TECH.CANONICAL.TEMPLATE_COLLAPSED',
      )!;
      expect(collapsed.severity).toBe('high');
      expect(collapsed.scope.affected.count).toBe(5);
      expect(collapsed.facts[0]!.value).toMatchObject({
        pattern: '/preset/*',
        target: 'https://example.com/',
        target_is_home: true,
        pages: 5,
        template_pages: 5,
      });
      const other = analysis.findings.find(
        (finding) => finding.code === 'TECH.CANONICAL.POINTS_TO_OTHER',
      )!;
      expect(other.scope.affected.sample_urls).toEqual(['https://example.com/about']);
    });

    it('takes half of a small template as the whole', () => {
      const analysis = run([
        toHome('https://example.com/blog/a'),
        toHome('https://example.com/blog/b'),
        page('https://example.com/blog/c'),
        page('https://example.com/blog/d'),
      ]);
      expect(codes(analysis)).toContain('TECH.CANONICAL.TEMPLATE_COLLAPSED');
      expect(codes(analysis)).not.toContain('TECH.CANONICAL.POINTS_TO_OTHER');
    });

    it('leaves one card pointing elsewhere to the page-level finding', () => {
      const analysis = run([
        toHome('https://example.com/blog/a'),
        page('https://example.com/blog/b'),
        page('https://example.com/blog/c'),
      ]);
      expect(codes(analysis)).not.toContain('TECH.CANONICAL.TEMPLATE_COLLAPSED');
      expect(codes(analysis)).toContain('TECH.CANONICAL.POINTS_TO_OTHER');
    });

    it('counts the template mates of a page whose canonical moves to home after rendering', () => {
      const presets = [1, 2, 3, 4, 5, 6].map((id) =>
        page(`https://example.com/preset/${id}`, {
          canonical: { raw: null, resolved: null, state: 'missing', target_status: null },
        }),
      );
      const comparison = {
        url: 'https://example.com/preset/1',
        reason_code: 'template_sample',
        status: 'rendered' as const,
        error_code: null,
        duration_ms: 100,
        raw: {
          text_chars: 900,
          title: 'Пресет',
          h1: 'Пресет',
          canonical: null,
          internal_links: 10,
          structured_data_types: [],
          meta_robots: null,
          heading_count: null,
        },
        rendered: {
          text_chars: 900,
          title: 'Пресет',
          h1: 'Пресет',
          canonical: '/',
          internal_links: 10,
          structured_data_types: [],
          meta_robots: null,
          heading_count: null,
        },
        diff_codes: ['canonical_differs'],
      };
      const analysis = run(presets, {
        render: {
          ...emptyRender,
          available: true,
          selected: 1,
          rendered: 1,
          comparisons: [comparison],
        },
      });
      const collapsed = analysis.findings.find(
        (finding) => finding.code === 'TECH.CANONICAL.TEMPLATE_COLLAPSED',
      )!;
      expect(collapsed.scope.affected.count).toBe(6);
      expect(collapsed.confidence).toBe('medium');
      expect(collapsed.facts[0]!.value).toMatchObject({
        target_is_home: true,
        only_after_render: 6,
      });
    });
  });

  it('reports a missing /llms.txt only when the probe asked for it', () => {
    const home = page('https://example.com/', { page_type: 'home', depth: 0 });
    const llms = (state: 'present' | 'missing' | 'unknown', checked = true) => ({
      checked,
      url: 'https://example.com/llms.txt',
      state,
      status: state === 'present' ? 200 : state === 'missing' ? 404 : null,
      bytes: 0,
      reason_code: state === 'missing' ? 'not_found' : null,
    });
    const missing = run([home], { probe: { llmsTxt: llms('missing') } });
    const finding = missing.findings.find((entry) => entry.code === 'GEO.LLMS_TXT.MISSING')!;
    expect(finding).toMatchObject({ severity: 'low', section: 'geo_aeo' });
    expect(finding.scope.type).toBe('site');
    expect(missing.data.llms_txt.state).toBe('missing');

    expect(codes(run([home], { probe: { llmsTxt: llms('present') } }))).not.toContain(
      'GEO.LLMS_TXT.MISSING',
    );
    expect(codes(run([home], { probe: { llmsTxt: llms('unknown', false) } }))).not.toContain(
      'GEO.LLMS_TXT.MISSING',
    );
  });

  it('reports conflicting robots and noindex signals', () => {
    const analysis = run([
      page(
        'https://example.com/a',
        {
          robots: { state: 'disallowed', rule: 'Disallow: /a', matched_user_agent: '*' },
          indexable: {
            value: false,
            blocked_by: ['robots', 'meta'],
            reason_code: 'robots_disallow',
          },
        },
        { robots_directives: ['noindex'], meta_robots: 'noindex' },
      ),
    ]);
    expect(codes(analysis)).toContain('TECH.INDEXABILITY.CONFLICTING_SIGNALS');
  });

  it('reports broken and redirecting internal links from the link graph', () => {
    const analysis = run(
      [
        page('https://example.com/', { depth: 0 }),
        page('https://example.com/broken', { http_status: 404, raw: null }),
        page('https://example.com/moved', {
          redirect_chain: [{ url: 'https://example.com/moved', status: 301 }],
        }),
      ],
      {
        links: [
          {
            from: 'https://example.com/',
            to: 'https://example.com/broken',
            nofollow: false,
            anchor: 'a',
          },
          {
            from: 'https://example.com/',
            to: 'https://example.com/moved',
            nofollow: false,
            anchor: 'b',
          },
        ],
      },
    );

    expect(codes(analysis)).toEqual(
      expect.arrayContaining(['TECH.LINKS.BROKEN_INTERNAL', 'TECH.LINKS.REDIRECTING_INTERNAL']),
    );
    expect(analysis.data.link_graph.broken_internal).toBe(1);
    expect(analysis.data.link_graph.redirecting_internal).toBe(1);
  });

  it('does not call a robots-disallowed target a broken link', () => {
    const analysis = run(
      [
        page('https://example.com/', { depth: 0 }),
        page('https://example.com/login', {
          http_status: 0,
          raw: null,
          error_code: 'ROBOTS_DISALLOWED',
          robots: { state: 'disallowed', rule: 'Disallow: /login', matched_user_agent: '*' },
          indexable: { value: false, blocked_by: ['robots'], reason_code: 'robots_disallow' },
        }),
      ],
      {
        links: [
          {
            from: 'https://example.com/',
            to: 'https://example.com/login',
            nofollow: false,
            anchor: 'Вход',
          },
        ],
      },
    );

    expect(codes(analysis)).not.toContain('TECH.LINKS.BROKEN_INTERNAL');
    expect(codes(analysis)).not.toContain('TECH.HTTP.FETCH_FAILED');
    expect(analysis.data.link_graph.broken_internal).toBe(0);
  });

  describe('robots.txt blocks', () => {
    const blocked = (url: string, rule: string, overrides: Partial<PageRecord> = {}): PageRecord =>
      page(url, {
        http_status: 0,
        raw: null,
        error_code: 'ROBOTS_DISALLOWED',
        page_type: classifyPage({
          url,
          depth: 1,
          isSeed: false,
          schemaTypes: [],
          wordCount: 0,
          headingCount: 0,
          internalLinks: 0,
          hasRaw: false,
        }).pageType,
        robots: { state: 'disallowed', rule, matched_user_agent: '*' },
        indexable: { value: false, blocked_by: ['robots'], reason_code: 'robots_disallow' },
        ...overrides,
      });
    const robotsCodes = (analysis: ReturnType<typeof analyzeTechnical>): string[] =>
      codes(analysis).filter(
        (code) =>
          code === 'TECH.INDEXABILITY.ROBOTS_BLOCKED' ||
          code === 'TECH.ROBOTS.IMPORTANT_URL_BLOCKED',
      );

    it('raises nothing for service routes and campaign parameters closed on purpose', () => {
      const analysis = run([
        page('https://example.com/', { depth: 0 }),
        page('https://example.com/studio', { page_type: 'landing' }),
        blocked('https://example.com/login', 'Disallow: /login'),
        blocked('https://example.com/signup', 'Disallow: /signup'),
        blocked('https://example.com/admin', 'Disallow: /admin'),
        ...[1, 2, 3, 4].map((n) =>
          blocked(`https://example.com/profile?buy=${n}`, 'Disallow: /profile'),
        ),
        blocked('https://example.com/studio?ref=partner', 'Disallow: /*?ref='),
        blocked('https://example.com/studio?click_id=42', 'Disallow: /*?click_id='),
      ]);

      expect(robotsCodes(analysis)).toEqual([]);
      expect(analysis.data.robots.states.disallowed).toBe(9);
      expect(analysis.data.robots.intentional_blocks).toHaveLength(9);
      expect(
        analysis.data.robots.intentional_blocks?.find(
          (row) => row.url === 'https://example.com/studio?ref=partner',
        )?.reason,
      ).toBe('tracking_parameter');
    });

    it('reports a sitemap URL or a content page closed in robots.txt as important', () => {
      const analysis = run(
        [
          page('https://example.com/', { depth: 0 }),
          blocked('https://example.com/features', 'Disallow: /features'),
          blocked('https://example.com/blog/how-to-start', 'Disallow: /blog/'),
          blocked('https://example.com/login', 'Disallow: /login'),
        ],
        {
          sitemaps: {
            documents: [],
            urls: [
              { loc: 'https://example.com/', sitemap: 'https://example.com/sitemap.xml' },
              { loc: 'https://example.com/features', sitemap: 'https://example.com/sitemap.xml' },
            ],
            limited: false,
          },
        },
      );

      const important = analysis.findings.find(
        (finding) => finding.code === 'TECH.ROBOTS.IMPORTANT_URL_BLOCKED',
      );
      expect(robotsCodes(analysis)).toEqual(['TECH.ROBOTS.IMPORTANT_URL_BLOCKED']);
      expect(important?.scope.affected.count).toBe(2);
      expect(important?.facts[0]?.value).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            url: 'https://example.com/features',
            block_reason: 'sitemap_conflict',
          }),
          expect.objectContaining({
            url: 'https://example.com/blog/how-to-start',
            block_reason: 'important_page_type',
          }),
        ]),
      );
    });

    it('treats a rule closing the whole site as important', () => {
      const analysis = run([blocked('https://example.com/', 'Disallow: /', { depth: 0 })]);
      expect(robotsCodes(analysis)).toEqual(['TECH.ROBOTS.IMPORTANT_URL_BLOCKED']);
    });

    it('leaves a URL nothing classifies as a low-confidence question', () => {
      const analysis = run([
        page('https://example.com/', { depth: 0 }),
        blocked('https://example.com/xq7', 'Disallow: /xq7'),
      ]);
      const finding = analysis.findings.find(
        (candidate) => candidate.code === 'TECH.INDEXABILITY.ROBOTS_BLOCKED',
      );
      expect(robotsCodes(analysis)).toEqual(['TECH.INDEXABILITY.ROBOTS_BLOCKED']);
      expect(finding?.confidence).toBe('low');
    });
  });

  it('names the sitemap-only URL carefully instead of calling it an orphan', () => {
    const analysis = run([page('https://example.com/lonely', { depth: null, inlink_count: 0 })]);
    const finding = analysis.findings.find(
      (candidate) => candidate.code === 'TECH.ARCHITECTURE.NO_INTERNAL_INLINKS',
    );
    expect(finding?.confidence).toBe('medium');
    expect(analysis.data.link_graph.depth_histogram['unlinked']).toBe(1);
  });

  it('does not claim a page is missing from the sitemap when the sitemap was truncated', () => {
    const pages = [page('https://example.com/only-here', { depth: 0 })];
    const full = run(pages);
    const truncated = run(pages, {
      sitemaps: {
        documents: [
          {
            url: 'https://example.com/sitemap.xml',
            status: 200,
            kind: 'urlset',
            discovered_via: 'robots',
            available: true,
            fetched_at: '2026-09-07T10:00:00.000Z',
            url_count: 1,
            child_count: 0,
            bytes: 200,
            gzip: false,
            parse_notes: [],
            error_code: null,
          },
        ],
        urls: [{ loc: 'https://example.com/', sitemap: 'https://example.com/sitemap.xml' }],
        limited: true,
      },
    });

    expect(codes(full)).toContain('TECH.SITEMAP.PAGE_NOT_LISTED');
    expect(codes(truncated)).not.toContain('TECH.SITEMAP.PAGE_NOT_LISTED');
  });

  it('does not ask for paginated listing pages in the sitemap', () => {
    const analysis = run([
      page('https://example.com/', { depth: 0 }),
      page('https://example.com/blog/page/2'),
      page('https://example.com/catalog?page=3'),
      page('https://example.com/guide'),
    ]);
    const finding = analysis.findings.find(
      (candidate) => candidate.code === 'TECH.SITEMAP.PAGE_NOT_LISTED',
    );
    expect(finding?.scope.affected.sample_urls).toEqual(['https://example.com/guide']);
    expect(analysis.data.sitemaps.crawled_urls_missing_from_sitemap).toBe(1);
  });

  it('raises an unlisted landing above an unlisted article', () => {
    const notListed = (type: PageRecord['page_type']) =>
      run([
        page('https://example.com/', { depth: 0 }),
        page('https://example.com/x', { page_type: type }),
      ]).findings.find((candidate) => candidate.code === 'TECH.SITEMAP.PAGE_NOT_LISTED');
    expect(notListed('landing')?.severity).toBe('medium');
    expect(notListed('landing')?.facts.map((fact) => fact.code)).toContain(
      'sitemap.valuable_pages_not_listed',
    );
    expect(notListed('article')?.severity).toBe('low');
  });

  it('leaves service addresses out of structure and hygiene findings', () => {
    const studio = 'https://example.com/studio?tab=animation';
    const analysis = run([
      page('https://example.com/', { depth: 0 }),
      page(studio, {}, { hreflang: [{ hreflang: 'en', href: 'https://example.com/en/studio' }] }),
      page('https://example.com/login', {}, { h1_count: 2, h1s: ['Вход', 'Регистрация'] }),
    ]);
    const urlsOf = (code: string) =>
      analysis.findings
        .filter((finding) => finding.code === code)
        .flatMap((finding) => finding.scope.affected.sample_urls);
    expect(urlsOf('TECH.HREFLANG.MISSING_SELF')).not.toContain(studio);
    expect(urlsOf('TECH.HEADINGS.H1_MULTIPLE')).not.toContain('https://example.com/login');
  });

  it('claims a missing hreflang return link only between URLs meant for the index', () => {
    const alternates = (self: string, other: string, lang: string) => [
      { hreflang: lang === 'ru' ? 'ru' : 'en', href: self },
      { hreflang: lang === 'ru' ? 'en' : 'ru', href: other },
    ];
    const analysis = run([
      page('https://example.com/', { depth: 0 }),
      page('https://example.com/studio'),
      page(
        'https://example.com/studio?tab=animation',
        {},
        {
          hreflang: alternates(
            'https://example.com/studio?tab=animation',
            'https://example.com/en/studio?tab=animation',
            'ru',
          ),
        },
      ),
      page(
        'https://example.com/en/studio?tab=animation',
        {},
        { hreflang: [{ hreflang: 'en', href: 'https://example.com/en/studio?tab=animation' }] },
      ),
      page('https://example.com/en/studio'),
      page(
        'https://example.com/about',
        {},
        { hreflang: alternates('https://example.com/about', 'https://example.com/en/about', 'ru') },
      ),
      page(
        'https://example.com/en/about',
        {},
        { hreflang: [{ hreflang: 'en', href: 'https://example.com/en/about' }] },
      ),
    ]);

    expect(analysis.data.hreflang.missing_reciprocal.map((issue) => issue.url)).toEqual([
      'https://example.com/about',
    ]);
  });

  it('reports malformed JSON-LD', () => {
    const analysis = run([
      page(
        'https://example.com/a',
        {},
        {
          structured_data: {
            block_count: 1,
            types: [],
            malformed_count: 1,
            malformed_samples: ['Unexpected token'],
          },
        },
      ),
    ]);
    expect(codes(analysis)).toContain('TECH.STRUCTURED_DATA.MALFORMED_JSON_LD');
  });

  it('turns render diffs into raw/render findings marked as contested inferences', () => {
    const analysis = run([page('https://example.com/', { depth: 0 })], {
      render: {
        ...emptyRender,
        available: true,
        selected: 1,
        rendered: 1,
        comparisons: [
          {
            url: 'https://example.com/',
            reason_code: 'homepage',
            status: 'rendered',
            error_code: null,
            duration_ms: 100,
            raw: {
              text_chars: 40,
              title: null,
              h1: null,
              canonical: null,
              internal_links: 1,
              structured_data_types: [],
              meta_robots: null,
              heading_count: null,
            },
            rendered: {
              text_chars: 4000,
              title: 'После JS',
              h1: 'H1',
              canonical: null,
              internal_links: 20,
              structured_data_types: ['WebPage'],
              meta_robots: null,
              heading_count: null,
            },
            diff_codes: ['text_only_after_render', 'title_only_after_render'],
          },
        ],
      },
    });

    const finding = analysis.findings.find(
      (candidate) => candidate.code === 'TECH.RENDER.CONTENT_ONLY_IN_DOM',
    );
    expect(finding).toBeDefined();
    expect(finding?.inferences[0]?.contested).toBe(true);
    expect(finding?.evidence_ids).toContain('ev-render');
  });

  it('counts the pages of a rendered template that show the same raw gap', () => {
    const preset = (id: number, textChars: number) =>
      page(`https://example.com/preset/${id}`, {}, { text_chars: textChars, h1_count: 0 });
    const analysis = run([preset(1, 55), preset(2, 55), preset(3, 55), preset(4, 5000)], {
      render: {
        ...emptyRender,
        available: true,
        selected: 1,
        rendered: 1,
        comparisons: [
          {
            url: 'https://example.com/preset/1',
            reason_code: 'template_sample',
            status: 'rendered',
            error_code: null,
            duration_ms: 100,
            raw: {
              text_chars: 55,
              title: null,
              h1: null,
              canonical: null,
              internal_links: 1,
              structured_data_types: [],
              meta_robots: null,
              heading_count: null,
            },
            rendered: {
              text_chars: 900,
              title: 'Пенная ванна',
              h1: 'Пенная ванна',
              canonical: null,
              internal_links: 20,
              structured_data_types: [],
              meta_robots: null,
              heading_count: null,
            },
            diff_codes: ['text_only_after_render'],
          },
        ],
      },
    });
    const finding = analysis.findings.find(
      (candidate) => candidate.code === 'TECH.RENDER.CONTENT_ONLY_IN_DOM',
    )!;
    expect(finding.scope.affected.count).toBe(3);
    expect(finding.facts.map((fact) => fact.code)).toContain('render.same_pattern_raw_gap');
  });

  it('reports a sitemap whose URLs almost all share one lastmod date', () => {
    const sitemapDoc = run([]).data.sitemaps.documents;
    const urls = (lastmod: (index: number) => string) =>
      Array.from({ length: 25 }, (_, index) => ({
        loc: `https://example.com/p${index}`,
        sitemap: 'https://example.com/sitemap.xml',
        lastmod: lastmod(index),
      }));
    const pages = [page('https://example.com/', { depth: 0 })];
    const uniform = run(pages, {
      sitemaps: { documents: sitemapDoc, urls: urls(() => '2026-09-01T10:00:00Z'), limited: false },
    });
    const varied = run(pages, {
      sitemaps: {
        documents: sitemapDoc,
        urls: urls((index) => `2026-08-${String((index % 20) + 1).padStart(2, '0')}`),
        limited: false,
      },
    });

    expect(codes(uniform)).toContain('TECH.SITEMAP.LASTMOD_UNIFORM');
    expect(uniform.data.sitemaps.lastmod).toMatchObject({
      urls_with_lastmod: 25,
      distinct_dates: 1,
      most_common_date: '2026-09-01',
      most_common_share: 1,
    });
    expect(codes(varied)).not.toContain('TECH.SITEMAP.LASTMOD_UNIFORM');
  });

  it('reports a trailing-slash twin that serves the page again', () => {
    const analysis = run([page('https://example.com/a', { depth: 1 })], {
      probe: {
        trailingSlash: {
          checked: true,
          budget: 3,
          duplicates: 1,
          samples: [
            {
              url: 'https://example.com/a',
              variant_url: 'https://example.com/a/',
              state: 'serves_200_duplicate',
              status: 200,
              final_url: 'https://example.com/a/',
              canonical: null,
              error_code: null,
            },
          ],
        },
      },
    });
    expect(codes(analysis)).toContain('TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE');
    expect(analysis.data.trailing_slash.duplicates).toBe(1);
  });

  it('turns render loss into its own finding', () => {
    const analysis = run([page('https://example.com/examples', { depth: 1 })], {
      render: {
        ...emptyRender,
        available: true,
        selected: 1,
        rendered: 1,
        comparisons: [
          {
            url: 'https://example.com/examples',
            reason_code: 'seo_landing',
            status: 'rendered',
            error_code: null,
            duration_ms: 100,
            raw: {
              text_chars: 1514,
              title: 'T',
              h1: 'H1',
              canonical: null,
              internal_links: 10,
              structured_data_types: [],
              meta_robots: null,
              heading_count: 4,
            },
            rendered: {
              text_chars: 1069,
              title: 'T',
              h1: 'H1',
              canonical: null,
              internal_links: 10,
              structured_data_types: [],
              meta_robots: null,
              heading_count: 4,
            },
            diff_codes: ['text_lost_after_render'],
          },
        ],
      },
    });
    expect(codes(analysis)).toContain('TECH.RENDER.CONTENT_LOST_IN_DOM');
  });

  it('counts pages without observed inlinks in full, not by the capped sample', () => {
    const pages = [
      page('https://example.com/', { depth: 0 }),
      ...Array.from({ length: 12 }, (_, index) =>
        page(`https://example.com/n${index}`, { depth: null, discovered_via: ['sitemap'] }),
      ),
    ];
    const analysis = run(pages);
    expect(analysis.data.link_graph.without_internal_inlinks).toHaveLength(10);
    expect(analysis.data.link_graph.pages_observed_no_inlinks_in_measured_graph).toBe(12);
    expect(analysis.data.link_graph.pages_reached_only_via_sitemap).toBe(12);
  });

  it('calls sitemap URLs orphans only when the crawl read the whole sitemap', () => {
    const sitemapDoc = run([]).data.sitemaps.documents;
    const urls = ['https://example.com/', 'https://example.com/a', 'https://example.com/b'].map(
      (loc) => ({ loc, sitemap: 'https://example.com/sitemap.xml' }),
    );
    const links = [
      { from: 'https://example.com/', to: 'https://example.com/a', nofollow: false, anchor: 'A' },
    ];
    const complete = run(
      [
        page('https://example.com/', { depth: 0 }),
        page('https://example.com/a'),
        page('https://example.com/b', { depth: null }),
      ],
      { links, sitemaps: { documents: sitemapDoc, urls, limited: false } },
    );
    const finding = complete.findings.find(
      (entry) => entry.code === 'TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS',
    );
    expect(finding?.confidence).toBe('high');
    expect(finding?.scope.affected.sample_urls).toEqual(['https://example.com/b']);
    expect(codes(complete)).not.toContain('TECH.ARCHITECTURE.NO_INTERNAL_INLINKS');
    expect(complete.data.link_graph.sitemap_inlinks?.state).toBe('confirmed_orphans');

    const partial = run([page('https://example.com/', { depth: 0 })], {
      links,
      sitemaps: { documents: sitemapDoc, urls, limited: false },
    });
    expect(codes(partial)).not.toContain('TECH.ARCHITECTURE.SITEMAP_URLS_WITHOUT_OBSERVED_INLINKS');
    expect(partial.data.link_graph.sitemap_inlinks).toMatchObject({
      state: 'observed_no_inlinks_in_measured_graph',
      without_observed_inlinks: 1,
    });
  });

  it('reports URL variants that resolve to the same document', () => {
    const analysis = run([
      page('https://example.com/a', { depth: 0 }),
      page('https://example.com/a/'),
    ]);
    expect(codes(analysis)).toContain('TECH.DUPLICATES.URL_VARIANTS');
  });

  it('ranks findings by severity and gives every finding a unique rank', () => {
    const analysis = run([
      page('https://example.com/a', { http_status: 500, raw: null }),
      page('https://example.com/b', {}, { meta_description: null }),
    ]);
    const ranks = analysis.findings.map((finding) => finding.priority.rank);

    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(ranks).size).toBe(ranks.length);
    expect(analysis.findings[0]?.severity).toBe('critical');
  });

  it('gives every finding and every fact at least one evidence id', () => {
    const analysis = run([
      page('https://example.com/a', { http_status: 404, raw: null }),
      page('https://example.com/b', {}, { title: null }),
    ]);

    for (const finding of analysis.findings) {
      expect(finding.evidence_ids.length).toBeGreaterThan(0);
      for (const fact of finding.facts) expect(fact.evidence_ids.length).toBeGreaterThan(0);
    }
  });
});
