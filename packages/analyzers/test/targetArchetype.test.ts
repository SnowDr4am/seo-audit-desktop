import { competitiveCeiling } from '@scanner/config';
import type { CompetitorPageProfile, SerpResultClassification } from '@scanner/report-schema';
import { describe, expect, it } from 'vitest';
import { inferTargetArchetype, unknownArchetype } from '../src/competitors/archetype.js';
import { qualifyCompetitors } from '../src/competitors/qualify.js';
import { buildSiteVocabulary } from '../src/search/relevance.js';

/**
 * Deliberately synthetic hosts. A test keyed on a real domain would be a domain rule wearing
 * a test's clothes: the rules under test know nothing about who anybody is, and neither does
 * the fixture (CP4 § 2).
 */
const TARGET = 'target.example';

const vocabulary = buildSiteVocabulary(
  [
    {
      id: 't1',
      label: 'вакансии и работа',
      normalized: 'вакансии и работа',
      sources: ['homepage_title'],
      source_pages: [`https://${TARGET}/`],
      source_templates: [],
      terms: ['вакансии', 'работа', 'резюме'],
      support: 4,
      confidence: 0.9,
    },
  ],
  ['вакансии в городе', 'работа резюме'],
);

const clusters = [
  { clusterId: 'c1', label: 'вакансии', intent: 'commercial', recommendationEligible: true },
  { clusterId: 'c2', label: 'работа', intent: 'transactional', recommendationEligible: true },
];

const classification = (
  overrides: Partial<SerpResultClassification> & Pick<SerpResultClassification, 'domain' | 'url'>,
): SerpResultClassification => ({
  version: 'serp_result_classification@2',
  rank: 3,
  kind: 'content',
  confidence: 0.8,
  signals: [],
  blockers: [],
  source: 'serp',
  query: 'вакансии работа',
  cluster_id: 'c1',
  ...overrides,
});

const qualify = (
  classifications: SerpResultClassification[],
  archetype: Parameters<typeof qualifyCompetitors>[0]['targetArchetype'],
) =>
  qualifyCompetitors({
    classifications,
    serpText: new Map(
      classifications.map((entry) => [entry.url, 'Вакансии и работа — резюме соискателей']),
    ),
    clusters,
    vocabulary,
    targetArchetype: archetype,
    maxCandidates: 20,
    maxQualified: 5,
  });

const archetype = (kind: 'product_business' | 'aggregator_marketplace' | 'content') => ({
  ...unknownArchetype('fixture'),
  kind,
  family:
    kind === 'aggregator_marketplace'
      ? ('listing' as const)
      : kind === 'content'
        ? ('publisher' as const)
        : ('product' as const),
  support: 0.8,
  pages_classified: 20,
  reasons: ['dominant_page_form'],
});

const profile = (
  url: string,
  overrides: Partial<CompetitorPageProfile> = {},
): CompetitorPageProfile => ({
  version: 'competitor_profile@2',
  url,
  domain: TARGET,
  is_target: true,
  role: 'other',
  cluster_id: null,
  query: null,
  rank: null,
  fetched_at: null,
  http_status: 200,
  from_rendered: false,
  title: 'Каталог товаров',
  h1: 'Каталог',
  headings: [],
  canonical: null,
  schema_types: [],
  page_type: 'unknown',
  page_type_confidence: 0,
  breadcrumbs: false,
  word_count: 400,
  text_chars: 2400,
  section_count: 4,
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
  image_count: 0,
  has_video: false,
  internal_link_count: 10,
  external_domain_count: 0,
  related_links: [],
  error_code: null,
  ...overrides,
});

describe('competitive_compatibility@1', () => {
  it('lets a marketplace be a peer of a marketplace and only presence next to a shop', () => {
    expect(competitiveCeiling('aggregator_marketplace', 'aggregator_marketplace')).toBe('direct');
    expect(competitiveCeiling('product_business', 'aggregator_marketplace')).toBe('presence');
  });

  it('lets a publisher be a peer of a publisher without doing so for a product site', () => {
    expect(competitiveCeiling('content', 'media')).toBe('direct');
    expect(competitiveCeiling('platform_tool', 'content')).toBe('content');
  });

  it('keeps an engine property and an off-topic result out whatever the target is', () => {
    for (const target of ['product_business', 'aggregator_marketplace', 'content', null] as const) {
      expect(competitiveCeiling(target, 'search_engine_owned')).toBe('presence');
      expect(competitiveCeiling(target, 'irrelevant')).toBe('presence');
    }
  });

  it('falls back to the pre-archetype rules when the target form is unknown', () => {
    expect(competitiveCeiling(null, 'product_business')).toBe('direct');
    expect(competitiveCeiling(null, 'aggregator_marketplace')).toBe('presence');
    expect(competitiveCeiling(null, 'content')).toBe('content');
  });
});

