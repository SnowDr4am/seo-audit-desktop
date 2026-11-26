/**
 * R12. The lines a re-audit comparison is held to. They are here rather than inline because
 * every one of them decides whether the report says "this changed" or "this could not be
 * compared" — and the second answer is the one that keeps a re-audit honest.
 */
export const DIFF_POLICY_VERSION = 'audit_diff@2';

export const diffPolicy = {
  version: DIFF_POLICY_VERSION,
  /** Jaccard over URL sets above which two templates are the same template. */
  templateOverlapMin: 0.5,
  /** Share of an old template's URLs a new one must hold to count as one of its parts. */
  templateShareMin: 0.25,
  /** Below this share on both sides there is nothing to conclude — not "it disappeared". */
  templateEvidenceMin: 0.1,
  /** Jaccard over normalized member queries above which two clusters are the same cluster. */
  clusterOverlapMin: 0.5,
  /** Share of an old cluster's queries a new one must hold to count as a part of it. */
  clusterShareMin: 0.34,
  clusterEvidenceMin: 0.1,
  /**
   * Share of a gone cluster's member queries the current audit must have collected again
   * before its absence can be read as a change. Below it the queries were simply not asked,
   * which is a property of the seeds, not of the site.
   */
  clusterRecollectedMin: 0.5,
  /**
   * Member-query Jaccard below which a matched cluster reads as substantially changed. A cluster
   * that gained or lost a query or two is the same demand, not news for the reader.
   */
  clusterSubstantialOverlap: 0.8,
  /**
   * Share of the previous run's clusters matched to a current one below which the cluster half
   * of the comparison is stated as unreliable instead of listed row by row.
   */
  clusterConfidentMatchShare: 0.6,
  /**
   * Share of a gone site- or template-scoped finding's previously crawled sample pages the
   * current crawl must have measured again before the finding may be called resolved.
   */
  resolvedMinRecheckedShare: 0.5,
  /**
   * Relative difference in window length two provider periods may have and still be compared.
   * Beyond it, "clicks went up" would be comparing 28 days with 7.
   */
  periodLengthTolerance: 0.1,
  /**
   * Change in the number of pages a measurement covers, beyond which the report says the
   * measurement changed rather than the site. Below it, a one-page drift is noise.
   */
  coverageShiftRatio: 0.15,
} as const;
