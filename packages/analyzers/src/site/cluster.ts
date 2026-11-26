import { classificationPolicy, fingerprintPolicy, templatePolicy } from '@scanner/config';
import type {
  PageRecord,
  PageType,
  TemplateCluster,
  TemplateOutlier,
  TemplateRepresentative,
} from '@scanner/report-schema';
import type { HtmlExtraction } from '../html/extract.js';
import { bodySignalsOf, classifyPage } from './classify.js';
import { fingerprintPage, type StructuralSignature } from './fingerprint.js';
import { labelForTemplate, matchesPattern, urlPatternsOf } from './urlPattern.js';

export type ClusteringInput = {
  pages: PageRecord[];
  /** Raw-HTML extraction per normalized URL; pages without one cannot be fingerprinted. */
  extractions: Map<string, HtmlExtraction>;
  /** Everything discovery knows about, including URLs the bounded crawl never fetched. */
  discoveredUrls: string[];
  seedUrl: string;
};

export type ClusteringResult = {
  clusters: TemplateCluster[];
  /** Signature kept as developer evidence; the hash alone is not an explanation. */
  signatures: Map<string, StructuralSignature>;
  /** Crawled URLs that produced no HTML and therefore belong to no template. */
  unclustered: string[];
};

const average = (values: number[]): number =>
  values.length === 0
    ? 0
    : Number((values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(2));

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
};

const modeOf = <T extends string | number | boolean>(values: T[]): T | null => {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const ranked = [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || (String(a[0]) < String(b[0]) ? -1 : 1),
  );
  return ranked[0]?.[0] ?? null;
};

/** Deterministic and free of finding data, so screenshots can be taken before TECHNICAL. */
function pickRepresentatives(pages: PageRecord[]): TemplateRepresentative[] {
  const words = (page: PageRecord): number => page.raw?.word_count ?? 0;
  const sorted = [...pages].sort((a, b) => (a.normalized_url < b.normalized_url ? -1 : 1));
  if (sorted.length === 0) return [];

  const byLength = [...sorted].sort(
    (a, b) =>
      a.normalized_url.length - b.normalized_url.length ||
      (a.normalized_url < b.normalized_url ? -1 : 1),
  );
  const byDepth = [...sorted].sort(
    (a, b) =>
      (a.depth ?? Number.MAX_SAFE_INTEGER) - (b.depth ?? Number.MAX_SAFE_INTEGER) ||
      (a.normalized_url < b.normalized_url ? -1 : 1),
  );
  const medianWords = median(sorted.map(words));
  const byMedian = [...sorted].sort(
    (a, b) =>
      Math.abs(words(a) - medianWords) - Math.abs(words(b) - medianWords) ||
      (a.normalized_url < b.normalized_url ? -1 : 1),
  );
  const byLongest = [...sorted].sort(
    (a, b) => words(b) - words(a) || (a.normalized_url < b.normalized_url ? -1 : 1),
  );
  const byOutlinks = [...sorted].sort(
    (a, b) => b.outlink_count - a.outlink_count || (a.normalized_url < b.normalized_url ? -1 : 1),
  );

  const candidates: [PageRecord | undefined, string][] = [
    [byLength[0], 'shortest_url'],
    [byDepth[0], 'shallowest'],
    [byMedian[0], 'median_content'],
    [byLongest[0], 'longest_content'],
    [byOutlinks[0], 'most_outlinks'],
  ];

  const chosen = new Map<string, TemplateRepresentative>();
  for (const [page, reason] of candidates) {
    if (page === undefined || chosen.has(page.normalized_url)) continue;
    if (chosen.size >= templatePolicy.maxRepresentatives) break;
    chosen.set(page.normalized_url, {
      url: page.normalized_url,
      reason_code: reason,
      depth: page.depth,
      findings: 0,
      word_count: words(page),
      screenshot_ref: null,
    });
  }
  return [...chosen.values()];
}

