import type { CanonicalState, RobotsState } from '@scanner/report-schema';

export type IndexabilityBlocker = 'robots' | 'meta' | 'header' | 'canonical';

export type IndexabilityInput = {
  httpStatus: number;
  isHtml: boolean;
  robotsState: RobotsState;
  /** Directives from `<meta name="robots">` and friends, already lower-cased. */
  metaDirectives: string[];
  xRobotsTag: string | null;
  canonicalState: CanonicalState;
};

export type IndexabilityVerdict = {
  value: boolean;
  blocked_by: IndexabilityBlocker[];
  reason_code: string | null;
};

const NOINDEX = /(^|[\s,])(noindex|none)([\s,]|$)/i;

/**
 * Indexability is a *derived* verdict with its blockers listed, not a guess. robots.txt is
 * kept separate from meta/header on purpose: robots governs crawling, the meta and header
 * directives govern indexing, and CP1 must not present the two as the same statement.
 */
export function computeIndexability(input: IndexabilityInput): IndexabilityVerdict {
  const blocked: IndexabilityBlocker[] = [];
  let reason: string | null = null;

  if (input.httpStatus < 200 || input.httpStatus >= 300) {
    return { value: false, blocked_by: [], reason_code: `http_${input.httpStatus}` };
  }
  if (!input.isHtml) {
    return { value: false, blocked_by: [], reason_code: 'not_html' };
  }

  if (input.robotsState === 'disallowed') {
    blocked.push('robots');
    reason ??= 'robots_disallow';
  }
  if (input.metaDirectives.some((value) => value === 'noindex' || value === 'none')) {
    blocked.push('meta');
    reason ??= 'meta_noindex';
  }
  if (input.xRobotsTag !== null && NOINDEX.test(input.xRobotsTag)) {
    blocked.push('header');
    reason ??= 'x_robots_noindex';
  }
  if (input.canonicalState === 'other') {
    blocked.push('canonical');
    reason ??= 'canonicalized_to_other_url';
  }

  return { value: blocked.length === 0, blocked_by: blocked, reason_code: reason };
}
