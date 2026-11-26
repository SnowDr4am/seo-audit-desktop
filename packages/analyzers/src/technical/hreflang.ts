import type { HreflangReport, PageRecord } from '@scanner/report-schema';

export type HreflangInput = {
  pages: PageRecord[];
  /** Injected so analyzers keep their promise of importing nothing from the crawler. */
  normalize: (href: string, base: string) => string | null;
};

/** BCP-47 as far as an SEO check needs it: language, optional script, optional region. */
const VALUE_PATTERN = /^[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|\d{3}))?$/;

const isValid = (value: string): boolean =>
  value.toLowerCase() === 'x-default' || VALUE_PATTERN.test(value);

/**
 * Deterministic hreflang rules (CP2 § 7). Bounded crawl is respected everywhere: a target the
 * crawl never fetched produces an `unverified` entry, never a claim that a reciprocal link
 * is missing.
 */
export function analyzeHreflang(input: HreflangInput): HreflangReport {
  const byUrl = new Map(input.pages.map((page) => [page.normalized_url, page]));
  const report: HreflangReport = {
    pages_with_hreflang: 0,
    entries: 0,
    languages: [],
    has_x_default: false,
    invalid: [],
    duplicates: [],
    missing_self: [],
    missing_reciprocal: [],
    unverified: [],
    target_not_ok: [],
    target_not_indexable: [],
    canonical_conflicts: [],
  };

  const languages = new Set<string>();
  const resolvedByPage = new Map<string, { value: string; target: string | null }[]>();

  for (const page of input.pages) {
    const entries = page.raw?.hreflang ?? [];
    if (entries.length === 0) continue;
    report.pages_with_hreflang += 1;
    report.entries += entries.length;

    const resolved = entries.map((entry) => ({
      value: entry.hreflang.trim(),
      target: input.normalize(entry.href, page.final_url),
    }));
    resolvedByPage.set(page.normalized_url, resolved);

    const seenValues = new Set<string>();
    const seenTargets = new Set<string>();
    for (const entry of resolved) {
      const lower = entry.value.toLowerCase();
      languages.add(lower);
      if (lower === 'x-default') report.has_x_default = true;

      if (!isValid(entry.value)) {
        report.invalid.push({
          url: page.normalized_url,
          value: entry.value,
          target: entry.target,
          code: 'invalid_syntax',
        });
      }
      if (seenValues.has(lower)) {
        report.duplicates.push({
          url: page.normalized_url,
          value: entry.value,
          target: entry.target,
          code: 'duplicate_value',
        });
      }
      seenValues.add(lower);
      // `x-default` legitimately points at the same URL as one of the languages, so a shared
      // target is only a duplicate when both sides are real language variants.
      if (lower !== 'x-default' && entry.target !== null && seenTargets.has(entry.target)) {
        report.duplicates.push({
          url: page.normalized_url,
          value: entry.value,
          target: entry.target,
          code: 'duplicate_target',
        });
      }
      if (entry.target !== null && lower !== 'x-default') seenTargets.add(entry.target);
    }

    const selfEntry = resolved.find((entry) => entry.target === page.normalized_url);
    if (selfEntry === undefined) report.missing_self.push(page.normalized_url);
    else if (page.canonical.resolved !== null && page.canonical.resolved !== page.normalized_url) {
      report.canonical_conflicts.push({
        url: page.normalized_url,
        value: selfEntry.value,
        target: page.canonical.resolved,
        code: 'self_hreflang_vs_canonical',
      });
    }
  }

  for (const [url, entries] of resolvedByPage.entries()) {
    for (const entry of entries) {
      if (entry.target === null || entry.target === url) continue;
      const target = byUrl.get(entry.target);
      if (target === undefined) {
        report.unverified.push({
          url,
          value: entry.value,
          target: entry.target,
          code: 'target_outside_crawl_scope',
        });
        continue;
      }
      if (target.error_code !== null || target.http_status < 200 || target.http_status >= 300) {
        report.target_not_ok.push({
          url,
          value: entry.value,
          target: entry.target,
          code: 'target_not_200',
        });
        continue;
      }
      if (!target.indexable.value) {
        report.target_not_indexable.push({
          url,
          value: entry.value,
          target: entry.target,
          code: 'target_not_indexable',
        });
      }
      const back = resolvedByPage.get(entry.target);
      if (back === undefined) {
        report.unverified.push({
          url,
          value: entry.value,
          target: entry.target,
          code: 'target_has_no_hreflang_observed',
        });
        continue;
      }
      if (!back.some((candidate) => candidate.target === url)) {
        report.missing_reciprocal.push({
          url,
          value: entry.value,
          target: entry.target,
          code: 'reciprocal_missing',
        });
      }
    }
  }

  report.languages = [...languages].sort();
  return report;
}
