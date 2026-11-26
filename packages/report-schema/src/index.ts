/**
 * Browser-safe by contract: the desktop bundle imports this barrel, so nothing reachable from
 * here may touch a Node built-in. Anything it needs from `@scanner/shared` comes from that
 * package's `/browser` entry point, and `test/dependencyRules.test.ts` makes a regression a
 * build failure rather than a runtime one.
 */
export * from './version.js';
export * from './primitives.js';
export * from './evidence.js';
export * from './finding.js';
export * from './findingCodes.js';
export * from './images.js';
export * from './page.js';
export * from './siteIntelligence.js';
export * from './searchIntelligence.js';
export * from './competitorIntelligence.js';
export * from './strategicAnalysis.js';
export * from './technical.js';
export * from './content.js';
export * from './geoAeo.js';
export * from './performance.js';
export * from './performanceValidity.js';
export * from './siteSignals.js';
export * from './actionPlan.js';
export * from './auditResult.js';
export * from './coverageScope.js';
export * from './coverageSufficiency.js';
export * from './opportunityInvariants.js';
export * from './reportQualitySchema.js';
export * from './visibilityScore.js';
export * from './reportFacts.js';
export * from './reportConsistency.js';
export * from './clientActions.js';
export * from './semanticSafety.js';
export * from './clientLeaks.js';
export * from './qualityGates.js';
export * from './measurementClaims.js';
export * from './ownSiteState.js';
export * from './ownSiteSignals.js';
export * from './semanticGuards.js';
export * from './pageRetargeting.js';
export * from './diff/index.js';
export * from './searchMeasurement.js';
export * from './stageRecord.js';
export * from './workerEvents.js';
export * from './migrations/index.js';
