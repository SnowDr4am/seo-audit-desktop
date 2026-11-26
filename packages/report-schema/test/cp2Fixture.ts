import type {
  AuditResult,
  Finding,
  ScreenshotArtifact,
  SiteIntelligenceData,
  TemplateCluster,
  TemplateFinding,
} from '../src/index.js';
import { cp1AuditResult, CP1_LONG_URL } from './cp1Fixture.js';
import type { TechnicalData } from '../src/index.js';

const PRESET_URLS = Array.from({ length: 6 }, (_, index) => `https://example.com/preset/p${index}`);
const ARTICLE_URLS = ['https://example.com/blog/a', 'https://example.com/blog/b', CP1_LONG_URL];

const templateFinding = (overrides: Partial<TemplateFinding>): TemplateFinding => ({
  template_id: 'tpl-preset',
  code: 'TECH.META.DESCRIPTION_MISSING',
  severity: 'medium',
  affected: 5,
  observed: 6,
  coverage: 0.833,
  kind: 'systemic',
  sample_urls: PRESET_URLS.slice(0, 3),
  ...overrides,
});

const presetTemplate = (): TemplateCluster => ({
  template_id: 'tpl-preset',
  fingerprint: 'tpl-preset',
  algorithm_version: 'fingerprint@1',
  label: '/preset/*',
  page_type: 'product',
  page_type_confidence: 0.94,
  page_type_reasons: ['schema.product', 'url.product_segment'],
  url_patterns: ['/preset/*'],
  coverage: { observed: 6, discovered: 153, ratio: 0.039, rendered: 1, screenshots: 1 },
  indexable: 6,
  depth: { min: 1, max: 2, avg: 1.4 },
  inlinks: { min: 1, max: 9, avg: 3.2 },
  outlinks: { min: 40, max: 46, avg: 44 },
  characteristics: [
    { key: 'layout', value: 'header › nav › main › section+ › footer' },
    { key: 'schema', value: 'BreadcrumbList, Product' },
  ],
  urls: PRESET_URLS,
  representatives: [
    {
      url: PRESET_URLS[0]!,
      reason_code: 'shortest_url',
      depth: 1,
      findings: 2,
      word_count: 330,
      screenshot_ref: 'screenshots/tpl-preset/p0.jpg',
    },
    {
      url: PRESET_URLS[3]!,
      reason_code: 'median_content',
      depth: 1,
      findings: 1,
      word_count: 336,
      screenshot_ref: null,
    },
  ],
  findings: [
    templateFinding({}),
    templateFinding({
      code: 'TECH.HEADINGS.H1_MISSING',
      affected: 1,
      coverage: 0.167,
      kind: 'exception',
      sample_urls: [PRESET_URLS[5]!],
    }),
  ],
  outliers: [{ url: PRESET_URLS[5]!, reason_codes: ['h1_count_differs'] }],
  evidence_ids: ['ev-http'],
});

const articleTemplate = (): TemplateCluster => ({
  template_id: 'tpl-article',
  fingerprint: 'tpl-article',
  algorithm_version: 'fingerprint@1',
  label: '/blog/*',
  page_type: 'article',
  page_type_confidence: 0.88,
  page_type_reasons: ['schema.article'],
  url_patterns: ['/blog/*'],
  coverage: { observed: 3, discovered: 227, ratio: 0.013, rendered: 0, screenshots: 0 },
  indexable: 3,
  depth: { min: 2, max: 3, avg: 2.3 },
  inlinks: { min: 0, max: 4, avg: 1.7 },
  outlinks: { min: 20, max: 30, avg: 25 },
  characteristics: [{ key: 'schema', value: 'BlogPosting' }],
  urls: ARTICLE_URLS,
  representatives: [
    {
      url: ARTICLE_URLS[0]!,
      reason_code: 'shortest_url',
      depth: 2,
      findings: 0,
      word_count: 1200,
      screenshot_ref: null,
    },
  ],
  findings: [],
  outliers: [],
  evidence_ids: [],
});

const screenshot = (): ScreenshotArtifact => ({
  ref: 'screenshots/tpl-preset/p0.jpg',
  url: PRESET_URLS[0]!,
  template_id: 'tpl-preset',
  page_type: 'product',
  captured_at: '2026-09-07T10:01:20.000Z',
  viewport: { width: 1280, height: 900 },
  format: 'jpeg',
  bytes: 60_000,
  render_state: 'rendered',
});

