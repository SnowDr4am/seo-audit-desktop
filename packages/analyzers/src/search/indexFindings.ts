import {
  searchIndexVerdictOf,
  type Evidence,
  type Finding,
  type SearchIntelligenceData,
  type TemplateCluster,
  type VerifiedFact,
} from '@scanner/report-schema';
import { analyzerFact, createFindingEmitter } from '../content/emit.js';

export type IndexFindingInput = {
  search: SearchIntelligenceData;
  seedUrl: string;
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

/**
 * `SEARCH.INDEX.NOT_INDEXED` and `SEARCH.INDEX.PARTIAL`, read off the index check. Nothing is
 * stated when the check did not run or its control query came back empty: an engine that
 * answered nothing to everything is not an engine that holds nothing.
 *
 * When the site is not indexed, the result pages of its demand could not have shown it either,
 * so "not found in the checked Top" is carried here as a fact rather than as a second task.
 */
export function buildIndexFindings(input: IndexFindingInput): {
  findings: Finding[];
  evidence: Evidence[];
} {
  const index = input.search.index;
  const { verdict, share } = searchIndexVerdictOf(index);
  if (index === null || (verdict !== 'not_indexed' && verdict !== 'partial')) {
    return { findings: [], evidence: [] };
  }

  const id = input.nextId();
  const evidence: Evidence = {
    id,
    type: 'serp_result',
    source: `provider:${input.search.settings.engine}`,
    observed_at: index.collected_at ?? input.generatedAt,
    value: {
      check: 'search_index',
      checked_urls: index.checked_urls,
      in_index_urls: index.in_index_urls,
      site_found_total: index.site_found_total,
      host_found_total: index.host_found_total,
      control_ok: index.control_ok,
      sample: index.sample,
    },
  };

  const facts: VerifiedFact[] = [
    analyzerFact(
      'search.index_checked',
      {
        checked_urls: index.checked_urls,
        in_index_urls: index.in_index_urls,
        share: share === null ? null : Number(share.toFixed(3)),
        site_found_total: index.site_found_total,
        host_found_total: index.host_found_total,
      },
      [id],
    ),
  ];

  const serp = input.search.serp.filter((record) => record.results.length > 0);
  if (verdict === 'not_indexed' && serp.length > 0) {
    facts.push(
      analyzerFact(
        'search.visibility_not_found',
        {
          queries_checked: serp.length,
          queries_found: serp.filter((record) => record.best_rank !== null).length,
          depth_checked: Math.max(...serp.map((record) => record.depth_checked)),
        },
        [id],
      ),
    );
  }

  const missing = index.sample.filter((row) => !row.in_index).map((row) => row.url);
  const urls = missing.length > 0 ? missing : [input.seedUrl];

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: () => [id],
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => Math.max(index.checked_urls, urls.length),
  });
  emit(verdict === 'not_indexed' ? 'SEARCH.INDEX.NOT_INDEXED' : 'SEARCH.INDEX.PARTIAL', {
    urls,
    siteWide: verdict === 'not_indexed',
    confidence: 'high',
    facts,
    recommendation: {
      code: 'search.submit_for_indexing',
      params: { checked: index.checked_urls, in_index: index.in_index_urls },
    },
  });
  return { findings, evidence: findings.length === 0 ? [] : [evidence] };
}
