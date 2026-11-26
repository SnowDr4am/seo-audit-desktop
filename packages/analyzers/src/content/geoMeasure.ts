import {
  AUTHOR_MARKERS,
  contentTopicSpecs,
  DATE_MARKERS,
  FILE_FORMAT_PATTERN,
  GEO_SIGNALS_VERSION,
  geoPolicy,
  NUMERIC_FACT_PATTERN,
  ORGANIZATION_TYPES,
  PRICE_PATTERN,
} from '@scanner/config';
import type { GeoAnswerState, GeoPageSignals, GeoQuestion } from '@scanner/report-schema';
import type { ExtractedSection, HtmlExtraction } from '../html/extract.js';
import { normalizeQuery } from '../search/normalize.js';
import { isQuestion } from './measure.js';

export { GEO_SIGNALS_VERSION };

/** Blocks a page promises with a heading that carry facts rather than persuasion. */
const FACT_TOPICS = new Set([
  'how_it_works',
  'pricing_info',
  'requirements',
  'limitations',
  'formats_supported',
  'comparison',
]);

const LEAD_SUMMARY_MIN_WORDS = 8;
const MAX_NUMERIC_FACTS = 50;

const countWords = (value: string): number => {
  const trimmed = value.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
};

/**
 * Where the answer to a question heading stands. `direct` — the first block under the question
 * answers it at a readable length, or answers it as a list or a table; `long` — the answer is
 * there but buried in a long paragraph; `none` — nothing follows before the next heading.
 */
export function answerStateOf(section: ExtractedSection): { state: GeoAnswerState; words: number } {
  const first = countWords(section.firstBlock);
  const policy = geoPolicy;
  if (section.words < policy.directAnswerMinWords) return { state: 'none', words: section.words };
  if (first > 0 && section.firstBlockLinkWords / first > policy.answerMaxLinkShare) {
    return { state: 'none', words: section.words };
  }
  if (section.firstStructure === 'list' || section.firstStructure === 'table') {
    return section.words >= policy.directAnswerMinListWords
      ? { state: 'direct', words: first }
      : { state: 'none', words: section.words };
  }
  if (first >= policy.directAnswerMinProseWords) {
    return { state: first <= policy.directAnswerMaxWords ? 'direct' : 'long', words: first };
  }
  // A short first block is a teaser or a label: whatever answer there is starts further down.
  return section.words >= policy.directAnswerMinProseWords
    ? { state: 'long', words: section.words }
    : { state: 'none', words: section.words };
}

const answerOfText = (text: string): { state: GeoAnswerState; words: number } => {
  const words = countWords(text);
  const { accordionAnswerMinWords: min, directAnswerMaxWords: max } = geoPolicy;
  return { state: words < min ? 'none' : words <= max ? 'direct' : 'long', words };
};

const excerpt = (text: string): string | null => {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed.length > 200 ? `${trimmed.slice(0, 200)}…` : trimmed;
};

export type GeoMeasurement = { signals: GeoPageSignals; questions: GeoQuestion[] };

/**
 * `geo_signals@1` for one document. The same function reads the audited site's pages and the
 * competitor pages CP4 downloaded, so a benchmark compares two measurements made one way.
 * Everything is counted off the markup; nothing here guesses what an answer engine will do.
 */
