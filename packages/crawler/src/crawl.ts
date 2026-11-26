import { crawlPolicy } from '@scanner/config';
import { AppError, nowIso } from '@scanner/shared';
import { fetchRawPage, type FetchPageOptions, type RawPageFetch } from './fetchPage.js';
import { crawlDelayMs, robotsVerdict, type RobotsDocument, type RobotsVerdict } from './robots.js';
import { createCrawlPlanner, type CrawlPlanner, type CrawlSelectionReason } from './planner.js';
import {
  createCrawlTrapGuard,
  type CrawlExclusion,
  type CrawlExclusionReason,
  type CrawlTrapGuard,
} from './traps.js';
import { normalizeUrl } from './url.js';

export type DiscoverySource = 'seed' | 'link' | 'sitemap' | 'robots';

export type CrawlTask = {
  url: string;
  depth: number | null;
  via: DiscoverySource;
  from: string | null;
};

export type CrawlFetch = {
  url: string;
  finalUrl: string;
  depth: number | null;
  discoveredVia: DiscoverySource[];
  discoveredFrom: string | null;
  robots: RobotsVerdict;
  attempts: number;
  response: RawPageFetch | null;
  errorCode: string | null;
  errorMessage: string | null;
  /** Structured context of a failed fetch — a redirect chain that never resolved, mostly. */
  errorDetails: Record<string, unknown> | null;
  /** Why the planner spent a page of the budget here (R3). */
  selectionReason: CrawlSelectionReason;
  fetchedAt: string;
  durationMs: number;
};

export type CrawlLimit =
  | 'not_limited'
  | 'profile_max_pages'
  | 'wall_clock'
  | 'max_depth'
  | 'cancelled'
  /** The runaway guard, not a sampling budget: a crawl that would not end on its own. */
  | 'safety_cap';

export type CrawlOutcome = {
  fetches: CrawlFetch[];
  /** Same-site URLs seen in links but never fetched, because a budget ran out first. */
  deferred: string[];
  limitedBy: CrawlLimit;
  /** URLs the trap rules refused, with the rule that refused them. */
  excluded: CrawlExclusion[];
  excludedCounts: Record<CrawlExclusionReason, number>;
  startedAt: string;
  finishedAt: string;
  retries: number;
};

export type CrawlOptions = {
  seeds: CrawlTask[];
  siteHost: string;
  maxPages: number;
  maxDepth: number;
  wallClockMs: number;
  robots: RobotsDocument;
  userAgentToken: string;
  fetchOptions?: FetchPageOptions;
  /** Returns the same-site links the page contains, so the crawler stays HTML-agnostic. */
  onFetched: (fetch: CrawlFetch) => { links: string[] } | Promise<{ links: string[] }>;
  /**
   * Chooses the next URL out of the frontier. Shared across the passes of one audit so the
   * pattern budget is spent once, not once per pass.
   */
  planner?: CrawlPlanner;
  /**
   * Shared across the passes of one audit, like the planner: "the fortieth filter combination
   * under this path" is a fact about the crawl, not about the pass that met the URL.
   */
  trapGuard?: CrawlTrapGuard;
  /** True once `maxPages` is the runaway guard rather than a sampling budget. */
  budgetIsSafetyCap?: boolean;
  onProgress?: (state: { fetched: number; queued: number; budget: number }) => void;
  onRetry?: (info: { url: string; attempt: number; delayMs: number; reasonCode: string }) => void;
  signal?: { aborted: boolean };
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number): Promise<void> =>
  ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));

const IDLE_POLL_MS = 15;

/**
 * Bounded same-site crawl (CP1 § 2). The frontier is ordered by the planner rather than by
 * arrival, so the budget buys a representative of every URL pattern instead of the widest
 * branch (R3); every URL passes `safeFetch`, so the SSRF pipeline applies to the whole
 * frontier and not only to the entry URL.
 */
