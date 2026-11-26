import { describe, expect, it } from 'vitest';
import type {
  CompetitiveGap,
  CompetitorCandidate,
  CompetitorPageProfile,
  FactorObservation,
} from '@scanner/report-schema';
import { buildCompetitiveGaps, dedupeCompetitiveGaps } from '../src/competitors/gaps.js';
import { isReadableProfile } from '../src/competitors/profile.js';

const present: FactorObservation = { state: 'present', evidence: ['heading'] };
const absent: FactorObservation = { state: 'absent', evidence: [] };

const profile = (
  overrides: Partial<CompetitorPageProfile> & Pick<CompetitorPageProfile, 'url' | 'domain'>,
): CompetitorPageProfile => ({
  version: 'competitor_profile@2',
  is_target: false,
  role: 'ranking',
  cluster_id: 'c1',
  query: 'аренда велосипеда',
  rank: 2,
  fetched_at: '2026-09-09T10:00:00.000Z',
  http_status: 200,
  from_rendered: false,
  title: 'Аренда',
  h1: 'Аренда',
  headings: [],
  canonical: null,
  schema_types: ['Product'],
  page_type: 'unknown',
  page_type_confidence: 0,
  breadcrumbs: true,
  word_count: 500,
  text_chars: 3000,
  section_count: 5,
  content_word_count: 0,
  content_lists: 0,
  content_tables: 0,
  geo: null,
  content: {},
  commercial: {},
  price_samples: [],
  primary_cta: null,
  rating_value: null,
  form_count: 1,
  image_count: 3,
  has_video: false,
  internal_link_count: 10,
  external_domain_count: 1,
  related_links: [],
  error_code: null,
  ...overrides,
});

const candidate = (
  domain: string,
  overrides: Partial<CompetitorCandidate> = {},
): CompetitorCandidate => ({
  version: 'competitor_qualification@2',
  domain,
  kind: 'direct_product_competitor',
  result_kind: 'product_business',
  qualified: true,
  confidence: 0.8,
  score: 8,
  signals: [],
  blockers: [],
  cluster_ids: ['c1'],
  queries: ['аренда велосипеда'],
  ranking_urls: [`https://${domain}/arenda`],
  appearances: 3,
  best_rank: 2,
  avg_rank: 3,
  visibility_proxy: 0.8,
  crawled: true,
  evidence_state: 'confirmed',
  business_evidence: 'confirmed',
  comparable: true,
  pages_fetched: 2,
  pages_failed: 0,
  skip_reason: null,
  ...overrides,
});

const cluster = {
  clusterId: 'c1',
  label: 'аренда велосипеда',
  targetUrl: 'https://target.example/arenda',
  queries: ['аренда велосипеда'],
  landingMissing: false,
};

const targetProfile = (overrides: Partial<CompetitorPageProfile> = {}): CompetitorPageProfile =>
  profile({
    url: 'https://target.example/arenda',
    domain: 'target.example',
    is_target: true,
    ...overrides,
  });

describe('inaccessible candidates stay out of every denominator', () => {
  it('does not count a domain that refused the request as one lacking the factor', () => {
    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [targetProfile({ commercial: { public_pricing: absent } })],
      competitorProfiles: [
        profile({
          url: 'https://a.example/arenda',
          domain: 'a.example',
          commercial: { public_pricing: present },
        }),
        profile({
          url: 'https://b.example/arenda',
          domain: 'b.example',
          commercial: { public_pricing: present },
        }),
      ],
      competitors: [
        candidate('a.example'),
        candidate('b.example'),
        candidate('locked.example', {
          evidence_state: 'inaccessible',
          comparable: false,
          crawled: false,
          pages_fetched: 0,
          pages_failed: 1,
        }),
      ],
    });

    const pricing = gaps.find((gap) => gap.factor === 'public_pricing');
    expect(pricing?.competitor_count).toBe(2);
    expect(pricing?.competitor_present).toBe(2);
    expect(pricing?.competitor_domains).not.toContain('locked.example');
  });

  it('ignores an unreadable page even when a profile for it exists', () => {
    const empty = profile({
      url: 'https://spa.example/arenda',
      domain: 'spa.example',
      text_chars: 12,
      word_count: 2,
      content: {},
      commercial: {},
    });
    expect(isReadableProfile(empty)).toBe(false);

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [targetProfile({ content: { requirements: absent } })],
      competitorProfiles: [
        profile({
          url: 'https://a.example/arenda',
          domain: 'a.example',
          content: { requirements: present },
        }),
        profile({
          url: 'https://b.example/arenda',
          domain: 'b.example',
          content: { requirements: present },
        }),
        empty,
      ],
      competitors: [candidate('a.example'), candidate('b.example'), candidate('spa.example')],
    });

    const requirements = gaps.find((gap) => gap.factor === 'requirements');
    expect(requirements?.competitor_count).toBe(2);
  });
});

