import { diffPolicy } from '@scanner/config';
import type { KeywordCluster } from '../searchIntelligence.js';
import type { TemplateCluster } from '../siteIntelligence.js';
import type { ClusterDiffEntry, ClusterDiffState, TemplateDiffEntry } from './types.js';

/**
 * R12 matchers. Ids are not identities across audits: a template id comes from a structural
 * fingerprint recomputed on every crawl, and a cluster id is reassigned whenever
 * `refineBySerpOverlap` merges two clusters. Matching on the id alone would print "this
 * template disappeared and this new one arrived" for a template that merely gained a page.
 *
 * So both matchers work on what the entity is made of — URLs for a template, member queries
 * for a cluster — and both may answer "not enough to tell", which is the honest verdict when
 * the overlap is too thin to name.
 */
const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (a.size === 0 && b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
};

const shareOf = (whole: Set<string>, part: Set<string>): number => {
  if (whole.size === 0) return 0;
  let shared = 0;
  for (const value of whole) if (part.has(value)) shared += 1;
  return shared / whole.size;
};

export const normalizeQuery = (value: string): string =>
  value.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

type Side<T> = {
  key: string;
  label: string;
  members: Set<string>;
  source: T;
  /**
   * A stable identity beside the member set. Two clusters led by the same normalized head query
   * are the same demand even when reclustering moved half their members — generated ids are
   * reassigned on every run and cannot carry this.
   */
  head?: string;
};

const templateSides = (templates: TemplateCluster[]): Side<TemplateCluster>[] =>
  templates.map((template) => ({
    key: template.template_id,
    label: template.label,
    // The URL set is the template's real content; `url_patterns` and the page type are used
    // to describe it, never to decide whether it is the same one.
    members: new Set(template.urls),
    source: template,
  }));

const clusterSides = (clusters: KeywordCluster[]): Side<KeywordCluster>[] =>
  clusters.map((cluster) => ({
    key: cluster.cluster_id,
    label: cluster.label,
    members: new Set(cluster.keywords.map(normalizeQuery).filter((query) => query !== '')),
    source: cluster,
    head: normalizeQuery(cluster.primary_keyword),
  }));

type Pairing<T> = {
  previous: Side<T> | null;
  current: Side<T> | null;
  /** Every counterpart above the share floor, so a split or a merge is visible. */
  previousParts: Side<T>[];
  currentParts: Side<T>[];
  overlap: number;
};

/**
 * One pass over both sides. For each old entity: the best-overlapping new one, plus every new
 * one holding a meaningful share of it (a split), and the same in reverse (a merge). Nothing
 * here is greedy one-to-one — a merge is precisely the case a one-to-one matcher cannot see.
 */
function pair<T>(
  previous: Side<T>[],
  current: Side<T>[],
  overlapMin: number,
  shareMin: number,
): Pairing<T>[] {
  const pairings: Pairing<T>[] = [];
  const matchedCurrent = new Set<string>();

  for (const before of previous) {
    const scored = current
      .map((after) => {
        const overlap = jaccard(before.members, after.members);
        const sameHead =
          before.head !== undefined && before.head !== '' && before.head === after.head;
        return {
          after,
          overlap: sameHead ? Math.max(overlap, overlapMin) : overlap,
          share: shareOf(before.members, after.members),
        };
      })
      .sort((a, b) => b.overlap - a.overlap || (a.after.key < b.after.key ? -1 : 1));
    const best = scored[0];
    const parts = scored.filter((entry) => entry.share >= shareMin).map((entry) => entry.after);
    if (best !== undefined && (best.overlap >= overlapMin || parts.length > 0)) {
      for (const part of parts) matchedCurrent.add(part.key);
      if (best.overlap >= overlapMin) matchedCurrent.add(best.after.key);
    }
    const backwards =
      best === undefined
        ? []
        : previous.filter((other) => shareOf(other.members, best.after.members) >= shareMin);
    pairings.push({
      previous: before,
      current: best !== undefined && best.overlap >= overlapMin ? best.after : null,
      previousParts: backwards,
      currentParts: parts,
      overlap: best?.overlap ?? 0,
    });
  }

  for (const after of current) {
    if (matchedCurrent.has(after.key)) continue;
    pairings.push({
      previous: null,
      current: after,
      previousParts: [],
      currentParts: [after],
      overlap: 0,
    });
  }

  return pairings;
}

