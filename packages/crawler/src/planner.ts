import {
  crawlPlannerPolicy,
  type CrawlPlannerPolicy,
  type CrawlSelectionReason,
} from '@scanner/config';
import type { CrawlFetch, CrawlTask } from './crawl.js';

export type { CrawlSelectionReason };

export type CrawlPlannerStats = {
  version: string;
  /** URL patterns the planner derived from everything discovery and the crawl saw. */
  patternsFound: number;
  /** …of which at least one page was actually fetched. */
  patternsSampled: number;
  byReason: Record<CrawlSelectionReason, number>;
};

export type CrawlPlan = { index: number; reason: CrawlSelectionReason };

export type CrawlPlanner = {
  /** Registers URLs that exist but are not (yet) queued — a sitemap, mostly. */
  observe: (urls: readonly string[]) => void;
  patternOf: (url: string) => string;
  /** Deterministic choice out of the pending frontier; `null` only for an empty frontier. */
  pick: (tasks: readonly CrawlTask[]) => CrawlPlan | null;
  /** Feeds the outcome back, so a pattern that answered badly earns a second look. */
  record: (fetch: CrawlFetch) => void;
  stats: () => CrawlPlannerStats;
};

const segmentsOf = (url: string): string[] => {
  try {
    return new URL(url).pathname.split('/').filter((part) => part !== '');
  } catch {
    return [];
  }
};

const DEPTH_LAST = Number.MAX_SAFE_INTEGER;

const dirOf = (url: string): string => {
  const parts = segmentsOf(url);
  return `/${parts.slice(0, -1).join('/')}`;
};

/**
 * Priority planner for the bounded crawl (ROADMAP_V2 R3). A flat FIFO spends the whole budget
 * on whichever branch happens to be widest — 40 product cards and no idea what the rest of the
 * site looks like. This one rotates the budget across URL patterns: every pattern gets its
 * first page before any gets its second, and its third before any gets its fourth.
 *
 * Templates do not exist yet at crawl time (CLASSIFY runs after the crawl), so the pattern is
 * a cheap proxy computed from the URLs alone, by the same rule CLASSIFY later applies to the
 * pages of a fingerprint group: a path position becomes `*` once the site fills it with
 * `variableMinDistinct` different values. The proxy is coarser than a template and it is meant
 * to be — it only has to stop one branch from eating the budget.
 *
 * Everything here is a pure function of what the crawl has seen, ordered by a total key, so
 * two runs over the same site pick the same pages in the same order.
 */
export type CrawlPlannerOptions = {
  /** Whole-audit page budget, so one pattern's share of it can be bounded. */
  budget?: number;
  policy?: CrawlPlannerPolicy;
  /**
   * Key pages taken ahead of pattern rotation, in lane order. They are the pages a conclusion
   * about search demand or trust is drawn from, and rotation alone would let the home page,
   * the blog and a preset template take their slots.
   */
  priorityUrls?: readonly string[];
};

