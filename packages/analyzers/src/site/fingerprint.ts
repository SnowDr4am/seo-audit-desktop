import { createHash } from 'node:crypto';
import { fingerprintPolicy } from '@scanner/config';
import type { HtmlExtraction } from '../html/extract.js';

/**
 * Everything the fingerprint is allowed to see. The list is deliberately free of values that
 * change with the *content* of a page — no title, no H1 text, no article body, no product
 * name, no id and no timestamp — because two articles built by one template must land in one
 * cluster (CP2 § 1). Counts are excluded for the same reason: a listing with 3 items and one
 * with 30 are the same template.
 */
export type StructuralSignature = {
  version: string;
  /** Layout tags in document order, consecutive repeats collapsed. */
  layout: string[];
  /** Heading levels in document order, consecutive repeats collapsed. */
  headings: string[];
  /** Which layout tags the document uses at all. */
  blocks: string[];
  /** Repeated class stems, generated hashes normalised away. */
  classes: string[];
  /** schema.org `@type` values declared on the page. */
  schema: string[];
  /** Which head-level fields the template fills in — presence only, never the value. */
  meta: string[];
};

export type FingerprintResult = {
  fingerprint: string;
  signature: StructuralSignature;
};

const metaFlags = (extraction: HtmlExtraction): string[] => {
  const flags: string[] = [];
  if (extraction.title !== null) flags.push('title');
  if (extraction.metaDescription !== null) flags.push('description');
  if (extraction.canonical !== null) flags.push('canonical');
  if (extraction.metaRobots !== null) flags.push('robots');
  if (extraction.lang !== null) flags.push('lang');
  if (extraction.hreflang.length > 0) flags.push('hreflang');
  if (extraction.social.ogTitle !== null) flags.push('og:title');
  if (extraction.social.ogImage !== null) flags.push('og:image');
  if (extraction.social.ogType !== null) flags.push(`og:type=${extraction.social.ogType}`);
  if (extraction.social.twitterCard !== null) flags.push('twitter');
  if (extraction.structuredData.blockCount > 0) flags.push('jsonld');
  return flags;
};

export function structuralSignature(extraction: HtmlExtraction): StructuralSignature {
  return {
    version: fingerprintPolicy.version,
    layout: extraction.structure.layout,
    headings: extraction.structure.headingPattern,
    blocks: Object.keys(extraction.structure.blockCounts).sort(),
    classes: extraction.structure.classTokens.map((entry) => entry.token).sort(),
    schema: [...extraction.structuredData.types].sort(),
    meta: metaFlags(extraction),
  };
}

/** Stable across runs and across machines: a sorted, canonical JSON of the signature. */
export function fingerprintOf(signature: StructuralSignature): string {
  const canonical = JSON.stringify([
    signature.version,
    signature.layout,
    signature.headings,
    signature.blocks,
    signature.classes,
    signature.schema,
    signature.meta,
  ]);
  return createHash('sha256')
    .update(canonical)
    .digest('hex')
    .slice(0, fingerprintPolicy.digestLength);
}

export function fingerprintPage(extraction: HtmlExtraction): FingerprintResult {
  const signature = structuralSignature(extraction);
  return { fingerprint: fingerprintOf(signature), signature };
}
