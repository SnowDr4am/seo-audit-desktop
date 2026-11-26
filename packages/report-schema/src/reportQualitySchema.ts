import { z } from 'zod';

export const REPORT_QUALITY_VERSION = 'report_quality@1';

export const qualityCheck = z.object({
  code: z.string(),
  severity: z.enum(['critical', 'major', 'minor']),
  passed: z.boolean(),
  detail: z.string().nullable().default(null),
});
export type QualityCheck = z.infer<typeof qualityCheck>;

export const reportQuality = z.object({
  version: z.string(),
  status: z.enum(['ok', 'degraded', 'inconsistent']),
  checks: z.array(qualityCheck),
});
export type ReportQuality = z.infer<typeof reportQuality>;