export function createCrawlPlanner(options: CrawlPlannerOptions = {}): CrawlPlanner {
  const policy = options.policy ?? crawlPlannerPolicy;
  const patternCap =
    options.budget === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(
          policy.minRepresentatives,
          Math.ceil(policy.maxBudgetSharePerPattern * options.budget),
        );
  /** Distinct values per (segment count, generalized prefix, position). */
  const values = new Map<string, Set<string>>();
  const takenUrls: string[] = [];
  /** Pages already read per literal parent path — the tiebreaker inside a coarse pattern. */
  const takenByDir = new Map<string, number>();
  const anomalousPatterns = new Set<string>();
  const priority = new Map((options.priorityUrls ?? []).map((url, index) => [url, index] as const));
  const byReason: Record<CrawlSelectionReason, number> = {
    seed: 0,
    key_page: 0,
    new_pattern: 0,
    anomaly: 0,
    landing: 0,
    sitemap: 0,
    sample: 0,
  };
  const allUrls = new Set<string>();

  /** Bumped whenever a position collapses into a slot; every cached pattern is then stale. */
  let generation = 0;
  let takenCounts = new Map<string, number>();
  let takenGeneration = -1;

  const patternOf = (url: string): string => {
    const parts = segmentsOf(url);
    if (parts.length === 0) return '/';
    const out: string[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const groupKey = `${parts.length}|${out.join('/')}|${index}`;
      const seen = values.get(groupKey);
      out.push(
        seen !== undefined && seen.size >= policy.variableMinDistinct ? '*' : (parts[index] ?? ''),
      );
    }
    return `/${out.join('/')}`;
  };

  const learn = (url: string): void => {
    if (allUrls.has(url)) return;
    allUrls.add(url);
    const parts = segmentsOf(url);
    const out: string[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const groupKey = `${parts.length}|${out.join('/')}|${index}`;
      let seen = values.get(groupKey);
      if (seen === undefined) {
        seen = new Set();
        values.set(groupKey, seen);
      }
      const before = seen.size;
      seen.add(parts[index] ?? '');
      if (before < policy.variableMinDistinct && seen.size >= policy.variableMinDistinct) {
        generation += 1;
      }
      out.push(seen.size >= policy.variableMinDistinct ? '*' : (parts[index] ?? ''));
    }
  };

  const taken = (pattern: string): number => {
    if (takenGeneration !== generation) {
      takenCounts = new Map();
      for (const url of takenUrls) {
        const key = patternOf(url);
        takenCounts.set(key, (takenCounts.get(key) ?? 0) + 1);
      }
      takenGeneration = generation;
    }
    return takenCounts.get(pattern) ?? 0;
  };

  const reasonFor = (task: CrawlTask, pattern: string, count: number): CrawlSelectionReason => {
    if (task.via === 'seed') return 'seed';
    if (count === 0) return 'new_pattern';
    if (anomalousPatterns.has(pattern) && count <= policy.anomalyFollowUp) return 'anomaly';
    if (task.via === 'sitemap') return 'sitemap';
    if (task.depth !== null && task.depth <= policy.landingMaxDepth) return 'landing';
    return 'sample';
  };

  const RANK: Record<CrawlSelectionReason, number> = {
    seed: 0,
    key_page: 1,
    new_pattern: 2,
    anomaly: 3,
    landing: 4,
    sitemap: 5,
    sample: 6,
  };

  // 0 breadth · 1 the sample a systemic claim needs · 2 the remainder · 3 past this pattern's
  // share of the budget, reachable only once no other pattern has a URL left.
  const tierOf = (count: number): number =>
    count === 0 ? 0 : count < policy.minRepresentatives ? 1 : count < patternCap ? 2 : 3;

  return {
    observe(urls) {
      for (const url of urls) learn(url);
    },
    patternOf,
    pick(tasks) {
      if (tasks.length === 0) return null;

      // Learned in full before anything is scored: a URL that collapses a position into a
      // slot must not leave the keys computed earlier in this same pass on the old pattern.
      for (const task of tasks) learn(task.url);

      let best: {
        index: number;
        reason: CrawlSelectionReason;
        key: number[];
        url: string;
      } | null = null;
      for (let index = 0; index < tasks.length; index += 1) {
        const task = tasks[index]!;
        const pattern = patternOf(task.url);
        const count = taken(pattern);
        const lanePosition = task.via === 'seed' ? undefined : priority.get(task.url);
        const reason = lanePosition === undefined ? reasonFor(task, pattern, count) : 'key_page';
        // Pattern rotation dominates: breadth first, then the sample every pattern needs
        // before a finding about it may be called systemic, and only then the remainder.
        // A pattern derived from URL shape is deliberately coarse — `/catalog/tv/p1` and
        // `/catalog/audio/p1` are one pattern. Reading the least-read parent path first keeps
        // the sample spread across the branches inside it rather than stacked on the first one.
        const key = [
          task.via === 'seed' ? -2 : lanePosition === undefined ? tierOf(count) : -1,
          lanePosition ?? 0,
          count,
          takenByDir.get(dirOf(task.url)) ?? 0,
          RANK[reason],
          task.depth ?? DEPTH_LAST,
        ];
        // The last tiebreak is the URL, not the frontier position. Concurrent responses append
        // to the frontier in whatever order the network returns them, so a position would make
        // the same set of pending URLs yield different picks on two runs.
        const ahead =
          best === null || less(key, best.key) || (!less(best.key, key) && task.url < best.url);
        if (ahead) best = { index, reason, key, url: task.url };
      }
      if (best === null) return null;

      const chosen = tasks[best.index]!;
      const pattern = patternOf(chosen.url);
      const before = taken(pattern);
      takenUrls.push(chosen.url);
      takenCounts.set(pattern, before + 1);
      const dir = dirOf(chosen.url);
      takenByDir.set(dir, (takenByDir.get(dir) ?? 0) + 1);
      byReason[best.reason] += 1;
      return { index: best.index, reason: best.reason };
    },
    record(fetch) {
      const status = fetch.response?.status ?? 0;
      const thin =
        fetch.response !== null &&
        fetch.response.isHtml &&
        status >= 200 &&
        status < 300 &&
        fetch.response.body.length < policy.thinBodyChars;
      const failed = fetch.errorCode !== null || status === 0 || status >= 300;
      if (failed || thin) anomalousPatterns.add(patternOf(fetch.url));
    },
    stats() {
      const sampled = new Set(takenUrls.map((url) => patternOf(url)));
      const found = new Set([...allUrls].map((url) => patternOf(url)));
      return {
        version: policy.version,
        patternsFound: found.size,
        patternsSampled: sampled.size,
        byReason: { ...byReason },
      };
    },
  };
}

const less = (a: number[], b: number[]): boolean => {
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left < right;
  }
  return false;
};
