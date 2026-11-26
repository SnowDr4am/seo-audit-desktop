import { describe, expect, it } from 'vitest';
import type { SearchBrandCheck, SearchIntelligenceData } from '@scanner/report-schema';
import { buildBrandFindings } from '../src/search/index.js';

const result = (rank: number, domain: string, own = false) => ({
  rank,
  url: `https://${domain}/`,
  domain,
  own,
});

const searchWith = (brand: SearchBrandCheck | null): SearchIntelligenceData =>
  ({ settings: { engine: 'yandex' }, brand }) as unknown as SearchIntelligenceData;

const input = (search: SearchIntelligenceData) => {
  let id = 0;
  return {
    search,
    seedUrl: 'https://lumee.example/',
    templates: [],
    nextId: () => `id${(id += 1)}`,
    generatedAt: '2026-09-28T10:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  };
};

const brandWith = (queries: SearchBrandCheck['queries']): SearchBrandCheck => ({
  label: 'lumee',
  collected_at: '2026-09-28T10:00:00.000Z',
  queries,
});

describe('brand findings', () => {
  it('names the namesakes shown above the site on its own name', () => {
    const { findings, evidence } = buildBrandFindings(
      input(
        searchWith(
          brandWith([
            {
              query: 'lumee',
              spelling: 'latin',
              own_rank: 6,
              depth_checked: 10,
              results: [
                result(1, 'lumee.namesake.example'),
                result(2, 'reviews.example'),
                result(3, 'shop.lumee-shop.example'),
                result(6, 'lumee.example', true),
              ],
            },
          ]),
        ),
      ),
    );
    expect(findings).toHaveLength(1);
    expect(evidence).toHaveLength(1);
    const finding = findings[0]!;
    expect(finding.code).toBe('SEARCH.BRAND.NOT_IN_TOP');
    expect(finding.scope.type).toBe('site');
    expect(finding.facts.map((fact) => [fact.code, fact.value])).toEqual([
      ['search.brand_query', { query: 'lumee', own_rank: 6, depth_checked: 10 }],
      ['search.brand_namesakes', ['lumee.namesake.example', 'shop.lumee-shop.example']],
    ]);
  });

  it('is silent when the site is in the first three on its name', () => {
    const { findings } = buildBrandFindings(
      input(
        searchWith(
          brandWith([
            {
              query: 'lumee',
              spelling: 'latin',
              own_rank: 2,
              depth_checked: 10,
              results: [result(1, 'lumee.namesake.example'), result(2, 'lumee.example', true)],
            },
          ]),
        ),
      ),
    );
    expect(findings).toEqual([]);
  });

  it('is silent when the site is absent but nobody else goes by its name', () => {
    const { findings } = buildBrandFindings(
      input(
        searchWith(
          brandWith([
            {
              query: 'lumee',
              spelling: 'latin',
              own_rank: null,
              depth_checked: 10,
              results: [result(1, 'lume.example'), result(2, 'bee.example')],
            },
          ]),
        ),
      ),
    );
    expect(findings).toEqual([]);
  });

  it('says nothing about a brand that was never asked', () => {
    expect(buildBrandFindings(input(searchWith(null))).findings).toEqual([]);
  });
});
