import {
  familyOfResultKind,
  qualificationThresholds,
  TARGET_ARCHETYPE_VERSION,
  type CompetitiveFamily,
  type SerpResultKind,
} from '@scanner/config';
import type { CompetitorPageProfile } from '@scanner/report-schema';
import { classifySerpResult } from './classify.js';
import { pageEvidenceOf } from './profile.js';

export const TARGET_ARCHETYPE_MODEL_VERSION = TARGET_ARCHETYPE_VERSION;

export type TargetArchetype = {
  version: string;
  /** The dominant form of the site's own pages, or `null` when they did not agree. */
  kind: SerpResultKind | null;
  family: CompetitiveFamily;
  /** Share of the classified pages the winning form accounts for. */
  support: number;
  pages_classified: number;
  /** Every form seen, so the verdict can be argued with rather than trusted. */
  observed: { kind: SerpResultKind; pages: number }[];
  reasons: string[];
};

export const unknownArchetype = (reason: string): TargetArchetype => ({
  version: TARGET_ARCHETYPE_MODEL_VERSION,
  kind: null,
  family: 'none',
  support: 0,
  pages_classified: 0,
  observed: [],
  reasons: [reason],
});

/**
 * Pages a site has because it is a site, not because of what it sells. A login form and a
 * privacy policy look the same on a marketplace and on a magazine, so they are left out
 * rather than allowed to vote.
 */
const STRUCTURAL_PATH = /\/(login|signin|signup|register|cart|checkout|account|personal)(\/|$)/i;

/**
 * `target_archetype@1`. What the audited site is, decided the same way a competitor domain's
 * form is decided: its own pages are read by the same classifier, and the form most of them
 * take is the answer. The point is not to name a business model — it is to make "is this
 * result the same kind of thing as the site we are auditing" a comparison between two values
 * from one vocabulary.
 *
 * A site whose pages do not agree gets `null`, and every rule downstream then behaves exactly
 * as it did before the archetype existed. Guessing here would be worse than not knowing:
 * the archetype's only power is to lift a categorical ban, and lifting it on a guess is how
 * every domain in a result page becomes a peer.
 */
export function inferTargetArchetype(profiles: CompetitorPageProfile[]): TargetArchetype {
  const scores = new Map<SerpResultKind, number>();
  const pages = new Map<SerpResultKind, number>();
  const seen = new Set<string>();
  let classified = 0;

  for (const profile of profiles) {
    if (!profile.is_target || profile.error_code !== null) continue;
    if (seen.has(profile.url)) continue;
    seen.add(profile.url);

    let path = '';
    try {
      path = new URL(profile.url).pathname;
    } catch {
      continue;
    }
    if (STRUCTURAL_PATH.test(path)) continue;

    const isHome = path === '/' || path === '';
    const verdict = classifySerpResult(
      {
        url: profile.url,
        domain: profile.domain,
        rank: 1,
        title: profile.title,
        // The site's own h1 is the nearest thing it has to the line an engine would show.
        snippet: profile.h1,
        query: '',
        clusterId: null,
      },
      pageEvidenceOf(profile),
    );

    classified += 1;
    if (verdict.kind === 'unknown' || verdict.kind === 'irrelevant') continue;

    // The front door is what the business says it is, so it counts for more than a page
    // somewhere inside it — the same rule the competitor side uses for `business_evidence`.
    const weight = (isHome ? 3 : 1) * Math.max(0.2, verdict.confidence);
    scores.set(verdict.kind, (scores.get(verdict.kind) ?? 0) + weight);
    pages.set(verdict.kind, (pages.get(verdict.kind) ?? 0) + 1);
  }

  const observed = [...pages.entries()]
    .map(([kind, count]) => ({ kind, pages: count }))
    .sort((a, b) => b.pages - a.pages || (a.kind < b.kind ? -1 : 1));

  if (classified < qualificationThresholds.minResultsForDominantShare) {
    return {
      ...unknownArchetype('too_few_pages_read'),
      pages_classified: classified,
      observed,
    };
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const top = ranked[0];
  if (top === undefined) {
    return { ...unknownArchetype('no_form_signal'), pages_classified: classified, observed };
  }

  const support = Number(((pages.get(top[0]) ?? 0) / classified).toFixed(3));
  if (support < qualificationThresholds.dominantFormShare) {
    return {
      ...unknownArchetype('pages_disagree_on_form'),
      pages_classified: classified,
      observed,
    };
  }

  return {
    version: TARGET_ARCHETYPE_MODEL_VERSION,
    kind: top[0],
    family: familyOfResultKind(top[0]),
    support,
    pages_classified: classified,
    observed,
    reasons: ['dominant_page_form'],
  };
}
