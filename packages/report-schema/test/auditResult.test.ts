import { describe, expect, it } from 'vitest';
import { auditResultSchema, safeParseAuditResult } from '../src/auditResult.js';
import { findingWith, minimalAuditResult } from './fixtures.js';

const messages = (input: unknown): string[] => {
  const parsed = safeParseAuditResult(input);
  return parsed.ok ? [] : parsed.issues.map((issue) => issue.message);
};

describe('AuditResult schema', () => {
  it('accepts a CP0 result where every analytical section is not_implemented', () => {
    expect(() => auditResultSchema.parse(minimalAuditResult())).not.toThrow();
  });

  it('rejects an unknown schema version', () => {
    const result = { ...minimalAuditResult(), schema_version: '2.0.0' };
    expect(messages(result).length).toBeGreaterThan(0);
  });

  it('rejects an audit id that is not a ULID', () => {
    const result = { ...minimalAuditResult(), audit_id: 'not-a-ulid' };
    expect(messages(result).length).toBeGreaterThan(0);
  });

  it('rejects a fact with no evidence ids', () => {
    const result = {
      ...minimalAuditResult(),
      findings: [
        findingWith({
          facts: [
            {
              kind: 'VERIFIED_FACT',
              code: 'title.value',
              value: null,
              measured_by: 'crawler',
              evidence_ids: [],
            },
          ],
        }),
      ],
    };
    expect(messages(result).length).toBeGreaterThan(0);
  });

  it('rejects an evidence id that is not present in the evidence pool', () => {
    const result = {
      ...minimalAuditResult(),
      findings: [findingWith({ evidence_ids: ['ev-missing'] })],
    };
    expect(messages(result).join(' ')).toContain('ev-missing');
  });

  it('rejects an inference that leans on a fact code the finding does not state', () => {
    const result = {
      ...minimalAuditResult(),
      findings: [
        findingWith({
          inferences: [
            {
              kind: 'SEO_INFERENCE',
              code: 'title.weak',
              confidence: 'medium',
              based_on_fact_codes: ['title.absent'],
              knowledge_refs: ['kb:title'],
              contested: false,
            },
          ],
        }),
      ],
    };
    expect(messages(result).join(' ')).toContain('title.absent');
  });

  it('accepts a finding whose inference references a stated fact', () => {
    const result = {
      ...minimalAuditResult(),
      findings: [
        findingWith({
          inferences: [
            {
              kind: 'SEO_INFERENCE',
              code: 'title.weak',
              confidence: 'medium',
              based_on_fact_codes: ['title.value'],
              knowledge_refs: ['kb:title'],
              contested: false,
            },
          ],
        }),
      ],
    };
    expect(messages(result)).toEqual([]);
  });

  it('rejects an unknown section status', () => {
    const base = minimalAuditResult();
    const result = { ...base, technical: { ...base.technical, status: 'maybe' } };
    expect(messages(result).length).toBeGreaterThan(0);
  });
});
