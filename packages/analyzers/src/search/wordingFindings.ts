import { queryQualityPolicy } from '@scanner/config';
import type {
  Evidence,
  Finding,
  PageRecord,
  SearchIntelligenceData,
  TemplateCluster,
  VerifiedFact,
} from '@scanner/report-schema';
import { analyzerFact, createFindingEmitter } from '../content/emit.js';

export type WordingFindingInput = {
  search: SearchIntelligenceData;
  pages: PageRecord[];
  templates: TemplateCluster[];
  nextId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

type Script = 'latin' | 'cyrillic';

/**
 * Words as written, before any folding: the whole point is to see «ии» and «AI» as two
 * spellings. A hyphen splits — «AI-фотосессия» is written with «ai».
 */
const wordsAsWritten = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');

// «аi» (a Cyrillic «а» glued to a Latin «i») is what an «AI-» prefix becomes after folding.
const scriptOf = (word: string): Script => (/[a-z]/.test(word) ? 'latin' : 'cyrillic');

const GROUP = new Map<string, readonly string[]>(
  queryQualityPolicy.equivalentTokens.flatMap((group) =>
    group.map((token) => [token, group] as const),
  ),
);

type Mismatch = {
  clusterLabel: string;
  query: string;
  queryForm: string;
  pageForm: string;
  fields: ('title' | 'h1')[];
  frequency: number;
  alternative: { query: string; frequency: number } | null;
};

const sameUrl = (a: string, b: string): boolean =>
  a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

/**
 * `SEARCH.WORDING.SCRIPT_MISMATCH`: the head query of a confirmed cluster spells a word one way
 * («ии фотосессия»), and the Title and H1 of the page mapped to it spell the same word in the
 * other alphabet («AI Photoshoot») without the query's own form anywhere in them. The two are
 * one word to a reader; they are two phrases to the demand, and the one people type is the one
 * the head query was chosen for. Held back when the page's spelling is itself the bigger demand.
 */
export function buildWordingFindings(input: WordingFindingInput): {
  findings: Finding[];
  evidence: Evidence[];
} {
  const byUrl = new Map<string, PageRecord>();
  for (const page of input.pages) {
    byUrl.set(page.normalized_url.replace(/\/+$/, '').toLowerCase(), page);
  }
  const keywords = input.search.keywords.map((keyword) => ({
    query: keyword.query,
    words: wordsAsWritten(keyword.query),
    frequency: keyword.frequency,
  }));

  const mismatches = new Map<string, Mismatch[]>();
  for (const cluster of input.search.clusters) {
    if (cluster.relevance.status !== 'confirmed') continue;
    const landing = cluster.landing;
    if (landing === null || landing.status !== 'primary' || landing.primary_url === null) continue;
    const page = byUrl.get(landing.primary_url.replace(/\/+$/, '').toLowerCase());
    if (page === undefined) continue;
    const snapshot = page.raw ?? page.rendered;
    if (snapshot === null) continue;
    const fields = {
      title: new Set(wordsAsWritten(snapshot.title ?? '')),
      h1: new Set(wordsAsWritten([snapshot.h1 ?? '', ...snapshot.h1s].join(' '))),
    };
    const pageWords = new Set([...fields.title, ...fields.h1]);

    const head = wordsAsWritten(cluster.primary_keyword);
    for (const [position, word] of head.entries()) {
      const group = GROUP.get(word);
      if (group === undefined || pageWords.has(word)) continue;
      const pageForm = group.find(
        (member) => pageWords.has(member) && scriptOf(member) !== scriptOf(word),
      );
      if (pageForm === undefined) continue;

      const alternatives = keywords.filter(
        (keyword) =>
          keyword.words.length === head.length &&
          keyword.words.every((candidate, index) =>
            index === position
              ? group.includes(candidate) && scriptOf(candidate) !== scriptOf(word)
              : candidate === head[index],
          ),
      );
      const alternative =
        alternatives.sort((a, b) => b.frequency - a.frequency || (a.query < b.query ? -1 : 1))[0] ??
        null;
      const frequency = cluster.demand.primary_query_frequency;
      if (alternative !== null && alternative.frequency >= frequency) continue;

      const list = mismatches.get(landing.primary_url) ?? [];
      if (
        list.some((entry) => entry.queryForm === word && entry.query === cluster.primary_keyword)
      ) {
        continue;
      }
      list.push({
        clusterLabel: cluster.label,
        query: cluster.primary_keyword,
        queryForm: word,
        pageForm,
        fields: (['title', 'h1'] as const).filter((field) => fields[field].has(pageForm)),
        frequency,
        alternative:
          alternative === null
            ? null
            : { query: alternative.query, frequency: alternative.frequency },
      });
      mismatches.set(landing.primary_url, list);
    }
  }
  if (mismatches.size === 0) return { findings: [], evidence: [] };

  const evidence: Evidence[] = [];
  const evidenceByUrl = new Map<string, string>();
  const facts: VerifiedFact[] = [];
  for (const [url, list] of [...mismatches.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const page = byUrl.get(url.replace(/\/+$/, '').toLowerCase())!;
    const snapshot = page.raw ?? page.rendered!;
    const id = input.nextId();
    evidenceByUrl.set(url, id);
    evidence.push({
      id,
      type: 'extracted_field',
      source: page.raw === null ? 'rendered' : 'raw',
      observed_at: input.generatedAt,
      url,
      value: {
        title: snapshot.title,
        h1: snapshot.h1,
        mismatches: list.map((entry) => ({
          cluster: entry.clusterLabel,
          query: entry.query,
          query_form: entry.queryForm,
          page_form: entry.pageForm,
          fields: entry.fields,
        })),
      },
    });
    for (const entry of list) {
      facts.push(
        analyzerFact(
          'search.wording_script_mismatch',
          {
            url,
            query: entry.query,
            query_form: entry.queryForm,
            page_form: entry.pageForm,
            fields: entry.fields,
          },
          [id],
        ),
      );
      if (entry.alternative !== null) {
        facts.push(
          analyzerFact(
            'search.wording_form_demand',
            {
              query: entry.query,
              frequency: entry.frequency,
              alternative: entry.alternative.query,
              alternative_frequency: entry.alternative.frequency,
            },
            [id],
          ),
        );
      }
    }
  }

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: (url) => {
      const match = [...evidenceByUrl.entries()].find(([key]) => sameUrl(key, url));
      return match === undefined ? [] : [match[1]];
    },
    nextFindingId: input.nextId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () =>
      input.search.clusters.filter(
        (cluster) =>
          cluster.relevance.status === 'confirmed' && cluster.landing?.status === 'primary',
      ).length,
  });
  emit('SEARCH.WORDING.SCRIPT_MISMATCH', {
    urls: [...mismatches.keys()],
    confidence: 'high',
    facts,
    recommendation: { code: 'search.wording_query_script_first' },
  });
  return { findings, evidence: findings.length === 0 ? [] : evidence };
}
