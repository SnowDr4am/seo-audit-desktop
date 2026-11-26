import { describe, expect, it } from 'vitest';
import type { PageRecord, SearchIntelligenceData } from '@scanner/report-schema';
import { buildLandingDemandFindings } from '../src/search/index.js';

const HOST = 'https://demo.example';

const page = (path: string, pageType = 'landing'): PageRecord =>
  ({
    normalized_url: `${HOST}${path}`,
    http_status: 200,
    error_code: null,
    page_type: pageType,
    indexable: { value: true },
  }) as unknown as PageRecord;

const cluster = (
  id: string,
  frequency: number,
  landing: string | null,
  overrides: Record<string, unknown> = {},
) => ({
  cluster_id: id,
  label: id,
  primary_keyword: id,
  relevance: { status: 'confirmed', recommendation_eligible: true },
  demand: { primary_query_frequency: frequency },
  landing:
    landing === null
      ? { status: 'no_confident_landing', primary_url: null, secondary_urls: [] }
      : { status: 'primary', primary_url: `${HOST}${landing}`, secondary_urls: [] },
  cannibalization: null,
  ...overrides,
});

const searchWith = (clusters: unknown[]): SearchIntelligenceData =>
  ({
    settings: { engine: 'yandex' },
    freshness: { collected_at: '2026-09-28T10:00:00.000Z' },
    clusters,
  }) as unknown as SearchIntelligenceData;

const run = (search: SearchIntelligenceData, pages: PageRecord[]) => {
  let id = 0;
  return buildLandingDemandFindings({
    search,
    pages,
    templates: [],
    nextId: () => `id${(id += 1)}`,
    generatedAt: '2026-09-28T10:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
};

describe('landings without demand', () => {
  it('names a landing nobody searches for and the unserved demand next to it', () => {
    const { findings } = run(
      searchWith([
        cluster('ии фотосессия', 46770, '/ru/ai-fotosessiya'),
        cluster('пенная ванна фото', 120, '/ru/pennaya-vanna'),
        cluster('оживить фото', 12000, null),
      ]),
      [
        page('/ru/ai-fotosessiya'),
        page('/ru/pennaya-vanna'),
        page('/ru/kosmicheskij-portret'),
        page('/blog/post', 'article'),
        page('/ru/random', 'article'),
      ],
    );
    expect(findings).toHaveLength(1);
    const finding = findings[0]!;
    expect(finding.code).toBe('SEARCH.LANDING.NO_DEMAND');
    expect(finding.scope.affected.sample_urls).toEqual([
      `${HOST}/ru/kosmicheskij-portret`,
      `${HOST}/ru/pennaya-vanna`,
    ]);
    const values = finding.facts.map((fact) => [fact.code, fact.value]);
    expect(values).toContainEqual([
      'search.landing_without_demand',
      {
        url: `${HOST}/ru/pennaya-vanna`,
        reason: 'low_demand',
        clusters: [{ query: 'пенная ванна фото', frequency: 120 }],
        min_demand: 300,
      },
    ]);
    expect(values).toContainEqual([
      'search.landing_neighbour_demand',
      [{ query: 'оживить фото', frequency: 12000 }],
    ]);
  });

  it('leaves a page another cluster still names as a candidate to the overlap decision', () => {
    const { findings } = run(
      searchWith([
        cluster('ии фотосессия', 46770, '/ru/ai-fotosessiya', {
          cannibalization: { urls: [`${HOST}/ru/ai-fotosessiya`, `${HOST}/ru/ai-photo`] },
        }),
      ]),
      [page('/ru/ai-fotosessiya'), page('/ru/ai-photo')],
    );
    expect(findings).toEqual([]);
  });

  it('does not call demandless a page whose Title names a live query the mapping left open', () => {
    const named = {
      ...page('/ru/ozhivit-foto'),
      raw: { title: 'Оживить фото онлайн', h1: null },
    } as unknown as PageRecord;
    const { findings } = run(
      searchWith([
        cluster('ии фотосессия', 46770, '/ru/ai-fotosessiya'),
        cluster('оживить фото', 12000, null),
      ]),
      [page('/ru/ai-fotosessiya'), named],
    );
    expect(findings).toEqual([]);
  });

  it('says nothing when no confirmed cluster found a landing at all', () => {
    const { findings } = run(searchWith([cluster('оживить фото', 12000, null)]), [
      page('/ru/ozhivit-foto'),
    ]);
    expect(findings).toEqual([]);
  });
});
