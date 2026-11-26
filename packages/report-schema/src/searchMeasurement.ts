import type { SearchIntelligenceData } from './searchIntelligence.js';

/**
 * The SERP selection bookkeeping arrived with the two-wave SERP (`search_budget@2`, schema
 * 1.9.0). Its fields carry schema defaults, so an audit written before it exists parses with
 * `serp_clusters_checked = 0` and `serp_clusters_skipped = 0` — and a report that prints those
 * as numbers claims the run checked no cluster at all, on a file that checked twelve.
 *
 * The budget version is what separates the two cases: it is written by the run itself and,
 * unlike the counters, has no honest default. Anything below `@2` never asked the question,
 * so the report says "не измерялось" instead of a zero.
 */
const SERP_SELECTION_SINCE_BUDGET_VERSION = 2;

const budgetVersionOf = (raw: string): number => {
  const match = /@(\d+)$/.exec(raw);
  return match === null ? 1 : Number(match[1]);
};

/**
 * Whether result pages were actually measured in this audit. `serp_run` is the stored answer;
 * an audit written before it has only the checked queries, and a non-empty list is the one
 * thing that proves a measurement happened — an empty one proves nothing either way.
 */
export function serpMeasurementOf(
  data: SearchIntelligenceData | null,
): 'measured' | 'partial' | 'not_measured' {
  if (data === null) return 'not_measured';
  if (data.serp_run.reason !== 'not_recorded') return data.serp_run.status;
  return data.serp.length > 0 ? 'partial' : 'not_measured';
}

export function serpSelectionMeasured(data: SearchIntelligenceData | null): boolean {
  if (data === null) return false;
  return budgetVersionOf(data.limits.budget_version) >= SERP_SELECTION_SINCE_BUDGET_VERSION;
}
