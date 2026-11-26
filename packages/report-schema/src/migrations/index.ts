import { AppError } from '@scanner/shared/browser';
import { assessCoverageSufficiency } from '../coverageSufficiency.js';
import { SCHEMA_VERSION } from '../version.js';

type Json = Record<string, unknown>;

const asObject = (value: unknown): Json | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const omit = (record: Json, keys: string[]): Json =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));

const emptyStructuredData = {
  block_count: 0,
  types: [],
  malformed_count: 0,
  malformed_samples: [],
};

const emptySocial = {
  og_title: null,
  og_description: null,
  og_image: null,
  og_type: null,
  og_url: null,
  twitter_card: null,
  twitter_title: null,
  twitter_description: null,
  twitter_image: null,
};

/** CP0 measured nine fields per snapshot; the rest are filled with "not observed". */
function upgradeSnapshot(value: unknown): unknown {
  const snapshot = asObject(value);
  if (snapshot === null) return value;
  const title = snapshot['title'];
  return {
    ...snapshot,
    title_length: typeof title === 'string' ? title.length : 0,
    meta_description: null,
    description_length: 0,
    meta_robots: null,
    robots_directives: [],
    canonical: null,
    lang: null,
    h1s: typeof snapshot['h1'] === 'string' ? [snapshot['h1']] : [],
    heading_counts: {
      h1: typeof snapshot['h1_count'] === 'number' ? snapshot['h1_count'] : 0,
      h2: 0,
      h3: 0,
      h4: 0,
      h5: 0,
      h6: 0,
    },
    hreflang: [],
    word_count: 0,
    internal_link_count: 0,
    external_link_count: 0,
    nofollow_link_count: 0,
    structured_data: emptyStructuredData,
    social: emptySocial,
    spa_markers: [],
    script_count: 0,
    noscript_chars: 0,
  };
}

function upgradePage(value: unknown): unknown {
  const page = asObject(value);
  if (page === null) return value;
  const indexable = asObject(page['indexable']) ?? { value: true, blocked_by: [] };
  return {
    ...page,
    normalized_url: typeof page['url'] === 'string' ? page['url'] : '',
    discovered_from: null,
    raw: upgradeSnapshot(page['raw']),
    rendered: page['rendered'] === null ? null : upgradeSnapshot(page['rendered']),
    indexable: { ...indexable, reason_code: null },
    robots: { state: 'unknown', rule: null, matched_user_agent: null },
    x_robots_tag: null,
    canonical: { raw: null, resolved: null, state: 'missing', target_status: null },
    inlink_count: 0,
    outlink_count: 0,
    render: {
      state: 'not_selected',
      reason_code: null,
      diff_codes: [],
      error_code: null,
      duration_ms: null,
    },
    attempts: 1,
    duration_ms: 0,
    error_code: null,
  };
}

function migrate_1_0_0_to_1_1_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  const inventory = asObject(input['page_inventory']) ?? { pages: [] };
  const pages = Array.isArray(inventory['pages']) ? inventory['pages'] : [];

  return {
    ...input,
    schema_version: '1.1.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.1.0' } },
    page_inventory: { pages: pages.map(upgradePage) },
    // CP0 never analyzed the section; it stays honestly unanalyzed rather than
    // being back-filled with numbers nobody measured.
    technical: {
      status: 'not_implemented',
      reason_code: 'not_implemented_in_checkpoint',
      data: null,
      stage: 'TECHNICAL',
      completed_at: null,
    },
  };
}

/**
 * Every field CP2 added carries a schema default, so upgrading an audit is only a version
 * bump: `parse` fills `site_intelligence`, `artifacts` and the new technical sub-reports with
 * their honest "not observed" values rather than with numbers nobody measured.
 */
function migrate_1_1_0_to_1_2_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.2.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.2.0' } },
  };
}

/**
 * CP3 adds `search_intelligence` and the Search Coverage axis. Both carry schema defaults —
 * an audit that never ran the search stages says so ("not analyzed") instead of being
 * back-filled with an empty keyword list that reads like "this site has no demand".
 */
function migrate_1_2_0_to_1_3_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.3.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.3.0' } },
  };
}

/**
 * CP4 adds `competitor_intelligence`. Like CP3's section it carries a schema default: an
 * audit that never qualified a competitor says "not analyzed" instead of being back-filled
 * with an empty competitor list that reads like "nobody else ranks for this".
 */
