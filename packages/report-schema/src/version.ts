/**
 * 1.10.0 records how the crawl planner spent the page budget. Smart crawl (R3) rotates the
 * budget across URL patterns instead of draining a FIFO frontier, so a page now carries the
 * reason it was picked (`page_inventory.pages[].selection_reason`) and the run carries the
 * breadth of its own sample (`crawl_summary.plan`). Both are nullable and neither is
 * back-filled: an audit crawled by the flat frontier made no such choice, and crediting it
 * with one would turn "took whatever came next" into a plan it never had.
 *
 * 1.11.0 compares competitors by document type. A competitor page carries the `classify@1`
 * verdict the audited site's own pages get (`page_type`), a gap names the type its
 * denominator is counted inside (`page_type: null` when it was drawn across types), and the
 * section carries the spread of the Top's measurable page properties
 * (`content_benchmarks`) and its own per-type denominators (`summary.pages_by_type`). All of
 * it is left empty on an older audit: those runs stored no competitor markup to re-read, and
 * classifying a page from the fields that survived would be a verdict this version invented.
 *
 * 1.12.0 turns `content` from a placeholder into a section (R6) and adds the page plan (R7).
 * A page carries what its markup shows (`content.pages[].measured`) and, where the Top of its
 * own kind was read, what that Top has in common (`benchmark`); a page with no such Top says
 * `scope: 'page_only'` and is given no gap. Competitor profiles gain the body counts the
 * comparison needs (`content_word_count`, `content_lists`, `content_tables`), and the analyst
 * priorities gain `group_id` alongside the new `action_groups` (R13). Nothing is back-filled:
 * an audit written before this version stored no page bodies to re-read.
 *
 * 1.13.0 turns `geo_aeo` from a placeholder into a section (R8): per page, the questions it
 * asks and whether an answer stands under each, the JSON-LD entities it declares and what they
 * leave empty, the facts it states, and — where the Top was read — the same signals counted by
 * domain over the competitor pages whose signals were measured. Competitor profiles gain those
 * signals (`geo`, `competitor_profile@5`). The page plan's Title/H1 gains `action`
 * (`keep`/`replace`/`refine`) and may carry no ready string (`page_plan@2`). Nothing is
 * back-filled: an older audit's section stays the placeholder it was, which reads as "not
 * checked", and its competitor profiles carry `geo: null`, which keeps them out of every GEO
 * denominator.
 *
 * 1.14.0 turns `performance` from a placeholder into a section (R9). Two sources kept apart:
 * `lab` — throttled cold loads of a chosen sample of pages in the local Chromium, with the
 * conditions stated — and `field` — Chrome UX Report p75, when a key is configured. Every
 * metric row names its source and its own status; a lab run lists INP only to say it cannot
 * measure it. The sample records its budget and how much of the site stayed unmeasured.
 * Nothing is back-filled: an older audit keeps the placeholder, which reads as "not measured".
 *
 * 1.15.0 adds `search_console` (R10): what the search engines themselves report about this
 * site. One block per engine — Google Search Console and Yandex Webmaster — with its own
 * property, its own period and its own rows, never summed across the two, because they
 * measure different audiences. A row carries only what the provider reported (clicks,
 * impressions, its own CTR and its own average position); index status comes from an indexing
 * endpoint or says `not_measured`, never from the traffic report. A separate matching layer
 * states the relation between what the audit expected to rank and what the engine observed,
 * without touching the rows. Facts from this section carry a new `measured_by` value,
 * `search_engine`, so "the engine confirmed it" stays distinguishable from "we measured it".
 * Nothing is back-filled: an older audit has no section, which reads as "not connected".
 *
 * 1.16.0 adds `metadata.previous_audit_id` (R12): the completed audit of the same host this
 * one is compared against. Only the relation is stored — the comparison itself is computed
 * from the two snapshots on open, because a stored diff goes stale the moment either side is
 * re-parsed by a newer schema. `null` on every older audit, which is the true answer: those
 * runs had no predecessor recorded, and inferring one from creation order would claim a
 * baseline the user never chose.
 *
 * 1.17.0 records where a provider dataset stopped. `search_console.providers[]` gains
 * `truncation_reason`, `row_budget` and `pages_fetched`, and a cluster observation gains
 * `insufficient_provider_coverage`. The fact that could not be expressed before: `truncated`
 * said only that a cap was hit, and the audit had no way to tell a dataset the provider itself
 * capped from one our own row budget cut short from one that simply ended — while "this query
 * has no impressions" is a claim only the last of the three licenses. Legacy audits carry
 * `unknown`, not `complete`: a run that never recorded where it stopped has not earned that
 * claim, and `row_budget`/`pages_fetched` stay 0, which reads as "not recorded" rather than
 * as a budget of nothing.
 *
 * 1.18.0 adds the SERP intent layer (R4): `search_intelligence.intent_relations`, one record
 * per pair of clusters whose result pages were compared, with the evidence under it — which
 * queries, how many results on each side, which URLs and domains came back on both, and the
 * ratios. The fact that could not be expressed before: the audit could say two of the site's
 * pages might collide (`landing_overlap_risk`) and that two of them were seen colliding
 * (`observed_cannibalization`), but not that the *demand* behind two clusters is one demand —
 * so "do we need a second page for this" had no answer, and a difference in wording quietly
 * produced a recommendation to build one. A relation also carries the page-architecture
 * decision derived from it, and `cannibalization[].provider_observation` records the engine's
 * own query × page attribution beside — never merged into — the URLs read off a result page.
 *
 * Legacy audits carry `intent_relations: []` with `versions.serp_intent: ''`. The empty string
 * is what makes that readable: no pair was compared, so no pair is separate either, and the
 * report says "not measured" instead of showing a site whose demand never overlaps.
 *
 * 1.20.0 draws the line the product now stands on: Scanner audits a site from what anyone
 * can fetch — its pages, the result pages it appears on, public demand data — and asks its
 * owner for nothing. The two sections that rested on the opposite premise are gone.
 * `search_console` needed a verified property in Google Search Console or Yandex Webmaster,
 * and `backlinks` needed a link index bought from a vendor; neither is part of the product,
 * so neither is part of the model, and with them go their findings, their evidence rows,
 * their score axes and their halves of the re-audit diff.
 *
 * Gone rather than emptied. A section kept as a permanent `not_analyzed` would go on telling
 * every reader that the audit could have measured this and did not — an invitation to connect
 * an account that no longer exists anywhere in the app. What Scanner does not measure is
 * stated once, in the methodology, where a limitation belongs.
 *
 * `cannibalization[].provider_observation` goes for the same reason: it held the engine's own
 * query × page attribution, which nothing in an autonomous run can observe. `ranking_urls`
 * beside it stays — those were read off a result page this audit fetched itself.
 *
 * Stored audits from 1.15.0-1.19.0 keep everything the autonomous product still measures and
 * lose only what it no longer asks. Nothing is re-derived to fill the gap: an engine's click
 * count and a vendor's link count cannot be recovered from a crawl, and a zero in their place
 * would be the audit stating as a measurement something it stopped measuring.
 */
