import type { SearchOpportunity } from './searchIntelligence.js';

const NEEDS_EXISTING_PAGE = new Set([
  'optimize_existing',
  'push_near_top',
  'monitor',
  'fix_indexability',
]);
const NEEDS_NO_PAGE = new Set(['create_landing', 'expand_topic']);

/**
 * Combinations a reader could not act on: "optimize the existing page" with no page, "create a
 * landing" next to a URL that already answers the cluster, "technically ready" about a page
 * that does not exist. Each is decided by deterministic state, so a violation is a bug upstream
 * and the opportunity is dropped rather than printed.
 */
export function opportunityInvariantViolations(opportunity: SearchOpportunity): string[] {
  const violations: string[] = [];
  const hasPage = opportunity.landing_url !== null;
  if (NEEDS_EXISTING_PAGE.has(opportunity.type) && !hasPage) {
    violations.push(`${opportunity.type}_without_existing_page`);
  }
  if (NEEDS_NO_PAGE.has(opportunity.type) && hasPage) {
    violations.push(`${opportunity.type}_with_existing_page`);
  }
  if (opportunity.inputs.landing === 'missing' && hasPage) {
    violations.push('missing_landing_with_url');
  }
  if ((opportunity.inputs.technical === 'not_applicable') === hasPage) {
    violations.push(
      hasPage ? 'technical_not_applicable_with_page' : 'technical_state_without_page',
    );
  }
  return violations;
}