function migrate_1_3_0_to_1_4_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.4.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.4.0' } },
  };
}

/**
 * The CP4 calibration pass split one flag into three. A 1.4.0 audit already recorded what
 * the new fields ask about, under other names: the set its gap denominators counted was
 * exactly `qualified && crawled`, and a qualified domain with no page fetched and a failed
 * one is a domain that refused the request. Translating those into `comparable` and
 * `evidence_state` preserves what the audit measured; leaving them at their defaults would
 * make a stored report say "0 competitors compared" above the differences it did measure.
 *
 * `business_evidence` is the one question the old data genuinely cannot answer — those runs
 * never read a competitor's front page — so it stays `unread`, and the audit says so.
 */
function migrate_1_4_0_to_1_5_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};

  const section = asObject(input['competitor_intelligence']);
  const data = section === null ? null : asObject(section['data']);
  const candidates = data !== null && Array.isArray(data['candidates']) ? data['candidates'] : null;

  const upgraded =
    candidates === null
      ? null
      : candidates.map((value) => {
          const candidate = asObject(value);
          if (candidate === null) return value;
          const qualified = candidate['qualified'] === true;
          const crawled = candidate['crawled'] === true;
          const failed =
            typeof candidate['pages_failed'] === 'number' ? candidate['pages_failed'] : 0;
          return {
            ...candidate,
            comparable: qualified && crawled,
            evidence_state: crawled
              ? 'confirmed'
              : qualified && failed > 0
                ? 'inaccessible'
                : 'not_attempted',
            business_evidence: crawled ? 'unread' : 'not_attempted',
          };
        });

  const summary = data === null ? null : asObject(data['summary']);
  const migratedSection =
    section === null || data === null || upgraded === null
      ? section
      : {
          ...section,
          data: {
            ...data,
            candidates: upgraded,
            // The counts the report quotes are derived from the same translation, so a
            // reopened audit cannot say "0 compared" above the differences it measured.
            ...(summary === null
              ? {}
              : {
                  summary: {
                    ...summary,
                    comparable: upgraded.filter(
                      (candidate) => asObject(candidate)?.['comparable'] === true,
                    ).length,
                    inaccessible: upgraded.filter(
                      (candidate) => asObject(candidate)?.['evidence_state'] === 'inaccessible',
                    ).length,
                  },
                }),
          },
        };

  return {
    ...input,
    schema_version: '1.5.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.5.0' } },
    ...(migratedSection === null ? {} : { competitor_intelligence: migratedSection }),
  };
}

/**
 * CP5 adds `strategic_analysis`. A version bump alone: the section carries a schema default,
 * and the default is the honest one. An audit finished before CP5 was never shown to a model,
 * so it says `not_analyzed` rather than being back-filled — and reopening it must not quietly
 * go and buy an analysis for it (CP5 § 16).
 */
function migrate_1_5_0_to_1_6_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.6.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.6.0' } },
  };
}

/**
 * CP6 only adds `reason_code` values. Nothing an earlier audit stored becomes invalid and
 * nothing is re-derived: a section that said `not_in_profile` keeps saying it, because that
 * is what that audit concluded. Re-labelling it with a code this version would have chosen
 * would be inventing a verdict the run never reached.
 */
function migrate_1_6_0_to_1_7_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.7.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.7.0' } },
  };
}

/**
 * The post-RC correctness pass adds two explanation fields and nothing else: a cluster's
 * `recommendation_blockers` and the competitor section's `target_archetype`. Both carry
 * schema defaults, and both are deliberately left empty here. A 1.7.0 audit was produced by
 * `cluster_relevance@1`, whose recommendation gate was a restatement of confirmation — so its
 * stored `recommendation_eligible` is what that run concluded and stays untouched. Deriving
 * the new fields from old data would credit that run with a distinction it never drew.
 */
function migrate_1_7_0_to_1_8_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.8.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.8.0' } },
  };
}

/**
 * R2 adds the SERP selection bookkeeping: why a cluster was checked, and why the rest were
 * not. A version bump and nothing else. The fields carry schema defaults, and the defaults
 * are the honest ones — a run that chose its queries by head-query confidence never asked the
 * question these fields answer, and `serp_clusters_skipped` staying 0 says "this audit did
 * not count that" rather than "nothing was skipped", which is what a derived number would
 * have claimed on a run that checked 12 clusters out of 102.
 */
