import { visibilityScorePolicy as P } from '@scanner/config';
import type { AuditResult } from './auditResult.js';
import type { SignalState } from './siteSignals.js';

export type VisibilityInput = {
  /** `null` when the index was not checked. */
  index: { checked: number; inIndex: number } | null;
  /** Best position per checked query, `null` where the site was not in the checked window. */
  serp: { bestRanks: (number | null)[] } | null;
  /** Demand coverage, 0–100, or `null` when it was not measurable. */
  coverage: number | null;
  /** Per landing: its text length over the Top median for its type; `null` when unread. */
  landingTextRatios: number[] | null;
  /** Commercial and trust elements; `null` for an element the audit could not tell. */
  commercial: {
    price: boolean | null;
    reviews: boolean | null;
    legal: boolean | null;
    contacts: boolean | null;
  };
};

export type VisibilityPart = keyof typeof P.weights;

export type VisibilityScore = {
  version: string;
  /** `null` when no part was measured at all. */
  value: number | null;
  parts: { part: VisibilityPart; value: number | null; weight: number }[];
  capped_by: 'not_indexed' | null;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
};

/**
 * «Содержание и видимость»: whether the site can be found and whether it answers as fully as
 * the pages already in the Top. It is the number that explains positions — a site built to
 * every rule scores near 100 on technical health and near zero here while it is out of the
 * index — so it is kept apart from technical health instead of blended into it.
 */
export function scoreVisibility(input: VisibilityInput): VisibilityScore {
  const commercialKnown = Object.values(input.commercial).filter(
    (value): value is boolean => value !== null,
  );
  const parts: VisibilityScore['parts'] = [
    {
      part: 'index',
      value:
        input.index === null || input.index.checked === 0
          ? null
          : input.index.inIndex / input.index.checked,
      weight: P.weights.index,
    },
    {
      part: 'serp',
      value:
        input.serp === null || input.serp.bestRanks.length === 0
          ? null
          : input.serp.bestRanks.filter((rank) => rank !== null && rank <= P.serpFoundWithin)
              .length / input.serp.bestRanks.length,
      weight: P.weights.serp,
    },
    {
      part: 'coverage',
      value: input.coverage === null ? null : clamp01(input.coverage / 100),
      weight: P.weights.coverage,
    },
    {
      part: 'completeness',
      value:
        input.landingTextRatios === null || input.landingTextRatios.length === 0
          ? null
          : clamp01(median(input.landingTextRatios)),
      weight: P.weights.completeness,
    },
    {
      part: 'commercial',
      value:
        commercialKnown.length === 0
          ? null
          : commercialKnown.filter(Boolean).length / commercialKnown.length,
      weight: P.weights.commercial,
    },
  ];

  const measured = parts.filter((entry) => entry.value !== null);
  if (measured.length === 0) {
    return { version: P.version, value: null, parts, capped_by: null };
  }
  const weight = measured.reduce((sum, entry) => sum + entry.weight, 0);
  const raw = measured.reduce((sum, entry) => sum + entry.weight * entry.value!, 0) / weight;
  const notIndexed = input.index !== null && input.index.checked > 0 && input.index.inIndex === 0;
  const value = Math.round(raw * 100);
  return {
    version: P.version,
    value: notIndexed ? Math.min(value, P.notIndexedCap) : value,
    parts,
    capped_by: notIndexed && value > P.notIndexedCap ? 'not_indexed' : null,
  };
}

/** Page kinds a visitor from search lands on; articles are measured against other articles. */
const LANDING_KINDS: ReadonlySet<string> = new Set([
  'landing',
  'home',
  'pricing',
  'product',
  'category',
]);

const presenceOf = (state: SignalState | undefined): boolean | null =>
  state === 'detected' ? true : state === 'not_detected_in_checked_html' ? false : null;

/**
 * The visibility inputs read off a stored audit. Every part the audit did not measure stays
 * `null`, so an audit written before the index check scores on what it did measure instead of
 * being punished for a question it never asked.
 */
export function visibilityInputOf(result: AuditResult): VisibilityInput {
  const search = result.search_intelligence.data;
  const index = search?.index ?? null;
  const serp = (search?.serp ?? []).filter((query) => query.depth_checked > 0);
  const coverage = search?.coverage_score ?? null;
  const coverageValue =
    coverage === null || coverage.sufficiency?.state === 'insufficient_evidence'
      ? null
      : coverage.value;

  const competitors = result.competitor_intelligence.data;
  const medians = new Map<string, number>();
  for (const benchmark of competitors?.content_benchmarks ?? []) {
    const metric = benchmark.metrics.find((entry) => entry.code === 'content_word_count');
    if (metric !== undefined && metric.median > 0) medians.set(benchmark.page_type, metric.median);
  }
  const ratios = (competitors?.target_profiles ?? [])
    .filter((profile) => LANDING_KINDS.has(profile.page_type) && profile.content_word_count > 0)
    .flatMap((profile) => {
      const median = medians.get(profile.page_type);
      return median === undefined ? [] : [profile.content_word_count / median];
    });

  const signals = result.commercial_factors.data;
  const commercialSite = signals?.site_profile.kind === 'commercial';
  const trust = signals?.trust;
  const direct = trust?.contacts.direct;
  return {
    index:
      index === null || index.status !== 'checked'
        ? null
        : { checked: index.checked_urls, inIndex: index.in_index_urls },
    serp: serp.length === 0 ? null : { bestRanks: serp.map((query) => query.best_rank) },
    coverage: coverageValue,
    landingTextRatios: ratios.length === 0 ? null : ratios,
    commercial: {
      price: commercialSite ? presenceOf(signals?.commercial.price_state) : null,
      reviews: presenceOf(trust?.social_proof.state),
      legal: presenceOf(
        signals?.site_profile.ru_jurisdiction === true
          ? trust?.registration_ids.state
          : trust?.legal_details.state,
      ),
      contacts: direct === true || direct === false ? direct : presenceOf(trust?.contacts.state),
    },
  };
}
