import { labCoveragePolicy, labSampleValidityPolicy } from '@scanner/config';
import type { LabCoverage, LabRun, PerformanceData } from './performance.js';

/** Lab numbers compare only under identical conditions; `unknown` never equals anything. */
export const labConditionsKey = (conditions: PerformanceData['lab']['conditions']): string =>
  conditions === null
    ? 'unknown'
    : [
        conditions.profile,
        `${conditions.viewport.width}x${conditions.viewport.height}`,
        `cpu${conditions.cpu_slowdown}`,
        `down${conditions.download_kbps}`,
        `up${conditions.upload_kbps}`,
        `rtt${conditions.latency_ms}`,
        conditions.cache,
        `observe${conditions.observed_after_load_ms}`,
      ].join('|');

export type LabSampleAssessment = {
  state: 'valid' | 'invalid';
  reason_codes: string[];
};

export type LabSampleContext = {
  /** Other runs of the same audit; only those of the same template and a normal load are used. */
  peers?: LabRun[];
  /** The same URL in the previous audit, under the same lab conditions. */
  previous?: LabRun | null;
  /** Words the crawl read on this URL, when it read the page. */
  crawlWords?: number | null;
};

const P = labSampleValidityPolicy;

const measuredValue = (run: LabRun, code: string): number | null => {
  const metric = run.metrics.find((entry) => entry.code === code);
  return metric === undefined || metric.status !== 'measured' ? null : metric.value;
};

const hostOf = (url: string | null): string | null => {
  if (url === null) return null;
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
};

/** Failures that need no reference: the load itself shows it is not the page. */
function hardInvalidReasons(run: LabRun, crawlWords: number | null): string[] {
  const reasons: string[] = [];
  if (run.http_status === null || run.http_status < 200 || run.http_status >= 300) {
    reasons.push('http_status_not_ok');
  }
  const requested = hostOf(run.url);
  const landed = hostOf(run.final_url);
  if (requested !== null && landed !== null && requested !== landed) {
    reasons.push('final_url_other_host');
  }
  if (measuredValue(run, 'fcp') === null) reasons.push('no_contentful_paint');
  if (measuredValue(run, 'lcp') === null || measuredValue(run, 'cls') === null) {
    reasons.push('required_metrics_missing');
  }
  // A request that never finished reports zero bytes; the cache is disabled for the lab run.
  const unfinished = (type: string): boolean =>
    run.resources.some((row) => row.type === type && row.requests > 0 && row.bytes === 0);
  if (unfinished('document')) reasons.push('document_not_loaded');
  if (unfinished('stylesheet')) reasons.push('stylesheets_not_loaded');
  const dom = run.dom ?? null;
  if (dom !== null) {
    if (dom.elements < P.minDomElements) reasons.push('blank_document');
    else if (
      crawlWords !== null &&
      crawlWords >= P.minCrawlWordsForFootprint &&
      dom.words < crawlWords * P.minRenderedWordShare
    ) {
      reasons.push('content_footprint_missing');
    }
  }
  return reasons;
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const collapsed = (run: LabRun, bytes: number, requests: number): boolean =>
  bytes >= P.minReferenceBytes &&
  run.total_bytes * P.transferCollapseRatio < bytes &&
  run.requests * P.requestCollapseRatio < requests;

/**
 * Whether one lab load is a measurement of the page (`lab_sample_validity@1`). A page that
 * barely loaded produces ideal numbers, so a sample is judged by what it loaded before its
 * metrics are believed: hard failures first, then a collapse by a whole multiple against the
 * same URL's previous normal load or against normal loads of the same template.
 */
export function assessLabSample(run: LabRun, context: LabSampleContext = {}): LabSampleAssessment {
  if (run.status === 'failed') return { state: 'invalid', reason_codes: ['load_failed'] };
  const reasons = hardInvalidReasons(run, context.crawlWords ?? null);

  const previous = context.previous ?? null;
  if (
    previous !== null &&
    previous.status === 'measured' &&
    hardInvalidReasons(previous, null).length === 0 &&
    collapsed(run, previous.total_bytes, previous.requests)
  ) {
    reasons.push('transfer_collapsed_vs_previous');
  }

  const peers = (context.peers ?? []).filter(
    (peer) =>
      peer !== run &&
      peer.url !== run.url &&
      peer.status === 'measured' &&
      run.template_id !== null &&
      peer.template_id === run.template_id &&
      hardInvalidReasons(peer, null).length === 0,
  );
  if (
    peers.length > 0 &&
    collapsed(
      run,
      median(peers.map((peer) => peer.total_bytes)),
      median(peers.map((peer) => peer.requests)),
    )
  ) {
    reasons.push('transfer_collapsed_vs_template');
  }

  return { state: reasons.length === 0 ? 'valid' : 'invalid', reason_codes: reasons };
}

/**
 * The validity a stored run carries, or — for a run stored before it was recorded — the one
 * its own audit's data supports. Only `valid` runs are measurements.
 */
export function labRunValidityOf(run: LabRun, runs: LabRun[]): LabSampleAssessment {
  if (run.status === 'failed') return { state: 'invalid', reason_codes: ['load_failed'] };
  if (run.status === 'invalid') {
    return { state: 'invalid', reason_codes: run.validity?.reason_codes ?? ['invalid_sample'] };
  }
  if (run.validity !== undefined && run.validity !== null) {
    return { state: run.validity.state, reason_codes: run.validity.reason_codes };
  }
  return assessLabSample(run, { peers: runs });
}

export const isValidLabRun = (run: LabRun, runs: LabRun[]): boolean =>
  run.status === 'measured' && labRunValidityOf(run, runs).state === 'valid';

export function coverageFromCounts(counts: {
  selected: number;
  valid: number;
  invalid: number;
  failed: number;
  notStarted: number;
}): LabCoverage {
  const { selected, valid } = counts;
  const state = valid === 0 ? 'none' : valid >= selected ? 'complete' : 'partial';
  const confidence =
    valid === 0
      ? 'none'
      : valid >= selected
        ? 'high'
        : valid >= labCoveragePolicy.minValidForMedium &&
            valid / selected >= labCoveragePolicy.minValidShareForMedium
          ? 'medium'
          : 'low';
  return {
    selected,
    valid,
    invalid: counts.invalid,
    failed: counts.failed,
    not_started: counts.notStarted,
    state,
    confidence,
  };
}

/** The lab coverage an audit carries, derived for audits stored before it was recorded. */
export function labCoverageOf(data: PerformanceData | null): LabCoverage | null {
  if (data === null) return null;
  if (data.lab.coverage !== undefined && data.lab.coverage !== null) return data.lab.coverage;
  const runs = data.lab.runs;
  const valid = runs.filter((run) => isValidLabRun(run, runs)).length;
  const invalid = runs.filter((run) => run.status !== 'failed' && !isValidLabRun(run, runs)).length;
  return coverageFromCounts({
    selected: Math.max(data.sampling.selected, runs.length),
    valid,
    invalid,
    failed: data.sampling.failed,
    notStarted: data.sampling.not_started,
  });
}
