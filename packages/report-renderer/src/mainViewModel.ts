import { landingDemandPolicy, mainReportPolicy as P, serviceUrlPolicy } from '@scanner/config';
import {
  searchIndexVerdictOf,
  type AuditResult,
  type CompetitorPageProfile,
  type Finding,
  type FactorStateValue,
  type KeywordCluster,
  type ReportFacts,
  type SerpResultKindValue,
  type SignalState,
} from '@scanner/report-schema';
import type { ReportLocale, Translate } from './i18n/index.js';
import {
  pluralRu,
  type ClientActionLayerView,
  type ClientActionView,
} from './clientActionViewModel.js';
import type { ActionPlanView } from './actionPlanViewModel.js';
import { formatReportDate } from './formatDate.js';
import { pathOf } from './searchViewModel.js';

/**
 * The readable half of the report — everything before «Приложение». It is laid out the way an
 * SEO specialist writes a commercial audit: one sentence of diagnosis and two numbers, then
 * demand and the result page, then a short numbered list of findings each explained the same
 * way, then a verdict and the first steps. Every sentence is assembled from stored data and
 * i18n templates; nothing here asks a model.
 */

type MainMetricView = { key: string; value: string; label: string };

type MainScoreView = {
  key: 'build' | 'visibility';
  label: string;
  /** `—` when the audit could not measure it. */
  value: string;
  measured: boolean;
  caption: string;
};

export type SerpMix = {
  records: number;
  queries: number;
  counts: Record<'company' | 'info' | 'aggregator' | 'engine' | 'unknown', number>;
};

export type MainTableView = { head: string[]; rows: string[][]; note: string | null };

type MainFindingView = {
  number: number;
  /** Client actions the card stands for; the first one names it. */
  actionIds: string[];
  findingIds: string[];
  findingCodes: string[];
  tier: number;
  urgent: boolean;
  /** Printed above the four parts when waiting costs something of its own. */
  urgencyLead: string | null;
  title: string;
  why: string;
  risk: string;
  facts: string[];
  todo: string;
};

export type MainReportView = {
  cover: {
    title: string;
    siteLine: string;
    diagnosis: string;
    scores: MainScoreView[];
    scoresNote: string;
    numbers: MainMetricView[];
    intro: string;
  };
  demand: {
    title: string;
    available: boolean;
    intro: string;
    metrics: MainMetricView[];
    directions: MainTableView | null;
    topTitle: string;
    top: MainTableView | null;
    positionsTitle: string;
    positions: MainTableView | null;
    unavailableNote: string | null;
  };
  index: { title: string; lines: string[]; table: MainTableView | null; brandLine: string | null };
  /** Per-landing-page table: Title/Description/H1/text length and what is wrong, page by page. */
  pages: { title: string; intro: string; table: MainTableView } | null;
  comparison: {
    title: string;
    available: boolean;
    table: MainTableView | null;
    conclusion: string | null;
    unavailableNote: string | null;
  };
  findings: {
    title: string;
    intro: string;
    items: MainFindingView[];
    moreNote: string | null;
    labels: { why: string; risk: string; todo: string };
  };
  checkYourself: { title: string; intro: string; questions: string[]; outro: string | null } | null;
  readiness: {
    title: string;
    verdict: string;
    lowestTier: number | null;
    body: string;
    foundationsLead: string | null;
    foundations: string[];
    context: string | null;
  };
  nextSteps: {
    title: string;
    steps: { text: string; tier: number; urgent: boolean }[];
    after: string | null;
    emptyLabel: string;
  };
  labels: {
    remainingTitle: string;
    remainingNote: string;
    evidenceTitle: string;
    auditInfoTitle: string;
    address: string;
    status: string;
  };
};

/** What the builder needs to know about a finding; the full view lives in `viewModel`. */
export type MainFindingFacts = {
  title: string;
  affectedCount: number;
  totalCount: number;
  sampleUrls: string[];
  facts: { label: string; value: string }[];
};

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

/**
 * One population for every number in the SERP-mix table. Provider result pages can contain
 * fewer than ten organic rows, repeated ranks or the audited site itself (which competitor
 * qualification intentionally omits), so `queries × depth` is not a valid denominator.
 */
export function serpMixOf(
  classifications: NonNullable<AuditResult['competitor_intelligence']['data']>['classifications'],
  maxRank: number,
): SerpMix {
  const selected = classifications.filter((entry) => entry.rank <= maxRank);
  const counts: SerpMix['counts'] = {
    company: 0,
    info: 0,
    aggregator: 0,
    engine: 0,
    unknown: 0,
  };
  for (const entry of selected) counts[KIND_GROUPS[entry.kind]] += 1;
  return {
    records: selected.length,
    queries: new Set(selected.map((entry) => entry.query)).size,
    counts,
  };
}

/** The first key that has a translation; the last one is expected to always have one. */
const firstOf = (t: Translate, keys: string[]): string => {
  for (const key of keys) {
    const text = t(key, '');
    if (text !== '') return text;
  }
  return '';
};

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
};

const lowerFirst = (text: string): string =>
  text.length > 1 && text[1] === text[1]!.toLowerCase()
    ? `${text[0]!.toLowerCase()}${text.slice(1)}`
    : text;

/** A direction label is editorial UI, unlike the raw query rows printed further down. */
const directionLabel = (value: string): string =>
  value.replace(/(^|\s)ии(?=\s|$)/giu, '$1ИИ').replace(/(^|\s)ai(?=\s|$)/giu, '$1AI');

const truncate = (text: string, limit: number): string =>
  text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;

/** An address as a person types it: decoded, and cut where it stops saying anything. */
const readablePath = (path: string): string => {
  let decoded = path;
  try {
    decoded = decodeURI(path);
  } catch {
    // A malformed escape is printed as it was stored.
  }
  return truncate(decoded, P.pathLength);
};

// ── Demand ─────────────────────────────────────────────────────────────────────

/**
 * Wordstat counts a phrase broadly, so «нейросеть фото» and «фото нейросетью» come back as two
 * clusters with the same number. Summing both would double the demand the cover quotes; two
 * confirmed clusters whose head counts agree this closely and share a word stem are one
 * direction.
 */
