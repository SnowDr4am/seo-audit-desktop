import { z } from 'zod';
import { confidence, isoTimestamp, sectionId, severity } from './primitives.js';
import { templateFinding } from './siteIntelligence.js';

export const verifiedFact = z.object({
  kind: z.literal('VERIFIED_FACT'),
  code: z.string().min(1),
  value: z.unknown(),
  /** `provider` is a third party's number — CrUX field data — never one we measured. */
  measured_by: z.enum(['crawler', 'analyzer', 'provider']),
  /** A fact with no observation behind it is not a fact — ADR-0006. */
  evidence_ids: z.array(z.string()).min(1),
});
export type VerifiedFact = z.infer<typeof verifiedFact>;

export const seoInference = z.object({
  kind: z.literal('SEO_INFERENCE'),
  code: z.string().min(1),
  confidence,
  based_on_fact_codes: z.array(z.string()).min(1),
  knowledge_refs: z.array(z.string()),
  contested: z.boolean(),
});
export type SeoInference = z.infer<typeof seoInference>;

export const recommendation = z.object({
  code: z.string().min(1),
  params: z.record(z.unknown()).optional(),
});

export const scoreAxis = z.enum([
  'technical',
  'content',
  'commercial',
  'search_coverage',
  'search_opportunity',
  'competition',
  'performance',
  'geo_aeo',
]);
export type ScoreAxis = z.infer<typeof scoreAxis>;

export const finding = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  section: sectionId,
  severity,
  confidence,
  scope: z.object({
    type: z.enum(['site', 'template', 'url']),
    template_id: z.string().optional(),
    affected: z.object({
      count: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
      sample_urls: z.array(z.string()),
    }),
  }),
  /**
   * CP2: how the same issue is distributed across templates. The page-level evidence stays
   * untouched — this is an extra layer over it, not a replacement (CP2 § 5).
   */
  template_breakdown: z.array(templateFinding).default([]),
  /** True when at least one template carries the issue across most of its checked pages. */
  systemic: z.boolean().default(false),
  facts: z.array(verifiedFact),
  inferences: z.array(seoInference),
  recommendation: recommendation.nullable(),
  evidence_ids: z.array(z.string()),
  impact: z.object({
    axis: scoreAxis,
    estimate: z.enum(['high', 'medium', 'low']),
    rationale_code: z.string(),
  }),
  effort: z.object({
    size: z.enum(['S', 'M', 'L']),
    who: z.enum(['dev', 'content', 'marketing', 'owner']),
  }),
  priority: z.object({
    rank: z.number().int().nonnegative(),
    score: z.number(),
    inputs: z.record(z.number()),
  }),
  provenance: z.object({
    produced_by: z.string(),
    ruleset_version: z.string(),
    prompt_version: z.string().optional(),
    model_class: z.enum(['cheap', 'strong']).optional(),
    generated_at: isoTimestamp,
  }),
});
export type Finding = z.infer<typeof finding>;
