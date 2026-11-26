import {
  addressedQueryReasons,
  classifyIntent,
  classifyQueryQuality,
  isBlockingQueryClass,
  QUERY_QUALITY_VERSION,
  classifyRelevance,
  demandOutlierIndexes,
  excludedVerticalReasons,
  isAmbiguousIntent,
  isForeignNavigationalQuery,
  type SiteVocabulary,
} from '@scanner/analyzers';
import { relevancePolicy } from '@scanner/config';
import {
  domainBrandLabel,
  type KeywordCandidate,
  type LlmUsageRecord,
  type SiteTopic,
  type Warning,
} from '@scanner/report-schema';
import { AppError } from '@scanner/shared';
import type { Stage, StageContext } from '../../stage.js';
import { adjudicateIntents, adjudicateRelevance } from './llm.js';
import type { SearchContext } from './context.js';
import type { RawKeyword } from './expansion.js';

export type ProcessingInput = {
  keywords: RawKeyword[];
  topics: SiteTopic[];
  vocabulary: SiteVocabulary;
  frequencyMetric: string;
  providerId: string;
};

export type ProcessingOutput = {
  keywords: KeywordCandidate[];
  llmUsage: LlmUsageRecord[];
  counts: { relevant: number; ambiguous: number; irrelevant: number };
};

/**
 * Normalization, relevance and intent. Rules decide everything they can; a model is asked
 * only about the leftovers, in batches, and only about the two questions rules genuinely
 * cannot settle. If the model is unavailable the leftovers stay `ambiguous`/`unknown` —
 * which is a true statement about them, not a failure (CP3 § 11, § 12, § 34).
 */
