import type { AuditResult } from './auditResult.js';
import { clientActionsOf } from './clientActions.js';
import { contradictedSentencesOf } from './measurementClaims.js';
import { ownSiteStateOf, type OwnSiteState, type OwnSiteSubject } from './ownSiteState.js';

/** Findings that state an absence, and the subject each one states it about. */
export const ABSENCE_FINDING_SUBJECTS: Readonly<Record<string, OwnSiteSubject>> = {
  'TECH.ANALYTICS.NOT_DETECTED': 'analytics',
  'TRUST.CONTACTS.NOT_FOUND': 'contacts',
  'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED': 'requisites',
};

/** Competitor-gap factors whose target side is a statement about the same subjects. */
export const ABSENCE_GAP_SUBJECTS: Readonly<Record<string, OwnSiteSubject>> = {
  demo_or_trial: 'free_access',
  contacts_support: 'contacts',
};

const CLAIM_SUBJECTS: Readonly<Record<string, OwnSiteSubject>> = {
  analytics_tags: 'analytics',
  contact_methods: 'contacts',
  demo_or_trial: 'free_access',
  legal_requisites: 'requisites',
};

/**
 * A gap is a claim that the site lacks the factor. Whether its own-site detector allows that
 * claim; factors no detector covers are left to the gap layer.
 */
export function gapAbsenceSupported(result: AuditResult, factor: string): boolean {
  const subject = ABSENCE_GAP_SUBJECTS[factor];
  return subject === undefined || ownSiteStateOf(result, subject) === 'absent';
}

/**
 * `false_absence_contradictions`. Nothing the report prints — a finding, a task, a competitor
 * gap, a sentence of the analysis — may say the site has no analytics, no contacts, no free
 * access or no requisites while the site's own detector found them, or could not confirm their
 * absence.
 */
export function falseAbsenceViolationsOf(result: AuditResult): string[] {
  const violations: string[] = [];
  const reason = (state: OwnSiteState): string =>
    state === 'present' ? 'signal_present' : 'absence_not_confirmed';

  const absenceFindings = new Map<string, string>();
  for (const finding of result.findings) {
    const subject = ABSENCE_FINDING_SUBJECTS[finding.code];
    if (subject === undefined) continue;
    const state = ownSiteStateOf(result, subject);
    if (state === 'absent') continue;
    absenceFindings.set(finding.id, finding.code);
    violations.push(`finding:${finding.code}:${reason(state)}`);
  }

  // Without the site's own signals there is no second reading for a gap to contradict; the gap
  // layer applied the same detectors to its own profiles when it measured.
  const gaps =
    (result.commercial_factors?.data ?? null) === null
      ? []
      : (result.competitor_intelligence?.data?.gaps ?? []);
  for (const gap of gaps) {
    const subject = ABSENCE_GAP_SUBJECTS[gap.factor];
    if (subject === undefined || gap.target_state !== 'absent') continue;
    const state = ownSiteStateOf(result, subject);
    if (state !== 'absent') violations.push(`gap:${gap.factor}:${reason(state)}`);
  }

  if (absenceFindings.size > 0 && Array.isArray(result.action_plan?.groups)) {
    for (const action of clientActionsOf(result).actions) {
      if (action.status === 'withheld') continue;
      const code = action.source_finding_ids
        .map((id) => absenceFindings.get(id))
        .find((entry) => entry !== undefined);
      if (code !== undefined) violations.push(`client_action:${code}`);
    }
  }

  const analysis = result.strategic_analysis?.data ?? null;
  if (analysis !== null && Array.isArray(analysis.priorities)) {
    const texts = [
      analysis.executive_assessment?.short_summary,
      analysis.executive_assessment?.main_constraint,
      ...(analysis.root_causes ?? []).flatMap((cause) => [cause.title, cause.explanation]),
      ...analysis.priorities.flatMap((priority) => [
        priority.title,
        priority.action,
        priority.why_now,
      ]),
      ...(analysis.secondary_observations ?? []).map((observation) => observation.text),
    ];
    for (const text of texts) {
      if (typeof text !== 'string') continue;
      for (const verdict of contradictedSentencesOf(text, result)) {
        const subject = CLAIM_SUBJECTS[verdict.claim.code];
        if (subject !== undefined) violations.push(`analyst:${verdict.claim.code}`);
      }
    }
  }

  return [...new Set(violations)];
}
