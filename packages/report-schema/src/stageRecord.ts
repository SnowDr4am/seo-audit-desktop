import { z } from 'zod';
import { appError, stageId, warning } from './primitives.js';

/**
 * AUDIT_PIPELINE.md § 3. Persisted next to the audit rather than inside `AuditResult`:
 * stage bookkeeping drives resume and the progress UI, it is not report content.
 */
export const stageRecord = z.object({
  audit_id: z.string(),
  stage: stageId,
  status: z.enum(['pending', 'running', 'completed', 'failed', 'skipped']),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  progress: z.object({
    current: z.number().int().nonnegative(),
    total: z.number().int().positive(),
    label_code: z.string(),
  }),
  attempt: z.number().int().nonnegative(),
  errors: z.array(appError),
  warnings: z.array(warning),
  output_ref: z.string().nullable(),
});
export type StageRecord = z.infer<typeof stageRecord>;