export function createKeywordProcessingStage(
  search: SearchContext,
): Stage<ProcessingInput, ProcessingOutput> {
  return {
    id: 'KEYWORD_PROCESSING',
    required: false,
    labelCode: 'stage.keyword_processing',
    async run(ctx: StageContext, input: ProcessingInput) {
      try {
        ctx.reportProgress({
          current: 0,
          total: 2,
          labelCode: 'stage.keyword_processing.normalizing',
        });

        const warnings: Warning[] = [];
        const llmUsage: LlmUsageRecord[] = [];

        const ownBrand = domainBrandLabel(search.host);
        const ownBrands = new Set(ownBrand === null ? [] : [ownBrand]);
        const considered = input.keywords.slice(0, relevancePolicy.maxKeywords);
        const outliers = demandOutlierIndexes(considered.map((keyword) => keyword.frequency));

        const scored = considered.map((keyword, index) => {
          const guard = {
            query: keyword.query,
            normalized: keyword.normalized,
            vocabulary: input.vocabulary,
            ownBrands,
          };
          const rule = classifyRelevance(
            keyword.normalized,
            input.vocabulary,
            search.settings.language,
          );
          // An address, a known foreign brand or an excluded vertical is not this site's demand
          // before any overlap is weighed, so none of them reaches the model's batches; a
          // frequency far above everything else collected is a word, not a market.
          const intent = classifyIntent(keyword.normalized);
          // A lyric line, a film title or a cut-off interface string is not demand however many
          // words it shares with the site; it never reaches the model's batches either, so no
          // answer the model gives can carry it back into a cluster.
          const shape = classifyQueryQuality({
            query: keyword.query,
            normalized: keyword.normalized,
            vocabulary: input.vocabulary,
            intent: intent.intent,
            ownBrands,
          });
          const addressed = [
            ...addressedQueryReasons(guard),
            ...excludedVerticalReasons(guard),
            ...(isBlockingQueryClass(shape.class) ? [`quality_${shape.class}`] : []),
          ];
          const relevance =
            addressed.length > 0
              ? {
                  ...rule,
                  verdict: 'irrelevant' as const,
                  reasons: [...rule.reasons, ...addressed],
                }
              : outliers.has(index) && rule.verdict !== 'irrelevant'
                ? {
                    ...rule,
                    verdict: 'ambiguous' as const,
                    reasons: [...rule.reasons, 'frequency_outlier'],
                  }
                : rule;
          return { keyword, relevance, intent, guard, shape };
        });

        const needsReview = (reasons: string[]): number =>
          reasons.includes('frequency_outlier') || reasons.includes('single_term_needs_review')
            ? 1
            : 0;
        // The model's batches are capped, so the verdicts a rule is least able to make go first.
        const ambiguousRelevance = scored
          .filter((entry) => entry.relevance.verdict === 'ambiguous')
          .sort((a, b) => needsReview(b.relevance.reasons) - needsReview(a.relevance.reasons))
          .map((entry) => entry.keyword.query);
        const ambiguousIntent = scored
          .filter(
            (entry) => entry.relevance.verdict !== 'irrelevant' && isAmbiguousIntent(entry.intent),
          )
          .map((entry) => entry.keyword.query);

        const topicLabels = input.topics.map((topic) => topic.label);
        const relevanceVerdicts = new Map<string, boolean>();
        const intentVerdicts = new Map<string, ReturnType<typeof classifyIntent>['intent']>();

        const llm = search.session.llm;
        if (llm !== null && (ambiguousRelevance.length > 0 || ambiguousIntent.length > 0)) {
          ctx.reportProgress({
            current: 1,
            total: 2,
            labelCode: 'stage.keyword_processing.resolving',
          });
          const deps = {
            llm,
            logger: search.logger,
            onUsage: (usage: LlmUsageRecord) => llmUsage.push(usage),
            stage: 'KEYWORD_PROCESSING',
            // Its own clock: adjudication that runs long leaves ambiguity in place, it does
            // not borrow time from the stages after it.
            deadlineAt: Date.now() + search.budget.llmAdjudicationDeadlineMs,
            ...(search.verdictCache === undefined ? {} : { cache: search.verdictCache }),
          };
          if (ambiguousRelevance.length > 0) {
            for (const [query, verdict] of await adjudicateRelevance(
              deps,
              ambiguousRelevance,
              topicLabels,
            )) {
              relevanceVerdicts.set(query, verdict);
            }
          }
          if (ambiguousIntent.length > 0) {
            for (const [query, intent] of await adjudicateIntents(
              deps,
              ambiguousIntent,
              topicLabels,
            )) {
              intentVerdicts.set(query, intent);
            }
          }
        } else if (llm === null && ambiguousIntent.length > 0) {
          warnings.push({
            code: 'AI_ADJUDICATION_UNAVAILABLE',
            stage: 'KEYWORD_PROCESSING',
            message: 'Ambiguous queries kept their deterministic verdict',
            details: { ambiguous_intent: ambiguousIntent.length },
          });
        }

        const keywords: KeywordCandidate[] = scored.map((entry) => {
          const aiRelevance = relevanceVerdicts.get(entry.keyword.query);
          const protectedAmbiguity = entry.relevance.reasons.some((reason) =>
            reason.startsWith('negates_site_property:'),
          );
          const relevance = protectedAmbiguity
            ? 'ambiguous'
            : aiRelevance === undefined
              ? entry.relevance.verdict
              : aiRelevance
                ? 'relevant'
                : 'irrelevant';

          const aiIntent = intentVerdicts.get(entry.keyword.query);
          // "[their brand] + our category" is only recognisable once the intent is known.
          const foreignNavigational =
            relevance !== 'irrelevant' &&
            isForeignNavigationalQuery({
              ...entry.guard,
              intent: aiIntent ?? entry.intent.intent,
            });
          const reasons =
            aiRelevance === undefined
              ? entry.relevance.reasons
              : [...entry.relevance.reasons, 'ai_adjudicated'];
          const finalIntent = aiIntent ?? entry.intent.intent;
          const quality = isBlockingQueryClass(entry.shape.class)
            ? entry.shape
            : classifyQueryQuality({
                query: entry.keyword.query,
                normalized: entry.keyword.normalized,
                vocabulary: input.vocabulary,
                intent: finalIntent,
                ownBrands,
              });

          return {
            query: entry.keyword.query,
            normalized: entry.keyword.normalized,
            frequency: entry.keyword.frequency,
            frequency_metric: input.frequencyMetric,
            seed: entry.keyword.seed,
            region_id: search.settings.region.id,
            provider: input.providerId,
            collected_at: entry.keyword.collectedAt,
            cache_hit: entry.keyword.cacheHit,
            association: entry.keyword.association,
            relevance: foreignNavigational ? 'irrelevant' : relevance,
            relevance_reasons: foreignNavigational
              ? [...reasons, 'competitor_navigational']
              : reasons,
            relevance_source: aiRelevance === undefined || foreignNavigational ? 'rule' : 'ai',
            intent: aiIntent ?? entry.intent.intent,
            intent_confidence: aiIntent === undefined ? entry.intent.confidence : 0.6,
            intent_source: aiIntent === undefined ? 'rule' : 'ai',
            intent_reasons: aiIntent === undefined ? entry.intent.reasons : ['ai_adjudicated'],
            cluster_id: null,
            quality: {
              version: QUERY_QUALITY_VERSION,
              class: quality.class,
              reasons: quality.reasons,
            },
          };
        });

        const counts = {
          relevant: keywords.filter((k) => k.relevance === 'relevant').length,
          ambiguous: keywords.filter((k) => k.relevance === 'ambiguous').length,
          irrelevant: keywords.filter((k) => k.relevance === 'irrelevant').length,
        };

        ctx.reportProgress({ current: 2, total: 2, labelCode: 'stage.keyword_processing.done' });
        return { status: 'completed', warnings, data: { keywords, llmUsage, counts } };
      } catch (error) {
        return { status: 'failed', errors: [AppError.from(error).toJSON()] };
      }
    },
  };
}
