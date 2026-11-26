/**
 * How a repeated page-level finding becomes a template-level statement, and how a template
 * chooses the pages it shows as representative. Typed and versioned (never `.env`): these
 * numbers decide whether the report says "systemic" or "exception".
 */
export const TEMPLATE_POLICY_VERSION = 'templates@1';

export type TemplatePolicy = {
  version: string;
  /** A cluster smaller than this is reported, but nothing about it is called systemic. */
  minPagesForSystemic: number;
  /** Share of a template's *observed* pages that must be affected for "systemic". */
  systemicMinCoverage: number;
  /** …and at least this many pages, so 2/2 does not outrank 18/20. */
  systemicMinAffected: number;
  /** At or below this share the affected pages are individual exceptions. */
  exceptionMaxCoverage: number;
  /** …and at most this many pages. */
  exceptionMaxAffected: number;
  /** Representative pages kept per template. */
  maxRepresentatives: number;
  /** Templates that get a screenshot, largest observed page count first. */
  maxScreenshotTemplates: number;
  /** Screenshots captured per template. */
  maxScreenshotsPerTemplate: number;
};

export const templatePolicy: TemplatePolicy = {
  version: TEMPLATE_POLICY_VERSION,
  minPagesForSystemic: 3,
  systemicMinCoverage: 0.6,
  systemicMinAffected: 3,
  exceptionMaxCoverage: 0.25,
  exceptionMaxAffected: 3,
  maxRepresentatives: 5,
  maxScreenshotTemplates: 4,
  maxScreenshotsPerTemplate: 1,
};
