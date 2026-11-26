import { NON_CRAWLABLE_EXTENSIONS, pageRoleSpecs, type CompetitorPageRole } from '@scanner/config';
import type { CompetitorPageProfile } from '@scanner/report-schema';

export type SelectedUrl = { url: string; role: CompetitorPageRole };

export type SelectionInput = {
  /** The ranking page's profile — the only place candidate URLs come from. */
  profile: CompetitorPageProfile;
  /** Pages still allowed for this domain, the ranking page already deducted. */
  remainingForDomain: number;
  remainingTotal: number;
  alreadySelected: ReadonlySet<string>;
};

const priorityOf = (role: CompetitorPageRole): number =>
  pageRoleSpecs.find((spec) => spec.role === role)?.priority ?? 99;

const maxPerDomainOf = (role: CompetitorPageRole): number =>
  pageRoleSpecs.find((spec) => spec.role === role)?.maxPerDomain ?? 1;

const isDocument = (url: string): boolean => {
  try {
    const path = new URL(url).pathname;
    const last = path.slice(path.lastIndexOf('/') + 1);
    const dot = last.lastIndexOf('.');
    if (dot <= 0) return true;
    return !NON_CRAWLABLE_EXTENSIONS.has(last.slice(dot + 1).toLowerCase());
  } catch {
    return false;
  }
};

/**
 * Which of a competitor's other pages are worth a request. CP4 never walks a site: it reads
 * the links the ranking page already shows and follows only those that carry a fact the
 * comparison needs, in the order those facts matter (CP4 § 4).
 */
export function selectCompetitorUrls(input: SelectionInput): SelectedUrl[] {
  const budget = Math.max(0, Math.min(input.remainingForDomain, input.remainingTotal));
  if (budget === 0) return [];

  const candidates = input.profile.related_links
    .filter((link) => link.role !== 'other')
    .filter((link) => isDocument(link.url))
    .filter((link) => link.url !== input.profile.url && !input.alreadySelected.has(link.url))
    .sort((a, b) => priorityOf(a.role) - priorityOf(b.role) || (a.url < b.url ? -1 : 1));

  const perRole = new Map<CompetitorPageRole, number>();
  const seen = new Set<string>();
  const out: SelectedUrl[] = [];

  for (const candidate of candidates) {
    if (out.length >= budget) break;
    if (seen.has(candidate.url)) continue;
    const used = perRole.get(candidate.role) ?? 0;
    if (used >= maxPerDomainOf(candidate.role)) continue;
    perRole.set(candidate.role, used + 1);
    seen.add(candidate.url);
    out.push({ url: candidate.url, role: candidate.role });
  }

  return out;
}