function migrate_1_8_0_to_1_9_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.9.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.9.0' } },
  };
}

/**
 * R3 adds the crawl plan: why each page was fetched and how many URL patterns the run got a
 * representative of. A version bump and nothing else. Both fields are nullable with a `null`
 * default, and `null` is the honest answer — a 1.9.0 crawl drained a flat frontier, so its
 * pages were not *selected* for a reason, and deriving `selected_by_reason` from depth would
 * dress an arrival order up as a plan. `patterns_found` is likewise left unset rather than
 * recomputed from the stored URLs: the patterns that matter are the ones the planner saw
 * while choosing, and that run never looked.
 */
function migrate_1_9_0_to_1_10_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.10.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.10.0' } },
  };
}

/**
 * R5 adds the page-type axis to the competitor comparison. A version bump and nothing else.
 * `page_type` defaults to `unknown` on a stored profile and `null` on a stored gap, and both
 * are the honest answers: a 1.10.0 run never classified a competitor's page, so its gaps were
 * counted across whatever the Top ranked with, and re-deriving a type from the handful of
 * fields the profile kept would relabel that run's denominator as something narrower than
 * what it measured. `content_benchmarks` and `pages_by_type` stay empty for the same reason.
 */
function migrate_1_10_0_to_1_11_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.11.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.11.0' } },
  };
}

/**
 * R6/R7/R13. A version bump and nothing else. `content` becomes a section whose default is
 * `not_analyzed(not_implemented_in_checkpoint)` — which is exactly what a 1.11.0 audit was:
 * it never ran a content stage. Re-deriving the section from the stored page snapshots is
 * possible and deliberately not done: the analysis compares against competitor page bodies
 * that run never stored, so a back-filled section would carry measurements without the
 * reference that gives them meaning. The competitor body counts default to `0` and the
 * action groups to an empty list for the same reason.
 */
function migrate_1_11_0_to_1_12_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.12.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.12.0' } },
  };
}

/**
 * R8. A version bump and nothing else. A 1.12.0 audit carries `geo_aeo` as the placeholder
 * section (`not_implemented`, `data: null`), which the new section schema accepts as it is —
 * and "not implemented in that checkpoint" is the true answer for that run. Its competitor
 * profiles get `geo: null` from the schema default: those pages were read by a build that
 * never looked for an answer block, so they are not pages without one. Re-measuring them is
 * impossible — the page bodies were never stored.
 */
function migrate_1_12_0_to_1_13_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.13.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.13.0' } },
  };
}

/**
 * R9. A version bump and nothing else. A 1.13.0 audit carries `performance` as the placeholder
 * (`not_implemented`, `data: null`), which the section schema accepts as it is: that run
 * measured no speed, and a zero would claim a fast site nobody timed.
 */
function migrate_1_13_0_to_1_14_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.14.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.14.0' } },
  };
}

/**
 * R10. A version bump and nothing else. A 1.14.0 audit has no `search_console` section, and
 * the schema default — `not_analyzed(account_not_connected)`, `data: null` — is exactly what
 * that run was: no account was linked, because none could be. Deriving anything here is not
 * merely undesirable but impossible: the numbers this section holds exist only inside Google's
 * and Yandex's own reports, and that run never asked for them. A zero would read as "no
 * impressions", which is a claim about the site rather than about the audit.
 */
function migrate_1_14_0_to_1_15_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.15.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.15.0' } },
  };
}

/**
 * R12. A version bump and nothing else. `metadata.previous_audit_id` defaults to `null`, and
 * `null` is the honest answer for every stored audit: none of them recorded a predecessor,
 * and picking the previous row by creation order would hand the report a baseline the user
 * never chose — possibly from a different profile, a different crawl budget, or a run that
 * failed halfway.
 */
function migrate_1_15_0_to_1_16_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.16.0',
    metadata: {
      ...metadata,
      previous_audit_id: null,
      versions: { ...versions, schema: '1.16.0' },
    },
  };
}

