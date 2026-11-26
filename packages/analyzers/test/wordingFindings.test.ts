import { describe, expect, it } from 'vitest';
import type { PageRecord, SearchIntelligenceData } from '@scanner/report-schema';
import { buildWordingFindings } from '../src/search/index.js';

const LANDING = 'https://demo.example/ru/ai-fotosessiya';

const pageWith = (title: string, h1: string): PageRecord =>
  ({
    normalized_url: LANDING,
    raw: { title, h1, h1s: [h1] },
    rendered: null,
  }) as unknown as PageRecord;

const searchWith = (
  head: string,
  keywords: { query: string; frequency: number }[],
  status = 'confirmed',
): SearchIntelligenceData =>
  ({
    keywords,
    clusters: [
      {
        cluster_id: 'c1',
        label: head,
        primary_keyword: head,
        relevance: { status },
        demand: { primary_query_frequency: keywords[0]?.frequency ?? 0 },
        landing: { status: 'primary', primary_url: LANDING },
      },
    ],
  }) as unknown as SearchIntelligenceData;

const run = (search: SearchIntelligenceData, page: PageRecord) => {
  let id = 0;
  return buildWordingFindings({
    search,
    pages: [page],
    templates: [],
    nextId: () => `id${(id += 1)}`,
    generatedAt: '2026-09-28T10:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
};

describe('wording findings', () => {
  it('flags a Latin «AI» title under a Cyrillic «ии» query, with both frequencies', () => {
    const { findings, evidence } = run(
      searchWith('ии фотосессия', [
        { query: 'ии фотосессия', frequency: 46770 },
        { query: 'ai фотосессия', frequency: 643 },
      ]),
      pageWith('AI фотосессия онлайн', 'AI-фотосессия по одному фото'),
    );
    expect(findings).toHaveLength(1);
    expect(evidence).toHaveLength(1);
    const finding = findings[0]!;
    expect(finding.code).toBe('SEARCH.WORDING.SCRIPT_MISMATCH');
    expect(finding.scope.affected.sample_urls).toEqual([LANDING]);
    expect(finding.facts.map((fact) => [fact.code, fact.value])).toEqual([
      [
        'search.wording_script_mismatch',
        {
          url: LANDING,
          query: 'ии фотосессия',
          query_form: 'ии',
          page_form: 'ai',
          fields: ['title', 'h1'],
        },
      ],
      [
        'search.wording_form_demand',
        {
          query: 'ии фотосессия',
          frequency: 46770,
          alternative: 'ai фотосессия',
          alternative_frequency: 643,
        },
      ],
    ]);
  });

  it('is silent when the query spelling is already in the title', () => {
    const { findings } = run(
      searchWith('ии фотосессия', [{ query: 'ии фотосессия', frequency: 46770 }]),
      pageWith('ИИ фотосессия — AI photo', 'AI фотосессия'),
    );
    expect(findings).toEqual([]);
  });

  it('is silent when the page spelling is the bigger demand', () => {
    const { findings } = run(
      searchWith('ии фотосессия', [
        { query: 'ии фотосессия', frequency: 500 },
        { query: 'ai фотосессия', frequency: 9000 },
      ]),
      pageWith('AI фотосессия', 'AI фотосессия'),
    );
    expect(findings).toEqual([]);
  });

  it('reads only confirmed clusters', () => {
    const { findings } = run(
      searchWith('ии фотосессия', [{ query: 'ии фотосессия', frequency: 46770 }], 'ambiguous'),
      pageWith('AI фотосессия', 'AI фотосессия'),
    );
    expect(findings).toEqual([]);
  });

  it('reads «photo» against «фото» the same way', () => {
    const { findings } = run(
      searchWith('оживить фото', [{ query: 'оживить фото', frequency: 12000 }]),
      pageWith('Оживить photo онлайн', 'Оживить старое photo'),
    );
    expect(findings.map((finding) => finding.code)).toEqual(['SEARCH.WORDING.SCRIPT_MISMATCH']);
  });
});