export function directionsOf(clusters: KeywordCluster[]): KeywordCluster[] {
  const stems = (query: string): Set<string> =>
    new Set(
      query
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 3)
        .map((word) => word.slice(0, 5)),
    );
  const out: KeywordCluster[] = [];
  const sorted = [...clusters].sort(
    (a, b) =>
      b.demand.primary_query_frequency - a.demand.primary_query_frequency ||
      (a.label < b.label ? -1 : 1),
  );
  for (const cluster of sorted) {
    const frequency = cluster.demand.primary_query_frequency;
    if (frequency <= 0) continue;
    const words = stems(cluster.primary_keyword);
    const duplicate = out.some((known) => {
      const other = known.demand.primary_query_frequency;
      const close =
        Math.abs(other - frequency) / Math.max(other, frequency) < P.sameDemandTolerance;
      return close && [...stems(known.primary_keyword)].some((stem) => words.has(stem));
    });
    if (!duplicate) out.push(cluster);
  }
  return out;
}

const KIND_GROUPS: Record<
  SerpResultKindValue,
  'company' | 'info' | 'aggregator' | 'engine' | 'unknown'
> = {
  product_business: 'company',
  platform_tool: 'company',
  content: 'info',
  media: 'info',
  forum_ugc: 'info',
  dictionary_reference: 'info',
  aggregator_marketplace: 'aggregator',
  search_engine_owned: 'engine',
  irrelevant: 'unknown',
  unknown: 'unknown',
};

// ── Findings ───────────────────────────────────────────────────────────────────

const LANDING_OVERLAP_TYPES: ReadonlySet<string> = new Set([
  'landing_clarification',
  'landing_separation',
  'landing_consolidation',
]);
// Two intents on one page is the opposite problem to two pages on one intent: its own card.
const LANDING_OVERLAP_FAMILIES: ReadonlySet<string> = new Set([
  'landing_targeting_clarification',
  'landing_intent_merge',
]);

/** One card per problem: tasks that fix the same thing on different pages read as one finding. */
const cardKeyOf = (action: ClientActionView, gapFactor: string | null): string => {
  if (LANDING_OVERLAP_TYPES.has(action.type) || LANDING_OVERLAP_FAMILIES.has(action.family)) {
    return 'landing_overlap';
  }
  if (gapFactor !== null) return `gap:${gapFactor}`;
  return action.family;
};

const HYGIENE_KEY = 'hygiene';
const HYGIENE_TIER = 9;
const SPEED_TIER = 10;

// ── Comparison ─────────────────────────────────────────────────────────────────

const PRODUCT_TYPES: ReadonlySet<string> = new Set([
  'Product',
  'ProductGroup',
  'SoftwareApplication',
  'WebApplication',
  'MobileApplication',
  'Service',
  'Offer',
]);

type Tri = boolean | null;

const triOfFactor = (states: (FactorStateValue | undefined)[]): Tri =>
  states.includes('present') ? true : states.includes('absent') ? false : null;

const triOfSignal = (state: SignalState | undefined): Tri =>
  state === 'detected' ? true : state === 'not_detected_in_checked_html' ? false : null;

// ── Measured facts ─────────────────────────────────────────────────────────────

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const records = (value: unknown): Rec[] => (Array.isArray(value) ? value.filter(isRec) : []);

/**
 * The one measured number a card leads its fact line with, written as a sentence. The stored
 * fact is shaped for machines (URL lists, objects); printing it raw put `… · 8 · 4 …` in front
 * of a client. A fact with no sentence here is shown only when it is already short text.
 */
function measuredFactOf(
  finding: Finding,
  view: MainFindingFacts | null,
  t: Translate,
  n: (value: number) => string,
  /** Pages the card leads with; a row about one of them is quoted before any other. */
  preferred: ReadonlySet<string>,
): string | null {
  const first = (rows: Rec[]): Rec[] =>
    [...rows].sort(
      (a, b) =>
        Number(preferred.has(pathOf(str(b.url) ?? ''))) -
        Number(preferred.has(pathOf(str(a.url) ?? ''))),
    );
  for (const fact of finding.facts) {
    const value = fact.value;
    const key = `main.fact.code.${fact.code}`;
    const template = t(key, '');
    if (template === '') continue;
    if (fact.code === 'search.visibility_not_found' && isRec(value)) {
      return fill(template, {
        checked: n(num(value.queries_checked) ?? 0),
        found: n(num(value.queries_found) ?? 0),
        depth: num(value.depth_checked) ?? 0,
      });
    }
    if (fact.code === 'architecture.deep_urls') {
      const deepest = records(value)
        .filter((entry) => num(entry.depth) !== null && str(entry.url) !== null)
        .sort((a, b) => num(b.depth)! - num(a.depth)!)
        .slice(0, 2);
      if (deepest.length === 0) continue;
      return fill(template, {
        list: deepest.map((entry) => `${pathOf(str(entry.url)!)} — ${num(entry.depth)}`).join(', '),
      });
    }
    if (fact.code === 'content.words_below_top_p25') {
      const rows = first(
        records(value).filter(
          (entry) => num(entry.words) !== null && num(entry.top_median) !== null,
        ),
      ).slice(0, 2);
      if (rows.length === 0) continue;
      return fill(template, {
        list: rows
          .map((entry) =>
            fill(t('main.fact.words_row'), {
              path: pathOf(str(entry.url) ?? ''),
              words: n(num(entry.words)!),
              median: n(num(entry.top_median)!),
            }),
          )
          .join('; '),
      });
    }
    if (fact.code === 'content.head_query_terms_absent') {
      const row = records(value)[0];
      const terms = Array.isArray(row?.terms)
        ? row.terms.filter((term) => typeof term === 'string')
        : [];
      if (row === undefined || terms.length === 0) continue;
      return fill(template, {
        path: pathOf(str(row.url) ?? ''),
        terms: terms.map((term) => `«${term}»`).join(', '),
      });
    }
    if (fact.code === 'geo.numeric_facts_against_top') {
      const row = first(records(value))[0];
      if (row === undefined) continue;
      return fill(template, {
        path: pathOf(str(row.url) ?? ''),
        facts: n(num(row.numeric_facts) ?? 0),
        present: n(num(row.top_present_on) ?? 0),
        of: n(num(row.top_of) ?? 0),
      });
    }
    if (fact.code === 'geo.answer_coverage' && isRec(value)) {
      return fill(template, {
        total: n(num(value.questions_total) ?? 0),
        without: n(num(value.questions_without_direct_answer) ?? 0),
        pages: n(num(value.pages_with_unanswered) ?? 0),
      });
    }
    if (fact.code === 'signals.operator_details_not_found' && isRec(value)) {
      return fill(template, { pages: n(num(value.pages_checked) ?? 0) });
    }
    if (fact.code === 'canonical.template_collapsed' && isRec(value)) {
      const pages = num(value.pages);
      const templatePages = num(value.template_pages);
      if (pages === null || templatePages === null) continue;
      const target =
        value.target_is_home === true
          ? t('main.fact.canonical.target_home')
          : pathOf(str(value.target) ?? '');
      const onlyAfterRender = num(value.only_after_render);
      const rendered =
        onlyAfterRender === null || onlyAfterRender <= 0
          ? ''
          : fill(t('main.fact.canonical.only_after_render'), { count: n(onlyAfterRender) });
      return fill(template, {
        pages: n(pages),
        total: n(templatePages),
        target,
        rendered,
      });
    }
    if (fact.code === 'signals.contact_channels_without_direct' && isRec(value)) {
      const channels = Array.isArray(value.channels)
        ? value.channels
            .filter((entry): entry is string => typeof entry === 'string')
            .map((entry) => t(`main.fact.channel.${entry}`, entry))
        : [];
      return fill(template, { channels: [...new Set(channels)].join(', ') || '—' });
    }
  }
  const short = view?.facts.find(
    (fact) => !/https?:\/\//.test(fact.value) && fact.value.length <= P.factLength,
  );
  return short === undefined ? null : `${short.label}: ${short.value}`;
}