/**
 * R10 hardening. Every stored provider summary gains the fields that say where its dataset
 * stopped, and every one of them is filled with "not recorded" rather than with a value.
 *
 * `truncation_reason: 'unknown'` is the whole point of the migration. `truncated: false` on a
 * 1.16.0 audit meant "the provider did not hand back a full page", which is a weaker statement
 * than "we reached the end of the data" — it was computed from one unpaginated request, and no
 * such run could know what lay past it. Writing `complete` here would upgrade a guess into a
 * measurement, and every "this cluster has no impressions" resting on it would inherit the
 * upgrade. `row_budget` and `pages_fetched` stay 0 for the same reason: those runs paginated
 * nothing and recorded no ceiling.
 */
function migrate_1_16_0_to_1_17_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  const section = asObject(input['search_console']);
  const data = section === null ? null : asObject(section['data']);

  const providers =
    data === null || !Array.isArray(data['providers'])
      ? null
      : data['providers'].map((entry) => {
          const provider = asObject(entry);
          return provider === null
            ? entry
            : { ...provider, row_budget: 0, pages_fetched: 0, truncation_reason: 'unknown' };
        });

  return {
    ...input,
    schema_version: '1.17.0',
    ...(section === null || data === null || providers === null
      ? {}
      : { search_console: { ...section, data: { ...data, providers } } }),
    metadata: { ...metadata, versions: { ...versions, schema: '1.17.0' } },
  };
}

/**
 * R4. A version bump and nothing else. `intent_relations` defaults to `[]` and
 * `versions.serp_intent` to `''`, and the pair is what makes an old file readable: the empty
 * list means no cluster pair was compared, not that no pair overlaps. Deriving relations here
 * is impossible in the way that matters — the comparison needs the *result URLs* of both
 * sides, and a stored audit only kept the result pages it actually bought. Filling the gap
 * with domain overlap, which every audit does retain, would manufacture exactly the conclusion
 * `serp_intent@1` refuses to draw from domains.
 *
 * `cannibalization[].provider_observation` defaults to `null` for the same reason: an audit
 * written before R10 had no engine report to attribute pages from, and one written after it
 * never asked the question.
 */
function migrate_1_17_0_to_1_18_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.18.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.18.0' } },
  };
}

/**
 * A version bump. The section this step once wrote — a link profile bought from a vendor —
 * left the product in 1.20.0, so writing it here and dropping it one step later would be
 * work with no reader.
 */
function migrate_1_18_0_to_1_19_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  return {
    ...input,
    schema_version: '1.19.0',
    metadata: { ...metadata, versions: { ...versions, schema: '1.19.0' } },
  };
}

/**
 * The autonomous-audit boundary. Scanner reads a site the way a search engine and a visitor
 * read it — public pages, result pages, public demand data — and asks the owner for nothing.
 * Two sections rested on the opposite premise: `search_console` on a verified account in
 * Google Search Console or Yandex Webmaster, and `backlinks` on a link index bought from a
 * vendor. Both are gone from the product, so both are gone from the model.
 *
 * Dropped rather than kept as empty shells. A section left behind with `data: null` would
 * keep telling every reader the audit *could* have measured this and did not — an invitation
 * to connect an account that no longer exists. What the audit does not do is stated once, in
 * the methodology, instead of in two permanently unanswered sections.
 *
 * Nothing is derived to replace them. A finding stated on an engine's own report or on a
 * vendor's index cannot be re-derived from a crawl, so those findings, their evidence and
 * their places in the action plan are removed rather than rewritten — and no zero is written
 * anywhere, because "we no longer ask" is not "we asked and found none".
 *
 * `cannibalization[].provider_observation` goes with them for the same reason: it held the
 * engine's own query × page attribution, which nothing in an autonomous run can observe. The
 * `ranking_urls` beside it stay — those were read off a result page this audit fetched.
 */
