import {
  classificationThresholds,
  hostLabelSignals,
  mediaPlatformHostPatterns,
  pathSignals,
  schemaSignals,
  searchEngineHostPatterns,
  SERP_CLASSIFICATION_POLICY_VERSION,
  textSignals,
  ugcPlatformHostPatterns,
  type KindWeight,
  type SerpResultKind,
} from '@scanner/config';
import type { CompetitorSignal, SerpResultClassification } from '@scanner/report-schema';
import { containmentFolded, contentTokens } from '../search/normalize.js';

export const SERP_CLASSIFICATION_VERSION = SERP_CLASSIFICATION_POLICY_VERSION;

export type SerpResultInput = {
  url: string;
  domain: string;
  rank: number;
  title: string | null;
  snippet: string | null;
  query: string;
  clusterId: string | null;
};

/**
 * What the page itself turned out to be, once it was downloaded. Passing it re-runs the
 * classification with evidence a snippet cannot give — which is how a candidate that looked
 * like a product in the SERP is demoted before a single comparison is drawn from it.
 */
export type PageEvidence = {
  schemaTypes: string[];
  hasPricing: boolean;
  hasCta: boolean;
  hasArticleByline: boolean;
  externalDomainCount: number;
  wordCount: number;
  /** Forms on the page. A tool asks the visitor for something; an article does not. */
  formCount: number;
  /** True when the profile was rebuilt from a rendered DOM (CP4 calibration § 3). */
  fromRendered: boolean;
};

