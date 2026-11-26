import {
  findingDefinition,
  type Finding,
  type FindingCode,
  type TemplateCluster,
  type TemplateFinding,
  type VerifiedFact,
} from '@scanner/report-schema';
import { breakdownByTemplate } from '../site/aggregate.js';

const SEVERITY_WEIGHT = { critical: 10, high: 7, medium: 4, low: 2, info: 1 } as const;
const CONFIDENCE_WEIGHT = { high: 1, medium: 0.75, low: 0.5 } as const;
const EFFORT_WEIGHT = { S: 1, M: 1.5, L: 2.5 } as const;
export const SAMPLE_SIZE = 5;

export const analyzerFact = (
  code: string,
  value: unknown,
  evidenceIds: string[],
): VerifiedFact => ({
  kind: 'VERIFIED_FACT',
  code,
  value,
  measured_by: 'analyzer',
  evidence_ids: evidenceIds,
});

export type EmitOptions = {
  urls: string[];
  facts: VerifiedFact[];
  severity?: 'critical' | 'high' | 'medium' | 'low' | 'info';
  confidence?: 'high' | 'medium' | 'low';
  inference?: { code: string; basedOn: string[]; contested?: boolean };
  recommendation?: { code: string; params?: Record<string, unknown> };
  /** A finding about the whole site stated through one URL — an origin-level field record. */
  siteWide?: boolean;
  /**
   * The caller measured the pattern itself — every sampled page of a template, say — where the
   * template breakdown only sees a share of the template's crawled pages.
   */
  systemic?: boolean;
  /** The caller proved the pattern on one template and nowhere else: state it for that template. */
  templateId?: string;
};

/**
 * One finding per code, with a per-template breakdown — the aggregation the technical analysis
 * uses, shared by the content and GEO stages: one missing block on a template of 153 cards is
 * one finding about the template, not 153 about cards (AUDIT_PIPELINE.md § 5.3). A finding
 * with no URL is not emitted, and a fact with no evidence under it is dropped.
 */
export function createFindingEmitter(input: {
  templates: TemplateCluster[];
  evidenceForPage: (url: string) => string[];
  nextFindingId: () => string;
  generatedAt: string;
  rulesetVersion: string;
  /** Pages the rule was checked on — the denominator of every `affected` count. */
  scopeTotal: () => number;
}): { emit: (code: FindingCode, options: EmitOptions) => void; findings: Finding[] } {
  const findings: Finding[] = [];

  const emit = (code: FindingCode, options: EmitOptions): void => {
    const urls = [...new Set(options.urls)];
    if (urls.length === 0) return;

    const definition = findingDefinition(code);
    const severity = options.severity ?? definition.severity;
    const confidence = options.confidence ?? 'high';
    const scopeTotal = Math.max(input.scopeTotal(), urls.length);
    const ratio = scopeTotal === 0 ? 1 : urls.length / scopeTotal;

    const breakdown: TemplateFinding[] = breakdownByTemplate(urls, input.templates).map((row) => ({
      ...row,
      code,
      severity,
    }));
    const systemic = options.systemic === true || breakdown.some((row) => row.kind === 'systemic');
    const dominant =
      options.templateId ??
      (breakdown.length === 1 && breakdown[0]!.kind === 'systemic'
        ? breakdown[0]!.template_id
        : undefined);

    findings.push({
      id: input.nextFindingId(),
      code,
      section: definition.section,
      severity,
      confidence,
      scope: {
        type:
          options.siteWide === true
            ? 'site'
            : dominant !== undefined
              ? 'template'
              : urls.length === 1
                ? 'url'
                : 'site',
        ...(dominant === undefined || options.siteWide === true ? {} : { template_id: dominant }),
        affected: {
          count: urls.length,
          total: scopeTotal,
          sample_urls: [...urls].sort().slice(0, SAMPLE_SIZE),
        },
      },
      template_breakdown: breakdown,
      systemic,
      facts: options.facts.filter((entry) => entry.evidence_ids.length > 0),
      inferences:
        options.inference === undefined
          ? []
          : [
              {
                kind: 'SEO_INFERENCE',
                code: options.inference.code,
                confidence,
                based_on_fact_codes: options.inference.basedOn,
                knowledge_refs: [],
                contested: options.inference.contested ?? false,
              },
            ],
      recommendation:
        options.recommendation === undefined
          ? null
          : {
              code: options.recommendation.code,
              ...(options.recommendation.params === undefined
                ? {}
                : { params: options.recommendation.params }),
            },
      evidence_ids: [...new Set(urls.flatMap((url) => input.evidenceForPage(url)))],
      impact: {
        axis: definition.axis,
        estimate: definition.impact,
        rationale_code: `impact.${code}`,
      },
      effort: definition.effort,
      priority: {
        rank: 0,
        score:
          (SEVERITY_WEIGHT[severity] * CONFIDENCE_WEIGHT[confidence] * ratio) /
          EFFORT_WEIGHT[definition.effort.size],
        inputs: {
          severity: SEVERITY_WEIGHT[severity],
          confidence: CONFIDENCE_WEIGHT[confidence],
          affected_ratio: ratio,
          effort: EFFORT_WEIGHT[definition.effort.size],
        },
      },
      provenance: {
        produced_by: definition.producedBy,
        ruleset_version: input.rulesetVersion,
        generated_at: input.generatedAt,
      },
    });
  };

  return { emit, findings };
}
