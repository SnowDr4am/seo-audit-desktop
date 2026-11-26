export const SEARCH_INDEX_VERSION = 'search_index@1';

/**
 * The index check: whether the search engine holds the site's key pages at all. It answers the
 * question every other recommendation assumes — a Title rewrite on a page the engine has never
 * seen changes nothing a reader of the result page will notice.
 */
export const searchIndexPolicy = {
  version: SEARCH_INDEX_VERSION,
  /** Key pages checked with `url:`: the homepage first, then landings and pricing. */
  maxKeyPages: 10,
  /**
   * Results requested per query. An operator query answers with the site's own documents or
   * with nothing, so a deep window buys nothing but a slower call.
   */
  depth: 10,
  /**
   * A query any working engine answers with results. It tells «the engine does not hold this
   * site» from «the engine did not answer»: querying the site's own domain cannot, because a
   * brand-new site is exactly the one that query comes back empty for.
   */
  controlQuery: 'погода',
  /** Share of the checked key pages in the index below which the site is partly indexed. */
  partialShareBelow: 0.8,
  /**
   * Share below which the site counts as not yet indexed for planning: changing URLs, Title,
   * H1 or canonical now costs nothing, while after indexing the same change is a migration.
   */
  windowShareBelow: 0.1,
  /**
   * Rank the site has to hold on its own name. Below it a reader who typed the name is shown
   * somebody else first, which is the one brand problem an audit can measure from outside.
   */
  brandTopRank: 3,
  /** Results read on a brand query: the first page is what a reader who typed the name sees. */
  brandDepth: 10,
} as const;