const siteIntelligence = (): SiteIntelligenceData => ({
  fingerprint_version: 'fingerprint@1',
  classification_version: 'classify@1',
  template_policy_version: 'templates@1',
  templates: [presetTemplate(), articleTemplate()],
  page_types: [
    { page_type: 'product', observed: 6, discovered: 153, indexable: 6, templates: 1 },
    { page_type: 'article', observed: 3, discovered: 227, indexable: 3, templates: 1 },
    { page_type: 'home', observed: 1, discovered: 1, indexable: 1, templates: 0 },
  ],
  coverage: { discovered: 573, observed: 40, rendered: 5, ratio: 0.07, sampled: true },
  architecture: {
    depth_histogram: { '0': 1, '1': 20, '2': 15, unlinked: 4 },
    sitemap_only_pages: 4,
    crawled_not_in_sitemap: 2,
    pages_without_inlinks: 3,
    by_page_type: [
      {
        page_type: 'product',
        observed: 6,
        avg_depth: 1.4,
        min_depth: 1,
        max_depth: 2,
        avg_inlinks: 3.2,
        avg_outlinks: 44,
        indexable: 6,
        sitemap_covered: 6,
      },
    ],
  },
  unclassified_urls: ['https://example.com/login'],
});

/** A CP2 audit with templates, a score and a screenshot reference — everything the UI renders. */
export const cp2AuditResult = (overrides: Partial<AuditResult> = {}): AuditResult => {
  const base = cp1AuditResult();

  const findings: Finding[] = base.findings.map((finding, index) =>
    index === 6
      ? {
          ...finding,
          scope: { ...finding.scope, type: 'template', template_id: 'tpl-preset' },
          systemic: true,
          template_breakdown: [templateFinding({})],
        }
      : index === 7
        ? {
            ...finding,
            template_breakdown: [
              templateFinding({
                code: 'TECH.HEADINGS.H1_MISSING',
                affected: 1,
                coverage: 0.167,
                kind: 'exception',
                sample_urls: [PRESET_URLS[5]!],
              }),
            ],
          }
        : finding,
  );

  const technical: TechnicalData = {
    ...base.technical.data!,
    hreflang: {
      ...base.technical.data!.hreflang,
      pages_with_hreflang: 4,
      entries: 12,
      languages: ['en', 'ru', 'x-default'],
      has_x_default: true,
      missing_self: ['https://example.com/lonely'],
      unverified: [
        {
          url: 'https://example.com/a',
          value: 'de',
          target: 'https://example.com/de',
          code: 'target_outside_crawl_scope',
        },
      ],
    },
    social: { ...base.technical.data!.social, pages_checked: 11, og_image_missing: 3 },
    images: { ...base.technical.data!.images, pages_checked: 11, images_total: 42, alt_missing: 7 },
    headings: {
      ...base.technical.data!.headings,
      pages_checked: 11,
      headings_total: 55,
      level_counts: { h1: 11, h2: 30, h3: 14 },
    },
    host: {
      checked: true,
      canonical_host: 'example.com',
      canonical_scheme: 'https',
      https_available: true,
      http_redirects_to_https: true,
      multiple_live_variants: false,
      variants: [
        {
          url: 'https://example.com/',
          status: 200,
          final_url: 'https://example.com/',
          redirects: 0,
          state: 'ok',
          error_code: null,
          redirect_chain: [],
        },
        {
          url: 'http://example.com/',
          status: 200,
          final_url: 'https://example.com/',
          redirects: 1,
          state: 'redirect',
          error_code: null,
          redirect_chain: [{ url: 'http://example.com/', status: 301 }],
        },
      ],
    },
    tls: {
      checked: true,
      valid: true,
      hostname_match: true,
      issuer: "Let's Encrypt",
      subject: 'example.com',
      valid_from: 'Aug 11 09:25:41 2026 GMT',
      valid_to: 'Nov  9 09:25:40 2026 GMT',
      days_until_expiry: 63,
      protocol: 'TLSv1.3',
      error_code: null,
    },
    external_links: {
      ...base.technical.data!.external_links,
      unique_urls: 12,
      checked: 12,
      budget: 25,
      ok: 10,
      redirect: 1,
      broken: 1,
    },
  };

  return {
    ...base,
    technical: { ...base.technical, data: technical },
    templates: { templates: [presetTemplate(), articleTemplate()] },
    site_intelligence: {
      status: 'ok',
      data: siteIntelligence(),
      stage: 'CLASSIFY',
      completed_at: '2026-09-07T10:01:25.000Z',
    },
    artifacts: { screenshots: [screenshot()] },
    findings,
    scores: {
      ...base.scores,
      version: 'technical-health@1',
      axes: {
        technical: {
          value: 84,
          status: 'partial',
          contributions: [
            {
              signal_code: 'TECH.META.DESCRIPTION_MISSING',
              raw: { severity: 'medium', affected: 5, total: 6 },
              normalized: 0.833,
              weight: 0.9,
              delta: -6.75,
              evidence_ids: ['ev-http'],
            },
          ],
        },
      },
    },
    ...overrides,
  };
};
