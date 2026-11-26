import type { AuditResult } from '@scanner/report-schema';
import type { LlmProviderPort, ProviderCachePort } from '@scanner/shared';
import type { Stage } from '../../stage.js';
import { runStrategicAnalysis, type AnalystOutcome } from './run.js';

export type StrategicAnalysisStageDeps = {
  createLlmProvider?: (() => LlmProviderPort | null) | undefined;
  analystCache?: ProviderCachePort | undefined;
};

/**
 * The stage wrapper. It never fails: a missing model, a provider error and an answer that
 * will not validate all come back as a `completed` stage carrying an analysis that says what
 * happened, because the audit's integrity does not depend on the model (CP5 § 12).
 */
export function createStrategicAnalysisStage(
  deps: StrategicAnalysisStageDeps,
): Stage<AuditResult, AnalystOutcome> {
  return {
    id: 'AI_ANALYST',
    required: false,
    labelCode: 'stage.ai_analyst',
    async run(ctx, result) {
      ctx.reportProgress({ current: 0, total: 1, labelCode: 'stage.ai_analyst.reasoning' });
      const outcome = await runStrategicAnalysis(result, {
        llm: deps.createLlmProvider?.() ?? null,
        logger: ctx.logger,
        profile: ctx.profile,
        cache: deps.analystCache,
      });
      ctx.reportProgress({ current: 1, total: 1, labelCode: 'stage.ai_analyst' });
      return { status: 'completed', data: outcome };
    },
  };
}
