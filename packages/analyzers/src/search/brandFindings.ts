import { searchIndexPolicy } from '@scanner/config';
import type {
  Evidence,
  Finding,
  SearchIntelligenceData,
  TemplateCluster,
  VerifiedFact,
} from '@scanner/report-schema';
import { analyzerFact, createFindingEmitter } from '../content/emit.js';

export type BrandFindingInput = {
  search: SearchIntelligenceData;
  seedUrl: string;
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

/**
 * A domain that goes by the brand: `lumee.namesake.example` and `lumee-shop.example` for `lumee`, not `lume.example`.
 * Every label but the zone is read, so a shop on a builder's subdomain counts as well.
 */
const namesakeOf = (domain: string, label: string): boolean =>
  domain
    .toLowerCase()
    .split('.')
    .slice(0, -1)
    .some((part) => part.includes(label));

/**
 * `SEARCH.BRAND.NOT_IN_TOP`: on a query for its own name the site is below the first few
 * results, and among the results are other sites going by that name. The namesakes are what
 * make it a brand problem — without them the site is simply not shown yet, which the index
 * check and the visibility finding already say.
 */
export function buildBrandFindings(input: BrandFindingInput): {
  findings: Finding[];
  evidence: Evidence[];
} {
  const brand = input.search.brand;
  if (brand === null) return { findings: [], evidence: [] };

  const rows = brand.queries
    .filter((query) => query.results.length > 0)
    .filter((query) => query.own_rank === null || query.own_rank > searchIndexPolicy.brandTopRank)
    .map((query) => ({
      query,
      namesakes: query.results
        .filter((result) => !result.own && result.rank <= searchIndexPolicy.brandDepth)
        .filter((result) => namesakeOf(result.domain, brand.label)),
    }))
    .filter((row) => row.namesakes.length > 0);
  if (rows.length === 0) return { findings: [], evidence: [] };

  const id = input.nextId();
  const evidence: Evidence = {
    id,
    type: 'serp_result',
    source: `provider:${input.search.settings.engine}`,
    observed_at: brand.collected_at ?? input.generatedAt,
    value: {
      check: 'search_brand',
      label: brand.label,
      queries: rows.map((row) => ({
        query: row.query.query,
        own_rank: row.query.own_rank,
        depth_checked: row.query.depth_checked,
        namesakes: row.namesakes.map((result) => ({ rank: result.rank, domain: result.domain })),
      })),
    },
  };

  const namesakeDomains = [
    ...new Set(rows.flatMap((row) => row.namesakes.map((result) => result.domain))),
  ].sort();
  const facts: VerifiedFact[] = [
    ...rows.map((row) =>
      analyzerFact(
        'search.brand_query',
        {
          query: row.query.query,
          own_rank: row.query.own_rank,
          depth_checked: row.query.depth_checked,
        },
        [id],
      ),
    ),
    analyzerFact('search.brand_namesakes', namesakeDomains, [id]),
  ];

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: () => [id],
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => 1,
  });
  emit('SEARCH.BRAND.NOT_IN_TOP', {
    urls: [input.seedUrl],
    siteWide: true,
    confidence: 'high',
    facts,
    recommendation: {
      code: 'search.strengthen_brand_query',
      params: { brand: brand.label, namesakes: namesakeDomains.length },
    },
  });
  return { findings, evidence: findings.length === 0 ? [] : [evidence] };
}
