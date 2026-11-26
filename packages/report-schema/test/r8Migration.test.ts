import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  parseStoredAuditResult,
  safeParseAuditResult,
  type AuditResult,
} from '../src/index.js';
import { cp4AuditResult } from './cp4Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A 1.12.0 audit: `geo_aeo` is the placeholder and competitor profiles carry no GEO signals. */
const storedBeforeR8 = (): Record<string, unknown> => {
  const stored = clone(cp4AuditResult()) as Record<string, unknown>;
  stored['schema_version'] = '1.12.0';
  stored['geo_aeo'] = {
    status: 'not_implemented',
    reason_code: 'not_implemented_in_checkpoint',
    data: null,
    stage: 'SEMANTIC_ANALYSIS',
    completed_at: null,
  };
  const section = stored['competitor_intelligence'] as { data: Record<string, unknown> };
  for (const profile of section.data['competitor_profiles'] as Record<string, unknown>[]) {
    delete profile['geo'];
  }
  return stored;
};

describe('R8 schema — GEO/AEO', () => {
  it('migrates a pre-R8 audit by version bump alone and keeps the section "not checked"', () => {
    const migrated = parseStoredAuditResult(storedBeforeR8());

    expect(migrated.schema_version).toBe(SCHEMA_VERSION);
    expect(migrated.geo_aeo.status).toBe('not_implemented');
    expect(migrated.geo_aeo.data).toBeNull();
  });

  it('leaves every competitor page read before R8 out of the GEO denominators', () => {
    const profiles =
      parseStoredAuditResult(storedBeforeR8()).competitor_intelligence.data?.competitor_profiles ??
      [];

    expect(profiles.length).toBeGreaterThan(0);
    expect(profiles.every((profile) => profile.geo === null)).toBe(true);
  });

  it('refuses a GEO benchmark that counts competitor pages nobody measured', () => {
    const result = clone(cp4AuditResult()) as AuditResult;
    result.geo_aeo = {
      status: 'ok',
      data: {
        version: 'geo_aeo@1',
        signals_version: 'geo_signals@1',
        pages: [
          {
            url: 'https://example.com/',
            template_id: null,
            page_type: 'landing',
            cluster_id: null,
            cluster_label: null,
            signals: {
              version: 'geo_signals@1',
              questions: 0,
              questions_direct: 0,
              questions_long: 0,
              questions_unanswered: 0,
              faq_schema_questions: 0,
              lead_summary: false,
              schema_types: [],
              author_named: false,
              date_stated: false,
              organization_schema: false,
              tables: 0,
              ordered_lists: 0,
              definition_lists: 0,
              numeric_facts: 0,
              formats_named: 0,
              fact_topics: [],
            },
            questions: [],
            cluster_questions: [],
            entities: [],
            expects: { authorship: false, schema_types: [] },
            benchmark: {
              basis: 'page_type',
              page_type: 'landing',
              pages_measured: 3,
              domains: 3,
              signals: [{ code: 'faq', present_on: 4, of: 3 }],
              schema_types: [],
            },
            scope: 'benchmarked',
          },
        ],
        site: {
          organization_names: [],
          pages_with_organization: 0,
          about_link: false,
          contact_link: false,
        },
        benchmark_reason_code: null,
        summary: {
          pages_analyzed: 1,
          pages_benchmarked: 1,
          questions_total: 0,
          questions_direct: 0,
          pages_with_faq_schema: 0,
          pages_with_structured_data: 0,
          cluster_questions_total: 0,
          cluster_questions_answered: 0,
          findings_total: 0,
          llm_requests: 0,
          network_requests: 0,
        },
        disclaimer_code: 'GEO_SIGNALS_ARE_NOT_AI_VISIBILITY',
      },
      stage: 'GEO_AEO',
      completed_at: null,
    };
    const parsed = safeParseAuditResult(result);
    const messages = parsed.ok ? [] : parsed.issues.map((issue) => issue.message).join(' ');

    // The cp4 profiles carry `geo: null`: none of the three was measured.
    expect(messages).toContain('only 0 had their GEO signals measured');
    expect(messages).toContain('faq: 4 of 3');
  });
});
