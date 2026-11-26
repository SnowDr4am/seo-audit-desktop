import {
  demandOutlierPolicy,
  demandPolicy,
  trendPolicy,
  type DemandLevel,
  type DemandTrend,
} from '@scanner/config';
import type { ClusterDemand } from '@scanner/report-schema';

/**
 * Demand metrics. The one thing this file exists to prevent is the naive move of adding up
 * the frequencies of every keyword in a cluster and calling the result "potential traffic".
 * Wordstat frequencies of related phrases overlap — the broad phrase already counts the
 * narrow ones — so their sum measures nothing and reads to a client as a promise (CP3 § 14).
 */
export const DEMAND_VERSION = demandPolicy.version;
export const TREND_VERSION = trendPolicy.version;

export function demandLevelFor(primaryFrequency: number): DemandLevel {
  for (const entry of demandPolicy.levels) {
    if (primaryFrequency >= entry.minPrimaryFrequency) return entry.level;
  }
  return 'low';
}

export type DemandInput = {
  /** Frequencies of the cluster's keywords, in any order. */
  frequencies: number[];
  frequencyMetric: string;
};

export function computeClusterDemand(input: DemandInput): ClusterDemand {
  const sorted = [...input.frequencies].sort((a, b) => b - a);
  const primary = sorted[0] ?? 0;
  const secondary = sorted.slice(1, 1 + demandPolicy.maxSecondaryInIndex);

  // An ordering index, not a count. The damping constant is arbitrary on purpose: any value
  // below 1 makes the number unusable as "how many people searched", which is the point.
  const index =
    primary + secondary.reduce((sum, value) => sum + value * demandPolicy.secondaryWeight, 0);

  return {
    version: DEMAND_VERSION,
    primary_query_frequency: primary,
    keyword_count: input.frequencies.length,
    cluster_demand_index: Math.round(index),
    level: demandLevelFor(primary),
    frequency_metric: input.frequencyMetric,
  };
}

export type TrendPoint = { date: string; count: number };

export type TrendResult = {
  trend: DemandTrend;
  changeRatio: number | null;
  version: string;
};

/**
 * Trend from the series alone. It says what the numbers did, never why: a claim about cause
 * would be an inference the data cannot support (CP3 § 15).
 */
export function classifyTrend(points: TrendPoint[]): TrendResult {
  const values = points.map((point) => point.count).filter((value) => Number.isFinite(value));
  if (values.length < trendPolicy.minPoints) {
    return { trend: 'insufficient_data', changeRatio: null, version: TREND_VERSION };
  }

  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (mean === 0) {
    return { trend: 'insufficient_data', changeRatio: null, version: TREND_VERSION };
  }

  const window = Math.min(trendPolicy.windowSize, Math.floor(values.length / 2));
  const early = values.slice(0, window);
  const late = values.slice(values.length - window);
  const earlyMean = early.reduce((sum, value) => sum + value, 0) / early.length;
  const lateMean = late.reduce((sum, value) => sum + value, 0) / late.length;
  const changeRatio = earlyMean === 0 ? null : (lateMean - earlyMean) / earlyMean;

  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const cv = Math.sqrt(variance) / mean;

  // A series that swings up and down as much as this one is seasonal; reading its endpoints
  // as a trend would turn "December is busy" into "demand is growing".
  if (cv >= trendPolicy.seasonalityCv) {
    return { trend: 'seasonal', changeRatio, version: TREND_VERSION };
  }
  if (changeRatio === null) {
    return { trend: 'insufficient_data', changeRatio: null, version: TREND_VERSION };
  }
  if (changeRatio >= trendPolicy.changeThreshold) {
    return { trend: 'growing', changeRatio, version: TREND_VERSION };
  }
  if (changeRatio <= -trendPolicy.changeThreshold) {
    return { trend: 'declining', changeRatio, version: TREND_VERSION };
  }
  return { trend: 'stable', changeRatio, version: TREND_VERSION };
}

const median = (sorted: number[]): number => {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/**
 * Indexes of frequencies that sit orders of magnitude above the rest of the collected demand.
 * Measured on log10 against the median and its absolute deviation, so no absolute number is
 * baked in: a shop whose normal query is asked 50 000 times is judged on its own scale. Such a
 * frequency is not evidence of a large opportunity — it is the signature of a word everybody
 * types for every reason ("чтобы" at 25.7 M) — so it is sent for a relevance check instead.
 */
export function demandOutlierIndexes(frequencies: number[]): Set<number> {
  const logs = frequencies.map((value) => (value > 0 ? Math.log10(value) : null));
  const present = logs.filter((value): value is number => value !== null).sort((a, b) => a - b);
  const out = new Set<number>();
  if (present.length < demandOutlierPolicy.minSample) return out;

  const center = median(present);
  const mad = median(present.map((value) => Math.abs(value - center)).sort((a, b) => a - b));
  logs.forEach((value, index) => {
    if (value === null) return;
    const orders = value - center;
    if (orders < demandOutlierPolicy.minOrdersAboveMedian) return;
    if (mad > 0 && orders / (1.4826 * mad) < demandOutlierPolicy.minRobustZ) return;
    out.add(index);
  });
  return out;
}