const isServicePath = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (
      parsed.search !== '' ||
      parsed.pathname.split('/').some((segment) => serviceUrlPolicy.segment.test(segment))
    );
  } catch {
    return false;
  }
};

/** Rows the reader trusts a glance to: what is on each landing page and what is wrong with it. */
const LANDING_TABLE_MAX = 12;

/**
 * The per-page table the reference report leads its page section with. Only structural, per-page
 * measurements go into "what's wrong" — Title/Description/H1 the crawler read on that exact page —
 * so every note is deterministic and true of that URL, not inherited from a site-wide finding.
 * Title 30–80 and Description 70–200 are the lengths the report's own glossary calls good.
 */
function landingPageTableOf(
  result: AuditResult,
  t: Translate,
  n: (value: number) => string,
): MainTableView | null {
  const landings = result.page_inventory.pages
    .filter((page) => page.page_type === 'landing' && page.http_status === 200 && page.raw !== null)
    .sort(
      (a, b) =>
        (a.depth ?? Number.MAX_SAFE_INTEGER) - (b.depth ?? Number.MAX_SAFE_INTEGER) ||
        (a.normalized_url < b.normalized_url ? -1 : 1),
    )
    .slice(0, LANDING_TABLE_MAX);
  if (landings.length < 2) return null;

  const rows = landings.map((page) => {
    const raw = page.raw!;
    const issues: string[] = [];
    if (raw.title_length === 0) issues.push(t('main.pages.issue.title_missing'));
    else if (raw.title_length > 80) issues.push(t('main.pages.issue.title_long'));
    else if (raw.title_length < 30) issues.push(t('main.pages.issue.title_short'));
    if (raw.description_length === 0) issues.push(t('main.pages.issue.description_missing'));
    if (raw.h1_count === 0) issues.push(t('main.pages.issue.h1_missing'));
    else if (raw.h1_count > 1) issues.push(t('main.pages.issue.h1_multiple'));
    return [
      pathOf(page.normalized_url),
      n(raw.title_length),
      n(raw.description_length),
      n(raw.h1_count),
      n(raw.word_count),
      issues.length === 0 ? t('main.pages.issue.none') : issues.join('; '),
    ];
  });

  return {
    head: [
      t('main.pages.col.page'),
      t('main.pages.col.title'),
      t('main.pages.col.description'),
      t('main.pages.col.h1'),
      t('main.pages.col.words'),
      t('main.pages.col.issues'),
    ],
    rows,
    note: t('main.pages.note'),
  };
}

