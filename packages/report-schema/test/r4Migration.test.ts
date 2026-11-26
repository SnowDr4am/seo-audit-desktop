import { describe, expect, it } from 'vitest';
import { parseStoredAuditResult, safeParseAuditResult, type AuditResult } from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const withSearch = (
  mutate: (data: NonNullable<AuditResult['search_intelligence']['data']>) => void,
): AuditResult => {
  const result = clone(cp3AuditResult());
  const data = result.search_intelligence.data;
  if (data === null) throw new Error('fixture has no search section');
  data.versions.serp_intent = 'serp_intent@1';
  mutate(data);
  return result;
};

const relation = (over: Record<string, unknown> = {}) => ({
  cluster_a_id: 'c_aaaaaaaaaaaa',
  cluster_b_id: 'c_zzzzzzzzzzzz',
  status: 'shared_intent' as const,
  confidence: 0.8,
  evidence: {
    queries_a: ['видео из фото'],
    queries_b: ['сделать видео из фото'],
    serp_checked_a: true,
    serp_checked_b: true,
    results_a: 10,
    results_b: 10,
    compared_results: 10,
    shared_urls: ['https://a.example/1', 'https://b.example/2', 'https://c.example/3'],
    shared_domains: ['a.example', 'b.example', 'c.example'],
    url_jaccard: 0.6,
    domain_jaccard: 0.6,
    page_type_agreement: 'unknown' as const,
    intent_a: 'tool_action' as const,
    intent_b: 'tool_action' as const,
    intent_agreement: 'agree' as const,
    provider: 'yandex',
    collected_at: '2026-09-14T00:00:00.000Z',
    blockers: [],
  },
  provider_evidence: null,
  recommendation: {
    action: 'keep_single_landing' as const,
    reason_codes: ['one_landing_serves_both'],
    landing_urls: [],
    primary_cluster_id: 'c_aaaaaaaaaaaa',
  },
  ...over,
});

/** A second cluster to pair the fixture's own against. */
const secondCluster = (data: NonNullable<AuditResult['search_intelligence']['data']>): void => {
  const first = data.clusters[0]!;
  data.clusters.push({
    ...clone(first),
    cluster_id: 'c_zzzzzzzzzzzz',
    label: 'ИИ фотосессия онлайн',
  });
  data.summary.clusters = data.clusters.length;
  data.summary.clusters_confirmed = data.clusters.length;
  data.summary.clusters_recommendation_eligible = data.clusters.length;
  if (data.coverage_score !== null) {
    data.coverage_score.clusters_total = data.clusters.length;
    data.coverage_score.clusters_scored = data.clusters.length;
  }
};