export function measureGeo(extraction: HtmlExtraction): GeoMeasurement {
  const questions: GeoQuestion[] = [];
  const seen = new Set<string>();
  const push = (entry: GeoQuestion): void => {
    const key = normalizeQuery(entry.text);
    if (key === '' || seen.has(key)) return;
    seen.add(key);
    questions.push(entry);
  };

  for (const section of extraction.sections) {
    if (!isQuestion(section.heading)) continue;
    const answer = answerStateOf(section);
    push({
      text: section.heading,
      source: 'heading',
      answer: answer.state,
      answer_excerpt: answer.state === 'none' ? null : excerpt(section.firstBlock),
      answer_words: answer.words,
    });
  }
  for (const item of extraction.accordions) {
    if (!isQuestion(item.question)) continue;
    const answer = answerOfText(item.answer);
    push({
      text: item.question,
      source: 'accordion',
      answer: answer.state,
      answer_excerpt: answer.state === 'none' ? null : excerpt(item.answer),
      answer_words: answer.words,
    });
  }

  const entities = extraction.structuredData.entities;
  const rootTypes = [
    ...new Set(
      entities.filter((entity) => entity.role === 'root').flatMap((entity) => entity.types),
    ),
  ].sort();
  const faqQuestions = entities.flatMap((entity) => entity.questions).length;

  const lead = extraction.sections.find((section) => section.level === 1);
  const leadWords = lead === undefined ? 0 : countWords(lead.firstBlock);

  const text = extraction.visibleText;
  const body = extraction.contentBodyText;
  const numeric = new Set<string>();
  for (const pattern of [NUMERIC_FACT_PATTERN, PRICE_PATTERN]) {
    // A fresh regex per page: the shared patterns are global and would carry `lastIndex`.
    for (const match of body.matchAll(new RegExp(pattern.source, pattern.flags))) {
      if (numeric.size >= MAX_NUMERIC_FACTS) break;
      numeric.add(match[0].replace(/\s+/g, ' ').trim().toLowerCase());
    }
  }
  const formats = new Set<string>();
  for (const match of body.matchAll(
    new RegExp(FILE_FORMAT_PATTERN.source, FILE_FORMAT_PATTERN.flags),
  )) {
    formats.add((match[1] ?? '').toLowerCase().replace('jpeg', 'jpg'));
  }

  const headingText = extraction.headings
    .filter((heading) => !heading.empty)
    .map((heading) => heading.text)
    .join(' \n ')
    .toLowerCase();

  const signals: GeoPageSignals = {
    version: GEO_SIGNALS_VERSION,
    questions: questions.length,
    questions_direct: questions.filter((entry) => entry.answer === 'direct').length,
    questions_long: questions.filter((entry) => entry.answer === 'long').length,
    questions_unanswered: questions.filter((entry) => entry.answer === 'none').length,
    faq_schema_questions: faqQuestions,
    lead_summary:
      lead !== undefined &&
      lead.firstStructure === 'paragraph' &&
      leadWords >= LEAD_SUMMARY_MIN_WORDS &&
      leadWords <= geoPolicy.leadSummaryMaxWords,
    schema_types: rootTypes,
    author_named:
      AUTHOR_MARKERS.test(text) ||
      entities.some((entity) => entity.authorName !== null || entity.types.includes('Person')),
    date_stated:
      DATE_MARKERS.test(text) ||
      extraction.dates.published !== null ||
      extraction.dates.modified !== null ||
      extraction.dates.timeElements > 0 ||
      entities.some((entity) => entity.datePublished !== null || entity.dateModified !== null),
    organization_schema: entities.some((entity) =>
      entity.types.some((type) => ORGANIZATION_TYPES.includes(type)),
    ),
    tables: extraction.contentBody.tables,
    ordered_lists: extraction.contentBody.orderedLists,
    definition_lists: extraction.contentBody.definitionLists,
    numeric_facts: numeric.size,
    formats_named: formats.size,
    fact_topics: contentTopicSpecs
      .filter((spec) => FACT_TOPICS.has(spec.topic) && spec.pattern.test(headingText))
      .map((spec) => spec.topic)
      .sort(),
  };

  return { signals, questions: questions.slice(0, geoPolicy.maxQuestionsPerPage) };
}

/** A page states quotable facts: a table, numbered steps, a definition list or enough figures. */
export const hasFactualBlocks = (signals: GeoPageSignals): boolean =>
  signals.tables > 0 ||
  signals.ordered_lists > 0 ||
  signals.definition_lists > 0 ||
  signals.numeric_facts >= geoPolicy.minNumericFacts;