function migrate_1_19_0_to_1_20_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};

  const dropped = new Set(['search_console', 'backlinks']);

  const findings = asArray(input['findings']).filter((entry) => {
    const finding = asObject(entry);
    return finding === null || !dropped.has(String(finding['section']));
  });
  const keptFindingIds = new Set(
    findings.map((entry) => String(asObject(entry)?.['id'] ?? '')).filter((id) => id !== ''),
  );

  const evidence = asArray(input['evidence']).filter((entry) => {
    const record = asObject(entry);
    if (record === null) return true;
    return record['type'] !== 'search_console_row' && record['type'] !== 'backlink_row';
  });

  // A group whose findings were all removed is not an empty task — it is a task that was
  // never about anything else. It leaves, and so does every dependency pointing at it.
  const plan = asObject(input['action_plan']);
  const groups: Json[] = [];
  for (const entry of asArray(plan?.['groups'])) {
    const group = asObject(entry);
    if (group === null) continue;
    const ids = asArray(group['finding_ids']).filter((id) => keptFindingIds.has(String(id)));
    if (ids.length === 0 && group['kind'] !== 'analyst') continue;
    groups.push({ ...group, finding_ids: ids });
  }
  const keptGroupIds = new Set(groups.map((group) => String(group['id'])));
  const prunedGroups = groups.map((group) => ({
    ...group,
    depends_on: asArray(group['depends_on']).filter((id) => keptGroupIds.has(String(id))),
  }));

  const analysis = asObject(input['strategic_analysis']);
  const analysisData = asObject(analysis?.['data']);
  const priorities = asArray(analysisData?.['priorities']).map((entry) => {
    const priority = asObject(entry);
    if (priority === null) return entry;
    const groupId = priority['group_id'];
    return keptGroupIds.has(String(groupId)) ? priority : { ...priority, group_id: null };
  });

  const search = asObject(input['search_intelligence']);
  const searchData = asObject(search?.['data']);
  const cannibalization = asArray(searchData?.['cannibalization']).map((entry) => {
    const risk = asObject(entry);
    if (risk === null) return entry;
    const rest = omit(risk, ['provider_observation']);
    return {
      ...rest,
      reason_codes: asArray(rest['reason_codes']).filter(
        (code) => code !== 'provider_multiple_pages',
      ),
    };
  });

  return {
    ...omit(input, ['search_console', 'backlinks']),
    schema_version: '1.20.0',
    findings,
    evidence,
    ...(plan === null ? {} : { action_plan: { ...plan, groups: prunedGroups } }),
    ...(analysis === null || analysisData === null
      ? {}
      : {
          strategic_analysis: {
            ...analysis,
            data: { ...analysisData, priorities },
          },
        }),
    ...(search === null || searchData === null
      ? {}
      : {
          search_intelligence: {
            ...search,
            data: { ...searchData, cannibalization },
          },
        }),
    scores: dropAxes(input['scores']),
    incomplete_sections: asArray(input['incomplete_sections']).filter((entry) => {
      const record = asObject(entry);
      return record === null || !dropped.has(String(record['section']));
    }),
    metadata: { ...metadata, versions: { ...versions, schema: '1.20.0' } },
  };
}

/**
 * Measured versus not measured (1.21.0 in `version.ts`). A run that checked no result page gets
 * no Top-N counts, and a coverage figure whose evidence does not clear the sufficiency rule
 * loses its number and its axis — the same rule the pipeline now applies, over the same stored
 * clusters. What the older run never recorded (the SERP run, the key-page lane) stays
 * `not_recorded` / `null`.
 */
function migrate_1_20_0_to_1_21_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  const crawlSummary = asObject(input['crawl_summary']) ?? {};

  const search = asObject(input['search_intelligence']);
  const data = asObject(search?.['data']);
  let dropCoverageAxis = false;
  let nextSearch: Json | null = null;

  if (search !== null && data !== null) {
    const serp = asArray(data['serp']);
    const measured = serp.length > 0;
    const summary = asObject(data['summary']) ?? {};
    const clusters = asArray(data['clusters']).map((entry) => asObject(entry) ?? {});
    const coverage = asObject(data['coverage_score']);

    let nextCoverage: Json | null = coverage;
    if (coverage !== null) {
      const sufficiency = assessCoverageSufficiency({
        clusters: clusters.map((cluster) => ({
          relevanceStatus: String(asObject(cluster['relevance'])?.['status'] ?? 'ambiguous'),
          serpChecked: asArray(cluster['serp_queries']).length > 0,
          mappingStatus:
            typeof asObject(cluster['landing'])?.['status'] === 'string'
              ? String(asObject(cluster['landing'])?.['status'])
              : null,
        })),
        seoLandings: null,
        crawlCutShort: crawlSummary['limited_by'] !== 'not_limited',
      });
      const insufficient = sufficiency.state === 'insufficient_evidence';
      dropCoverageAxis = insufficient;
      nextCoverage = {
        ...coverage,
        sufficiency,
        value: insufficient ? null : coverage['value'],
      };
    }

    nextSearch = {
      ...search,
      data: {
        ...data,
        serp_run: data['serp_run'] ?? {
          status: measured ? 'partial' : 'not_measured',
          reason: 'not_recorded',
          planned: 0,
          executed: serp.length,
          with_results: serp.length,
          empty_results: 0,
          failed: 0,
          stage_deadline_ms: null,
          elapsed_ms: null,
        },
        summary: measured
          ? summary
          : {
              ...summary,
              queries_in_top_3: null,
              queries_in_top_10: null,
              queries_in_top_20: null,
              queries_not_found: null,
            },
        coverage_score: nextCoverage,
      },
    };
  }

  const scores = asObject(input['scores']);
  const axes = asObject(scores?.['axes']);

  return {
    ...input,
    schema_version: '1.21.0',
    ...(nextSearch === null ? {} : { search_intelligence: nextSearch }),
    ...(scores !== null && axes !== null && dropCoverageAxis
      ? { scores: { ...scores, axes: omit(axes, ['search_coverage']) } }
      : {}),
    metadata: { ...metadata, versions: { ...versions, schema: '1.21.0' } },
  };
}

