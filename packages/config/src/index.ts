export * from './stages.js';
export * from './crawler/limits.js';
export * from './crawler/policy.js';
export * from './crawler/planner.js';
export * from './crawler/traps.js';
export * from './crawler/coverage.js';
export * from './profiles/quick.js';
export * from './report/report.js';
export * from './report/clientAction.js';
export * from './report/mainReport.js';
export * from './site/index.js';
export * from './content/index.js';
export * from './performance/policy.js';
export * from './diff/policy.js';
export * from './search/index.js';
export * from './competitors/index.js';
export * from './analyst/index.js';
export * from './signals/index.js';
export * from './providers/openrouter.js';

import {
  deepProfile,
  quickProfile,
  type AuditProfile,
  type AuditProfileId,
} from './profiles/quick.js';

const registry: Record<AuditProfileId, AuditProfile> = { quick: quickProfile, deep: deepProfile };

export function getProfile(id: AuditProfileId): AuditProfile {
  const profile = registry[id];
  if (profile === undefined) throw new Error(`Audit profile "${id}" is not available yet`);
  return profile;
}
