import { describe, expect, it } from 'vitest';
import { clientActionsOf, type Finding, type SearchIndexCheck } from '../src/index.js';
import { finalAuditResult, findingOf } from './finalClientFixture.js';

const at = (code: string, id: string, overrides: Partial<Finding> = {}): Finding =>
  findingOf(code, {
    id,
    scope: {
      type: 'url',
      affected: { count: 1, total: 10, sample_urls: [`https://example.com/${id}`] },
    },
    ...overrides,
  });

describe('client actions follow the SEO order', () => {
  const result = finalAuditResult({
    findings: [
      at('PERFORMANCE.CLS.HIGH', 'cls', { severity: 'high' }),
      at('TECH.META.TITLE_TOO_LONG', 'title-long'),
      at('TRUST.SOCIAL_PROOF.NOT_FOUND', 'reviews'),
      at('CONTENT.VOLUME.BELOW_TOP', 'volume'),
      at('TECH.ARCHITECTURE.DEEP_PAGES', 'deep'),
      at('TECH.RENDER.CONTENT_ONLY_IN_DOM', 'render'),
    ],
  });
  const actions = clientActionsOf(result).actions;
  const byFinding = (id: string) =>
    actions.find((action) => action.source_finding_ids.includes(id))!;

  it('sorts by tier before severity or priority', () => {
    const order = ['render', 'deep', 'volume', 'reviews', 'title-long', 'cls'].map(
      (id) => byFinding(id).rank,
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(actions.map((action) => action.tier)).toEqual(
      [...actions.map((action) => action.tier)].sort((a, b) => a - b),
    );
  });

  it('schedules foundations now, demand to trust next, the rest later', () => {
    expect(byFinding('render').horizon).toBe('now');
    expect(byFinding('deep').horizon).toBe('now');
    expect(byFinding('volume').horizon).toBe('next');
    expect(byFinding('reviews').horizon).toBe('next');
    expect(byFinding('title-long').horizon).toBe('later');
  });

  it('keeps a lab-only speed defect in «Позже» whatever its severity', () => {
    expect(byFinding('cls').horizon).toBe('later');
  });

  it('lets poor field data bring speed forward to «Далее», no further', () => {
    const field = finalAuditResult({
      findings: [
        at('PERFORMANCE.LCP.SLOW', 'lcp', {
          severity: 'high',
          facts: [
            {
              kind: 'VERIFIED_FACT',
              code: 'performance.field_lcp_ms',
              value: 4200,
              measured_by: 'provider',
              evidence_ids: ['ev-1'],
            },
          ],
        }),
      ],
    });
    const lcp = clientActionsOf(field).actions.find((action) =>
      action.source_finding_ids.includes('lcp'),
    )!;
    expect(lcp.horizon).toBe('next');
  });
});

describe('content work is weighed by the page it lands on', () => {
  const LANDING = 'https://example.com/ru/landing';
  const ARTICLE = 'https://example.com/blog/article';
  const withTypes = (result: ReturnType<typeof finalAuditResult>) => {
    const template = result.page_inventory.pages[0]!;
    result.page_inventory.pages = [
      {
        ...template,
        url: LANDING,
        final_url: LANDING,
        normalized_url: LANDING,
        page_type: 'landing',
      },
      {
        ...template,
        url: ARTICLE,
        final_url: ARTICLE,
        normalized_url: ARTICLE,
        page_type: 'article',
      },
    ];
    return result;
  };

  it('splits one content finding into the landings first and the blog after', () => {
    const result = withTypes(
      finalAuditResult({
        findings: [
          at('CONTENT.VOLUME.BELOW_TOP', 'volume', {
            scope: {
              type: 'site',
              affected: { count: 2, total: 10, sample_urls: [ARTICLE, LANDING] },
            },
          }),
        ],
      }),
    );
    const actions = clientActionsOf(result).actions.filter((action) =>
      action.source_finding_ids.includes('volume'),
    );
    expect(actions.map((action) => action.urls)).toEqual([[LANDING], [ARTICLE]]);
    // The blog half is long-tail work: it waits behind price, seller and reviews.
    expect(actions.map((action) => action.tier)).toEqual([5, 7]);
    expect(actions[1]!.horizon).toBe('later');
  });

  it('puts a landing task above an article task on the same level', () => {
    const result = withTypes(
      finalAuditResult({
        findings: [
          at('CONTENT.QUESTIONS.NOT_ANSWERED', 'article-q', {
            scope: { type: 'url', affected: { count: 1, total: 10, sample_urls: [ARTICLE] } },
          }),
          at('CONTENT.STRUCTURE.NO_SUBHEADINGS', 'landing-h', {
            scope: { type: 'url', affected: { count: 1, total: 10, sample_urls: [LANDING] } },
          }),
        ],
      }),
    );
    const actions = clientActionsOf(result).actions;
    const rankOf = (id: string) =>
      actions.find((action) => action.source_finding_ids.includes(id))!.rank;
    expect(rankOf('landing-h')).toBeLessThan(rankOf('article-q'));
  });
});

describe('urgent work is read first and always now', () => {
  const index = (inIndex: number, siteTotal: number): SearchIndexCheck => ({
    status: 'checked',
    reason_code: null,
    checked_urls: 10,
    in_index_urls: inIndex,
    site_found_total: siteTotal,
    host_found_total: siteTotal,
    control_ok: true,
    collected_at: '2026-09-28T10:00:00.000Z',
    sample: [],
  });
  const withIndex = (check: SearchIndexCheck | null) => {
    const result = finalAuditResult({
      findings: [
        at('TECH.ANALYTICS.NOT_DETECTED', 'analytics'),
        at('TECH.HTTP.CLIENT_ERROR', 'broken'),
        at('TECH.CANONICAL.POINTS_TO_OTHER', 'canonical'),
        at('TECH.ARCHITECTURE.DEEP_PAGES', 'deep'),
        at('SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS', 'intent'),
        at('SEARCH.WORDING.SCRIPT_MISMATCH', 'wording'),
        at('SEARCH.LANDING.NO_DEMAND', 'no-demand'),
        at('CONTENT.VOLUME.BELOW_TOP', 'volume'),
      ],
    });
    result.search_intelligence.data!.index = check;
    const actions = clientActionsOf(result).actions;
    return (id: string) => actions.find((action) => action.source_finding_ids.includes(id))!;
  };

  it('marks a missing analytics tag urgent whatever the index says', () => {
    const byFinding = withIndex(null);
    expect(byFinding('analytics')).toMatchObject({
      urgent: true,
      urgency_reason: 'data_not_collected_retroactively',
      horizon: 'now',
      rank: 1,
    });
    expect(byFinding('canonical').urgent).toBe(false);
    expect(byFinding('intent').urgent).toBe(false);
    expect(byFinding('intent').horizon).toBe('next');
  });

  it('puts URL, canonical and wording work first while the site is not indexed', () => {
    const byFinding = withIndex(index(0, 0));
    for (const id of ['canonical', 'intent', 'wording', 'no-demand']) {
      expect(byFinding(id), id).toMatchObject({
        urgent: true,
        urgency_reason: 'window_before_indexing',
        horizon: 'now',
      });
    }
    // Neither the address nor the name of a page: no window to use.
    expect(byFinding('deep').urgent).toBe(false);
    expect(byFinding('volume').urgent).toBe(false);
    // A tier-1 fix is not a window task; it stays in the SEO order behind the urgent ones.
    expect(byFinding('broken').urgent).toBe(false);
    const urgentRanks = ['analytics', 'canonical', 'intent', 'wording', 'no-demand'].map(
      (id) => byFinding(id).rank,
    );
    const restRanks = ['broken', 'deep', 'volume'].map((id) => byFinding(id).rank);
    expect(Math.max(...urgentRanks)).toBeLessThan(Math.min(...restRanks));
    expect(byFinding('broken').rank).toBeLessThan(byFinding('deep').rank);
  });

  it('plans a wording mismatch as a demand-level Title and H1 task', () => {
    const wording = withIndex(null)('wording');
    expect(wording).toMatchObject({
      type: 'metadata',
      tier: 4,
      title_code: 'action_group.remediation.metadata_query_script',
      metadata: [],
      urgent: false,
    });
  });

  it('opens the window below 10 % of key pages in the index, and not at 20 %', () => {
    expect(withIndex(index(0, 5))('canonical').urgency_reason).toBe('window_before_indexing');
    expect(withIndex(index(2, 5))('canonical').urgent).toBe(false);
  });

  it('opens no window when the control query came back empty', () => {
    const silent = { ...index(0, 0), control_ok: false };
    expect(withIndex(silent)('canonical').urgent).toBe(false);
  });

  it('puts «get indexed» right after analytics and above the window tasks', () => {
    const result = finalAuditResult({
      findings: [
        at('TECH.CANONICAL.POINTS_TO_OTHER', 'canonical'),
        at('SEARCH.INDEX.NOT_INDEXED', 'not-indexed'),
        at('TECH.ANALYTICS.NOT_DETECTED', 'analytics'),
      ],
    });
    result.search_intelligence.data!.index = index(0, 0);
    const ids = clientActionsOf(result).actions.map((action) => action.source_finding_ids[0]);
    expect(ids).toEqual(['analytics', 'not-indexed', 'canonical']);
    const notIndexed = clientActionsOf(result).actions[1]!;
    expect(notIndexed).toMatchObject({
      urgent: true,
      urgency_reason: 'nothing_counts_until_indexed',
      horizon: 'now',
    });
  });
});
