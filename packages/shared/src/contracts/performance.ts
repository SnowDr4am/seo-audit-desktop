/**
 * R9. Performance as two ports, because field and lab data are two different facts and must
 * never pass for one another. A lab measurement is one cold navigation of one page in a
 * browser we control, under throttling we chose; a field record is what real visitors'
 * browsers reported over a period. They share metric names and nothing else.
 *
 * Both are optional. `null` in the registry is the normal state on a machine without Chromium
 * or without a field-data key, and the audit then says which source it did not have.
 */

/** The conditions a lab run was made under, stated next to every number it produced. */
export type LabConditions = {
  profile: string;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  cpuSlowdown: number;
  downloadKbps: number;
  uploadKbps: number;
  latencyMs: number;
  cache: 'cold';
  /** How long the page was watched after `load`: a shift or LCP candidate later than this is not seen. */
  observedAfterLoadMs: number;
};

export type LabResourceType =
  'document' | 'script' | 'stylesheet' | 'image' | 'font' | 'media' | 'other';

export type LabPerformanceMeasurement = {
  url: string;
  finalUrl: string;
  status: number | null;
  measuredAt: string;
  conditions: LabConditions;
  /**
   * Milliseconds from navigation start, CLS unitless. `null` means the browser reported no
   * entry for it — a page that never painted a candidate has no LCP, not an LCP of 0. INP is
   * absent by design: it needs real interactions, and a page load has none.
   */
  metrics: {
    lcpMs: number | null;
    cls: number | null;
    fcpMs: number | null;
    ttfbMs: number | null;
    tbtMs: number | null;
    domContentLoadedMs: number | null;
    loadMs: number | null;
  };
  lcpElement: { tag: string; url: string | null } | null;
  resources: { type: LabResourceType; requests: number; bytes: number }[];
  totalBytes: number;
  requests: number;
  largestImages: { url: string; bytes: number }[];
  largestScripts: { url: string; bytes: number }[];
  /** What the browser itself marked render-blocking (`renderBlockingStatus`). */
  renderBlocking: { url: string; type: LabResourceType }[];
  /** Subresources refused by the SSRF route filter; above zero the byte counts are a floor. */
  blockedRequests: number;
  durationMs: number;
  /** What the document held when the metrics were read: a blank page is not a fast page. */
  dom?: { elements: number; words: number } | null;
};

/** What one page may spend. The caller owns the stage deadline and hands out slices of it. */
export type LabPageBudget = { budgetMs: number };

export interface LabPerformancePort {
  readonly meta: { id: string; version: string };
  measure(url: string, budget?: LabPageBudget): Promise<LabPerformanceMeasurement>;
  close(): Promise<void>;
}

export type FieldMetricCode = 'lcp' | 'inp' | 'cls' | 'ttfb' | 'fcp';

export type FieldPerformanceRecord = {
  /** `url` when the page itself has enough traffic, `origin` when only the site does. */
  scope: 'url' | 'origin';
  key: string;
  formFactor: 'PHONE' | 'DESKTOP' | 'ALL';
  collectionPeriod: { firstDate: string; lastDate: string } | null;
  /** 75th percentile per metric, ms or unitless for CLS. A metric the source lacks is absent. */
  p75: Partial<Record<FieldMetricCode, number>>;
};

export type FieldPerformanceAnswer =
  | { state: 'ok'; record: FieldPerformanceRecord }
  /** The source has no record for this key — too little traffic, or never seen. */
  | { state: 'no_data' };

export interface FieldPerformancePort {
  readonly meta: { id: string; version: string };
  query(input: { url?: string; origin?: string }): Promise<FieldPerformanceAnswer>;
  /** Calls made, for `provider_usage`. */
  usage(): { requests: number; failures: number; latencyMsTotal: number };
}

/** The audit profile's lab budget, handed to the lab source when a stage creates it. */
export type LabRunLimits = {
  navigationTimeoutMs: number;
  settleMs: number;
  maxSubresources: number;
};

/** `ProviderRegistry.performance` (ARCHITECTURE.md § 4): each half independently optional. */
export type PerformanceProviders = {
  createLab: ((limits: LabRunLimits) => LabPerformancePort | null) | null;
  field: FieldPerformancePort | null;
};