describe('a competing section is compared on the page, not on the business', () => {
  it('counts a section competitor for content and leaves it out of commercial factors', () => {
    const competitors = [
      candidate('a.example'),
      candidate('b.example'),
      candidate('lexicon.example', {
        kind: 'competing_tool_or_section',
        business_evidence: 'section_only',
        result_kind: 'platform_tool',
      }),
    ];
    const competitorProfiles = ['a', 'b', 'lexicon'].map((name) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        content: { requirements: present },
        commercial: { public_pricing: present },
      }),
    );

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        targetProfile({
          content: { requirements: absent },
          commercial: { public_pricing: absent },
        }),
      ],
      competitorProfiles,
      competitors,
    });

    // The tool page really is one of the pages answering this intent.
    expect(gaps.find((gap) => gap.factor === 'requirements')?.competitor_count).toBe(3);
    // Its owner's price list is about a different business, so it is not counted here.
    const pricing = gaps.find((gap) => gap.factor === 'public_pricing');
    expect(pricing?.competitor_count).toBe(2);
    expect(pricing?.competitor_domains).not.toContain('lexicon.example');
  });
});

describe('structured gap dedup', () => {
  const domainGap = (clusterId: string, label: string, count: number): CompetitiveGap => ({
    id: `${clusterId}:trust:contacts_support`,
    code: 'COMPETITIVE_GAP_TRUST_CONTACTS_SUPPORT',
    version: 'trust_gap@2',
    cluster_id: clusterId,
    cluster_label: label,
    cluster_ids: [clusterId],
    cluster_labels: [label],
    target_url: null,
    page_type: null,
    dimension: 'trust',
    factor: 'contacts_support',
    target_state: 'absent',
    competitor_present: count,
    competitor_count: count,
    competitor_prevalence: 1,
    evidence_urls: [`https://${label}.example/contacts`],
    competitor_domains: [`${label}.example`],
    confidence: 0.8,
    severity: count >= 3 ? 'high' : 'medium',
    explanation_code: 'gap.explanation.trust',
    recommendation_code: 'gap.recommendation.contacts_support',
    provenance: {
      model_version: 'trust_gap@2',
      queries: [`${label} запрос`],
      scope: 'domain',
      merged_observations: 1,
      page_type_scope: 'mixed',
    },
  });

  it('states one observation once and keeps every cluster it was measured on', () => {
    const merged = dedupeCompetitiveGaps([
      domainGap('c1', 'alpha', 5),
      domainGap('c2', 'beta', 3),
      domainGap('c3', 'gamma', 2),
    ]);

    expect(merged).toHaveLength(1);
    const gap = merged[0]!;
    expect(gap.cluster_ids).toEqual(['c1', 'c2', 'c3']);
    expect(gap.cluster_labels).toEqual(['alpha', 'beta', 'gamma']);
    expect(gap.provenance.merged_observations).toBe(3);
    // The widest true statement wins; counts are never summed across overlapping sets.
    expect(gap.competitor_count).toBe(5);
    expect(gap.competitor_present).toBe(5);
    expect(gap.severity).toBe('high');
    expect(gap.provenance.queries).toEqual(['alpha запрос', 'beta запрос', 'gamma запрос']);
  });

  it('keeps a page-level factor on two different landings apart', () => {
    const pageGap = (clusterId: string, label: string, targetUrl: string): CompetitiveGap => ({
      ...domainGap(clusterId, label, 3),
      dimension: 'content',
      factor: 'requirements',
      target_url: targetUrl,
      provenance: { ...domainGap(clusterId, label, 3).provenance, scope: 'ranking_page' },
    });
    const merged = dedupeCompetitiveGaps([
      pageGap('c1', 'alpha', 'https://target.example/a'),
      pageGap('c2', 'beta', 'https://target.example/b'),
    ]);
    expect(merged).toHaveLength(2);
  });

  it('states a site-wide factor once, whatever landing each cluster mapped to', () => {
    // "The site has no contacts page" is one fact. Which landing a cluster happened to map to
    // is not part of it, so it must not split the observation into three.
    const merged = dedupeCompetitiveGaps([
      { ...domainGap('c1', 'alpha', 4), target_url: null },
      { ...domainGap('c2', 'beta', 3), target_url: 'https://target.example/a' },
      { ...domainGap('c3', 'gamma', 2), target_url: 'https://target.example/b' },
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.target_url).toBeNull();
    expect(merged[0]?.competitor_count).toBe(4);
    expect(merged[0]?.cluster_ids).toEqual(['c1', 'c2', 'c3']);
  });

  it('merges the repeated per-cluster intent gap into one fact about the site', () => {
    const gaps = buildCompetitiveGaps({
      clusters: [
        { ...cluster, clusterId: 'c1', targetUrl: null, landingMissing: true },
        {
          ...cluster,
          clusterId: 'c2',
          label: 'велосипед на сутки',
          targetUrl: null,
          landingMissing: true,
        },
      ],
      targetProfiles: [],
      competitorProfiles: ['a', 'b'].flatMap((name) => [
        profile({ url: `https://${name}.example/arenda`, domain: `${name}.example` }),
        profile({
          url: `https://${name}.example/arenda`,
          domain: `${name}.example`,
          cluster_id: 'c2',
        }),
      ]),
      competitors: [
        candidate('a.example', { cluster_ids: ['c1', 'c2'] }),
        candidate('b.example', { cluster_ids: ['c1', 'c2'] }),
      ],
    });

    const intent = gaps.filter((gap) => gap.factor === 'dedicated_landing');
    expect(intent).toHaveLength(1);
    expect(intent[0]?.cluster_ids).toEqual(['c1', 'c2']);
  });
});
