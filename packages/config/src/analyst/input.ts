/**
 * How much of the audit the analyst is allowed to see. The model gets aggregates,
 * representatives and top evidence — never the page inventory, never a keyword export and
 * never a byte of HTML. Hundreds of look-alike records teach a model nothing it cannot read
 * off a count, and they are what turns one call into an expensive one (CP5 § 1).
 */
export const analystInputLimits = {
  /** Technical findings carried in full. The rest are summarised as counts by severity. */
  maxFindings: 12,
  maxFindingSampleUrls: 3,
  maxFindingFacts: 4,
  maxFindingEvidenceIds: 3,
  maxTemplates: 8,
  /** Confirmed clusters described individually; the rest become aggregate counts. */
  maxClusters: 14,
  maxOpportunities: 10,
  maxCheckedQueries: 12,
  maxOverlapClusters: 6,
  /** R4. Cluster pairs the SERP intent layer settled, described individually. */
  maxIntentRelations: 6,
  maxCompetitors: 6,
  maxCompetitorPages: 8,
  maxGaps: 8,
  maxGapEvidenceUrls: 3,
  maxTopics: 8,
  /** Characters of any single free-text value copied out of the audit (titles, labels). */
  maxTextChars: 160,
  /**
   * Hard ceiling on the serialized bundle. Exceeding it is a bug in the builder, not a
   * reason to send a huge prompt, so the stage refuses rather than pays for it.
   */
  maxBundleBytes: 120_000,
} as const;

/**
 * Shape limits applied to the model's own answer. A hundred "findings" restated in prose is
 * the failure mode CP5 exists to avoid: the value is a handful of causes, not a longer list
 * (CP5 § 4, § 9).
 */
export const analystOutputLimits = {
  minRootCauses: 1,
  maxRootCauses: 7,
  maxPriorities: 7,
  maxSecondaryObservations: 6,
  maxUncertainties: 8,
  maxDoNotConclude: 8,
  maxEvidenceRefsPerItem: 6,
  maxSummaryChars: 900,
  maxTitleChars: 160,
  maxTextChars: 1200,
} as const;