/**
 * Full crawl and one action layer (1.22.0 in `version.ts`). The crawl records what it found,
 * what it refused and whether the runaway guard fired; the analyst's priorities lose the
 * horizon they derived from their own rank and gain the record of what the measurement guard
 * removed; the site's trust signals separate a contacts page from a way to reach somebody and
 * a registration number from a company form.
 *
 * Nothing is back-filled into a verdict. An older run recorded no exclusions and no runaway
 * guard, so it carries none — not zero refusals it never counted — and its page budget stays
 * the number it actually crawled under. Its analyst horizons are dropped rather than
 * translated: they were a function of a rank, and the layer that replaced them is recomputed
 * from the stored findings on open.
 */
function migrate_1_21_0_to_1_22_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  const crawlSummary = asObject(input['crawl_summary']) ?? {};
  const technical = asObject(input['technical']);
  const technicalData = asObject(technical?.['data']);
  const technicalCrawl = asObject(technicalData?.['crawl']);
  const discovered = technicalCrawl?.['urls_discovered'];

  const analysis = asObject(asObject(input['strategic_analysis'])?.['data']);
  const priorities = asArray(analysis?.['priorities']).map((entry) => {
    const priority = asObject(entry);
    if (priority === null) return entry;
    return {
      ...omit(priority, ['horizon']),
      contradicted_claim_codes: [],
      action_fallback_code: null,
    };
  });

  return {
    ...input,
    schema_version: '1.22.0',
    crawl_summary: {
      ...crawlSummary,
      urls_discovered:
        crawlSummary['urls_discovered'] ?? (typeof discovered === 'number' ? discovered : null),
      excluded: asArray(crawlSummary['excluded']),
      safety_cap_triggered: crawlSummary['safety_cap_triggered'] === true,
    },
    ...(analysis === null
      ? {}
      : {
          strategic_analysis: {
            ...(asObject(input['strategic_analysis']) ?? {}),
            data: { ...analysis, priorities },
          },
        }),
    metadata: { ...metadata, versions: { ...versions, schema: '1.22.0' } },
  };
}

/**
 * Index check (1.23.0 in `version.ts`). An older run never asked the engine whether it holds
 * the site, so its search section carries `index: null` rather than an empty sample that
 * would read as "checked, nothing indexed".
 */
function migrate_1_22_0_to_1_23_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  const search = asObject(input['search_intelligence']);
  const data = asObject(search?.['data']);
  return {
    ...input,
    schema_version: '1.23.0',
    ...(search === null || data === null
      ? {}
      : { search_intelligence: { ...search, data: { ...data, index: data['index'] ?? null } } }),
    metadata: { ...metadata, versions: { ...versions, schema: '1.23.0' } },
  };
}

/**
 * Brand result page (1.24.0 in `version.ts`). An older run never asked for the site's own name,
 * so it carries `brand: null` rather than an empty list that would read as "asked, not found".
 */
function migrate_1_23_0_to_1_24_0(input: Json): Json {
  const metadata = asObject(input['metadata']) ?? {};
  const versions = asObject(metadata['versions']) ?? {};
  const search = asObject(input['search_intelligence']);
  const data = asObject(search?.['data']);
  return {
    ...input,
    schema_version: '1.24.0',
    ...(search === null || data === null
      ? {}
      : { search_intelligence: { ...search, data: { ...data, brand: data['brand'] ?? null } } }),
    metadata: { ...metadata, versions: { ...versions, schema: '1.24.0' } },
  };
}

