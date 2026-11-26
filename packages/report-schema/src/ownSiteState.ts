import type { AuditResult } from './auditResult.js';

/**
 * What the audit may say about the site lacking something. `absent` only where the detector's
 * method can confirm the absence over the scope it names; `unknown` where it could not look far
 * enough — a counter an SPA injects from its bundle, signup credits named only in a script.
 */
export type OwnSiteSubject = 'analytics' | 'contacts' | 'free_access' | 'requisites';
export type OwnSiteState = 'present' | 'absent' | 'unknown';

const fromSignalState = (state: string | undefined): OwnSiteState =>
  state === 'detected'
    ? 'present'
    : state === 'not_detected_in_checked_html'
      ? 'absent'
      : 'unknown';

export function ownSiteStateOf(result: AuditResult, subject: OwnSiteSubject): OwnSiteState {
  // Hand-built results in tests carry only the sections a check needs.
  const signals = result.commercial_factors?.data ?? null;
  if (signals === null) return 'unknown';
  switch (subject) {
    case 'analytics': {
      const verdict = signals.analytics.verdict ?? null;
      // Audits written before the verdict only have the three-state field to go on.
      if (verdict === null) return fromSignalState(signals.analytics.state);
      return verdict === 'detected'
        ? 'present'
        : verdict === 'confirmed_absent'
          ? 'absent'
          : 'unknown';
    }
    case 'contacts':
      return fromSignalState(signals.trust.contacts.state);
    case 'requisites': {
      const ids = signals.trust.registration_ids?.state;
      // Before registration numbers had their own field, the finding was keyed on the wider one.
      if (
        ids === 'not_checked' &&
        signals.trust.legal_details.state === 'not_detected_in_checked_html'
      ) {
        return 'absent';
      }
      return fromSignalState(ids);
    }
    case 'free_access': {
      const access = signals.commercial.free_access ?? null;
      if (access === null) return 'unknown';
      if (access.state === 'not_checked') return 'unknown';
      if (access.state === 'not_found_on_checked_pages') {
        return access.absence_confirmed ? 'absent' : 'unknown';
      }
      return 'present';
    }
  }
}
