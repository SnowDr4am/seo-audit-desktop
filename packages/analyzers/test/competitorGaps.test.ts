import { describe, expect, it } from 'vitest';
import type {
  CompetitorCandidate,
  CompetitorPageProfile,
  FactorObservation,
} from '@scanner/report-schema';
import { buildCompetitiveGaps } from '../src/competitors/gaps.js';

const present: FactorObservation = { state: 'present', evidence: ['heading'] };
const absent: FactorObservation = { state: 'absent', evidence: [] };
const unknown: FactorObservation = { state: 'unknown', evidence: [] };

const profile = (
  overrides: Partial<CompetitorPageProfile> & Pick<CompetitorPageProfile, 'url' | 'domain'>,
): CompetitorPageProfile => ({
  version: 'competitor_profile@1',
  is_target: false,
  role: 'ranking',
  cluster_id: 'c1',
  query: 'аренда велосипеда',
  rank: 2,
  fetched_at: '2026-09-08T10:00:00.000Z',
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
  form_count: 0,
  image_count: 3,
  has_video: false,
  internal_link_count: 10,
  external_domain_count: 1,
  related_links: [],
  error_code: null,
  ...overrides,
});

const competitor = (domain: string): CompetitorCandidate => ({
  version: 'competitor_qualification@1',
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
});

const cluster = {
  clusterId: 'c1',
  label: 'аренда велосипеда',
  targetUrl: 'https://target.example/arenda',
  queries: ['аренда велосипеда'],
  landingMissing: false,
};

