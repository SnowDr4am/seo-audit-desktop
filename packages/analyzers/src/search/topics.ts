import { seedValidationPolicy, topicPolicy } from '@scanner/config';
import type { PageRecord, SiteTopic, TemplateCluster } from '@scanner/report-schema';
import { keyPageKindOf } from '../site/keyPages.js';
import { contentTokens, isStopWord, normalizeQuery, tokenize } from './normalize.js';
import { phraseShapeOf } from './phraseShape.js';
import { genericPhraseReasons } from './seedValidation.js';
import { stableSnapshotOf } from './snapshot.js';

/**
 * What the site says it is about, read off the site. Titles, H1s, navigation labels and
 * template names are the site's own description of its subject matter, so a model is not
 * needed to recover it — and the deterministic answer is the one that can be pointed back at
 * a page (CP3 § 5). No HTML is sent anywhere.
 */
export const TOPICS_VERSION = topicPolicy.version;

export type TopicInput = {
  pages: PageRecord[];
  templates: TemplateCluster[];
  /** `from → anchor text` edges from the crawl; repeated anchors are the site's navigation. */
  anchors: { to: string; anchor: string | null }[];
  seedUrl: string;
  host: string;
};

/** Title separators every CMS uses; each side is a phrase in its own right. */
const SEPARATORS = /\s*[|｜/•·—–»«:]\s*|\s+[-]\s+/;

type Candidate = {
  normalized: string;
  label: string;
  score: number;
  sources: Set<string>;
  pages: Set<string>;
  templates: Set<string>;
  terms: Set<string>;
  support: number;
  /** Pages among `pages` whose job is to rank: the home page or a landing by URL. */
  rankingPages: Set<string>;
};

const brandTokensOf = (host: string): Set<string> => {
  const label = host.replace(/^www\./, '').split('.')[0] ?? '';
  return new Set(label === '' ? [] : [label.toLowerCase()]);
};