export function diffTemplates(
  previous: TemplateCluster[],
  current: TemplateCluster[],
): TemplateDiffEntry[] {
  const pairings = pair(
    templateSides(previous),
    templateSides(current),
    diffPolicy.templateOverlapMin,
    diffPolicy.templateShareMin,
  );

  return pairings.map((entry): TemplateDiffEntry => {
    const before = entry.previous;
    const after = entry.current;
    const previousPages = before?.members.size ?? 0;
    const currentPages = after?.members.size ?? entry.currentParts[0]?.members.size ?? 0;

    if (before === null) {
      const fresh = entry.currentParts[0]!;
      return {
        label: fresh.label,
        state: 'new',
        previous_ids: [],
        current_ids: [fresh.key],
        previous_pages: 0,
        current_pages: fresh.members.size,
        overlap: null,
      };
    }

    if (after === null && entry.currentParts.length === 0) {
      return {
        label: before.label,
        state:
          entry.overlap >= diffPolicy.templateEvidenceMin ? 'insufficient_evidence' : 'disappeared',
        previous_ids: [before.key],
        current_ids: [],
        previous_pages: previousPages,
        current_pages: 0,
        overlap: entry.overlap === 0 ? null : Number(entry.overlap.toFixed(2)),
      };
    }

    if (entry.currentParts.length > 1) {
      return {
        label: before.label,
        state: 'split',
        previous_ids: [before.key],
        current_ids: entry.currentParts.map((part) => part.key),
        previous_pages: previousPages,
        current_pages: entry.currentParts.reduce((sum, part) => sum + part.members.size, 0),
        overlap: Number(entry.overlap.toFixed(2)),
      };
    }
    if (entry.previousParts.length > 1) {
      return {
        label: before.label,
        state: 'merged',
        previous_ids: entry.previousParts.map((part) => part.key),
        current_ids: after === null ? entry.currentParts.map((part) => part.key) : [after.key],
        previous_pages: entry.previousParts.reduce((sum, part) => sum + part.members.size, 0),
        current_pages: currentPages,
        overlap: Number(entry.overlap.toFixed(2)),
      };
    }

    const target = after ?? entry.currentParts[0]!;
    const changed =
      before.source.page_type !== target.source.page_type ||
      before.members.size !== target.members.size;
    return {
      label: target.label,
      state: changed ? 'changed' : 'persisted',
      previous_ids: [before.key],
      current_ids: [target.key],
      previous_pages: previousPages,
      current_pages: target.members.size,
      overlap: Number(entry.overlap.toFixed(2)),
    };
  });
}

export type ClusterDiffContext = {
  /**
   * True when the two runs grouped queries with different algorithm versions: a cluster that
   * appears or vanishes then says something about the grouping, not about demand or the site.
   */
  algorithmChanged: boolean;
  /** Normalized queries each run collected at all; `null` when that run stored none. */
  previousQueries: Set<string> | null;
  currentQueries: Set<string> | null;
};

const collectedShare = (members: Set<string>, collected: Set<string> | null): number | null => {
  if (collected === null || members.size === 0) return null;
  let present = 0;
  for (const query of members) if (collected.has(query)) present += 1;
  return present / members.size;
};