describe('target_archetype@1', () => {
  it('reads the dominant form off the site’s own pages', () => {
    const pages = [
      profile(`https://${TARGET}/`, {
        commercial: {
          public_pricing: { state: 'present', evidence: ['price_value'] },
          clear_primary_cta: { state: 'present', evidence: ['cta'] },
        },
      }),
      profile(`https://${TARGET}/catalog/`),
      profile(`https://${TARGET}/catalog/shoes`),
      profile(`https://${TARGET}/brands/`),
      profile(`https://${TARGET}/catalog/bags`),
    ];
    const verdict = inferTargetArchetype(pages);
    expect(verdict.kind).toBe('aggregator_marketplace');
    expect(verdict.family).toBe('listing');
    expect(verdict.reasons).toContain('dominant_page_form');
  });

  it('answers unknown rather than guessing when the pages disagree', () => {
    const pages = [
      profile(`https://${TARGET}/catalog/`),
      profile(`https://${TARGET}/catalog/bags`),
      profile(`https://${TARGET}/blog/kak-vybrat`),
      profile(`https://${TARGET}/blog/kak-nosit`),
      profile(`https://${TARGET}/pricing`),
      profile(`https://${TARGET}/forum/topic/1`),
    ];
    const verdict = inferTargetArchetype(pages);
    expect(verdict.kind).toBeNull();
    expect(verdict.reasons).toContain('pages_disagree_on_form');
  });

  it('answers unknown when too few pages were read to judge', () => {
    expect(inferTargetArchetype([profile(`https://${TARGET}/`)]).reasons).toContain(
      'too_few_pages_read',
    );
  });
});

describe('competitor_qualification@4 · target-relative forms', () => {
  const listingDomain = (domain: string): SerpResultClassification[] =>
    [1, 2, 3, 4].map((index) =>
      classification({
        domain,
        url: `https://${domain}/catalog/${index}`,
        kind: 'aggregator_marketplace',
        rank: index,
        cluster_id: index % 2 === 0 ? 'c2' : 'c1',
        confidence: 0.9,
      }),
    );

  it('lets a marketplace reach a product verdict when the audited site is a marketplace', () => {
    const [candidate] = qualify(
      listingDomain('board.example'),
      archetype('aggregator_marketplace'),
    );
    expect(candidate!.kind).toBe('adjacent_product_competitor');
    expect(candidate!.blockers).not.toContain('non_product_result_kind:aggregator_marketplace');
  });

  it('keeps the same marketplace at SERP presence when the audited site is a shop', () => {
    const [candidate] = qualify(listingDomain('board.example'), archetype('product_business'));
    expect(candidate!.kind).toBe('non_product_serp_presence');
    expect(candidate!.blockers).toContain('non_product_result_kind:aggregator_marketplace');
    expect(candidate!.qualified).toBe(false);
  });

  it('lets a publisher be a peer of a publisher', () => {
    const rows = [1, 2, 3, 4].map((index) =>
      classification({
        domain: 'magazine.example',
        url: `https://magazine.example/article/${index}`,
        rank: index,
        cluster_id: index % 2 === 0 ? 'c2' : 'c1',
      }),
    );
    expect(qualify(rows, archetype('content'))[0]!.kind).toBe('adjacent_product_competitor');
    expect(qualify(rows, archetype('product_business'))[0]!.kind).toBe('content_competitor');
  });

  it('does not settle a domain that ranks with several kinds of page', () => {
    // Four articles and five pages of another shape: the argmax is content, and it describes
    // the domain's pages rather than its business — so the front page has to decide.
    const rows = [
      ...[1, 2, 3, 4].map((index) =>
        classification({
          domain: 'mixed.example',
          url: `https://mixed.example/article/${index}`,
          rank: 10 + index,
        }),
      ),
      ...[1, 2, 3, 4, 5].map((index) =>
        classification({
          domain: 'mixed.example',
          url: `https://mixed.example/listing/${index}`,
          kind: 'unknown',
          confidence: 0,
          rank: index,
          cluster_id: 'c2',
        }),
      ),
    ];
    const [candidate] = qualify(rows, archetype('product_business'));
    expect(candidate!.blockers).toContain('mixed_result_forms:content');
    expect(candidate!.blockers).not.toContain('content_result_kind:content');
  });

  it('still settles a domain whose results are all of one form', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((index) =>
      classification({
        domain: 'onlyarticles.example',
        url: `https://onlyarticles.example/article/${index}`,
        rank: index,
        cluster_id: index % 2 === 0 ? 'c2' : 'c1',
      }),
    );
    const [candidate] = qualify(rows, archetype('product_business'));
    expect(candidate!.blockers).toContain('content_result_kind:content');
    expect(candidate!.kind).toBe('content_competitor');
  });

  it('does not let compatibility stand in for subject and business evidence', () => {
    // Same forms on both sides, and nothing else: a single appearance with no shared subject
    // is still not a competitor.
    const [candidate] = qualify(
      [
        classification({
          domain: 'other.example',
          url: 'https://other.example/catalog/1',
          kind: 'aggregator_marketplace',
          rank: 30,
        }),
      ],
      archetype('aggregator_marketplace'),
    );
    expect(candidate!.qualified).toBe(false);
    expect(candidate!.blockers).toContain('single_appearance');
  });

  it('leaves every verdict at the pre-archetype rules when the target form is unknown', () => {
    const [listing] = qualify(listingDomain('board.example'), unknownArchetype('not_measured'));
    expect(listing!.kind).toBe('non_product_serp_presence');
    expect(listing!.signals.some((signal) => signal.code === 'target_form_ceiling')).toBe(false);
  });
});
