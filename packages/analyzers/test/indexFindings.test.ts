import { describe, expect, it } from 'vitest';
import type { SearchIndexCheck, SearchIntelligenceData } from '@scanner/report-schema';
import { buildIndexFindings, buildVisibilityFindings } from '../src/search/index.js';

const checked = (overrides: Partial<SearchIndexCheck>): SearchIndexCheck => ({
  status: 'checked',
  reason_code: null,
  checked_urls: 4,
  in_index_urls: 0,
  site_found_total: 0,
  host_found_total: 0,
  control_ok: true,
  collected_at: '2026-09-28T10:00:00.000Z',
  sample: [
    { url: 'https://example.com/', in_index: false },
    { url: 'https://example.com/pricing', in_index: false },
    { url: 'https://example.com/ozhivit-foto', in_index: false },
    { url: 'https://example.com/restavraciya-foto', in_index: false },
  ],
  ...overrides,
});

/** Twelve confirmed result pages where the site was found in none. */
const searchWith = (index: SearchIndexCheck | null): SearchIntelligenceData =>
  ({
    settings: { engine: 'yandex' },
    index,
    serp_run: { status: 'measured' },
    clusters: [
      {
        cluster_id: 'c1',
        relevance: { status: 'confirmed' },
        landing: { status: 'primary', primary_url: 'https://example.com/ozhivit-foto' },
      },
    ],
    serp: Array.from({ length: 12 }, (_, position) => ({
      query: `запрос ${position}`,
      cluster_id: 'c1',
      engine: 'yandex',
      collected_at: '2026-09-28T10:00:00.000Z',
      depth_checked: 50,
      results: [{ rank: 1, url: 'https://other.example/', domain: 'other.example' }],
      best_rank: null,
    })),
  }) as unknown as SearchIntelligenceData;

const input = (search: SearchIntelligenceData) => {
  let id = 0;
  return {
    search,
    seedUrl: 'https://example.com/',
    templates: [],
    nextId: () => `id${(id += 1)}`,
    generatedAt: '2026-09-28T10:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  };
};

describe('index findings', () => {
  it('states the site is not indexed only when the control query answered', () => {
    const { findings, evidence } = buildIndexFindings(input(searchWith(checked({}))));
    expect(findings.map((finding) => finding.code)).toEqual(['SEARCH.INDEX.NOT_INDEXED']);
    const finding = findings[0]!;
    expect(finding.severity).toBe('critical');
    expect(finding.impact.estimate).toBe('high');
    expect(finding.facts[0]).toMatchObject({
      code: 'search.index_checked',
      value: { checked_urls: 4, in_index_urls: 0, site_found_total: 0, host_found_total: 0 },
      evidence_ids: [evidence[0]!.id],
    });
    // The result pages that could not have shown the site are a fact of this card, not a task.
    expect(finding.facts[1]).toMatchObject({
      code: 'search.visibility_not_found',
      value: { queries_checked: 12, queries_found: 0 },
    });

    const silent = buildIndexFindings(input(searchWith(checked({ control_ok: false }))));
    expect(silent.findings).toEqual([]);
  });

  it('calls a site with under 80 % of its key pages indexed partial', () => {
    const sample = checked({}).sample.map((row, position) => ({
      ...row,
      in_index: position === 0,
    }));
    const { findings } = buildIndexFindings(
      input(searchWith(checked({ in_index_urls: 1, site_found_total: 3, sample }))),
    );
    expect(findings.map((finding) => finding.code)).toEqual(['SEARCH.INDEX.PARTIAL']);
    expect(findings[0]!.severity).toBe('high');
    expect(findings[0]!.scope.affected.sample_urls).not.toContain('https://example.com/');
  });

  it('says nothing about a site with most of its key pages indexed, or never checked', () => {
    const sample = checked({}).sample.map((row) => ({ ...row, in_index: true }));
    expect(
      buildIndexFindings(
        input(searchWith(checked({ in_index_urls: 4, site_found_total: 40, sample }))),
      ).findings,
    ).toEqual([]);
    expect(buildIndexFindings(input(searchWith(null))).findings).toEqual([]);
  });

  it('drops the visibility finding once the site is known to be absent from the index', () => {
    expect(buildVisibilityFindings(input(searchWith(null))).findings).toHaveLength(1);
    expect(buildVisibilityFindings(input(searchWith(checked({})))).findings).toEqual([]);
  });

  it('stops asking for an index check the audit already made', () => {
    const sample = checked({}).sample.map((row) => ({ ...row, in_index: true }));
    const indexed = checked({ in_index_urls: 4, site_found_total: 40, sample });
    const codes = (index: SearchIndexCheck | null) =>
      buildVisibilityFindings(input(searchWith(index))).findings.map((finding) => finding.code);
    expect(codes(indexed)).toEqual(['SEARCH.VISIBILITY.INDEXED_NOT_RANKING']);
    expect(codes(null)).toEqual(['SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP']);
  });

  it('counts half of the key pages out of the index as a partial index', () => {
    const sample = checked({}).sample.map((row, position) => ({ ...row, in_index: position < 2 }));
    const { findings } = buildIndexFindings(
      input(searchWith(checked({ in_index_urls: 2, site_found_total: 10, sample }))),
    );
    expect(findings.map((finding) => finding.code)).toEqual(['SEARCH.INDEX.PARTIAL']);
  });
});