export async function crawlSite(options: CrawlOptions): Promise<CrawlOutcome> {
  const sleep = options.sleep ?? defaultSleep;
  const planner = options.planner ?? createCrawlPlanner();
  const traps =
    options.trapGuard ?? createCrawlTrapGuard({ patternOf: (url) => planner.patternOf(url) });
  const startedAt = nowIso();
  const deadline = Date.now() + options.wallClockMs;

  const politeDelay = Math.min(
    crawlPolicy.maxCrawlDelayMs,
    Math.max(crawlPolicy.perHostDelayMs, crawlDelayMs(options.robots, options.userAgentToken) ?? 0),
  );

  // A single frontier keyed by normalized URL: seen-once is what stops a crawl looping
  // through calendars, faceted filters and session ids.
  const seen = new Map<
    string,
    { via: Set<DiscoverySource>; depth: number | null; from: string | null }
  >();
  const frontier: CrawlTask[] = [];
  const fetches: CrawlFetch[] = [];
  let limitedBy: CrawlLimit = 'not_limited';
  let retries = 0;
  let started = 0;
  let lastStart = 0;

  const enqueue = (task: CrawlTask): void => {
    const normalized = normalizeUrl(task.url);
    if (normalized === null) return;

    const known = seen.get(normalized);
    if (known !== undefined) {
      known.via.add(task.via);
      if (known.depth === null || (task.depth !== null && task.depth < known.depth)) {
        known.depth = task.depth;
        known.from = task.from;
      }
      return;
    }

    if (task.depth !== null && task.depth > options.maxDepth) {
      if (limitedBy === 'not_limited') limitedBy = 'max_depth';
      return;
    }

    // The trap rules run once per URL, on the normalized form, before the frontier grows by it:
    // a calendar or a filter combination must not first be queued and then be found endless.
    if (traps.admit(normalized, { fromSitemap: task.via === 'sitemap' || task.via === 'seed' })) {
      return;
    }

    seen.set(normalized, { via: new Set([task.via]), depth: task.depth, from: task.from });
    frontier.push({ ...task, url: normalized });
  };

  for (const seed of options.seeds) enqueue(seed);

  const takeSlot = async (): Promise<void> => {
    const wait = lastStart + politeDelay - Date.now();
    lastStart = Date.now() + Math.max(0, wait);
    await sleep(wait);
  };

  const runOne = async (task: CrawlTask, selectionReason: CrawlSelectionReason): Promise<void> => {
    const meta = seen.get(task.url)!;
    const verdict = robotsVerdict(options.robots, task.url, options.userAgentToken);
    const began = Date.now();

    // robots.txt is respected, never circumvented (SECURITY.md § 5). The refusal itself is
    // recorded, so "blocked by robots" can still be reported as a finding.
    if (verdict.state === 'disallowed') {
      const record: CrawlFetch = {
        url: task.url,
        finalUrl: task.url,
        depth: meta.depth,
        discoveredVia: [...meta.via],
        discoveredFrom: meta.from,
        robots: verdict,
        attempts: 0,
        response: null,
        errorCode: 'ROBOTS_DISALLOWED',
        errorMessage: 'Not fetched: disallowed by robots.txt',
        errorDetails: null,
        selectionReason,
        fetchedAt: nowIso(),
        durationMs: 0,
      };
      fetches.push(record);
      planner.record(record);
      return;
    }

    await takeSlot();

    let attempts = 1;
    let response: RawPageFetch | null = null;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let errorDetails: Record<string, unknown> | null = null;

    try {
      response = await fetchRawPage(task.url, {
        ...options.fetchOptions,
        retry: {
          remainingMs: () => deadline - Date.now(),
          onAttempt: (info) => {
            attempts += 1;
            retries += 1;
            options.onRetry?.(info);
          },
        },
      });
    } catch (error) {
      const appError = AppError.from(error);
      errorCode = appError.code;
      errorMessage = appError.message;
      errorDetails = appError.details ?? null;
    }

    const record: CrawlFetch = {
      url: task.url,
      finalUrl: response?.finalUrl ?? task.url,
      depth: meta.depth,
      discoveredVia: [...meta.via],
      discoveredFrom: meta.from,
      robots: verdict,
      attempts,
      response,
      errorCode,
      errorMessage,
      errorDetails,
      selectionReason,
      fetchedAt: response?.completedAt ?? nowIso(),
      durationMs: Date.now() - began,
    };
    fetches.push(record);
    planner.record(record);

    const { links } = await options.onFetched(record);
    const nextDepth = meta.depth === null ? null : meta.depth + 1;
    for (const link of links) enqueue({ url: link, depth: nextDepth, via: 'link', from: task.url });
  };

  let inFlight = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      if (options.signal?.aborted === true) {
        limitedBy = 'cancelled';
        return;
      }
      if (Date.now() >= deadline) {
        limitedBy = 'wall_clock';
        return;
      }
      if (started >= options.maxPages) {
        if (frontier.length > 0) {
          limitedBy = options.budgetIsSafetyCap === true ? 'safety_cap' : 'profile_max_pages';
        }
        return;
      }

      const plan = planner.pick(frontier);
      const task = plan === null ? undefined : frontier.splice(plan.index, 1)[0];
      if (task === undefined || plan === null) {
        // An empty frontier is only the end of the crawl once nobody can still add to it.
        if (inFlight === 0) return;
        // A real timer, never the injected `sleep`: a stubbed no-op would spin this loop
        // through microtasks only and starve the very responses it is waiting for.
        await new Promise((resolve) => setTimeout(resolve, IDLE_POLL_MS));
        continue;
      }

      started += 1;
      inFlight += 1;
      try {
        await runOne(task, plan.reason);
      } finally {
        inFlight -= 1;
      }
      options.onProgress?.({
        fetched: fetches.length,
        queued: frontier.length,
        budget: options.maxPages,
      });
    }
  };

  const workers = Array.from({ length: Math.max(1, crawlPolicy.concurrency) }, () => worker());
  await Promise.all(workers);

  if (frontier.length > 0 && limitedBy === 'not_limited') {
    limitedBy = options.budgetIsSafetyCap === true ? 'safety_cap' : 'profile_max_pages';
  }

  return {
    fetches,
    deferred: frontier.map((task) => task.url),
    limitedBy,
    excluded: traps.exclusions(),
    excludedCounts: traps.counts(),
    startedAt,
    finishedAt: nowIso(),
    retries,
  };
}