export function buildMainReportView(input: {
  result: AuditResult;
  facts: ReportFacts;
  t: Translate;
  locale: ReportLocale;
  layer: ClientActionLayerView;
  plan: ActionPlanView;
  findingOf: (id: string) => MainFindingFacts | null;
}): MainReportView {
  const { result, facts, t, locale, layer, plan, findingOf } = input;
  const n = (value: number): string => new Intl.NumberFormat('ru-RU').format(value);
  const pct = (part: number, whole: number): string =>
    whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`;
  const search = result.search_intelligence.data;
  const host = result.target.host;
  const depth = facts.search.serp.depth ?? search?.limits.serp_depth ?? 0;

  // ── Demand and the result page ───────────────────────────────────────────────
  const confirmed = (search?.clusters ?? []).filter(
    (cluster) => cluster.relevance.status === 'confirmed',
  );
  const directions = directionsOf(confirmed).slice(0, P.directions);
  const demandTotal = directions.reduce(
    (sum, cluster) => sum + cluster.demand.primary_query_frequency,
    0,
  );
  const relevantQueries = search?.summary.keywords_relevant ?? 0;

  const serpMix = serpMixOf(
    result.competitor_intelligence.data?.classifications ?? [],
    P.topPlaces,
  );
  const kindCounts = serpMix.counts;

  const frequencyOf = new Map<string, number>();
  for (const keyword of search?.keywords ?? []) {
    for (const key of [keyword.query, keyword.normalized]) {
      frequencyOf.set(key, Math.max(frequencyOf.get(key) ?? 0, keyword.frequency));
    }
  }
  const checkedQueries = (search?.serp ?? []).filter((query) => query.depth_checked > 0);
  const foundQueries = checkedQueries.filter((query) => query.best_rank !== null).length;
  const positionRows = [...checkedQueries]
    .map((query) => ({
      query,
      frequency: frequencyOf.get(query.query) ?? frequencyOf.get(query.normalized) ?? null,
    }))
    .sort(
      (a, b) =>
        (b.frequency ?? -1) - (a.frequency ?? -1) || (a.query.query < b.query.query ? -1 : 1),
    )
    .slice(0, P.positionRows);

  const demandAvailable = search !== null && directions.length > 0;
  const demand: MainReportView['demand'] = {
    title: t('main.demand.title'),
    available: demandAvailable,
    intro: demandAvailable
      ? fill(t(relevantQueries > 0 ? 'main.demand.intro_queries' : 'main.demand.intro'), {
          directions: directions.length,
          queries: n(relevantQueries),
          shows: n(demandTotal),
        })
      : '',
    // The cover already quotes the totals; the section opens with the table they come from.
    metrics: [],
    directions: demandAvailable
      ? {
          head: [
            t('main.demand.table.direction'),
            t('main.demand.table.shows'),
            t('main.demand.table.share'),
          ],
          rows: directions.map((cluster) => [
            directionLabel(cluster.primary_keyword),
            n(cluster.demand.primary_query_frequency),
            pct(cluster.demand.primary_query_frequency, demandTotal),
          ]),
          note: t('main.demand.directions_note'),
        }
      : null,
    topTitle: t('main.demand.top_title'),
    top:
      serpMix.records === 0
        ? null
        : {
            head: [
              t('main.demand.top.who'),
              t('main.demand.top.places'),
              t('main.demand.top.share'),
            ],
            rows: (['company', 'info', 'aggregator', 'engine', 'unknown'] as const)
              .filter((group) => kindCounts[group] > 0)
              .map((group) => [
                t(`main.demand.top.group.${group}`),
                n(kindCounts[group]),
                pct(kindCounts[group], serpMix.records),
              ]),
            note: fill(t('main.demand.top.note'), {
              checked: n(checkedQueries.length),
              relevant: n(relevantQueries),
              queries: n(serpMix.queries),
              results: n(serpMix.records),
              places: P.topPlaces,
            }),
          },
    positionsTitle: t('main.demand.positions_title'),
    positions:
      positionRows.length === 0
        ? null
        : {
            head: [
              t('main.demand.positions.query'),
              t('main.demand.positions.shows'),
              t('main.demand.positions.rank'),
            ],
            rows: positionRows.map(({ query, frequency }) => [
              query.query,
              frequency === null ? '—' : n(frequency),
              query.best_rank === null
                ? fill(t('main.demand.positions.not_found'), {
                    depth: query.not_found_within_top ?? query.depth_checked,
                  })
                : fill(t('main.demand.positions.rank_value'), { rank: query.best_rank }),
            ]),
            note: fill(t('main.demand.positions.note'), {
              checked: n(checkedQueries.length),
              found: n(foundQueries),
              depth,
            }),
          },
    unavailableNote: demandAvailable ? null : t('main.demand.unavailable'),
  };

  // ── Index ────────────────────────────────────────────────────────────────────
  const index = search?.index ?? null;
  const verdict = searchIndexVerdictOf(index);
  const indexLines: string[] = [];
  let indexTable: MainTableView | null = null;
  if (index === null || index.status !== 'checked') {
    indexLines.push(
      fill(t('main.index.not_checked'), {
        reason: t(
          `main.index.reason.${index === null ? 'not_recorded' : (index.reason_code ?? 'unknown')}`,
          t('main.index.reason.unknown'),
        ),
      }),
    );
  } else {
    indexLines.push(t(`main.index.verdict.${verdict.verdict}`));
    indexTable = {
      head: [t('main.index.table.check'), t('main.index.table.result')],
      rows: [
        [
          t('main.index.row.sample'),
          fill(t('main.index.row.sample_value'), {
            checked: n(index.checked_urls),
            in_index: n(index.in_index_urls),
          }),
        ],
        ...(index.site_found_total === null
          ? []
          : [[fill(t('main.index.row.site'), { host }), n(index.site_found_total)]]),
        ...(index.host_found_total === null
          ? []
          : [[fill(t('main.index.row.host'), { host }), n(index.host_found_total)]]),
        [
          t('main.index.row.control'),
          t(index.control_ok ? 'main.index.row.control_ok' : 'main.index.row.control_failed'),
        ],
      ],
      note: t('main.index.table_note'),
    };
  }
  if (checkedQueries.length > 0) {
    indexLines.push(
      fill(t(foundQueries > 0 ? 'main.index.serp_found' : 'main.index.serp_not_found'), {
        checked: n(checkedQueries.length),
        found: n(foundQueries),
        depth,
      }),
    );
  }
  const brand = search?.brand ?? null;
  const brandQuery = brand?.queries[0] ?? null;
  const brandLine =
    brandQuery === null
      ? t('main.index.brand_not_checked')
      : brandQuery.own_rank !== null && brandQuery.own_rank <= P.brandTop
        ? fill(t('main.index.brand_ok'), { query: brandQuery.query, rank: brandQuery.own_rank })
        : fill(t('main.index.brand_missing'), {
            query: brandQuery.query,
            rank:
              brandQuery.own_rank === null
                ? fill(t('main.index.brand_absent'), { depth: brandQuery.depth_checked })
                : fill(t('main.index.brand_rank'), { rank: brandQuery.own_rank }),
            domains:
              brandQuery.results
                .filter((entry) => !entry.own)
                .slice(0, 3)
                .map((entry) => entry.domain)
                .join(', ') || '—',
          });

  // ── Comparison with the Top ──────────────────────────────────────────────────
  const ci = result.competitor_intelligence.data;
  const rivals = (ci?.candidates ?? [])
    .filter(
      (candidate) =>
        candidate.comparable &&
        (candidate.kind === 'direct_product_competitor' ||
          candidate.kind === 'adjacent_product_competitor'),
    )
    .sort(
      (a, b) =>
        (a.best_rank ?? Number.MAX_SAFE_INTEGER) - (b.best_rank ?? Number.MAX_SAFE_INTEGER) ||
        b.visibility_proxy - a.visibility_proxy ||
        (a.domain < b.domain ? -1 : 1),
    )
    .slice(0, P.comparisonCompetitors);
  const profilesOf = (domain: string): CompetitorPageProfile[] =>
    (ci?.competitor_profiles ?? []).filter(
      (profile) => profile.domain === domain && profile.error_code === null,
    );
  const rankingOf = (profiles: CompetitorPageProfile[]): CompetitorPageProfile | null =>
    [...profiles]
      .filter((profile) => profile.role === 'ranking')
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))[0] ??
    profiles[0] ??
    null;
  const ownLandings = (ci?.target_profiles ?? []).filter(
    (profile) =>
      profile.error_code === null && profile.role === 'ranking' && profile.page_type === 'landing',
  );
  const ownPages =
    ownLandings.length > 0
      ? ownLandings
      : (ci?.target_profiles ?? []).filter((profile) => profile.error_code === null);
  const signals = result.commercial_factors.data;

  type Column = {
    name: string;
    rank: number | null;
    price: Tri;
    reviews: Tri;
    legal: Tri;
    contacts: Tri;
    words: number | null;
    h1: Tri;
    canonical: Tri;
    product: Tri;
  };
  const share = (
    profiles: CompetitorPageProfile[],
    test: (p: CompetitorPageProfile) => boolean,
  ): Tri => (profiles.length === 0 ? null : profiles.every(test));
  const bestOwnRank = checkedQueries.reduce<number | null>(
    (best, query) =>
      query.best_rank === null
        ? best
        : best === null
          ? query.best_rank
          : Math.min(best, query.best_rank),
    null,
  );
  const siteColumn: Column = {
    name: t('main.compare.site'),
    rank: bestOwnRank,
    price:
      signals === null || signals.site_profile.kind !== 'commercial'
        ? null
        : triOfSignal(signals.commercial.price_state),
    reviews: triOfSignal(signals?.trust.social_proof.state),
    legal: triOfSignal(
      signals?.site_profile.ru_jurisdiction === true
        ? signals.trust.registration_ids.state
        : signals?.trust.legal_details.state,
    ),
    contacts: signals?.trust.contacts.direct ?? triOfSignal(signals?.trust.contacts.state),
    words: median(ownPages.map((profile) => profile.content_word_count).filter((v) => v > 0)),
    h1: share(ownPages, (profile) => profile.h1 !== null && profile.h1.trim() !== ''),
    canonical: share(ownPages, (profile) => profile.canonical !== null),
    product:
      ownPages.length === 0
        ? null
        : (ci?.target_profiles ?? []).some((profile) =>
            profile.schema_types.some((type) => PRODUCT_TYPES.has(type)),
          ),
  };
  const rivalColumns: Column[] = rivals.map((rival) => {
    const profiles = profilesOf(rival.domain);
    const ranking = rankingOf(profiles);
    return {
      name: rival.domain,
      rank: rival.best_rank,
      price: triOfFactor(profiles.map((profile) => profile.commercial.public_pricing?.state)),
      reviews: triOfFactor(
        profiles.flatMap((profile) => [
          profile.commercial.reviews?.state,
          profile.commercial.aggregate_rating?.state,
        ]),
      ),
      legal: triOfFactor(profiles.map((profile) => profile.commercial.legal_details?.state)),
      contacts: triOfFactor(profiles.map((profile) => profile.commercial.contacts_support?.state)),
      words:
        ranking === null || ranking.content_word_count === 0 ? null : ranking.content_word_count,
      h1: ranking === null ? null : ranking.h1 !== null && ranking.h1.trim() !== '',
      canonical: ranking === null ? null : ranking.canonical !== null,
      product:
        profiles.length === 0
          ? null
          : profiles.some((profile) =>
              profile.schema_types.some((type) => PRODUCT_TYPES.has(type)),
            ),
    };
  });
  const yesNo = (value: Tri): string =>
    value === null ? t('main.compare.unknown') : t(value ? 'main.compare.yes' : 'main.compare.no');
  const columns = [siteColumn, ...rivalColumns];
  const comparisonRow = (key: string, cell: (column: Column) => string): string[] => [
    t(`main.compare.row.${key}`),
    ...columns.map(cell),
  ];
  const comparisonAvailable = rivalColumns.length > 0;

  let conclusion: string | null = null;
  if (comparisonAvailable) {
    const rivalWords = rivalColumns
      .map((column) => column.words)
      .filter((value): value is number => value !== null);
    const rivalMedian = median(rivalWords);
    const volumeGap =
      siteColumn.words !== null &&
      rivalMedian !== null &&
      siteColumn.words < rivalMedian * P.volumeGapRatio;
    const evidence = (['price', 'reviews', 'legal'] as const)
      .filter((factor) => siteColumn[factor] === false)
      .map((factor) => ({
        factor,
        domains: rivalColumns.filter((column) => column[factor] === true).map((c) => c.name),
      }))
      .filter((entry) => entry.domains.length > 0);
    const parts: string[] = [];
    if (volumeGap) {
      parts.push(
        fill(t('main.compare.conclusion.volume'), {
          theirs: rivalWords.map(n).join(', '),
          ours: n(Math.round(siteColumn.words!)),
        }),
      );
    }
    if (evidence.length > 0) {
      parts.push(
        fill(t('main.compare.conclusion.evidence'), {
          list: evidence
            .map((entry) =>
              fill(t('main.compare.conclusion.evidence_item'), {
                factor: t(`main.compare.factor.${entry.factor}`),
                domains: entry.domains.join(', '),
              }),
            )
            .join('; '),
        }),
      );
    }
    const buildHigh = facts.scores.build !== null && facts.scores.build >= P.buildHigh;
    conclusion =
      parts.length === 0
        ? t('main.compare.conclusion.none')
        : [
            t(buildHigh ? 'main.compare.conclusion.lead_design' : 'main.compare.conclusion.lead'),
            ...parts,
          ].join(' ');
  }

  const comparison: MainReportView['comparison'] = {
    title: t('main.compare.title'),
    available: comparisonAvailable,
    table: comparisonAvailable
      ? {
          head: [t('main.compare.parameter'), ...columns.map((column) => column.name)],
          rows: [
            comparisonRow('rank', (column) =>
              column.rank === null
                ? fill(t('main.compare.rank_none'), { depth })
                : String(column.rank),
            ),
            comparisonRow('price', (column) => yesNo(column.price)),
            comparisonRow('reviews', (column) => yesNo(column.reviews)),
            comparisonRow('legal', (column) => yesNo(column.legal)),
            comparisonRow('contacts', (column) => yesNo(column.contacts)),
            comparisonRow('words', (column) =>
              column.words === null ? '—' : n(Math.round(column.words)),
            ),
            comparisonRow('h1', (column) => yesNo(column.h1)),
            comparisonRow('canonical', (column) => yesNo(column.canonical)),
            comparisonRow('product', (column) => yesNo(column.product)),
          ],
          note: t('main.compare.note'),
        }
      : null,
    conclusion,
    unavailableNote: comparisonAvailable ? null : t('main.compare.unavailable'),
  };

  // ── Main findings ────────────────────────────────────────────────────────────
  const gapFactorOf = (action: ClientActionView): string | null => {
    if (!action.id.startsWith('gap:')) return null;
    const gap = (ci?.gaps ?? []).find((entry) => `gap:${entry.id}` === action.id);
    return gap?.factor ?? null;
  };
  const findingById = new Map(result.findings.map((finding) => [finding.id, finding] as const));
  const urlsOf = (action: ClientActionView): string[] =>
    action.findingIds.flatMap((id) => findingById.get(id)?.scope.affected.sample_urls ?? []);
  // A structure or hygiene defect found only on sign-in, the product's own working screens or
  // query-string states asks for work that changes nothing in search.
  const onlyServiceUrls = (action: ClientActionView): boolean => {
    const urls = urlsOf(action);
    return action.tier >= serviceUrlPolicy.minTier && urls.length > 0 && urls.every(isServicePath);
  };
  const eligible = layer.actions.filter(
    (action) =>
      action.status === 'actionable' &&
      !onlyServiceUrls(action) &&
      (action.placement === 'plan' || action.placement === 'hygiene') &&
      (action.tier !== SPEED_TIER || action.horizon !== 'later'),
  );
  const cards = new Map<string, ClientActionView[]>();
  for (const action of eligible) {
    const key =
      action.placement === 'hygiene' ? HYGIENE_KEY : cardKeyOf(action, gapFactorOf(action));
    cards.set(key, [...(cards.get(key) ?? []), action]);
  }
  const ranked = [...cards.entries()]
    .map(([key, actions]) => ({
      key,
      actions,
      urgent: actions.some((action) => action.urgent),
      tier: key === HYGIENE_KEY ? HYGIENE_TIER : Math.min(...actions.map((action) => action.tier)),
      order: Math.min(...actions.map((action) => action.order)),
    }))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.tier - b.tier || a.order - b.order);

  const pathsOf = (actions: ClientActionView[]): string[] => [
    ...new Set(actions.flatMap((action) => action.paths.map(readablePath))),
  ];

  const cardOf = (entry: (typeof ranked)[number], number: number): MainFindingView => {
    const { key, actions } = entry;
    const first = actions[0]!;
    const findingIds = [...new Set(actions.flatMap((action) => action.findingIds))];
    const findingCodes = [...new Set(actions.flatMap((action) => action.findingCodes))];
    const leadFinding =
      first.findingIds.map((id) => findingOf(id)).find((view) => view !== null) ?? null;
    const leadCode = first.leadCode;
    const urgent = actions.find((action) => action.urgent) ?? null;
    const base = {
      number,
      actionIds: actions.map((action) => action.id),
      findingIds,
      findingCodes,
      tier: entry.tier,
      urgent: urgent !== null,
      urgencyLead: urgent?.urgencyText ?? null,
    };

    if (key === HYGIENE_KEY) {
      const items = actions.map((action) =>
        fill(t('main.hygiene.item'), {
          title: action.findingTitles[0] ?? action.title,
          pages: n(
            action.findingIds
              .map((id) => findingOf(id)?.affectedCount ?? 0)
              .reduce((a, b) => Math.max(a, b), 0),
          ),
        }),
      );
      return {
        ...base,
        title: t('main.hygiene.title'),
        why: t('main.hygiene.why'),
        risk: t('main.hygiene.risk'),
        facts: [fill(t('main.hygiene.fact'), { list: items.join('; ') })],
        todo: t('main.hygiene.do'),
      };
    }

    const typeKey =
      key === 'landing_overlap'
        ? 'landing_overlap'
        : key.startsWith('gap:')
          ? 'gap'
          : first.findingCodes.length === 0
            ? first.type
            : null;
    const familyKeys =
      typeKey === null ? [`main.family.${first.family}`] : [`main.type.${typeKey}`];
    const codeKeys = leadCode === null ? [] : [`main.code.${leadCode}`];
    const landingDemandThreshold = actions
      .flatMap((action) => action.findingIds)
      .map((id) => findingById.get(id))
      .filter((finding): finding is Finding => finding !== undefined)
      .flatMap((finding) => finding.facts)
      .map((fact) =>
        fact.value !== null && typeof fact.value === 'object' && !Array.isArray(fact.value)
          ? (fact.value as Record<string, unknown>)['min_demand']
          : null,
      )
      .find((value): value is number => typeof value === 'number');
    const familyParams = { min: n(landingDemandThreshold ?? landingDemandPolicy.landingMinDemand) };
    const text = (part: 'title' | 'why' | 'risk'): string =>
      fill(
        firstOf(t, [
          ...codeKeys.map((prefix) => `${prefix}.${part}`),
          ...familyKeys.map((prefix) => `${prefix}.${part}`),
          `main.tier.${entry.tier}.${part}`,
        ]),
        familyParams,
      );

    const gapFactor = key.startsWith('gap:') ? key.slice(4) : null;
    const title =
      gapFactor !== null
        ? fill(t('main.type.gap.title'), {
            factor: lowerFirst(t(`gap.factor.${gapFactor}`, gapFactor)),
          })
        : text('title') || leadFinding?.title || first.title;

    const facts: string[] = [];
    const paths = pathsOf(actions);
    const examples = paths.slice(0, P.factPaths).join(', ');
    if (leadFinding !== null) {
      const affected = Math.max(
        ...actions.flatMap((action) =>
          action.findingIds.map((id) => findingOf(id)?.affectedCount ?? 0),
        ),
      );
      const siteLevel = leadCode !== null && leadCode.startsWith('SEARCH.');
      if (!siteLevel) {
        const scope =
          leadFinding.totalCount > 0 && affected >= leadFinding.totalCount
            ? fill(t('main.fact.scope_all'), { total: n(leadFinding.totalCount) })
            : fill(t(leadFinding.totalCount > 0 ? 'main.fact.scope_of' : 'main.fact.scope'), {
                affected: n(affected),
                total: n(leadFinding.totalCount),
              });
        facts.push(
          scope + (examples === '' ? '' : ` ${fill(t('main.fact.examples'), { paths: examples })}`),
        );
      }
      const raw = findingById.get(first.findingIds[0] ?? '') ?? null;
      const measured =
        raw === null ? null : measuredFactOf(raw, leadFinding, t, n, new Set(first.paths));
      if (measured !== null) facts.push(truncate(measured, P.factLength));
    } else if (key === 'landing_overlap') {
      const pairs = actions
        .filter((action) => action.landing !== null)
        .slice(0, P.overlapExamples)
        .map((action) =>
          fill(t('main.type.landing_overlap.example'), {
            cluster: action.landing!.clusterLabel,
            paths: (action.landing!.candidatePaths.length > 0
              ? action.landing!.candidatePaths
              : action.paths
            )
              .slice(0, 3)
              .join(', '),
          }),
        );
      facts.push(
        fill(t('main.type.landing_overlap.fact'), { count: n(actions.length) }),
        ...pairs.slice(0, 1),
      );
      if (pairs.length > 1) facts[1] = pairs.slice(0, P.overlapExamples).join('; ');
    } else {
      facts.push(first.whyText);
      if (examples !== '') facts.push(fill(t('main.fact.examples'), { paths: examples }));
    }

    const todo =
      key === 'landing_overlap'
        ? t('main.type.landing_overlap.do')
        : (actions
            .map((action) => action.whatText)
            .find((value) => value !== null && value !== '') ?? first.title);

    return {
      ...base,
      title,
      why: text('why'),
      risk: text('risk'),
      facts: facts.filter((fact) => fact.trim() !== '').slice(0, 2),
      todo,
    };
  };

  const shown = ranked.slice(0, P.mainFindings);
  const items = shown.map((entry, index) => cardOf(entry, index + 1));
  const hidden = ranked.length - shown.length;

  // ── Check yourself ───────────────────────────────────────────────────────────
  const presentCodes = new Set(result.findings.map((finding) => finding.code));
  const questionKeys = P.checkQuestions.filter((entry) =>
    entry.codes.some((code) => presentCodes.has(code)),
  );
  const numbersFor = (codes: readonly string[]): number[] =>
    items
      .filter((item) => item.findingCodes.some((code) => codes.includes(code)))
      .map((item) => item.number);
  const checkNumbers = [...new Set(questionKeys.flatMap((entry) => numbersFor(entry.codes)))].sort(
    (a, b) => a - b,
  );
  const checkYourself =
    questionKeys.length === 0
      ? null
      : {
          title: t('main.check.title'),
          intro: fill(t('main.check.intro'), { host }),
          questions: questionKeys
            .slice(0, P.maxQuestions)
            .map((entry) => t(`main.check.q.${entry.key}`)),
          outro:
            checkNumbers.length === 0
              ? null
              : fill(t('main.check.outro'), { numbers: checkNumbers.join(', ') }),
        };

  // ── Readiness ────────────────────────────────────────────────────────────────
  const nowPlan = plan.horizons.find((horizon) => horizon.key === 'now')?.groups ?? [];
  const lowestNow = nowPlan.length === 0 ? null : Math.min(...nowPlan.map((group) => group.tier));
  const verdictKey =
    lowestNow === null
      ? 'ready'
      : lowestNow <= 2
        ? 'foundation'
        : lowestNow <= 4
          ? 'structure'
          : 'ready';
  const technical = result.technical.data;
  const foundations: string[] = [];
  if (technical !== null) {
    if (technical.tls.valid === true && technical.tls.hostname_match !== false) {
      foundations.push(
        technical.tls.days_until_expiry === null
          ? t('main.ready.ok.tls')
          : fill(t('main.ready.ok.tls_days'), { days: n(technical.tls.days_until_expiry) }),
      );
    }
    if (technical.host.http_redirects_to_https === true) foundations.push(t('main.ready.ok.https'));
    if (technical.robots.available) foundations.push(t('main.ready.ok.robots'));
    const liveSitemaps = technical.sitemaps.documents.filter((doc) => doc.available).length;
    if (liveSitemaps > 0 && technical.sitemaps.total_urls > 0) {
      foundations.push(
        fill(t('main.ready.ok.sitemap'), { urls: n(technical.sitemaps.total_urls) }),
      );
    }
    if (
      technical.canonical.missing === 0 &&
      technical.canonical.self > 0 &&
      !presentCodes.has('TECH.CANONICAL.TEMPLATE_COLLAPSED')
    ) {
      foundations.push(t('main.ready.ok.canonical'));
    }
    if (technical.on_page.h1_missing === 0 && technical.crawl.pages_fetched > 0) {
      foundations.push(t('main.ready.ok.h1'));
    }
    if (technical.on_page.structured_data_pages > 0) foundations.push(t('main.ready.ok.schema'));
  }
  if (signals?.analytics.state === 'detected') foundations.push(t('main.ready.ok.analytics'));
  const domain = technical?.domain ?? null;
  const context =
    domain !== null && domain.checked && domain.age_days !== null
      ? fill(
          t(
            domain.age_days < P.youngDomainDays
              ? 'main.ready.domain_young'
              : 'main.ready.domain_age',
          ),
          {
            days: n(domain.age_days),
            date:
              domain.registered_at === null
                ? '—'
                : formatReportDate(domain.registered_at, locale).replace(/ в .*$/, ''),
          },
        )
      : t('main.ready.domain_unknown');

  const readiness: MainReportView['readiness'] = {
    title: t('main.ready.title'),
    verdict: t(`main.ready.verdict.${verdictKey}`),
    lowestTier: lowestNow,
    body: t(`main.ready.body.${verdictKey}`),
    foundationsLead: foundations.length === 0 ? null : t('main.ready.foundations'),
    foundations: foundations.slice(0, P.foundations),
    context,
  };

  // ── Next steps ───────────────────────────────────────────────────────────────
  const stepGroups = new Map<string, ClientActionView[]>();
  for (const action of nowPlan.filter((group) => !onlyServiceUrls(group))) {
    const key = cardKeyOf(action, gapFactorOf(action));
    stepGroups.set(key, [...(stepGroups.get(key) ?? []), action]);
  }
  const steps = [...stepGroups.values()]
    .map((actions) => ({
      actions,
      urgent: actions.some((action) => action.urgent),
      tier: Math.min(...actions.map((action) => action.tier)),
      order: Math.min(...actions.map((action) => action.order)),
    }))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.tier - b.tier || a.order - b.order)
    .slice(0, P.nextSteps)
    .map(({ actions, urgent, tier }) => {
      const first = actions[0]!;
      const paths = pathsOf(actions);
      const hidden =
        Math.max(0, paths.length - P.factPaths) +
        actions.reduce((sum, action) => sum + action.pathsMore, 0);
      const verb = firstOf(t, [
        ...(first.leadCode === null ? [] : [`main.code.${first.leadCode}.step`]),
        first.findingCodes.length === 0
          ? `main.type.${first.type}.step`
          : `main.family.${first.family}.step`,
      ]);
      const where =
        paths.length === 0
          ? ''
          : fill(t('main.step.where'), {
              paths:
                hidden > 0
                  ? `${paths.slice(0, P.factPaths).join(', ')} … +${hidden}`
                  : paths.join(', '),
            });
      const why =
        actions.find((action) => action.urgencyText !== null)?.urgencyText ??
        t(`main.tier.${tier}.step_why`, '');
      const head = verb === '' ? first.title : verb;
      return {
        text: [where === '' ? `${head}.` : `${head} ${where}`, why]
          .filter((part) => part !== '')
          .join(' '),
        tier,
        urgent,
      };
    });
  const nextCount = plan.horizons.find((horizon) => horizon.key === 'next')?.groups.length ?? 0;
  const nextFirst = plan.horizons.find((horizon) => horizon.key === 'next')?.groups[0] ?? null;

  // ── Cover ────────────────────────────────────────────────────────────────────
  const build = facts.scores.build;
  const visibility = facts.scores.visibility.value;
  // The same tasks the findings are built from: a lab-only speed reading or a defect found only
  // on service addresses cannot be what the cover calls the main obstacle.
  const lowestPlan = eligible.filter((action) => action.placement === 'plan');
  const lowestTier =
    lowestPlan.length === 0 ? null : Math.min(...lowestPlan.map((action) => action.tier));
  const leadAction = lowestPlan.find((action) => action.tier === lowestTier) ?? null;
  const reasonParams = {
    checked: n(checkedQueries.length),
    depth,
    in_index: n(index?.in_index_urls ?? 0),
    sample: n(index?.checked_urls ?? 0),
  };
  const reason =
    leadAction === null
      ? ''
      : fill(
          firstOf(t, [
            ...(leadAction.leadCode === null
              ? []
              : [`main.diagnosis.reason.${leadAction.leadCode}`]),
            `main.diagnosis.reason.tier.${leadAction.tier}`,
          ]),
          reasonParams,
        );
  const contrast =
    build !== null && visibility !== null && build >= P.buildHigh && visibility <= P.visibilityLow;
  const diagnosis =
    leadAction === null
      ? t('main.diagnosis.clean')
      : fill(t(contrast ? 'main.diagnosis.contrast' : 'main.diagnosis.lead'), { reason });

  const numbers: MainMetricView[] = [];
  if (demandAvailable) {
    numbers.push({
      key: 'shows',
      value: n(demandTotal),
      label: fill(t('main.cover.number.shows'), { directions: directions.length }),
    });
  }
  if (serpMix.records > 0) {
    numbers.push({
      key: 'company_share',
      value: pct(kindCounts.company, serpMix.records),
      label: t('main.cover.number.company_share'),
    });
  }
  if (checkedQueries.length > 0) {
    numbers.push({
      key: 'serp',
      value: `${n(foundQueries)} из ${n(checkedQueries.length)}`,
      label: fill(t('main.cover.number.serp'), { depth }),
    });
  }
  if (index !== null && index.status === 'checked' && index.checked_urls > 0) {
    numbers.push({
      key: 'index',
      value: `${n(index.in_index_urls)} из ${n(index.checked_urls)}`,
      label: t('main.cover.number.index'),
    });
  } else {
    numbers.push({
      key: 'pages',
      value: n(facts.crawl.pages_fetched),
      label: t('main.cover.number.pages'),
    });
  }

  return {
    cover: {
      title: fill(t('main.cover.title'), { host }),
      siteLine: fill(t('main.cover.site_line'), {
        host,
        date: formatReportDate(
          result.metadata.finished_at ?? result.metadata.created_at,
          locale,
        ).replace(/ в .*$/, ''),
      }),
      diagnosis,
      scores: [
        {
          key: 'build',
          label: t('main.score.build'),
          value: build === null ? '—' : String(build),
          measured: build !== null,
          caption: t(build === null ? 'main.score.not_measured' : 'main.score.of_100'),
        },
        {
          key: 'visibility',
          label: t('main.score.visibility'),
          value: visibility === null ? '—' : String(visibility),
          measured: visibility !== null,
          caption: t(visibility === null ? 'main.score.not_measured' : 'main.score.of_100'),
        },
      ],
      scoresNote: t('main.score.why_two'),
      numbers: numbers.slice(0, 4),
      intro: fill(t(checkedQueries.length > 0 ? 'main.cover.intro' : 'main.cover.intro_no_serp'), {
        pages: n(facts.crawl.pages_fetched),
        queries: n(checkedQueries.length),
        count: items.length,
      }),
    },
    demand,
    index: { title: t('main.index.title'), lines: indexLines, table: indexTable, brandLine },
    pages: (() => {
      const table = landingPageTableOf(result, t, n);
      return table === null
        ? null
        : { title: t('main.pages.title'), intro: t('main.pages.intro'), table };
    })(),
    comparison,
    findings: {
      title: fill(t('main.findings.title'), {
        count: pluralRu(items.length, 'находка', 'находки', 'находок'),
      }),
      intro: t('main.findings.intro'),
      items,
      moreNote: hidden <= 0 ? null : fill(t('main.findings.more'), { count: hidden }),
      labels: { why: t('main.card.why'), risk: t('main.card.risk'), todo: t('main.card.do') },
    },
    checkYourself,
    readiness,
    nextSteps: {
      title: t('main.steps.title'),
      steps,
      after:
        nextCount === 0 || nextFirst === null
          ? null
          : fill(t('main.steps.after'), { count: n(nextCount), title: nextFirst.title }),
      emptyLabel: t('main.steps.none'),
    },
    labels: {
      remainingTitle: t('main.remaining.title'),
      remainingNote: t('main.remaining.note'),
      evidenceTitle: t('main.evidence.title'),
      auditInfoTitle: t('main.audit_info.title'),
      address: t('main.audit_info.address'),
      status: t('main.audit_info.status'),
    },
  };
}