/** The two axes nothing scores any more. Removed, never zeroed — a 0 is a verdict. */
function dropAxes(value: unknown): unknown {
  const scores = asObject(value);
  if (scores === null) return value;
  const axes = asObject(scores['axes']);
  if (axes === null) return scores;
  return { ...scores, axes: omit(axes, ['search_console', 'backlinks']) };
}

const MIGRATIONS: { from: string; to: string; run: (input: Json) => Json }[] = [
  { from: '1.0.0', to: '1.1.0', run: migrate_1_0_0_to_1_1_0 },
  { from: '1.1.0', to: '1.2.0', run: migrate_1_1_0_to_1_2_0 },
  { from: '1.2.0', to: '1.3.0', run: migrate_1_2_0_to_1_3_0 },
  { from: '1.3.0', to: '1.4.0', run: migrate_1_3_0_to_1_4_0 },
  { from: '1.4.0', to: '1.5.0', run: migrate_1_4_0_to_1_5_0 },
  { from: '1.5.0', to: '1.6.0', run: migrate_1_5_0_to_1_6_0 },
  { from: '1.6.0', to: '1.7.0', run: migrate_1_6_0_to_1_7_0 },
  { from: '1.7.0', to: '1.8.0', run: migrate_1_7_0_to_1_8_0 },
  { from: '1.8.0', to: '1.9.0', run: migrate_1_8_0_to_1_9_0 },
  { from: '1.9.0', to: '1.10.0', run: migrate_1_9_0_to_1_10_0 },
  { from: '1.10.0', to: '1.11.0', run: migrate_1_10_0_to_1_11_0 },
  { from: '1.11.0', to: '1.12.0', run: migrate_1_11_0_to_1_12_0 },
  { from: '1.12.0', to: '1.13.0', run: migrate_1_12_0_to_1_13_0 },
  { from: '1.13.0', to: '1.14.0', run: migrate_1_13_0_to_1_14_0 },
  { from: '1.14.0', to: '1.15.0', run: migrate_1_14_0_to_1_15_0 },
  { from: '1.15.0', to: '1.16.0', run: migrate_1_15_0_to_1_16_0 },
  { from: '1.16.0', to: '1.17.0', run: migrate_1_16_0_to_1_17_0 },
  { from: '1.17.0', to: '1.18.0', run: migrate_1_17_0_to_1_18_0 },
  { from: '1.18.0', to: '1.19.0', run: migrate_1_18_0_to_1_19_0 },
  { from: '1.19.0', to: '1.20.0', run: migrate_1_19_0_to_1_20_0 },
  { from: '1.20.0', to: '1.21.0', run: migrate_1_20_0_to_1_21_0 },
  { from: '1.21.0', to: '1.22.0', run: migrate_1_21_0_to_1_22_0 },
  { from: '1.22.0', to: '1.23.0', run: migrate_1_22_0_to_1_23_0 },
  { from: '1.23.0', to: '1.24.0', run: migrate_1_23_0_to_1_24_0 },
];

const majorOf = (version: string): number => Number(version.split('.')[0] ?? '0');

/**
 * Forward-only chain of pure functions (DATA_MODEL.md § 9). An audit written by a *newer*
 * app is refused rather than downgraded: silently dropping fields would corrupt the file.
 */
export function migrateAuditResult(input: unknown): unknown {
  const record = asObject(input);
  if (record === null) return input;

  let version = typeof record['schema_version'] === 'string' ? record['schema_version'] : '1.0.0';
  let current = record;

  for (let step = 0; step < MIGRATIONS.length + 1; step += 1) {
    if (version === SCHEMA_VERSION) return current;
    const migration = MIGRATIONS.find((candidate) => candidate.from === version);
    if (migration === undefined) break;
    current = migration.run(current);
    version = migration.to;
  }

  if (version === SCHEMA_VERSION) return current;
  if (majorOf(version) > majorOf(SCHEMA_VERSION)) {
    throw new AppError('PERSISTENCE_ERROR', 'Audit was created by a newer version of the app', {
      schemaVersion: version,
      supported: SCHEMA_VERSION,
    });
  }
  return current;
}
