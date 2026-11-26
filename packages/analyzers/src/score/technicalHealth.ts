import { PERFORMANCE_SCORE_VERSION, technicalScorePolicy } from '@scanner/config';
import type { CrawlCoverage, Finding, FindingSeverity, LabCoverage } from '@scanner/report-schema';

type FindingConfidence = Finding['confidence'];

export type TechnicalScoreInput = {
  findings: Finding[];
  coverage: CrawlCoverage;
  indexablePages: number;
  observedPages: number;
  /**
   * Whether the lab performance findings the policy includes could exist at all. `null` when
   * the caller does not know — the note is then left out rather than guessed.
   */
  performanceState?: 'measured' | 'partial' | 'not_measured' | null;
  /** How much of the lab sample produced valid measurements. `null`: no lab run at all. */
  performanceCoverage?: LabCoverage | null;
};

export type TechnicalScoreContribution = {
  signal_code: string;
  raw: unknown;
  normalized: number;
  weight: number;
  delta: number;
  evidence_ids: string[];
};

export type TechnicalScore = {
  version: string;
  experimental: boolean;
  value: number;
  contributions: TechnicalScoreContribution[];
  /** Stable codes explaining what the number does and does not mean. */
  notes: string[];
  /** How far the number can be trusted as a reading of the site, apart from the number itself. */
  confidence: 'high' | 'medium' | 'low';
  /** What the performance part of the number was measured over. */
  performanceCoverage: LabCoverage | null;
};

const scopeKey = (type: string): 'site' | 'template' | 'page' =>
  type === 'site' ? 'site' : type === 'template' ? 'template' : 'page';

const SEVERITY_ORDER: FindingSeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const CONFIDENCE_ORDER: FindingConfidence[] = ['low', 'medium', 'high'];

const stronger = (a: FindingSeverity, b: FindingSeverity): FindingSeverity =>
  SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b;
const strongerConfidence = (a: FindingConfidence, b: FindingConfidence): FindingConfidence =>
  CONFIDENCE_ORDER.indexOf(a) >= CONFIDENCE_ORDER.indexOf(b) ? a : b;

/**
 * Technical Health (ADR-0017). Deterministic, versioned and additive: the score is 100 minus
 * a sum of penalties, and every penalty names the finding it came from, so "why 84?" has a
 * literal answer. The model aggregates by issue rather than by URL on purpose — a hundred
 * pages sharing one template problem must not remove a hundred times the points (CP2 § 19).
 *
 * The number, what it was measured over and how far it can be trusted are three outputs: a
 * lab sample that lost pages lowers the coverage and the confidence, never the penalty.
 */
