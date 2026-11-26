import { imagePolicy } from '@scanner/config';
import type { ImagesReport, PageRecord } from '@scanner/report-schema';

const SAMPLE = 10;

/**
 * Image analysis from the markup only (CP2 § 9): no image bytes are downloaded, so anything
 * that would need the file — real dimensions, weight — stays unreported rather than guessed.
 * `alt=""` is treated as a deliberate decorative marker, not as a missing alt.
 */
export function analyzeImages(pages: PageRecord[]): ImagesReport {
  const checked = pages.filter((page) => page.raw !== null && page.error_code === null);

  const report: ImagesReport = {
    pages_checked: checked.length,
    images_total: 0,
    alt_missing: 0,
    alt_empty: 0,
    without_dimensions: 0,
    lazy: 0,
    external: 0,
    data_uri: 0,
    pages_with_missing_alt: [],
    pages_without_dimensions: [],
    pages_with_excessive_images: [],
    duplicate_alt: [],
    probed: 0,
    large_images: [],
  };

  const altGroups = new Map<string, Set<string>>();

  for (const page of checked) {
    const images = page.raw!.images;
    report.images_total += images.total;
    report.alt_missing += images.alt_missing;
    report.alt_empty += images.alt_empty;
    report.without_dimensions += images.without_dimensions;
    report.lazy += images.lazy;
    report.external += images.external;
    report.data_uri += images.data_uri;

    if (images.total > 0 && images.alt_missing / images.total >= imagePolicy.missingAltShare) {
      report.pages_with_missing_alt.push(page.normalized_url);
    }
    if (images.total > 0 && images.without_dimensions === images.total) {
      report.pages_without_dimensions.push(page.normalized_url);
    }
    if (images.total >= imagePolicy.excessivePerPage) {
      report.pages_with_excessive_images.push(page.normalized_url);
    }

    for (const image of images.samples) {
      const alt = image.alt;
      if (alt === null || alt.trim() === '') continue;
      const bucket = altGroups.get(alt) ?? new Set<string>();
      bucket.add(page.normalized_url);
      altGroups.set(alt, bucket);
    }
  }

  report.duplicate_alt = [...altGroups.entries()]
    .filter(([, urls]) => urls.size >= 3)
    .map(([alt, urls]) => ({ alt, count: urls.size, urls: [...urls].sort().slice(0, SAMPLE) }))
    .sort((a, b) => b.count - a.count || (a.alt < b.alt ? -1 : 1))
    .slice(0, SAMPLE);

  report.pages_with_missing_alt.sort();
  report.pages_without_dimensions.sort();
  report.pages_with_excessive_images.sort();
  return report;
}
