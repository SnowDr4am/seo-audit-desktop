import type {
  Evidence,
  Finding,
  SerpIntentRelation,
  TemplateCluster,
  VerifiedFact,
} from '@scanner/report-schema';
import { createFindingEmitter } from '../content/emit.js';

/**
 * R4 findings. Three codes, one per decision the page-architecture layer reached — and none
 * for the two states that ask nobody to do anything (`keep_single_landing`, and a pair whose
 * landings are already separate). A finding is a piece of work; a relation that confirms the
 * current structure is correct is a reassurance, and putting it in the plan of work would give
 * a content editor a task whose completion condition is "change nothing".
 *
 * Every finding stands on the relation's own evidence, quoted as an `Evidence` row: the shared
 * result URLs and the two ratios. A reader who disagrees with "one intent" can open the
 * appendix and look at the result pages it was read off.
 */
export type SerpIntentFindingsInput = {
  relations: SerpIntentRelation[];
  /** Label per cluster id, so the finding can name the demand in the reader's words. */
  labelOf: (clusterId: string) => string;
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
  /** Clusters the audit holds — the denominator every `affected` count is stated against. */
  clusterCount: number;
};

export function buildSerpIntentFindings(input: SerpIntentFindingsInput): {
  findings: Finding[];
  evidence: Evidence[];
} {
  const evidence: Evidence[] = [];
  const evidenceByUrl = new Map<string, string[]>();

  const note = (url: string, id: string): void => {
    evidenceByUrl.set(url, [...(evidenceByUrl.get(url) ?? []), id]);
  };

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: (url) => evidenceByUrl.get(url) ?? [],
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => Math.max(1, input.clusterCount),
  });

  const analyzerFactOf = (code: string, value: unknown, ids: string[]): VerifiedFact => ({
    kind: 'VERIFIED_FACT',
    code,
    value,
    // `analyzer`, not `provider`: the SERP rows are the provider's, but the overlap between
    // two of them is arithmetic this audit did.
    measured_by: 'analyzer',
    evidence_ids: ids,
  });

  for (const relation of input.relations) {
    const action = relation.recommendation.action;
    if (
      action !== 'merge_landings' &&
      action !== 'separate_landings' &&
      action !== 'clarify_targeting'
    ) {
      continue;
    }
    if (
      action === 'separate_landings' &&
      !relation.recommendation.reason_codes.includes('one_page_two_intents')
    ) {
      continue;
    }
    const urls = relation.recommendation.landing_urls;
    if (urls.length === 0) continue;

    const id = input.nextId();
    evidence.push({
      id,
      type: 'serp_result',
      source: `provider:${relation.evidence.provider ?? 'serp'}`,
      observed_at: relation.evidence.collected_at ?? input.generatedAt,
      value: {
        cluster_a: input.labelOf(relation.cluster_a_id),
        cluster_b: input.labelOf(relation.cluster_b_id),
        status: relation.status,
        confidence: relation.confidence,
        queries_a: relation.evidence.queries_a,
        queries_b: relation.evidence.queries_b,
        compared_results: relation.evidence.compared_results,
        shared_urls: relation.evidence.shared_urls,
        url_jaccard: relation.evidence.url_jaccard,
        domain_jaccard: relation.evidence.domain_jaccard,
      },
    });
    for (const url of urls) note(url, id);

    const fact = analyzerFactOf(
      'search.serp_intent_overlap',
      {
        cluster_a: input.labelOf(relation.cluster_a_id),
        cluster_b: input.labelOf(relation.cluster_b_id),
        status: relation.status,
        shared_urls: relation.evidence.shared_urls.length,
        compared_results: relation.evidence.compared_results,
        url_jaccard: relation.evidence.url_jaccard,
        domain_jaccard: relation.evidence.domain_jaccard,
      },
      [id],
    );

    if (action === 'merge_landings') {
      emit('SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS', {
        urls,
        confidence: relation.confidence >= 0.75 ? 'high' : 'medium',
        facts: [fact],
        inference: {
          code: 'search.one_intent_two_landings',
          basedOn: ['search.serp_intent_overlap'],
        },
        recommendation: { code: 'search.merge_landings' },
      });
      continue;
    }
    if (action === 'separate_landings') {
      emit('SEARCH.INTENT.SEPARATE_ON_ONE_LANDING', {
        urls,
        confidence: relation.confidence >= 0.75 ? 'high' : 'medium',
        facts: [fact],
        inference: {
          code: 'search.two_intents_one_landing',
          basedOn: ['search.serp_intent_overlap'],
        },
        recommendation: { code: 'search.separate_landings' },
      });
      continue;
    }
    emit('SEARCH.INTENT.TARGETING_UNCLEAR', {
      urls,
      confidence: 'medium',
      facts: [fact],
      inference: {
        code: 'search.landing_targeting_unclear',
        basedOn: ['search.serp_intent_overlap'],
      },
      recommendation: { code: 'search.clarify_targeting' },
    });
  }

  return { findings, evidence };
}