export function diffClusters(
  previous: KeywordCluster[],
  current: KeywordCluster[],
  context: ClusterDiffContext = {
    algorithmChanged: false,
    previousQueries: new Set(previous.flatMap((cluster) => cluster.keywords.map(normalizeQuery))),
    currentQueries: new Set(current.flatMap((cluster) => cluster.keywords.map(normalizeQuery))),
  },
): ClusterDiffEntry[] {
  const pairings = pair(
    clusterSides(previous),
    clusterSides(current),
    diffPolicy.clusterOverlapMin,
    diffPolicy.clusterShareMin,
  );

  const notRecollected = (members: Set<string>, collected: Set<string> | null): boolean => {
    if (collected === null) return true;
    const share = collectedShare(members, collected);
    return share !== null && share < diffPolicy.clusterRecollectedMin;
  };

  const entries = pairings.map((entry): ClusterDiffEntry => {
    const before = entry.previous;
    const after = entry.current;

    if (before === null) {
      const fresh = entry.currentParts[0]!;
      const comparable =
        !context.algorithmChanged && !notRecollected(fresh.members, context.previousQueries);
      return {
        label: fresh.label,
        state: comparable ? 'new' : 'non_comparable',
        previous_ids: [],
        current_ids: [fresh.key],
        head_query: fresh.source.primary_keyword,
        previous_queries: 0,
        current_queries: fresh.members.size,
        overlap: null,
        intent_changed: false,
      };
    }

    if (after === null && entry.currentParts.length === 0) {
      // A vanished cluster is a change only when this run asked the same queries again and
      // grouped them the same way; anything else is the measurement moving under the site.
      const state: ClusterDiffState =
        entry.overlap >= diffPolicy.clusterEvidenceMin
          ? 'insufficient_match'
          : context.algorithmChanged || notRecollected(before.members, context.currentQueries)
            ? 'non_comparable'
            : 'disappeared';
      return {
        label: before.label,
        state,
        previous_ids: [before.key],
        current_ids: [],
        head_query: before.source.primary_keyword,
        previous_queries: before.members.size,
        current_queries: 0,
        overlap: entry.overlap === 0 ? null : Number(entry.overlap.toFixed(2)),
        intent_changed: false,
      };
    }

    // A cluster that was absorbed into a bigger one has not disappeared, and saying so is the
    // whole reason this matcher exists.
    if (entry.previousParts.length > 1) {
      const target = after ?? entry.currentParts[0]!;
      return {
        label: target.label,
        state: 'merged',
        previous_ids: entry.previousParts.map((part) => part.key),
        current_ids: [target.key],
        head_query: target.source.primary_keyword,
        previous_queries: entry.previousParts.reduce((sum, part) => sum + part.members.size, 0),
        current_queries: target.members.size,
        overlap: Number(entry.overlap.toFixed(2)),
        intent_changed: before.source.intent !== target.source.intent,
      };
    }
    if (entry.currentParts.length > 1) {
      return {
        label: before.label,
        state: 'split',
        previous_ids: [before.key],
        current_ids: entry.currentParts.map((part) => part.key),
        head_query: before.source.primary_keyword,
        previous_queries: before.members.size,
        current_queries: entry.currentParts.reduce((sum, part) => sum + part.members.size, 0),
        overlap: Number(entry.overlap.toFixed(2)),
        intent_changed: false,
      };
    }

    const target = after ?? entry.currentParts[0]!;
    const intentChanged = before.source.intent !== target.source.intent;
    const changed =
      intentChanged ||
      before.head !== target.head ||
      jaccard(before.members, target.members) < diffPolicy.clusterSubstantialOverlap;
    return {
      label: target.label,
      state: changed ? 'changed' : 'persisted',
      previous_ids: [before.key],
      current_ids: [target.key],
      head_query: target.source.primary_keyword,
      previous_queries: before.members.size,
      current_queries: target.members.size,
      overlap: Number(entry.overlap.toFixed(2)),
      intent_changed: intentChanged,
    };
  });

  // Every old part of a merge pairs with the same new cluster; that is one event, not one per part.
  // The part that matched best is the same event again, not a second "composition changed".
  const mergeTargets = new Set(
    entries.filter((entry) => entry.state === 'merged').flatMap((entry) => entry.current_ids),
  );
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (entry.state === 'changed' && entry.current_ids.some((id) => mergeTargets.has(id))) {
      return false;
    }
    if (entry.state !== 'merged' && entry.state !== 'split') return true;
    const key = `${entry.state}:${entry.previous_ids.join('+')}>${entry.current_ids.join('+')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
