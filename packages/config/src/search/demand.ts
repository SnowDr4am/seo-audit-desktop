/**
 * Demand semantics, in one place, because getting them wrong is how an SEO report starts
 * lying. Wordstat reports how often a phrase was *asked*, over the last 30 days, in the
 * selected region. That is not sessions, not clicks and not traffic, and the numbers of two
 * related phrases overlap heavily — "ии фотосессия" is counted again inside "ии фотосессия
 * онлайн". Adding them up produces a number that describes nothing (CP3 § 14).
 */
export const DEMAND_VERSION = 'demand@1';

export const DEMAND_LEVELS = ['low', 'medium', 'high', 'very_high'] as const;
export type DemandLevel = (typeof DEMAND_LEVELS)[number];

export type DemandPolicy = {
  version: string;
  /**
   * Thresholds are applied to the cluster's *primary* query frequency — a single number the
   * provider actually reported — never to a sum.
   */
  levels: { level: DemandLevel; minPrimaryFrequency: number }[];
  /**
   * Weight given to non-primary queries in `cluster_demand_index`. The index exists only to
   * order clusters against each other; it is not a search count and is never rendered as one.
   * The constant is arbitrary by design: any value that damps the sum avoids implying that
   * overlapping frequencies can be added.
   */
  secondaryWeight: number;
  /** Secondary queries counted into the index at all, ordered by frequency. */
  maxSecondaryInIndex: number;
  /** Relative weight of a cluster when demand-weighted averages are computed. */
  levelWeight: Record<DemandLevel, number>;
};

export const demandPolicy: DemandPolicy = {
  version: DEMAND_VERSION,
  levels: [
    { level: 'very_high', minPrimaryFrequency: 50_000 },
    { level: 'high', minPrimaryFrequency: 10_000 },
    { level: 'medium', minPrimaryFrequency: 1_000 },
    { level: 'low', minPrimaryFrequency: 0 },
  ],
  secondaryWeight: 0.15,
  maxSecondaryInIndex: 50,
  levelWeight: { very_high: 4, high: 3, medium: 2, low: 1 },
};

export const TREND_VERSION = 'trend@1';

export const TRENDS = ['growing', 'stable', 'declining', 'seasonal', 'insufficient_data'] as const;
export type DemandTrend = (typeof TRENDS)[number];

export type TrendPolicy = {
  version: string;
  /** Data points below which no trend is claimed at all. */
  minPoints: number;
  /** Relative change of the recent window against the earlier one that counts as movement. */
  changeThreshold: number;
  /** Points compared on each side. */
  windowSize: number;
  /**
   * Coefficient of variation above which the series is called seasonal rather than trending:
   * a series that swings in both directions is not a trend, whatever its endpoints say.
   */
  seasonalityCv: number;
};

export const trendPolicy: TrendPolicy = {
  version: TREND_VERSION,
  minPoints: 6,
  changeThreshold: 0.2,
  windowSize: 3,
  seasonalityCv: 0.35,
};
