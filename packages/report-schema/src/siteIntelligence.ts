import { z } from 'zod';
import { pageType } from './page.js';

export const templateFindingScopeKind = z.enum(['systemic', 'exception', 'mixed']);
export type TemplateFindingScopeKind = z.infer<typeof templateFindingScopeKind>;

/**
 * One finding code as it looks at template level. `observed` is what the bounded crawl
 * actually checked — never the discovered population, so the report can say
 * "19 of 20 checked" instead of implying it measured the whole site (CP2 § 17).
 */
export const templateFinding = z.object({
  template_id: z.string(),
  code: z.string(),
  severity: z.string(),
  affected: z.number().int().nonnegative(),
  observed: z.number().int().nonnegative(),
  coverage: z.number().min(0).max(1),
  kind: templateFindingScopeKind,
  sample_urls: z.array(z.string()),
});
export type TemplateFinding = z.infer<typeof templateFinding>;

export const templateRepresentative = z.object({
  url: z.string(),
  /** Why this page represents the template — `shortest_url`, `most_findings`, … */
  reason_code: z.string(),
  depth: z.number().int().nonnegative().nullable(),
  findings: z.number().int().nonnegative(),
  word_count: z.number().int().nonnegative(),
  screenshot_ref: z.string().nullable(),
});
export type TemplateRepresentative = z.infer<typeof templateRepresentative>;

export const templateOutlier = z.object({
  url: z.string(),
  /** Stable codes: `h1_missing_in_template`, `description_missing_in_template`, … */
  reason_codes: z.array(z.string()),
});
export type TemplateOutlier = z.infer<typeof templateOutlier>;

export const templateCoverage = z.object({
  /** Pages of this template the crawler actually fetched. */
  observed: z.number().int().nonnegative(),
  /** URLs matching the template's URL patterns that discovery found but the crawl skipped. */
  discovered: z.number().int().nonnegative(),
  /** `null` when the population is genuinely unknown, so no ratio is invented. */
  ratio: z.number().min(0).max(1).nullable(),
  rendered: z.number().int().nonnegative(),
  screenshots: z.number().int().nonnegative(),
});
export type TemplateCoverage = z.infer<typeof templateCoverage>;

export const templateCluster = z.object({
  template_id: z.string(),
  fingerprint: z.string(),
  algorithm_version: z.string(),
  /** Human-facing name derived from the URL pattern, never from a model. */
  label: z.string(),
  page_type: pageType,
  page_type_confidence: z.number().min(0).max(1),
  page_type_reasons: z.array(z.string()),
  url_patterns: z.array(z.string()),
  coverage: templateCoverage,
  indexable: z.number().int().nonnegative(),
  depth: z.object({
    min: z.number().int().nonnegative().nullable(),
    max: z.number().int().nonnegative().nullable(),
    avg: z.number().nullable(),
  }),
  inlinks: z.object({ min: z.number().int(), max: z.number().int(), avg: z.number() }),
  outlinks: z.object({ min: z.number().int(), max: z.number().int(), avg: z.number() }),
  /** Compact structural description shown instead of the raw hash (CP2 § 23). */
  characteristics: z.array(z.object({ key: z.string(), value: z.string() })),
  urls: z.array(z.string()),
  representatives: z.array(templateRepresentative),
  findings: z.array(templateFinding),
  outliers: z.array(templateOutlier),
  evidence_ids: z.array(z.string()),
});
export type TemplateCluster = z.infer<typeof templateCluster>;

export const pageTypeSummary = z.object({
  page_type: pageType,
  observed: z.number().int().nonnegative(),
  discovered: z.number().int().nonnegative(),
  indexable: z.number().int().nonnegative(),
  templates: z.number().int().nonnegative(),
});
export type PageTypeSummary = z.infer<typeof pageTypeSummary>;

export const architectureSummary = z.object({
  depth_histogram: z.record(z.number().int().nonnegative()),
  sitemap_only_pages: z.number().int().nonnegative(),
  crawled_not_in_sitemap: z.number().int().nonnegative(),
  pages_without_inlinks: z.number().int().nonnegative(),
  by_page_type: z.array(
    z.object({
      page_type: pageType,
      observed: z.number().int().nonnegative(),
      avg_depth: z.number().nullable(),
      min_depth: z.number().int().nonnegative().nullable(),
      max_depth: z.number().int().nonnegative().nullable(),
      avg_inlinks: z.number(),
      avg_outlinks: z.number(),
      indexable: z.number().int().nonnegative(),
      sitemap_covered: z.number().int().nonnegative(),
    }),
  ),
});
export type ArchitectureSummary = z.infer<typeof architectureSummary>;

export const crawlCoverage = z.object({
  discovered: z.number().int().nonnegative(),
  observed: z.number().int().nonnegative(),
  rendered: z.number().int().nonnegative(),
  ratio: z.number().min(0).max(1).nullable(),
  /** True when the crawl saw so little of the site that ratios must not be generalised. */
  sampled: z.boolean(),
});
export type CrawlCoverage = z.infer<typeof crawlCoverage>;

export const siteIntelligenceData = z.object({
  fingerprint_version: z.string(),
  classification_version: z.string(),
  template_policy_version: z.string(),
  templates: z.array(templateCluster),
  page_types: z.array(pageTypeSummary),
  coverage: crawlCoverage,
  architecture: architectureSummary,
  unclassified_urls: z.array(z.string()),
});
export type SiteIntelligenceData = z.infer<typeof siteIntelligenceData>;

export const screenshotArtifact = z.object({
  ref: z.string(),
  url: z.string(),
  template_id: z.string(),
  page_type: pageType,
  captured_at: z.string(),
  viewport: z.object({ width: z.number().int(), height: z.number().int() }),
  format: z.string(),
  bytes: z.number().int().nonnegative(),
  /** Whether the shot was taken of the rendered DOM and whether raw/render differed. */
  render_state: z.string(),
});
export type ScreenshotArtifact = z.infer<typeof screenshotArtifact>;

export const auditArtifacts = z.object({
  screenshots: z.array(screenshotArtifact).default([]),
});
export type AuditArtifacts = z.infer<typeof auditArtifacts>;

export const templateInventory = z.object({ templates: z.array(templateCluster).default([]) });
export type TemplateInventory = z.infer<typeof templateInventory>;