function phrasesFrom(text: string | null): string[] {
  if (text === null) return [];
  return text
    .split(SEPARATORS)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

/**
 * Contiguous n-grams over the *raw* token stream. Building them after stop words are removed
 * would let a phrase jump a conjunction — "ИИ фотосессия и генерация фото" would yield
 * "фотосессия генерация", which the site never says. A window containing a stop word is
 * therefore rejected outright rather than silently closed up.
 */
function ngrams(tokens: string[]): string[] {
  const out: string[] = [];
  const max = Math.min(topicPolicy.maxPhraseTokens, tokens.length);
  for (let size = max; size >= topicPolicy.minPhraseTokens; size -= 1) {
    for (let start = 0; start + size <= tokens.length; start += 1) {
      const window = tokens.slice(start, start + size);
      if (window.some(isStopWord)) continue;
      out.push(window.join(' '));
    }
  }
  return out;
}

const LANDING_TYPES = new Set(['landing', 'product', 'category', 'service', 'home']);

export function extractSiteTopics(input: TopicInput): SiteTopic[] {
  const brand = brandTokensOf(input.host);
  const candidates = new Map<string, Candidate>();
  const documentFrequency = new Map<string, Set<string>>();
  const templateById = new Map(input.templates.map((t) => [t.template_id, t] as const));

  const rankingPage = (url: string): boolean =>
    url === input.seedUrl || keyPageKindOf(url)?.kind === 'seo_landing';

  const add = (
    phrase: string,
    weight: number,
    source: string,
    page: string | null,
    template: string | null,
  ): void => {
    if (weight <= 0) return;
    if (genericPhraseReasons(phrase, brand).length > 0) return;
    if (phraseShapeOf(phrase) !== null) return;
    const normalized = normalizeQuery(phrase);
    const tokens = contentTokens(normalized);
    if (tokens.length < topicPolicy.minPhraseTokens) return;
    if (tokens.length > topicPolicy.maxPhraseTokens) return;
    // A phrase made only of the brand name is navigation, not a subject.
    if (tokens.every((token) => brand.has(token))) return;
    const key = tokens.join(' ');
    if (key === '') return;

    const current = candidates.get(key) ?? {
      normalized: key,
      label: phrase.trim(),
      score: 0,
      sources: new Set<string>(),
      pages: new Set<string>(),
      templates: new Set<string>(),
      terms: new Set<string>(),
      support: 0,
      rankingPages: new Set<string>(),
    };
    current.score += weight;
    current.sources.add(source);
    if (page !== null) current.pages.add(page);
    if (page !== null && rankingPage(page)) current.rankingPages.add(page);
    if (template !== null) current.templates.add(template);
    for (const token of tokens) current.terms.add(token);
    current.support += 1;
    // The shortest spelling reads best as a label and is the most likely search phrase.
    if (phrase.trim().length < current.label.length) current.label = phrase.trim();
    candidates.set(key, current);

    const seen = documentFrequency.get(key) ?? new Set<string>();
    if (page !== null) seen.add(page);
    documentFrequency.set(key, seen);
  };

  const weights = topicPolicy.sourceWeights;

  for (const page of input.pages) {
    if (page.error_code !== null) continue;
    const snapshot = stableSnapshotOf(page);
    if (snapshot === null) continue;

    const isSeed = page.normalized_url === input.seedUrl;
    const isLanding = LANDING_TYPES.has(page.page_type);

    for (const phrase of phrasesFrom(snapshot.title)) {
      for (const gram of ngrams(tokenize(normalizeQuery(phrase)))) {
        add(
          gram,
          isSeed ? weights.homepageTitle : isLanding ? weights.landingTitle : 0.4,
          isSeed ? 'homepage_title' : 'landing_title',
          page.normalized_url,
          page.template_id,
        );
      }
    }

    for (const heading of snapshot.h1s.length > 0 ? snapshot.h1s : [snapshot.h1 ?? '']) {
      for (const phrase of phrasesFrom(heading === '' ? null : heading)) {
        for (const gram of ngrams(tokenize(normalizeQuery(phrase)))) {
          add(
            gram,
            isSeed ? weights.homepageH1 : isLanding ? weights.landingH1 : 0.4,
            isSeed ? 'homepage_h1' : 'landing_h1',
            page.normalized_url,
            page.template_id,
          );
        }
      }
    }
  }

  for (const template of input.templates) {
    add(template.label, weights.templateLabel, 'template_label', null, template.template_id);
  }

  // An anchor that points at many different pages is chrome; one that repeats across pages
  // pointing at the same target is a navigation label, and navigation names the sections.
  const anchorCounts = new Map<string, { count: number; targets: Set<string> }>();
  for (const edge of input.anchors) {
    const text = (edge.anchor ?? '').trim();
    if (text === '' || text.length > 60) continue;
    const key = normalizeQuery(text);
    if (key === '') continue;
    const entry = anchorCounts.get(key) ?? { count: 0, targets: new Set<string>() };
    entry.count += 1;
    entry.targets.add(edge.to);
    anchorCounts.set(key, entry);
  }
  for (const [anchor, entry] of anchorCounts) {
    if (entry.count < 2 || entry.targets.size > 3) continue;
    add(anchor, weights.navigationAnchor, 'nav_anchor', null, null);
  }

  const pageCount = Math.max(1, input.pages.length);
  const scored = [...candidates.values()]
    .filter((candidate) => {
      const frequency = (documentFrequency.get(candidate.normalized)?.size ?? 0) / pageCount;
      // Boilerplate that appears on nearly every page describes the template, not the topic.
      return frequency <= topicPolicy.maxDocumentFrequency;
    })
    .filter((candidate) => candidate.support >= topicPolicy.minSupport)
    // One page saying a phrase is that page's label unless the page is there to rank for it.
    .filter(
      (candidate) =>
        candidate.pages.size >= seedValidationPolicy.minPagesWithoutLandingSource ||
        candidate.rankingPages.size > 0 ||
        candidate.sources.has('nav_anchor'),
    );

  // A specific phrase beats the generic word inside it. Without this the ranking is just a
  // word-frequency list: "фото" is in every title of a photo product and says nothing about
  // what the site does with it.
  const weighted = scored.map((candidate) => ({
    candidate,
    weighted:
      candidate.score *
      (1 + topicPolicy.specificityBonus * (candidate.normalized.split(' ').length - 1)),
  }));

  const maxScore = weighted.reduce((max, entry) => Math.max(max, entry.weighted), 0);
  if (maxScore === 0) return [];

  const topics = weighted
    .map((entry) => ({
      candidate: entry.candidate,
      score: entry.weighted,
      confidence: Math.min(1, entry.weighted / maxScore),
    }))
    .filter((entry) => entry.confidence >= topicPolicy.minConfidence)
    .sort(
      (a, b) => b.score - a.score || (a.candidate.normalized < b.candidate.normalized ? -1 : 1),
    );

  // When one phrase contains another, the **more specific** one survives — whichever scored
  // higher. "фото" is the most frequent word on a photo product and is useless as a topic or
  // a seed; "фото нейросетью" is what the site is actually about. Keeping the frequent word
  // and dropping the phrase would turn the topic list back into a word-frequency table.
  const kept: typeof topics = [];
  for (const entry of topics) {
    const tokens = new Set(entry.candidate.normalized.split(' '));
    const isSubsetOfKept = kept.some((existing) => {
      const other = new Set(existing.candidate.normalized.split(' '));
      return other.size > tokens.size && [...tokens].every((token) => other.has(token));
    });
    if (isSubsetOfKept) continue;

    if (topicPolicy.dropGenericSubsets) {
      for (let index = kept.length - 1; index >= 0; index -= 1) {
        const other = new Set(kept[index]!.candidate.normalized.split(' '));
        if (other.size < tokens.size && [...other].every((token) => tokens.has(token))) {
          kept.splice(index, 1);
        }
      }
    }

    kept.push(entry);
    if (kept.length >= topicPolicy.maxTopics * 2) break;
  }

  kept.sort(
    (a, b) => b.score - a.score || (a.candidate.normalized < b.candidate.normalized ? -1 : 1),
  );
  kept.splice(topicPolicy.maxTopics);

  return kept.map((entry, index) => ({
    id: `t${String(index + 1).padStart(2, '0')}`,
    label: entry.candidate.label,
    normalized: entry.candidate.normalized,
    sources: [...entry.candidate.sources].sort(),
    source_pages: [...entry.candidate.pages].sort().slice(0, 5),
    source_templates: [...entry.candidate.templates]
      .filter((id) => templateById.has(id))
      .sort()
      .slice(0, 5),
    terms: [...entry.candidate.terms].sort(),
    support: entry.candidate.support,
    confidence: Number(entry.confidence.toFixed(3)),
  }));
}
