import type { AuditProfileId } from '../profiles/quick.js';

/**
 * R9. What a performance number is compared against, where that line comes from, and how
 * much browser time an audit may spend. Typed and versioned here rather than in `.env`: these
 * values decide whether the report states a finding at all.
 */
export const PERFORMANCE_POLICY_VERSION = 'performance@1';

export type MetricThreshold = {
  /** At or below: `good`. */
  good: number;
  /** Above: `poor`. Between the two: `needs_improvement`. */
  poor: number;
};

/**
 * Core Web Vitals bands as published on web.dev ("Web Vitals", LCP/INP/CLS; "Time to First
 * Byte", "First Contentful Paint"). They are defined on field data at the 75th percentile; the
 * lab run is held to the same lines because that is what Lighthouse does, and the report says
 * which source each rating came from.
 */
export const CWV_THRESHOLDS_VERSION = 'web_dev_cwv@2024';
export const CWV_THRESHOLDS_SOURCE = 'web.dev/articles/vitals, /ttfb, /fcp';

export const cwvThresholds = {
  lcp: { good: 2_500, poor: 4_000 },
  inp: { good: 200, poor: 500 },
  cls: { good: 0.1, poor: 0.25 },
  ttfb: { good: 800, poor: 1_800 },
  fcp: { good: 1_800, poor: 3_000 },
} as const satisfies Record<string, MetricThreshold>;

/**
 * How far two single cold loads of the same page under the same profile may differ before the
 * difference is a difference in the site rather than in the measurement.
 *
 * The audit spends one throttled load per page per run. One sample has no repeatability
 * estimate of its own, and layout shift in particular is bimodal: a font or an image that wins
 * the race on one load and loses it on the next moves CLS by an order of magnitude on a page
 * nobody touched. A delta inside these bands is reported as not comparable, which is the only
 * honest reading of n=1 against n=1.
 *
 * The bands are the wider of a relative share and an absolute floor, because a small number
 * moves by a large share for free, and a large one does not.
 */
export const LAB_REPEATABILITY_VERSION = 'lab_repeatability@1';

export type RepeatabilityBand = { relative: number; absolute: number };

export const labRepeatability = {
  version: LAB_REPEATABILITY_VERSION,
  /** Cold loads of one URL per audit run. Raising this is what would make deltas comparable. */
  runsPerUrl: 1,
  bands: {
    lcp: { relative: 0.25, absolute: 500 },
    inp: { relative: 0.25, absolute: 50 },
    /**
     * Layout shift is the widest band and deliberately so. Three runs of one unchanged page
     * 27 minutes apart read 0.28 / 0.01 / 0.28: whether a late font or image wins the race
     * against first paint is decided per load, and a single sample carries that coin flip.
     */
    cls: { relative: 0.5, absolute: 0.3 },
    /**
     * First byte under an emulated round trip on a cold cache: two single loads of one page
     * have been seen a factor of three apart with nothing between them but time.
     */
    ttfb: { relative: 0.75, absolute: 300 },
    fcp: { relative: 0.25, absolute: 400 },
    tbt: { relative: 0.5, absolute: 200 },
  } as Record<string, RepeatabilityBand>,
} as const;

/** Whether two single-sample lab readings of one metric are far enough apart to mean anything. */
export function beyondLabRepeatability(code: string, previous: number, current: number): boolean {
  const band = labRepeatability.bands[code];
  if (band === undefined) return false;
  const delta = Math.abs(current - previous);
  const reference = Math.max(Math.abs(previous), Math.abs(current));
  return delta > Math.max(band.absolute, reference * band.relative);
}

export type LabProfile = {
  name: string;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  cpuSlowdown: number;
  downloadKbps: number;
  uploadKbps: number;
  latencyMs: number;
};

/**
 * A mid-range phone on a slow 4G link — the network and CPU numbers of Lighthouse's default
 * mobile run (150 ms RTT, 1.6 Mbit/s down, 750 kbit/s up, 4× CPU). Applied as real DevTools
 * throttling rather than Lighthouse's simulation, so absolute values are comparable to a
 * DevTools trace, not to a PageSpeed Insights score.
 */
export const labProfile: LabProfile = {
  name: 'mobile_slow_4g',
  viewport: { width: 412, height: 823 },
  deviceScaleFactor: 1.75,
  cpuSlowdown: 4,
  downloadKbps: 1_638,
  uploadKbps: 750,
  latencyMs: 150,
};

export type PerformanceBudget = {
  /** Pages a lab run is spent on. Each is a full throttled page load. */
  maxLabPages: number;
  /** Wall clock for the whole lab loop; a page that would run past it is never started. */
  stageDeadlineMs: number;
  /**
   * Wall clock one page may take end to end — navigation, the wait for `load` and the
   * observation window together. Without it the per-step timeouts stack: a page can spend
   * `navigationTimeoutMs` twice and the stage overruns its own deadline by a whole page.
   */
  perPageBudgetMs: number;
  /** Below this much time left, a page is not started: too little to reach `load` and settle. */
  minPageSliceMs: number;
  navigationTimeoutMs: number;
  /** Observation after `load`: late layout shifts and a late LCP candidate still count. */
  settleMs: number;
  maxSubresources: number;
  /** Field lookups: the origin, then the sampled URLs. */
  maxFieldQueries: number;
  /** Wall clock for the field half, counted separately: the lab loop must not eat it. */
  fieldDeadlineMs: number;
};