export function scoreTechnicalHealth(input: TechnicalScoreInput): TechnicalScore {
  const policy = technicalScorePolicy;
  const contributions: TechnicalScoreContribution[] = [];

  const labCoverage = input.performanceCoverage ?? null;
  const labIncomplete =
    labCoverage !== null && labCoverage.valid > 0 && labCoverage.valid < labCoverage.selected;

  /**
   * A lab reading the report itself disqualifies removes no points. `PERFORMANCE.TTFB.SLOW`
   * measured only under the profile's own emulated network is printed next to the sentence
   * «это наблюдение лаборатории, а не подтверждённая проблема ответа сервера» — and was still
   * removing 6.3 points labelled «САЙТ · системная проблема» (review § 5.1).
   */
  const diagnosticOnly = (finding: Finding): boolean =>
    policy.diagnosticOnlyCodes.includes(finding.code) &&
    !finding.facts.some((fact) => fact.measured_by === 'provider');

  const included = input.findings.filter(
    (finding) =>
      policy.sections.includes(finding.section) &&
      !policy.excludedCodePrefixes.some((prefix) => finding.code.startsWith(prefix)) &&
      !diagnosticOnly(finding),
  );

  /**
   * How far the lab sample reaches. Everything else in this score is measured over the whole
   * crawl; speed is measured over a handful of chosen pages, and its weight says so.
   */
  const performanceWeight =
    labCoverage === null || labCoverage.confidence === 'none'
      ? 1
      : policy.performanceCoverageWeight[labCoverage.confidence];
  const isPerformance = (code: string): boolean => code.startsWith('PERFORMANCE.');
  const ranked = [...included].sort(
    (a, b) => a.priority.rank - b.priority.rank || (a.code < b.code ? -1 : 1),
  );
  const candidates: {
    finding: Finding;
    severity: FindingSeverity;
    scope: 'site' | 'template' | 'page';
    unrefuted: boolean;
    coverage: number;
    weight: number;
    uncapped: number;
  }[] = [];

  for (const finding of ranked) {
    const systemicReading = policy.incompletePerformance[finding.code];
    const unrefuted =
      labIncomplete &&
      systemicReading !== undefined &&
      !finding.systemic &&
      finding.scope.affected.total > 0 &&
      finding.scope.affected.count >= finding.scope.affected.total &&
      !finding.facts.some((fact) => fact.code.startsWith('performance.field_'));

    const severity = unrefuted
      ? stronger(finding.severity, systemicReading.severity)
      : finding.severity;
    const base = policy.severityPenalty[severity];
    if (base === 0) continue;

    const scope = unrefuted ? 'site' : scopeKey(finding.scope.type);
    const confidence = unrefuted
      ? strongerConfidence(finding.confidence, systemicReading.confidence)
      : finding.confidence;
    const total = Math.max(1, finding.scope.affected.total);
    // Coverage is taken from a template only when that template is genuinely affected across
    // most of its checked pages. A one-page template is trivially "100% affected", and letting
    // that drive the penalty would punish a single URL as hard as a site-wide defect.
    const systemicRows = finding.template_breakdown.filter((row) => row.kind === 'systemic');
    const rawCoverage = unrefuted
      ? 1
      : systemicRows.length > 0
        ? Math.max(...systemicRows.map((row) => row.coverage))
        : finding.scope.affected.count / total;
    const coverage = Math.min(1, Math.max(policy.coverageFloor, rawCoverage));

    const baseWeight = policy.scopeWeight[scope] * policy.confidenceWeight[confidence];
    const weight = isPerformance(finding.code) ? baseWeight * performanceWeight : baseWeight;
    const delta = Math.min(policy.perFindingCap, base * baseWeight * coverage);
    if (delta <= 0) continue;
    const uncapped = isPerformance(finding.code) ? delta * performanceWeight : delta;
    candidates.push({ finding, severity, scope, unrefuted, coverage, weight, uncapped });
  }

  /**
   * Shared caps are divided in proportion to what each finding would remove on its own, not
   * handed out in priority order: otherwise whichever finding sorts first takes the room, and a
   * finding with the larger own penalty can end up costing less than a milder one.
   */
  const shareOf = (total: number, cap: number): number => (total > cap ? cap / total : 1);
  const performanceTotal = candidates
    .filter((row) => isPerformance(row.finding.code))
    .reduce((sum, row) => sum + row.uncapped, 0);
  const performanceShare = shareOf(performanceTotal, policy.maxPerformancePenalty);
  const afterPerformance = candidates.map((row) => ({
    ...row,
    performanceCapped: isPerformance(row.finding.code) && performanceShare < 1,
    value: isPerformance(row.finding.code) ? row.uncapped * performanceShare : row.uncapped,
  }));
  const bySeverity = new Map<FindingSeverity, number>();
  for (const row of afterPerformance) {
    bySeverity.set(row.severity, (bySeverity.get(row.severity) ?? 0) + row.value);
  }

  for (const row of afterPerformance) {
    const { finding, severity, scope, unrefuted } = row;
    const severityShare = shareOf(bySeverity.get(severity) ?? 0, policy.perSeverityCap[severity]);
    const applied = row.value * severityShare;
    if (applied <= 0) continue;
    const cappedBy = [
      ...(row.performanceCapped ? ['performance'] : []),
      ...(severityShare < 1 ? ['severity'] : []),
    ];

    contributions.push({
      signal_code: finding.code,
      raw: {
        severity,
        scope,
        affected: finding.scope.affected.count,
        total: finding.scope.affected.total,
        systemic: finding.systemic,
        ...(unrefuted
          ? {
              lab_sample: {
                valid: labCoverage!.valid,
                selected: labCoverage!.selected,
                basis: 'unrefuted_on_incomplete_sample',
              },
            }
          : {}),
        ...(cappedBy.length > 0
          ? { capped: { by: cappedBy, uncapped_delta: -Number(row.uncapped.toFixed(2)) } }
          : {}),
      },
      normalized: Number(row.coverage.toFixed(3)),
      weight: Number(row.weight.toFixed(3)),
      delta: -Number(applied.toFixed(2)),
      evidence_ids: finding.evidence_ids.slice(0, 3),
    });
  }

  const indexableShare = input.observedPages === 0 ? 1 : input.indexablePages / input.observedPages;
  const indexabilityPenalty = Number((Math.max(0, 1 - indexableShare) * 10).toFixed(2));
  if (indexabilityPenalty > 0) {
    contributions.push({
      signal_code: 'SCORE.INDEXABILITY_SHARE',
      raw: { indexable: input.indexablePages, observed: input.observedPages },
      normalized: Number(indexableShare.toFixed(3)),
      weight: 10,
      delta: -indexabilityPenalty,
      evidence_ids: [],
    });
  }

  const penalty = contributions.reduce((sum, row) => sum + Math.abs(row.delta), 0);
  const value = Math.max(0, Math.min(100, Math.round(100 - penalty)));

  const notes = ['score.not_a_ranking_prediction'];
  if (policy.experimental) notes.push('score.experimental');
  // Crawl coverage never changes the number: a sampled crawl produces a score *about the
  // sample*, and saying so is more honest than scaling a penalty by how little was seen.
  if (input.coverage.sampled) notes.push('score.based_on_small_sample');
  if (input.performanceState === 'measured' || input.performanceState === 'partial') {
    notes.push('score.includes_lab_performance');
  } else if (input.performanceState === 'not_measured') {
    notes.push('score.performance_not_measured');
  }
  if (labCoverage !== null && labCoverage.selected > 0 && labCoverage.state !== 'complete') {
    notes.push('score.performance_coverage_incomplete');
  }

  const confidence: TechnicalScore['confidence'] =
    labCoverage === null
      ? input.performanceState === 'not_measured'
        ? 'medium'
        : 'high'
      : labCoverage.confidence === 'high'
        ? 'high'
        : labCoverage.confidence === 'medium'
          ? 'medium'
          : 'low';

  return {
    version: policy.version,
    experimental: policy.experimental,
    value,
    contributions,
    notes,
    confidence,
    performanceCoverage: labCoverage,
  };
}

