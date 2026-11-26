import { CONTENT_BENCHMARK_VERSION, contentBenchmarkThresholds } from '@scanner/config';
import type {
  ContentBenchmark,
  ContentBenchmarkMetric,
  CompetitorPageProfile,
  PageType,
} from '@scanner/report-schema';
import { isReadableProfile } from './profile.js';

export { CONTENT_BENCHMARK_VERSION };

/**
 * The measurable properties of a page whose spread across the Top says something a reader can
 * act on. Every one of them is counted off the markup the audit read — none is a score, none
 * is weighted, and none is turned into a target.
 */
const METRICS: { code: string; read: (profile: CompetitorPageProfile) => number }[] = [
  { code: 'word_count', read: (profile) => profile.word_count },
  { code: 'content_word_count', read: (profile) => profile.content_word_count },
  { code: 'heading_count', read: (profile) => profile.headings.length },
  { code: 'section_count', read: (profile) => profile.section_count },
  { code: 'image_count', read: (profile) => profile.image_count },
  { code: 'internal_link_count', read: (profile) => profile.internal_link_count },
];

/** Nearest-rank on a sorted sample: no interpolation, so every number printed was measured. */
const quantile = (sorted: number[], share: number): number => {
  if (sorted.length === 0) return 0;
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[rank]!;
};

const distribution = (values: number[]): Omit<ContentBenchmarkMetric, 'code' | 'target_value'> => {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: quantile(sorted, 0.5),
    p25: quantile(sorted, 0.25),
    p75: quantile(sorted, 0.75),
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
  };
};

export type ContentBenchmarkInput = {
  competitorProfiles: CompetitorPageProfile[];
  targetProfiles: CompetitorPageProfile[];
};

/**
 * How much page the Top puts behind one kind of document, as a range rather than a number
 * (R5). Grouped by `page_type` so a card is described against cards; pages the audit could
 * not read are absent from both the sample and its count, because a page we failed to open
 * is not a short page. A type that too few pages or too few domains support produces nothing
 * at all — the honest answer to "what is normal here" is then that the audit does not know.
 */
export function buildContentBenchmarks(input: ContentBenchmarkInput): ContentBenchmark[] {
  const byType = new Map<PageType, CompetitorPageProfile[]>();
  for (const profile of input.competitorProfiles) {
    if (!isReadableProfile(profile)) continue;
    if (profile.page_type === 'unknown') continue;
    byType.set(profile.page_type, [...(byType.get(profile.page_type) ?? []), profile]);
  }

  const benchmarks: ContentBenchmark[] = [];
  for (const [pageType, profiles] of byType) {
    const domains = [...new Set(profiles.map((profile) => profile.domain))].sort();
    if (profiles.length < contentBenchmarkThresholds.minPages) continue;
    if (domains.length < contentBenchmarkThresholds.minDomains) continue;

    const ownPages = input.targetProfiles.filter(
      (profile) => isReadableProfile(profile) && profile.page_type === pageType,
    );

    benchmarks.push({
      version: CONTENT_BENCHMARK_VERSION,
      page_type: pageType,
      pages_measured: profiles.length,
      domains,
      // Named only when there is one page it could mean; with several, the site's own value
      // is a median of its pages and belongs to no single URL.
      target_url: ownPages.length === 1 ? ownPages[0]!.url : null,
      metrics: METRICS.map((metric) => ({
        code: metric.code,
        ...distribution(profiles.map(metric.read)),
        target_value: ownPages.length === 0 ? null : distribution(ownPages.map(metric.read)).median,
      })),
    });
  }

  return benchmarks.sort(
    (a, b) => b.pages_measured - a.pages_measured || (a.page_type < b.page_type ? -1 : 1),
  );
}