/** Pages that break the template's own habits — individual exceptions, not a template defect. */
function findOutliers(pages: PageRecord[]): TemplateOutlier[] {
  if (pages.length < templatePolicy.minPagesForSystemic) return [];
  const withRaw = pages.filter((page) => page.raw !== null);
  if (withRaw.length < templatePolicy.minPagesForSystemic) return [];

  const modeH1 = modeOf(withRaw.map((page) => page.raw!.h1_count));
  const modeDescription = modeOf(withRaw.map((page) => page.raw!.meta_description !== null));
  const modeCanonical = modeOf(withRaw.map((page) => page.canonical.state));
  const modeIndexable = modeOf(withRaw.map((page) => page.indexable.value));
  const modeTitle = modeOf(withRaw.map((page) => page.raw!.title !== null));
  const medianWords = median(withRaw.map((page) => page.raw!.word_count));

  const outliers: TemplateOutlier[] = [];
  for (const page of withRaw) {
    const raw = page.raw!;
    const codes: string[] = [];
    if (modeH1 !== null && raw.h1_count !== modeH1) codes.push('h1_count_differs');
    if (modeTitle === true && raw.title === null) codes.push('title_missing_in_template');
    if (modeDescription === true && raw.meta_description === null) {
      codes.push('description_missing_in_template');
    }
    if (modeCanonical !== null && page.canonical.state !== modeCanonical) {
      codes.push('canonical_state_differs');
    }
    if (modeIndexable !== null && page.indexable.value !== modeIndexable) {
      codes.push('indexability_differs');
    }
    if (
      medianWords > 0 &&
      (raw.word_count < medianWords * 0.4 || raw.word_count > medianWords * 2.5)
    ) {
      codes.push('content_length_outlier');
    }
    if (codes.length > 0) outliers.push({ url: page.normalized_url, reason_codes: codes.sort() });
  }
  return outliers.sort((a, b) => (a.url < b.url ? -1 : 1));
}

function characteristicsOf(signature: StructuralSignature): { key: string; value: string }[] {
  const rows: { key: string; value: string }[] = [
    { key: 'layout', value: signature.layout.slice(0, 8).join(' › ') || '—' },
    { key: 'headings', value: signature.headings.join(' › ') || '—' },
    { key: 'schema', value: signature.schema.join(', ') || '—' },
    { key: 'meta', value: signature.meta.join(', ') || '—' },
  ];
  if (signature.classes.length > 0) {
    rows.push({ key: 'classes', value: signature.classes.slice(0, 6).join(', ') });
  }
  return rows;
}

/**
 * Groups the crawled pages into templates (CP2 § 2). Grouping is by structural fingerprint
 * alone; URL patterns are *derived* from each group afterwards, so nothing here encodes a
 * site-specific path rule.
 */