/**
 * Speed as its own number, over its own sample. Technical Health answers "how is the site
 * built" from the whole crawl; this answers "how fast were the pages we loaded" from the pages
 * the lab actually loaded, and says how many those were. Reporting them apart is what stops a
 * three-page lab run from being printed as the site's technical state (review § 5.1).
 *
 * Same penalty model as Technical Health, and the same exclusion: a lab reading the report
 * itself asks the reader to re-measure is a diagnostic, not a defect with a number.
 */
export function scorePerformanceHealth(input: {
  findings: Finding[];
  coverage: LabCoverage | null;
}): TechnicalScore | null {
  const policy = technicalScorePolicy;
  if (input.coverage === null || input.coverage.valid === 0) return null;

  const contributions: TechnicalScoreContribution[] = [];
  const included = input.findings
    .filter((finding) => finding.code.startsWith('PERFORMANCE.'))
    .filter(
      (finding) =>
        !policy.diagnosticOnlyCodes.includes(finding.code) ||
        finding.facts.some((fact) => fact.measured_by === 'provider'),
    )
    .sort((a, b) => a.priority.rank - b.priority.rank || (a.code < b.code ? -1 : 1));

  for (const finding of included) {
    const base = policy.severityPenalty[finding.severity];
    if (base === 0) continue;
    const total = Math.max(1, finding.scope.affected.total);
    const coverage = Math.min(
      1,
      Math.max(policy.coverageFloor, finding.scope.affected.count / total),
    );
    const weight = policy.confidenceWeight[finding.confidence];
    const delta = Math.min(policy.perFindingCap, base * weight * coverage);
    if (delta <= 0) continue;
    contributions.push({
      signal_code: finding.code,
      raw: {
        severity: finding.severity,
        affected: finding.scope.affected.count,
        total: finding.scope.affected.total,
        lab_sample: { valid: input.coverage.valid, selected: input.coverage.selected },
      },
      normalized: Number(coverage.toFixed(3)),
      weight: Number(weight.toFixed(3)),
      delta: -Number(delta.toFixed(2)),
      evidence_ids: finding.evidence_ids.slice(0, 3),
    });
  }

  const penalty = contributions.reduce((sum, row) => sum + Math.abs(row.delta), 0);
  return {
    version: PERFORMANCE_SCORE_VERSION,
    experimental: policy.experimental,
    value: Math.max(0, Math.min(100, Math.round(100 - penalty))),
    contributions,
    notes: [
      'score.not_a_ranking_prediction',
      'score.performance_lab_sample',
      ...(input.coverage.state === 'complete' ? [] : ['score.performance_coverage_incomplete']),
    ],
    confidence:
      input.coverage.confidence === 'high'
        ? 'high'
        : input.coverage.confidence === 'medium'
          ? 'medium'
          : 'low',
    performanceCoverage: input.coverage,
  };
}
