import { technicalScorePolicy, templatePolicy } from '@scanner/config';
import type {
  ArchitectureSummary,
  CrawlCoverage,
  PageRecord,
  PageType,
  PageTypeSummary,
  TemplateCluster,
  TemplateFinding,
} from '@scanner/report-schema';

const SAMPLE = 5;

/**
 * Turns one finding's affected URLs into per-template statements (CP2 § 5). `observed` is the
 * number of pages of that template the crawl actually fetched — never the discovered
 * population — so the sentence stays "19 of 20 checked" rather than a claim about the site.
 */
export function breakdownByTemplate(
  affectedUrls: string[],
  clusters: TemplateCluster[],
): TemplateFinding[] {
  if (clusters.length === 0 || affectedUrls.length === 0) return [];
  const affected = new Set(affectedUrls);

  const rows: TemplateFinding[] = [];
  for (const cluster of clusters) {
    const hits = cluster.urls.filter((url) => affected.has(url));
    if (hits.length === 0) continue;
    const observed = cluster.urls.length;
    const coverage = observed === 0 ? 0 : hits.length / observed;

    const bigEnough = observed >= templatePolicy.minPagesForSystemic;
    const systemic =
      bigEnough &&
      coverage >= templatePolicy.systemicMinCoverage &&
      hits.length >= templatePolicy.systemicMinAffected;
    const exception =
      bigEnough &&
      !systemic &&
      coverage <= templatePolicy.exceptionMaxCoverage &&
      hits.length <= templatePolicy.exceptionMaxAffected;

    rows.push({
      template_id: cluster.template_id,
      code: '',
      severity: '',
      affected: hits.length,
      observed,
      coverage: Number(coverage.toFixed(3)),
      kind: systemic ? 'systemic' : exception ? 'exception' : 'mixed',
      sample_urls: [...hits].sort().slice(0, SAMPLE),
    });
  }
  return rows.sort((a, b) => b.affected - a.affected || b.coverage - a.coverage);
}

export function summarizePageTypes(
  pages: PageRecord[],
  clusters: TemplateCluster[],
): PageTypeSummary[] {
  const byType = new Map<PageType, PageTypeSummary>();
  const ensure = (type: PageType): PageTypeSummary => {
    const existing = byType.get(type);
    if (existing !== undefined) return existing;
    const created: PageTypeSummary = {
      page_type: type,
      observed: 0,
      discovered: 0,
      indexable: 0,
      templates: 0,
    };
    byType.set(type, created);
    return created;
  };

  for (const page of pages) {
    const row = ensure(page.page_type);
    row.observed += 1;
    if (page.indexable.value) row.indexable += 1;
  }
  for (const cluster of clusters) {
    const row = ensure(cluster.page_type);
    row.templates += 1;
    row.discovered += cluster.coverage.discovered;
  }
  for (const row of byType.values()) row.discovered = Math.max(row.discovered, row.observed);

  return [...byType.values()].sort(
    (a, b) => b.observed - a.observed || (a.page_type < b.page_type ? -1 : 1),
  );
}

export function summarizeArchitecture(input: {
  pages: PageRecord[];
  sitemapUrls: Set<string>;
  inlinks: Map<string, number>;
  /** Excluded from the no-inlink count, like `link_graph.pages_observed_no_inlinks_in_measured_graph`. */
  seedUrl?: string;
}): ArchitectureSummary {
  const depthHistogram: Record<string, number> = {};
  for (const page of input.pages) {
    const key = page.depth === null ? 'unlinked' : String(page.depth);
    depthHistogram[key] = (depthHistogram[key] ?? 0) + 1;
  }

  const byType = new Map<PageType, PageRecord[]>();
  for (const page of input.pages) {
    const bucket = byType.get(page.page_type);
    if (bucket === undefined) byType.set(page.page_type, [page]);
    else bucket.push(page);
  }

  const avg = (values: number[]): number =>
    values.length === 0
      ? 0
      : Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(2));

  return {
    depth_histogram: depthHistogram,
    sitemap_only_pages: input.pages.filter(
      (page) =>
        page.discovered_via.includes('sitemap') &&
        (input.inlinks.get(page.normalized_url) ?? 0) === 0,
    ).length,
    crawled_not_in_sitemap: input.pages.filter(
      (page) => !input.sitemapUrls.has(page.normalized_url),
    ).length,
    pages_without_inlinks: input.pages.filter(
      (page) =>
        (input.inlinks.get(page.normalized_url) ?? 0) === 0 &&
        page.normalized_url !== input.seedUrl,
    ).length,
    by_page_type: [...byType.entries()]
      .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
      .map(([pageType, pages]) => {
        const depths = pages.map((p) => p.depth).filter((d): d is number => d !== null);
        return {
          page_type: pageType,
          observed: pages.length,
          avg_depth: depths.length === 0 ? null : avg(depths),
          min_depth: depths.length === 0 ? null : Math.min(...depths),
          max_depth: depths.length === 0 ? null : Math.max(...depths),
          avg_inlinks: avg(pages.map((p) => p.inlink_count)),
          avg_outlinks: avg(pages.map((p) => p.outlink_count)),
          indexable: pages.filter((p) => p.indexable.value).length,
          sitemap_covered: pages.filter((p) => input.sitemapUrls.has(p.normalized_url)).length,
        };
      }),
  };
}

/**
 * Crawl coverage as an honest fraction. `sampled` is the flag that stops the report from
 * turning "19 of 20 checked" into "96% of the site" (CP2 § 17).
 */
export function summarizeCoverage(input: {
  discovered: number;
  observed: number;
  rendered: number;
}): CrawlCoverage {
  const ratio =
    input.discovered === 0
      ? null
      : Number(Math.min(1, input.observed / input.discovered).toFixed(3));
  return {
    discovered: Math.max(input.discovered, input.observed),
    observed: input.observed,
    rendered: input.rendered,
    ratio,
    sampled: ratio !== null && ratio < technicalScorePolicy.lowCrawlCoverage,
  };
}