export function clusterPages(input: ClusteringInput): ClusteringResult {
  const signatures = new Map<string, StructuralSignature>();
  const groups = new Map<string, PageRecord[]>();
  const unclustered: string[] = [];

  for (const page of [...input.pages].sort((a, b) =>
    a.normalized_url < b.normalized_url ? -1 : 1,
  )) {
    const extraction = input.extractions.get(page.normalized_url);
    if (extraction === undefined || page.raw === null) {
      unclustered.push(page.normalized_url);
      continue;
    }
    const { fingerprint, signature } = fingerprintPage(extraction);
    signatures.set(fingerprint, signature);
    const bucket = groups.get(fingerprint);
    if (bucket === undefined) groups.set(fingerprint, [page]);
    else bucket.push(page);
  }

  // A page with no HTML belongs to no template, but its URL still says what it is: `/login`
  // is an auth page whether or not the crawler could read it.
  for (const page of input.pages) {
    if (!unclustered.includes(page.normalized_url)) continue;
    const classification = classifyPage({
      url: page.normalized_url,
      depth: page.depth,
      isSeed: page.normalized_url === input.seedUrl,
      schemaTypes: [],
      wordCount: 0,
      headingCount: 0,
      internalLinks: 0,
      hasRaw: false,
    });
    page.page_type = classification.pageType;
    page.page_type_confidence = classification.confidence;
    page.page_type_reasons = classification.reasons;
  }

  const crawled = new Set(input.pages.map((page) => page.normalized_url));
  const notCrawled = input.discoveredUrls.filter((url) => !crawled.has(url));

  const clusters: TemplateCluster[] = [];
  for (const [fingerprint, pages] of groups.entries()) {
    const urls = pages.map((page) => page.normalized_url);
    const patterns = urlPatternsOf(urls);

    const classifications = pages.map((page) => {
      const extraction = input.extractions.get(page.normalized_url);
      return classifyPage({
        url: page.normalized_url,
        depth: page.depth,
        isSeed: page.normalized_url === input.seedUrl,
        schemaTypes: page.raw?.structured_data.types ?? [],
        wordCount: page.raw?.word_count ?? 0,
        headingCount: page.raw?.headings.length ?? 0,
        internalLinks: page.raw?.internal_link_count ?? 0,
        hasRaw: page.raw !== null,
        ...(extraction === undefined ? {} : bodySignalsOf(extraction)),
      });
    });
    pages.forEach((page, index) => {
      const classification = classifications[index]!;
      page.template_id = fingerprint;
      page.page_type = classification.pageType;
      page.page_type_confidence = classification.confidence;
      page.page_type_reasons = classification.reasons;
    });

    const typeCounts = new Map<PageType, number>();
    for (const classification of classifications) {
      if (classification.pageType === 'unknown') continue;
      typeCounts.set(classification.pageType, (typeCounts.get(classification.pageType) ?? 0) + 1);
    }
    const topType = [...typeCounts.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    )[0];
    const agreement = topType === undefined ? 0 : topType[1] / pages.length;
    const templateType: PageType =
      topType !== undefined && agreement >= classificationPolicy.templateMajority
        ? topType[0]
        : 'unknown';
    const typeConfidence =
      templateType === 'unknown'
        ? 0
        : Number(
            (
              agreement *
              average(
                classifications.filter((c) => c.pageType === templateType).map((c) => c.confidence),
              )
            ).toFixed(3),
          );
    const typeReasons =
      templateType === 'unknown'
        ? ['classify.template_signals_disagree']
        : [
            ...new Set(
              classifications.filter((c) => c.pageType === templateType).flatMap((c) => c.reasons),
            ),
          ].sort();

    const populationOnly = notCrawled.filter((url) =>
      patterns.some((pattern) => matchesPattern(url, pattern)),
    );
    const depths = pages
      .map((page) => page.depth)
      .filter((depth): depth is number => depth !== null);
    const signature = signatures.get(fingerprint)!;

    clusters.push({
      template_id: fingerprint,
      fingerprint,
      algorithm_version: fingerprintPolicy.version,
      label: labelForTemplate(patterns, [
        ...pages.map((page) => page.normalized_url),
        ...populationOnly,
      ]),
      page_type: templateType,
      page_type_confidence: typeConfidence,
      page_type_reasons: typeReasons,
      url_patterns: patterns,
      coverage: {
        observed: pages.length,
        discovered: pages.length + populationOnly.length,
        ratio:
          pages.length + populationOnly.length === 0
            ? null
            : Number((pages.length / (pages.length + populationOnly.length)).toFixed(3)),
        rendered: pages.filter((page) => page.render.state === 'rendered').length,
        screenshots: 0,
      },
      indexable: pages.filter((page) => page.indexable.value).length,
      depth: {
        min: depths.length === 0 ? null : Math.min(...depths),
        max: depths.length === 0 ? null : Math.max(...depths),
        avg: depths.length === 0 ? null : average(depths),
      },
      inlinks: {
        min: Math.min(...pages.map((page) => page.inlink_count)),
        max: Math.max(...pages.map((page) => page.inlink_count)),
        avg: average(pages.map((page) => page.inlink_count)),
      },
      outlinks: {
        min: Math.min(...pages.map((page) => page.outlink_count)),
        max: Math.max(...pages.map((page) => page.outlink_count)),
        avg: average(pages.map((page) => page.outlink_count)),
      },
      characteristics: characteristicsOf(signature),
      urls,
      representatives: pickRepresentatives(pages),
      findings: [],
      outliers: findOutliers(pages),
      evidence_ids: [],
    });
  }

  clusters.sort(
    (a, b) =>
      b.coverage.observed - a.coverage.observed ||
      (a.label < b.label ? -1 : a.label > b.label ? 1 : a.template_id < b.template_id ? -1 : 1),
  );

  // Two structurally different templates can legitimately live under one URL pattern
  // (two landing layouts under `/ru/*`). Numbering them keeps the label a usable name.
  const labelCounts = new Map<string, number>();
  for (const cluster of clusters) {
    labelCounts.set(cluster.label, (labelCounts.get(cluster.label) ?? 0) + 1);
  }
  const seenLabels = new Map<string, number>();
  for (const cluster of clusters) {
    if ((labelCounts.get(cluster.label) ?? 0) < 2) continue;
    const ordinal = (seenLabels.get(cluster.label) ?? 0) + 1;
    seenLabels.set(cluster.label, ordinal);
    cluster.label = `${cluster.label} #${ordinal}`;
  }

  return { clusters, signatures, unclustered: unclustered.sort() };
}
