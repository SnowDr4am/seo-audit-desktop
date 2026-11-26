import type { HeadingsReport, PageRecord } from '@scanner/report-schema';

const REPEAT_THRESHOLD = 3;
const SAMPLE = 15;

/**
 * H2–H6 structure (CP2 § 10). A skipped level is reported as an observation, not as a
 * ranking defect: `H2 → H4` is a hierarchy note, and the report says so rather than dressing
 * it up as a critical SEO error.
 */
export function analyzeHeadings(pages: PageRecord[]): HeadingsReport {
  const checked = pages.filter(
    (page) => page.raw !== null && page.error_code === null && page.indexable.value,
  );

  const report: HeadingsReport = {
    pages_checked: checked.length,
    headings_total: 0,
    level_counts: {},
    skipped_levels: [],
    empty_headings: [],
    starts_below_h1: [],
    repeated_headings: [],
  };

  for (const page of checked) {
    const headings = page.raw!.headings;
    report.headings_total += headings.length;
    for (const heading of headings) {
      const key = `h${heading.level}`;
      report.level_counts[key] = (report.level_counts[key] ?? 0) + 1;
    }

    const first = headings[0];
    if (first !== undefined && first.level > 1) {
      report.starts_below_h1.push({
        url: page.normalized_url,
        code: 'starts_below_h1',
        detail: `h${first.level}`,
      });
    }

    let previous: number | null = null;
    for (const heading of headings) {
      if (heading.empty) {
        report.empty_headings.push({
          url: page.normalized_url,
          code: 'empty_heading',
          detail: `h${heading.level}`,
        });
      }
      if (previous !== null && heading.level > previous + 1) {
        report.skipped_levels.push({
          url: page.normalized_url,
          code: 'skipped_level',
          detail: `h${previous} → h${heading.level}`,
        });
      }
      previous = heading.level;
    }

    const repeats = new Map<string, number>();
    for (const heading of headings) {
      if (heading.text === '') continue;
      const key = `h${heading.level}|${heading.text}`;
      repeats.set(key, (repeats.get(key) ?? 0) + 1);
    }
    for (const [key, count] of [...repeats.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    )) {
      if (count < REPEAT_THRESHOLD) continue;
      report.repeated_headings.push({
        url: page.normalized_url,
        code: 'repeated_heading',
        detail: `${key.split('|')[0]} ×${count}: ${key.split('|').slice(1).join('|').slice(0, 80)}`,
      });
    }
  }

  report.skipped_levels = report.skipped_levels.slice(0, SAMPLE);
  report.empty_headings = report.empty_headings.slice(0, SAMPLE);
  report.starts_below_h1 = report.starts_below_h1.slice(0, SAMPLE);
  report.repeated_headings = report.repeated_headings.slice(0, SAMPLE);
  return report;
}