const budgets: Record<AuditProfileId, PerformanceBudget> = {
  quick: {
    maxLabPages: 3,
    stageDeadlineMs: 90_000,
    perPageBudgetMs: 30_000,
    minPageSliceMs: 10_000,
    navigationTimeoutMs: 25_000,
    settleMs: 3_000,
    maxSubresources: 400,
    maxFieldQueries: 4,
    fieldDeadlineMs: 20_000,
  },
  deep: {
    maxLabPages: 6,
    stageDeadlineMs: 240_000,
    perPageBudgetMs: 40_000,
    minPageSliceMs: 12_000,
    navigationTimeoutMs: 35_000,
    settleMs: 4_000,
    maxSubresources: 600,
    maxFieldQueries: 8,
    fieldDeadlineMs: 40_000,
  },
};

export const getPerformanceBudget = (profile: AuditProfileId): PerformanceBudget =>
  budgets[profile];

/**
 * Transfer sizes past which a page's JavaScript or images are called heavy. Not a web
 * standard: a policy line of this app, set at roughly twice the HTTP Archive 2024 mobile
 * median (JS ≈ 560 KB, images ≈ 1 MB compressed), so that only pages well past the typical
 * page are reported. The source is printed with the finding.
 */
export const payloadPolicy = {
  version: 'payload@1',
  source: 'HTTP Archive Web Almanac 2024, Page Weight — mobile medians ×2',
  jsHeavyBytes: 1_100_000,
  imageHeavyBytes: 2_000_000,
} as const;

/**
 * When a poor lab metric stops being "one throttled load" and becomes a property of the site.
 * The same poor value on every measured page — or on every measured page of one template — is
 * reproduced, not sampled noise, and lowering its confidence hides the one finding a
 * developer can fix with a single template edit.
 */
export const cwvSystemicPolicy = {
  version: 'cwv_systemic@2',
  /** Measured pages below which "all of them" is not a pattern. */
  minMeasuredPages: 2,
  /** Share of measured pages that must be poor for the problem to be site-wide. */
  minPoorShare: 0.8,
  /**
   * Templates the measured pages must span before "every measured page" means the site. Two
   * pages of one template prove the template, whatever share of the sample they are.
   */
  minTemplatesForSite: 2,
  /** Measured pages of one template that must all be poor for a template-level pattern. */
  minTemplatePages: 2,
} as const;

/**
 * When one lab load is not evidence at all. A throttled cold load that never painted, lost its
 * stylesheets or shipped a fraction of what the same page shipped before reads as a fast, stable
 * page — CLS 0 and a quick LCP are exactly what an unstyled, half-loaded document produces. Such
 * a sample is recorded as invalid and stays out of findings, scores and comparisons.
 *
 * Deliberately conservative: a sample is invalid only on a hard failure or on a collapse by a
 * whole multiple against a reference that itself loaded normally.
 */
export const labSampleValidityPolicy = {
  version: 'lab_sample_validity@1',
  /** A rendered document with fewer elements than this is a blank or an interstitial. */
  minDomElements: 30,
  /** The crawl must have read at least this many words before the rendered share is judged. */
  minCrawlWordsForFootprint: 100,
  /** Rendered words below this share of what the crawl read on the same URL: content missing. */
  minRenderedWordShare: 0.25,
  /** A reference below this transfer size is too light to call another load a collapse of it. */
  minReferenceBytes: 200_000,
  /** Transfer at least this many times smaller than the reference… */
  transferCollapseRatio: 4,
  /** …with at least this many times fewer requests: the page did not load, it was not optimized. */
  requestCollapseRatio: 2,
} as const;

/**
 * How much of the chosen lab sample produced valid measurements, and what that lets the audit
 * say. A share of two thirds with at least two valid pages is enough for a medium reading; a
 * single valid page out of several is a low one whatever it shows.
 */
export const labCoveragePolicy = {
  version: 'lab_coverage@1',
  minValidForMedium: 2,
  minValidShareForMedium: 2 / 3,
} as const;

/**
 * TTFB is reported from the `needs_improvement` line, not only past `poor`: a server that answers
 * in about a second on every measured page is the pattern worth a task, and waiting for 1.8 s
 * would hide it. Scope follows the CWV rule — pages spanning several templates make it a site
 * signal, one template a template signal.
 */
export const serverResponsePolicy = {
  version: 'server_response@1',
  affectedFrom: 'needs_improvement' as 'needs_improvement' | 'poor',
  /** Measured pages below which "every one of them" is not yet a pattern. */
  minMeasuredPages: 2,
  /** Share of measured pages that must be affected for the signal to be systemic. */
  minAffectedShare: 1,
  minTemplatesForSite: cwvSystemicPolicy.minTemplatesForSite,
} as const;