/*
 * 1.21.0 separates what was measured from what was not, everywhere a number used to stand in
 * for both. The result pages carry their own run record (`search_intelligence.serp_run`): how
 * many calls were planned and made and, when fewer came back than planned, the one cause —
 * the stage clock, the query budget, the provider, an empty answer. Top-N counts are `null`
 * when no result page was measured. Search Coverage carries `sufficiency` and has no value when
 * the evidence is insufficient, and the score axis is absent with it. The crawl records the
 * key pages it knew about and read (`crawl_summary.key_pages`); seeds record why they were
 * allowed and which phrases were refused; `commercial_factors` holds public analytics,
 * commercial and trust signals; `metadata.llm_*` names the model; `report_quality` holds the
 * pre-report gates.
 *
 * An older audit is migrated to the verdicts its own data earns: a run with no checked result
 * page gets `null` positions and a coverage judged `insufficient_evidence`, never a zero, and
 * everything it could not have recorded stays `null` / `not_recorded`.
 */
/*
 * 1.22.0 audits the whole site and prints one plan.
 *
 * The crawl no longer takes a sample. `crawl_summary` records what the crawl found
 * (`urls_discovered`), what the trap rules refused and why (`excluded[]`), and whether the
 * runaway guard — never a page budget — was what ended it (`safety_cap_triggered`);
 * `technical.crawl.limits.max_pages` is `null` in the working profile, because there is no
 * sampling budget to state, and `safety_max_pages` holds the guard beside it.
 *
 * The plan of work, the executive list, the developer brief and the quality gates read one
 * normalized action layer. `strategic_analysis.priorities[].horizon` is gone with the second
 * layer it belonged to: a horizon derived from the rank a model happened to assign contradicted
 * the horizon the printed plan derived from the measurements, and one document cannot hold two.
 * The model's rank stays, as an input to that one layer. The priorities gain the record of what
 * the measurement guard removed from their text (`contradicted_claim_codes`,
 * `action_fallback_code`): a recommendation may not state an absence the audit measured as
 * present.
 *
 * `commercial_factors.trust` separates what was one answer to four questions: a contacts or
 * support page (`contact_page`), a way to actually reach somebody (`contacts`), registration
 * numbers (`registration_ids`) and anything identifying the operator (`legal_details`).
 *
 * `scores.axes.performance` carries the lab speed measurement as its own number over its own
 * sample; Technical Health keeps a bounded, coverage-scaled share of it instead of being
 * decided by it.
 *
 * An older audit is migrated to what it actually recorded: no exclusions, no runaway guard, the
 * page budget it crawled under, and its analyst horizons dropped rather than translated.
 */
/*
 * 1.23.0 records whether the engine holds the site at all (`search_intelligence.index`): the
 * `site:` and `host:` totals, the `url:` verdict over a sample of key pages and whether the
 * control query answered. An older audit carries `null` — it never asked, and "not in the
 * index" is a claim only a run that asked can make.
 */
/*
 * 1.24.0 records the result page of the site's own name (`search_intelligence.brand`): the
 * queries asked, the site's rank in each and the domains ranked with it. An older audit carries
 * `null` — it never asked. `technical.llms_txt` records whether the site publishes `/llms.txt`;
 * an older audit reads as not checked.
 */
export const SCHEMA_VERSION = '1.24.0';