describe('content_gap@1 / commercial_gap@1 / trust_gap@1', () => {
  it('states a content gap with the denominator it was measured against', () => {
    const domains = ['a', 'b', 'c', 'd', 'e'];
    const competitorProfiles = domains.map((name, index) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        content: { requirements: index < 4 ? present : absent },
      }),
    );

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          content: { requirements: absent },
        }),
      ],
      competitorProfiles,
      competitors: domains.map((name) => competitor(`${name}.example`)),
    });

    const gap = gaps.find((entry) => entry.factor === 'requirements');
    expect(gap).toBeDefined();
    expect(gap?.competitor_present).toBe(4);
    expect(gap?.competitor_count).toBe(5);
    expect(gap?.dimension).toBe('content');
    expect(gap?.provenance.scope).toBe('ranking_page');
    expect(gap?.evidence_urls).toHaveLength(4);
    // 4 of 5 clears the high-prevalence bar and the sample is large enough to keep it there.
    expect(gap?.severity).toBe('high');
  });

  it('measures commercial and trust facts at the level of the business, not one page', () => {
    const domains = ['a', 'b', 'c'];
    const competitorProfiles = domains.flatMap((name) => [
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        commercial: { public_pricing: absent, legal_details: absent },
      }),
      profile({
        url: `https://${name}.example/pricing`,
        domain: `${name}.example`,
        role: 'pricing',
        cluster_id: null,
        commercial: { public_pricing: present, legal_details: present },
      }),
    ]);

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          commercial: { public_pricing: absent, legal_details: absent },
        }),
      ],
      competitorProfiles,
      competitors: domains.map((name) => competitor(`${name}.example`)),
    });

    const pricing = gaps.find((entry) => entry.factor === 'public_pricing');
    expect(pricing?.dimension).toBe('commercial');
    expect(pricing?.competitor_present).toBe(3);
    expect(pricing?.provenance.scope).toBe('domain');
    expect(pricing?.evidence_urls[0]).toContain('/pricing');

    const legal = gaps.find((entry) => entry.factor === 'legal_details');
    expect(legal?.dimension).toBe('trust');
  });

  it('drops a demoted domain from the business denominator and keeps its page in the other', () => {
    // `competing_tool_or_section` is what a domain becomes when its ranking page answers the
    // question and its own business turned out to be something else — a directory hosting
    // someone's product, a magazine writing about the market. Its page still competes for
    // the intent; reading a price off it would be reading the price of another market
    // (`competitor_qualification@4`).
    const domains = ['a', 'b', 'c'];
    const competitorProfiles = domains.flatMap((name) => [
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        content: { requirements: present },
        commercial: { public_pricing: absent },
      }),
      profile({
        url: `https://${name}.example/pricing`,
        domain: `${name}.example`,
        role: 'pricing',
        cluster_id: null,
        commercial: { public_pricing: present },
      }),
    ]);

    const competitors = domains.map((name) => competitor(`${name}.example`));
    competitors[0] = {
      ...competitors[0]!,
      kind: 'competing_tool_or_section',
      business_evidence: 'section_only',
      blockers: ['domain_subject_mismatch'],
    };

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          content: { requirements: absent },
          commercial: { public_pricing: absent },
        }),
      ],
      competitorProfiles,
      competitors,
    });

    const pricing = gaps.find((entry) => entry.factor === 'public_pricing');
    expect(pricing?.competitor_count).toBe(2);
    expect(pricing?.competitor_domains).not.toContain('a.example');

    const requirements = gaps.find((entry) => entry.factor === 'requirements');
    expect(requirements?.competitor_count).toBe(3);
    expect(requirements?.competitor_domains).toContain('a.example');
  });

  it('reports nothing when the audit could not read the site’s own page', () => {
    const domains = ['a', 'b', 'c'];
    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          content: { requirements: unknown },
          commercial: { public_pricing: unknown },
        }),
      ],
      competitorProfiles: domains.map((name) =>
        profile({
          url: `https://${name}.example/arenda`,
          domain: `${name}.example`,
          content: { requirements: present },
          commercial: { public_pricing: present },
        }),
      ),
      competitors: domains.map((name) => competitor(`${name}.example`)),
    });

    expect(gaps.some((gap) => gap.factor === 'requirements')).toBe(false);
    expect(gaps.some((gap) => gap.factor === 'public_pricing')).toBe(false);
  });

  it('refuses to call one competitor a pattern', () => {
    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          content: { requirements: absent },
        }),
      ],
      competitorProfiles: [
        profile({
          url: 'https://a.example/arenda',
          domain: 'a.example',
          content: { requirements: present },
        }),
      ],
      competitors: [competitor('a.example')],
    });

    expect(gaps.some((gap) => gap.factor === 'requirements')).toBe(false);
  });

  it('does not report a factor a minority of competitors have', () => {
    const domains = ['a', 'b', 'c', 'd'];
    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          content: { comparison: absent },
        }),
      ],
      competitorProfiles: domains.map((name, index) =>
        profile({
          url: `https://${name}.example/arenda`,
          domain: `${name}.example`,
          content: { comparison: index === 0 ? present : absent },
        }),
      ),
      competitors: domains.map((name) => competitor(`${name}.example`)),
    });

    expect(gaps.some((gap) => gap.factor === 'comparison')).toBe(false);
  });

  it('ignores a competitor that was never crawled', () => {
    const notCrawled = { ...competitor('a.example'), crawled: false };
    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
        }),
      ],
      competitorProfiles: [],
      competitors: [notCrawled],
    });

    expect(gaps).toEqual([]);
  });

  it('states a missing dedicated page as an intent gap, not a content one', () => {
    const domains = ['a', 'b', 'c'];
    const gaps = buildCompetitiveGaps({
      clusters: [{ ...cluster, targetUrl: null, landingMissing: true }],
      targetProfiles: [],
      competitorProfiles: domains.map((name) =>
        profile({ url: `https://${name}.example/arenda`, domain: `${name}.example` }),
      ),
      competitors: domains.map((name) => competitor(`${name}.example`)),
    });

    const intent = gaps.find((gap) => gap.dimension === 'intent');
    expect(intent?.factor).toBe('dedicated_landing');
    expect(intent?.competitor_present).toBe(3);
    expect(gaps.every((gap) => gap.dimension !== 'content')).toBe(true);
  });

  it('carries an explanation and recommendation code rather than a sentence', () => {
    const domains = ['a', 'b', 'c'];
    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [
        profile({
          url: 'https://target.example/arenda',
          domain: 'target.example',
          is_target: true,
          commercial: { public_pricing: absent },
        }),
      ],
      competitorProfiles: domains.map((name) =>
        profile({
          url: `https://${name}.example/arenda`,
          domain: `${name}.example`,
          commercial: { public_pricing: present },
        }),
      ),
      competitors: domains.map((name) => competitor(`${name}.example`)),
    });

    const gap = gaps.find((entry) => entry.factor === 'public_pricing');
    expect(gap?.explanation_code).toBe('gap.explanation.commercial');
    expect(gap?.recommendation_code).toBe('gap.recommendation.public_pricing');
    // No claim about rankings is expressible in this model at all.
    expect(Object.keys(gap ?? {})).not.toContain('ranking_impact');
  });
});

