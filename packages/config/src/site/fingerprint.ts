/**
 * Template fingerprinting is a *versioned* algorithm: the hash is stored in the audit and
 * compared across audits, so changing any input below is a version bump, never a silent edit.
 * Tuning lives here rather than in `.env` for the same reason as the crawl policy.
 */
export const FINGERPRINT_VERSION = 'fingerprint@1';

export type FingerprintPolicy = {
  version: string;
  /** Landmark/structural tokens kept from the document skeleton, in document order. */
  maxLayoutTokens: number;
  /** Most frequent normalized class tokens kept as a structural signal. */
  maxClassTokens: number;
  /** A class token must appear at least this often to count as part of the skeleton. */
  minClassTokenCount: number;
  /** Length of the hex digest stored as `template_id`. */
  digestLength: number;
};

export const fingerprintPolicy: FingerprintPolicy = {
  version: FINGERPRINT_VERSION,
  maxLayoutTokens: 64,
  maxClassTokens: 12,
  minClassTokenCount: 2,
  digestLength: 16,
};

/**
 * Structural elements whose presence and order describe a layout. Everything else (spans,
 * divs, text) is noise: it changes with content while the template stays the same.
 */
export const LAYOUT_TAGS = [
  'header',
  'nav',
  'main',
  'section',
  'article',
  'aside',
  'footer',
  'form',
  'table',
  'ul',
  'ol',
  'dl',
  'figure',
  'video',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
] as const;
