import { createHash } from 'node:crypto';
import { clusteringPolicy, type SearchIntent } from '@scanner/config';
import { contentTokens, jaccard } from './normalize.js';

/**
 * Multi-signal clustering. Embeddings alone would happily put "фотосессия купить" and
 * "фотосессия бесплатно" in one group — they are lexically almost identical and semantically
 * opposite. So lexical similarity is only one vote: the deterministic intent has to agree,
 * and where a SERP was collected, the result pages themselves get the final say (CP3 § 13).
 */
export const CLUSTERING_VERSION = clusteringPolicy.version;

export type ClusterableKeyword = {
  normalized: string;
  original: string;
  frequency: number;
  intent: SearchIntent;
  intentConfidence: number;
};

export type KeywordGroup = {
  clusterId: string;
  primary: ClusterableKeyword;
  members: ClusterableKeyword[];
  intent: SearchIntent;
  intentConfidence: number;
  evidenceCodes: string[];
  confidence: number;
};

/**
 * `unknown` and `mixed` never block a merge — they are the absence of a decision, not a
 * conflicting one. Two *stated* and different intents do block it.
 */
const intentsConflict = (a: SearchIntent, b: SearchIntent): boolean => {
  if (!clusteringPolicy.separateIntents) return false;
  if (a === b) return false;
  const soft = new Set<SearchIntent>(['unknown', 'mixed']);
  if (soft.has(a) || soft.has(b)) return false;
  return true;
};

const tokensOf = (keyword: ClusterableKeyword): string[] => contentTokens(keyword.normalized);

/**
 * Stable across runs: the id is derived from the head query alone, so adding a long-tail
 * keyword to a cluster does not renumber it in the next audit.
 */
export const clusterIdFor = (primaryNormalized: string): string =>
  `c_${createHash('sha1').update(primaryNormalized).digest('hex').slice(0, 12)}`;

const similarity = (a: string[], b: string[]): number => {
  const overlap = jaccard(a, b);
  if (overlap === 0) return 0;
  // A short query fully contained in a longer one is the same topic narrowed down, which
  // Jaccard under-rates because of the length difference.
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  const set = new Set(longer);
  const contained = shorter.every((token) => set.has(token));
  return contained ? Math.max(overlap, 0.75) : overlap;
};

type Working = {
  primary: ClusterableKeyword;
  primaryTokens: string[];
  members: ClusterableKeyword[];
  evidence: Set<string>;
};

export type ClusterOptions = {
  /** `normalized query → Top-N domains`, when a SERP has already been collected. */
  serpDomains?: Map<string, string[]>;
};

export function clusterKeywords(
  keywords: ClusterableKeyword[],
  options: ClusterOptions = {},
): KeywordGroup[] {
  // Deterministic input order: frequency first, then the query itself as the tie-break.
  const ordered = [...keywords].sort(
    (a, b) => b.frequency - a.frequency || (a.normalized < b.normalized ? -1 : 1),
  );

  const groups: Working[] = [];

  for (const keyword of ordered) {
    const tokens = tokensOf(keyword);
    if (tokens.length === 0) continue;

    let best: { group: Working; score: number } | null = null;
    for (const group of groups) {
      if (group.members.length >= clusteringPolicy.maxClusterSize) continue;
      if (intentsConflict(group.primary.intent, keyword.intent)) continue;
      const score = similarity(tokens, group.primaryTokens);
      if (score < clusteringPolicy.joinSimilarity) continue;
      if (best === null || score > best.score) best = { group, score };
    }

    if (best === null) {
      if (groups.length >= clusteringPolicy.maxClusters) continue;
      groups.push({
        primary: keyword,
        primaryTokens: tokens,
        members: [keyword],
        evidence: new Set(['lexical']),
      });
      continue;
    }

    best.group.members.push(keyword);
    best.group.evidence.add('lexical');
    if (!intentsConflict(best.group.primary.intent, keyword.intent)) {
      best.group.evidence.add('intent');
    }
  }

  const merged = mergeGroups(groups, options.serpDomains);

  return merged.map((group) => {
    const stated = group.members.filter(
      (member) => member.intent !== 'unknown' && member.intent !== 'mixed',
    );
    const counts = new Map<SearchIntent, number>();
    for (const member of stated) {
      counts.set(member.intent, (counts.get(member.intent) ?? 0) + 1);
    }
    const dominant = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];

    const intent = dominant?.[0] ?? group.primary.intent;
    const agreement = stated.length === 0 ? 0 : (dominant?.[1] ?? 0) / stated.length;

    return {
      clusterId: clusterIdFor(group.primary.normalized),
      primary: group.primary,
      members: [...group.members].sort(
        (a, b) => b.frequency - a.frequency || (a.normalized < b.normalized ? -1 : 1),
      ),
      intent,
      intentConfidence: Number(agreement.toFixed(2)),
      evidenceCodes: [...group.evidence].sort(),
      // A one-keyword cluster is a guess; a large one where the intent agrees is not.
      confidence: Number(
        Math.min(
          1,
          0.4 + 0.3 * agreement + 0.3 * Math.min(1, Math.log10(group.members.length + 1)),
        ).toFixed(2),
      ),
    };
  });
}