describe('content_gap@3 — comparison inside one page type (R5)', () => {
  const targetCard = (): CompetitorPageProfile =>
    profile({
      url: 'https://target.example/arenda',
      domain: 'target.example',
      is_target: true,
      page_type: 'product',
      page_type_confidence: 0.8,
      content: { requirements: absent },
    });

  it('counts the denominator inside the type when enough pages of it were read', () => {
    const cards = ['a', 'b', 'c'].map((name, index) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        page_type: 'product',
        content: { requirements: index < 2 ? present : absent },
      }),
    );
    // Two category pages that also rank. They are not cards and must stay out of the count.
    const listings = ['d', 'e'].map((name) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        page_type: 'category',
        content: { requirements: absent },
      }),
    );

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [targetCard()],
      competitorProfiles: [...cards, ...listings],
      competitors: ['a', 'b', 'c', 'd', 'e'].map((name) => competitor(`${name}.example`)),
    });

    const gap = gaps.find((entry) => entry.factor === 'requirements');
    expect(gap?.page_type).toBe('product');
    expect(gap?.provenance.page_type_scope).toBe('page_type');
    expect(gap?.competitor_count).toBe(3);
    expect(gap?.competitor_present).toBe(2);
  });

  it('falls back to every ranking page, and says so, when the type has too small a sample', () => {
    const oneCard = profile({
      url: 'https://a.example/arenda',
      domain: 'a.example',
      page_type: 'product',
      content: { requirements: present },
    });
    const listings = ['b', 'c', 'd'].map((name, index) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        page_type: 'category',
        content: { requirements: index < 2 ? present : absent },
      }),
    );

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [targetCard()],
      competitorProfiles: [oneCard, ...listings],
      competitors: ['a', 'b', 'c', 'd'].map((name) => competitor(`${name}.example`)),
    });

    const gap = gaps.find((entry) => entry.factor === 'requirements');
    expect(gap?.page_type).toBeNull();
    expect(gap?.provenance.page_type_scope).toBe('mixed');
    expect(gap?.competitor_count).toBe(4);
  });

  it('never states a same-type gap over fewer competitors than the threshold allows', () => {
    const cards = ['a', 'b'].map((name) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        page_type: 'product',
        content: { requirements: present },
      }),
    );

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [targetCard()],
      competitorProfiles: cards,
      competitors: ['a', 'b'].map((name) => competitor(`${name}.example`)),
    });

    for (const gap of gaps.filter((entry) => entry.page_type !== null)) {
      expect(gap.competitor_count).toBeGreaterThanOrEqual(2);
    }
  });

  it('leaves an unreadable competitor page out of the type it would have belonged to', () => {
    const cards = ['a', 'b', 'c'].map((name) =>
      profile({
        url: `https://${name}.example/arenda`,
        domain: `${name}.example`,
        page_type: 'product',
        content: { requirements: present },
      }),
    );
    const refused = profile({
      url: 'https://d.example/arenda',
      domain: 'd.example',
      page_type: 'product',
      text_chars: 0,
      error_code: 'HTTP_403',
      content: { requirements: unknown },
    });

    const gaps = buildCompetitiveGaps({
      clusters: [cluster],
      targetProfiles: [targetCard()],
      competitorProfiles: [...cards, refused],
      competitors: ['a', 'b', 'c', 'd'].map((name) => competitor(`${name}.example`)),
    });

    const gap = gaps.find((entry) => entry.factor === 'requirements');
    expect(gap?.competitor_count).toBe(3);
    expect(gap?.competitor_domains).not.toContain('d.example');
  });
});