/** Path *and* query: `?q=` is what tells a listing apart from an offer. */
const pathnameOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`.toLowerCase();
  } catch {
    return '';
  }
};

const firstLabelOf = (domain: string): string => domain.split('.')[0] ?? '';

type Accumulator = {
  scores: Map<SerpResultKind, number>;
  signals: CompetitorSignal[];
};

const add = (
  acc: Accumulator,
  code: string,
  kinds: readonly KindWeight[],
  detail: string | null,
): void => {
  for (const entry of kinds) {
    acc.scores.set(entry.kind, (acc.scores.get(entry.kind) ?? 0) + entry.weight);
  }
  acc.signals.push({
    code,
    weight: kinds.reduce((max, entry) => Math.max(max, entry.weight), 0),
    detail,
  });
};

/**
 * `serp_result_classification@1`. Deterministic and explainable: the verdict is the argmax
 * over named signals, and every signal that produced it is kept next to the answer. Nothing
 * here knows a single competitor by name — a domain is what its URLs, its snippet and, when
 * it was read, its markup say it is (CP4 § 2).
 */
export function classifySerpResult(
  input: SerpResultInput,
  page?: PageEvidence,
): SerpResultClassification {
  const acc: Accumulator = { scores: new Map(), signals: [] };
  const blockers: string[] = [];
  const domain = input.domain.toLowerCase();

  // The engine's own properties are the one place a host list is the right rule: a search
  // engine cannot be a competitor inside its own result page.
  if (searchEngineHostPatterns.some((pattern) => pattern.test(domain))) {
    return {
      version: SERP_CLASSIFICATION_VERSION,
      url: input.url,
      domain,
      rank: input.rank,
      kind: 'search_engine_owned',
      confidence: classificationThresholds.maxConfidence,
      signals: [{ code: 'host_search_engine', weight: 5, detail: domain }],
      blockers: [],
      source: page === undefined ? 'serp' : 'page',
      query: input.query,
      cluster_id: input.clusterId,
    };
  }

  const path = pathnameOf(input.url);
  for (const signal of pathSignals) {
    if (signal.pattern.test(path)) add(acc, signal.code, signal.kinds, path);
  }

  const label = firstLabelOf(domain);
  for (const signal of hostLabelSignals) {
    if (signal.pattern.test(label)) add(acc, signal.code, signal.kinds, label);
  }

  if (ugcPlatformHostPatterns.some((pattern) => pattern.test(domain))) {
    add(acc, 'host_ugc_platform', [{ kind: 'forum_ugc', weight: 2 }], domain);
  }
  if (mediaPlatformHostPatterns.some((pattern) => pattern.test(domain))) {
    add(acc, 'host_media_platform', [{ kind: 'media', weight: 3 }], domain);
  }

  const text = `${input.title ?? ''} ${input.snippet ?? ''}`.toLowerCase();
  for (const signal of textSignals) {
    if (signal.pattern.test(text)) add(acc, signal.code, signal.kinds, null);
  }

  // A homepage answering a commercial question is usually the business itself. Weak on its
  // own: a media homepage looks exactly the same from here.
  if (path === '/' || path === '') {
    add(acc, 'path_homepage', [{ kind: 'product_business', weight: 1 }], null);
  }

  if (page !== undefined) {
    const types = new Set(page.schemaTypes);
    for (const signal of schemaSignals) {
      const matched = signal.types.filter((type) => types.has(type));
      if (matched.length > 0) add(acc, signal.code, signal.kinds, matched.join(', '));
    }
    if (page.hasPricing && page.hasCta) {
      add(acc, 'page_offer_and_cta', [{ kind: 'product_business', weight: 3 }], null);
    } else if (page.hasPricing) {
      add(acc, 'page_pricing', [{ kind: 'product_business', weight: 2 }], null);
    } else if (page.hasCta) {
      // A page inviting the visitor to start something is offering them something. Read off
      // link anchors rather than prose, so it survives a change of language.
      add(
        acc,
        'page_cta',
        [
          { kind: 'product_business', weight: 1 },
          { kind: 'platform_tool', weight: 1 },
        ],
        null,
      );
    }
    if (page.formCount > 0) {
      // A page that asks the visitor for an input is doing something for them. Markup, not
      // wording, so it reads the same in any language (CP4 calibration § 8).
      add(
        acc,
        'page_interactive_form',
        [
          { kind: 'platform_tool', weight: 2 },
          { kind: 'product_business', weight: 1 },
        ],
        `${page.formCount}`,
      );
    }
    if (page.hasArticleByline) {
      add(acc, 'page_byline', [{ kind: 'content', weight: 2 }], null);
    }
    if (page.externalDomainCount >= 10) {
      add(
        acc,
        'page_outbound_diversity',
        [{ kind: 'aggregator_marketplace', weight: 2 }],
        `${page.externalDomainCount}`,
      );
    }
    if (page.wordCount >= 1200 && !page.hasPricing) {
      add(acc, 'page_long_form_no_offer', [{ kind: 'content', weight: 1 }], `${page.wordCount}`);
    }
  }

  // Folded, not exact: "создать" and "создадут" are the same subject, and a set lookup that
  // says otherwise would report a matching product page as off topic.
  const queryTokens = contentTokens(input.query.toLowerCase());
  const textTokens = contentTokens(text);
  const overlap = containmentFolded(queryTokens, textTokens);

  const ranked = [...acc.scores.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const top = ranked[0];
  const runnerUp = ranked[1];
  const total = ranked.reduce((sum, entry) => sum + entry[1], 0);

  let kind: SerpResultKind = 'unknown';
  let confidence = 0;

  const snippetLength = (input.snippet ?? '').trim().length;

  if (top === undefined || top[1] < classificationThresholds.minScore) {
    // "Off topic" is only sayable when the engine actually showed enough text to judge:
    // a brand name in a title shares no word with any query, and is not evidence of anything.
    if (snippetLength >= classificationThresholds.minSnippetForIrrelevant && overlap === 0) {
      // The engine showed a title and a snippet, and neither of them is about the question
      // that was asked. That is an observation, not a judgement about the site.
      kind = 'irrelevant';
      confidence = 0.4;
      acc.signals.push({ code: 'no_query_overlap', weight: 1, detail: null });
    } else {
      blockers.push(top === undefined ? 'no_signal' : 'weak_signal');
      confidence = 0;
    }
  } else {
    kind = top[0];
    confidence = Math.min(classificationThresholds.maxConfidence, total === 0 ? 0 : top[1] / total);
    if (runnerUp !== undefined && top[1] - runnerUp[1] < classificationThresholds.minMargin) {
      blockers.push('low_margin');
      confidence *= 0.7;
    }
    if (page === undefined) blockers.push('serp_evidence_only');
  }

  if (input.snippet === null || input.snippet.trim() === '') blockers.push('snippet_missing');

  return {
    version: SERP_CLASSIFICATION_VERSION,
    url: input.url,
    domain,
    rank: input.rank,
    kind,
    confidence: Number(confidence.toFixed(3)),
    signals: acc.signals,
    blockers: [...new Set(blockers)].sort(),
    source: page === undefined ? 'serp' : 'page',
    query: input.query,
    cluster_id: input.clusterId,
  };
}
