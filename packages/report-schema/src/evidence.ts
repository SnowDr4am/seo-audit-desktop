import { z } from 'zod';
import { isoTimestamp } from './primitives.js';

export const evidenceType = z.enum([
  'http_observation',
  'extracted_field',
  'raw_vs_rendered',
  'robots',
  'sitemap',
  'internal_link',
  'schema_org',
  'serp_result',
  'keyword',
  'competitor_page',
  'screenshot',
  'performance_metric',
  'dns_whois',
]);

export const evidence = z.object({
  id: z.string().min(1),
  type: evidenceType,
  source: z.union([z.literal('raw'), z.literal('rendered'), z.string().startsWith('provider:')]),
  url: z.string().optional(),
  selector: z.string().optional(),
  observed_at: isoTimestamp,
  value: z.unknown(),
  artifact_ref: z.string().optional(),
  keyword: z.string().optional(),
  competitor_host: z.string().optional(),
});
export type Evidence = z.infer<typeof evidence>;