describe('R4 schema — the SERP intent layer', () => {
  it('migrates an older audit without inventing a single relation', () => {
    const stored = clone(cp3AuditResult()) as unknown as Record<string, unknown>;
    stored['schema_version'] = '1.17.0';

    const migrated = parseStoredAuditResult(stored);

    expect(migrated.schema_version).toBe('1.24.0');
    expect(migrated.search_intelligence.data?.intent_relations).toEqual([]);
    // The empty string is the whole point: an empty list under an empty version reads as
    // "no pair was ever compared", not as "this site's demand does not overlap".
    expect(migrated.search_intelligence.data?.versions.serp_intent).toBe('');
    expect(migrated.search_intelligence.data?.summary.shared_intent_pairs).toBe(0);
    expect(migrated.search_intelligence.data?.summary.separate_intent_pairs).toBe(0);
  });

  it('accepts a well-evidenced pair', () => {
    const result = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [relation()];
      data.summary.shared_intent_pairs = 1;
    });

    expect(safeParseAuditResult(result).ok).toBe(true);
  });

  it('refuses a relation that points at a cluster the audit does not hold', () => {
    const result = withSearch((data) => {
      data.intent_relations = [relation({ cluster_b_id: 'c_missing' })];
      data.summary.shared_intent_pairs = 1;
    });

    const parsed = safeParseAuditResult(result);
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed.ok ? [] : parsed.issues)).toContain('c_missing');
  });

  it('refuses a pair stored out of canonical order, and the same pair stored twice', () => {
    const reversed = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [
        relation({ cluster_a_id: 'c_zzzzzzzzzzzz', cluster_b_id: 'c_aaaaaaaaaaaa' }),
      ];
      data.summary.shared_intent_pairs = 1;
    });
    expect(safeParseAuditResult(reversed).ok).toBe(false);

    const twice = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [relation(), relation()];
      data.summary.shared_intent_pairs = 2;
    });
    const parsed = safeParseAuditResult(twice);
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed.ok ? [] : parsed.issues)).toContain('twice');
  });

  it('refuses shared intent stated on domain overlap alone', () => {
    const result = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [
        relation({
          evidence: {
            ...relation().evidence,
            shared_urls: [],
            shared_domains: ['a.example', 'b.example', 'c.example'],
            url_jaccard: 0,
            domain_jaccard: 1,
          },
        }),
      ];
      data.summary.shared_intent_pairs = 1;
    });

    const parsed = safeParseAuditResult(result);
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed.ok ? [] : parsed.issues)).toContain('shared ranking');
  });

  it('refuses a verdict — either verdict — over an unmeasured result page', () => {
    for (const status of ['shared_intent', 'separate_intent'] as const) {
      const result = withSearch((data) => {
        secondCluster(data);
        data.intent_relations = [
          relation({
            status,
            evidence: { ...relation().evidence, serp_checked_b: false, results_b: 0 },
          }),
        ];
        data.summary.shared_intent_pairs = status === 'shared_intent' ? 1 : 0;
        data.summary.separate_intent_pairs = status === 'separate_intent' ? 1 : 0;
      });
      expect(safeParseAuditResult(result).ok).toBe(false);
    }
  });

  it('refuses an unexplained refusal', () => {
    const result = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [
        relation({
          status: 'insufficient_serp_evidence',
          confidence: 0,
          recommendation: {
            action: 'insufficient_evidence',
            reason_codes: [],
            landing_urls: [],
            primary_cluster_id: null,
          },
        }),
      ];
      data.summary.shared_intent_pairs = 0;
      data.summary.insufficient_intent_pairs = 1;
    });

    const parsed = safeParseAuditResult(result);
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed.ok ? [] : parsed.issues)).toContain('blockers');
  });

  it('refuses a recommendation that acts on a pair with no evidence', () => {
    const result = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [
        relation({
          status: 'insufficient_serp_evidence',
          confidence: 0,
          evidence: { ...relation().evidence, blockers: ['serp_not_checked_b'] },
          recommendation: {
            action: 'merge_landings',
            reason_codes: ['two_landings_same_page_type'],
            landing_urls: [],
            primary_cluster_id: 'c_aaaaaaaaaaaa',
          },
        }),
      ];
      data.summary.insufficient_intent_pairs = 1;
    });

    expect(safeParseAuditResult(result).ok).toBe(false);
  });

  it('refuses a recommendation that names a page this audit never mapped', () => {
    const result = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [
        relation({
          recommendation: {
            action: 'merge_landings',
            reason_codes: ['two_landings_same_page_type'],
            landing_urls: ['https://target.example/nowhere'],
            primary_cluster_id: 'c_aaaaaaaaaaaa',
          },
        }),
      ];
      data.summary.shared_intent_pairs = 1;
    });

    const parsed = safeParseAuditResult(result);
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed.ok ? [] : parsed.issues)).toContain('nowhere');
  });

  it('refuses summary counters that disagree with the stored relations', () => {
    const result = withSearch((data) => {
      secondCluster(data);
      data.intent_relations = [relation()];
      data.summary.shared_intent_pairs = 0;
    });

    expect(safeParseAuditResult(result).ok).toBe(false);
  });

  it('still refuses observed cannibalization with no ranking URLs behind it', () => {
    const result = withSearch((data) => {
      data.cannibalization = [
        {
          cluster_id: data.clusters[0]!.cluster_id,
          kind: 'observed_cannibalization',
          urls: ['https://target.example/a', 'https://target.example/b'],
          reason_codes: ['close_mapping_scores'],
          score_gap: 0.01,
          ranking_urls: [],
        },
      ];
      data.intent_relations = [];
    });

    expect(safeParseAuditResult(result).ok).toBe(false);
  });
});