/**
 * Second pass. Two heads that look alike are merged unless the search engine disagrees:
 * where both queries have a result page, an overlap below the split threshold is direct
 * evidence that users asking them get different answers (CP3 § 23).
 */
function mergeGroups(groups: Working[], serpDomains?: Map<string, string[]>): Working[] {
  const out: Working[] = [];

  for (const group of groups) {
    let mergedInto: Working | null = null;
    for (const existing of out) {
      if (intentsConflict(existing.primary.intent, group.primary.intent)) continue;
      const lexical = similarity(group.primaryTokens, existing.primaryTokens);

      const left = serpDomains?.get(existing.primary.normalized);
      const right = serpDomains?.get(group.primary.normalized);
      const serpOverlap = left === undefined || right === undefined ? null : jaccard(left, right);

      if (serpOverlap !== null && serpOverlap >= clusteringPolicy.serpOverlapMerge) {
        mergedInto = existing;
        existing.evidence.add('serp_overlap');
        break;
      }
      if (lexical < clusteringPolicy.mergeSimilarity) continue;
      if (serpOverlap !== null && serpOverlap < clusteringPolicy.serpOverlapSplit) continue;
      mergedInto = existing;
      existing.evidence.add('lexical');
      break;
    }

    if (mergedInto === null) {
      out.push(group);
      continue;
    }
    mergedInto.members.push(...group.members);
    for (const code of group.evidence) mergedInto.evidence.add(code);
  }

  return out;
}

/**
 * Post-SERP refinement. Once two head queries have been checked against the live index, the
 * result pages are direct evidence about whether they are the same question: a large overlap
 * in ranking domains means the engine answers both the same way. This runs after the SERP
 * stage rather than during clustering because it must not cost extra provider calls
 * (CP3 § 23).
 */
export function refineBySerpOverlap(
  groups: KeywordGroup[],
  serpDomains: Map<string, string[]>,
): KeywordGroup[] {
  const ordered = [...groups].sort(
    (a, b) =>
      b.primary.frequency - a.primary.frequency ||
      (a.primary.normalized < b.primary.normalized ? -1 : 1),
  );

  const out: KeywordGroup[] = [];
  for (const group of ordered) {
    const domains = serpDomains.get(group.primary.normalized);
    let merged = false;

    if (domains !== undefined && domains.length > 0) {
      for (const existing of out) {
        if (intentsConflict(existing.intent, group.intent)) continue;
        const other = serpDomains.get(existing.primary.normalized);
        if (other === undefined || other.length === 0) continue;
        if (jaccard(domains, other) < clusteringPolicy.serpOverlapMerge) continue;

        existing.members = [...existing.members, ...group.members].sort(
          (a, b) => b.frequency - a.frequency || (a.normalized < b.normalized ? -1 : 1),
        );
        if (!existing.evidenceCodes.includes('serp_overlap')) {
          existing.evidenceCodes = [...existing.evidenceCodes, 'serp_overlap'].sort();
        }
        merged = true;
        break;
      }
    }

    if (!merged) out.push({ ...group });
  }

  return out;
}
