export const STAGE_IDS = [
  'DISCOVERY',
  'CRAWL_RAW',
  'RENDER_SAMPLE',
  'CLASSIFY',
  'SITE_PROBE',
  'TECHNICAL',
  /**
   * R6. Content analysis runs after the competitor pages arrive: what a page is missing is
   * only answerable against the Top of its own kind, and the pages of that Top are what
   * `COMPETITOR_CRAWL` downloaded. Without them the stage still runs and still measures — it
   * simply states no expectation it cannot evidence.
   */
  'CONTENT',
  /**
   * R8. Reads the pages and the Top the content stage already chose and measured, and adds
   * no I/O of its own: GEO/AEO signals are properties of markup the audit already holds.
   */
  'GEO_AEO',
  'PERFORMANCE',
  'SEARCH_TOPIC_DISCOVERY',
  'WORDSTAT_EXPANSION',
  'KEYWORD_PROCESSING',
  'KEYWORD_CLUSTERING',
  'SEARCH_SERP',
  /**
   * `site:`, `host:` and `url:` checks over the key pages. Its own id rather than more calls
   * under `SEARCH_SERP`: it has its own call ceiling, and a position check that ran out of
   * budget must not be what decides whether the index was checked at all.
   */
  'SEARCH_INDEX',
  'LANDING_MAPPING',
  /**
   * The SERP-dependent half of the mapping, run after the result pages arrive. A separate id
   * rather than a second run of `LANDING_MAPPING`: one `StageRecord` per stage is what resume
   * reads, so a second write under the same id would erase the first run's bookkeeping.
   */
  'LANDING_MAPPING_REFINE',
  /** Scoring with visibility still unknown; it only chooses which clusters get a SERP call. */
  'SEARCH_OPPORTUNITIES_PRELIMINARY',
  'SEARCH_OPPORTUNITIES',
  'COMPETITOR_QUALIFICATION',
  'COMPETITOR_CRAWL',
  'COMPETITIVE_GAPS',
  'AI_ANALYST',
  'KEYWORDS',
  'SERP',
  'COMPETITORS',
  'SEMANTIC_ANALYSIS',
  'PRIORITIZATION',
  'REPORT',
] as const;

export type StageId = (typeof STAGE_IDS)[number];

/** The CP3 subset, so the pipeline can skip the whole block in one place. */
export const SEARCH_STAGE_IDS = [
  'SEARCH_TOPIC_DISCOVERY',
  'WORDSTAT_EXPANSION',
  'KEYWORD_PROCESSING',
  'KEYWORD_CLUSTERING',
  'LANDING_MAPPING',
  'SEARCH_OPPORTUNITIES_PRELIMINARY',
  'SEARCH_SERP',
  'SEARCH_INDEX',
  'LANDING_MAPPING_REFINE',
  'SEARCH_OPPORTUNITIES',
] as const satisfies readonly StageId[];

/** The CP4 subset, so the pipeline can skip the whole block in one place. */
export const COMPETITOR_STAGE_IDS = [
  'COMPETITOR_QUALIFICATION',
  'COMPETITOR_CRAWL',
  'COMPETITIVE_GAPS',
] as const satisfies readonly StageId[];

/**
 * What the pipeline runs today: CP5 plus `CONTENT` (R6), `GEO_AEO` (R8) and `PERFORMANCE`
 * (R9, last of the browser work: browser time must not delay the cheaper ones). Historical stage IDs remain in
 * `STAGE_IDS` so stored audits keep their meaning when the current pipeline changes.
 */
export const CURRENT_STAGE_IDS = [
  'DISCOVERY',
  'CRAWL_RAW',
  'RENDER_SAMPLE',
  'CLASSIFY',
  'SITE_PROBE',
  'TECHNICAL',
  'SEARCH_TOPIC_DISCOVERY',
  'WORDSTAT_EXPANSION',
  'KEYWORD_PROCESSING',
  'KEYWORD_CLUSTERING',
  'LANDING_MAPPING',
  'SEARCH_OPPORTUNITIES_PRELIMINARY',
  'SEARCH_SERP',
  'SEARCH_INDEX',
  'LANDING_MAPPING_REFINE',
  'SEARCH_OPPORTUNITIES',
  'COMPETITOR_QUALIFICATION',
  'COMPETITOR_CRAWL',
  'COMPETITIVE_GAPS',
  'CONTENT',
  'GEO_AEO',
  'PERFORMANCE',
  'AI_ANALYST',
  'REPORT',
] as const satisfies readonly StageId[];

/**
 * Stages that add to an audit without being the audit. A competitor crawl that runs out of its
 * own clock, a model that was never configured, a field-data provider with no key — each of
 * those leaves a named hole in one section, and the section says so with its own coverage and
 * its own confidence. None of them is grounds for calling the whole run incomplete: a label
 * that fires on nearly every run stops telling a reader anything.
 *
 * The rest of the pipeline is the promise: if the crawl, the classification, the technical
 * checks, the content analysis or the search measurement fell short, the audit is PARTIAL.
 */
export const ENRICHMENT_STAGE_IDS = [
  'COMPETITOR_QUALIFICATION',
  'COMPETITOR_CRAWL',
  'COMPETITIVE_GAPS',
  'PERFORMANCE',
  'GEO_AEO',
  'AI_ANALYST',
] as const satisfies readonly StageId[];

export const isEnrichmentStage = (id: StageId): boolean =>
  (ENRICHMENT_STAGE_IDS as readonly StageId[]).includes(id);
