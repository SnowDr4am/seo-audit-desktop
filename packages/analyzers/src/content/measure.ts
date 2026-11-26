import {
  AUTHOR_MARKERS,
  CONTENT_SIGNAL_VERSION,
  contentPolicy,
  CTA_VOCABULARY,
  ctaPolicy,
  DATE_MARKERS,
  QUESTION_OPENERS,
  SOURCE_MARKERS,
} from '@scanner/config';
import type {
  ContentCtaAction,
  ContentEntity,
  ContentMeasurement,
  ContentSignal,
} from '@scanner/report-schema';
import type { HtmlExtraction } from '../html/extract.js';
import { contentTokens, normalizeQuery } from '../search/normalize.js';

export { CONTENT_SIGNAL_VERSION };

const MAX_SUBHEADINGS = 40;
const MIN_ENTITY_TOKEN = 3;

const foldText = (text: string): string =>
  text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

/** List numbering, bullets and opening quotes in front of a heading's first word. */
const LEADING_NOISE = /^[\s\d.)(\-–—•*№#«»"'“”]+/u;
const TRAILING_QUOTES = /[\s»"'”)]+$/u;
const NOT_WORD_CHAR = /[^\p{L}\p{N}]/u;

/**
 * A heading that asks something: it ends with a question mark, or it opens with an
 * interrogative on a word boundary. The opener is looked for at the start only — see
 * `QUESTION_OPENERS` for why a word further in is not a question.
 */
export const isQuestion = (text: string): boolean => {
  const folded = foldText(text).replace(TRAILING_QUOTES, '');
  if (folded.endsWith('?')) return true;
  const start = folded.replace(LEADING_NOISE, '');
  return QUESTION_OPENERS.some(
    (opener) =>
      start.startsWith(opener) &&
      (start.length === opener.length || NOT_WORD_CHAR.test(start[opener.length]!)),
  );
};

const labelTokens = (label: string): string[] =>
  foldText(label)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token !== '');

/**
 * An action label: short enough to be a button rather than a sentence, with an action verb
 * among its first words. Tokens are compared whole or by their start, never by substring, so
 * «Каталог» is not «как» and «Заказы» is not «заказать».
 */
export function isCtaLabel(label: string): boolean {
  const folded = foldText(label);
  if (folded === '' || folded.length > ctaPolicy.maxLabelChars) return false;
  const tokens = labelTokens(folded);
  if (tokens.length === 0 || tokens.length > ctaPolicy.maxLabelWords) return false;
  const joined = ` ${tokens.join(' ')} `;
  if (CTA_VOCABULARY.phrases.some((phrase) => joined.includes(` ${phrase} `))) return true;
  return tokens
    .slice(0, ctaPolicy.verbWithinFirstTokens)
    .some(
      (token) =>
        CTA_VOCABULARY.words.includes(token) ||
        CTA_VOCABULARY.stems.some((stem) => token.startsWith(stem)),
    );
}

/** The page's calls to action, one per distinct label, in document order. */
export function ctaActionsOf(
  extraction: HtmlExtraction,
  source: ContentCtaAction['source'],
): ContentCtaAction[] {
  const seen = new Set<string>();
  const out: ContentCtaAction[] = [];
  for (const action of extraction.actions) {
    if (out.length >= ctaPolicy.maxActions) break;
    if (!isCtaLabel(action.label)) continue;
    const key = foldText(action.label);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: action.label, kind: action.kind, in_body: action.inBody, source });
  }
  return out;
}

/**
 * The token signature of a heading, used to decide whether two pages talk about the same
 * thing. Short tokens are dropped because they carry no subject — "и", "the", "на".
 */
export const topicTokens = (text: string): string[] => [
  ...new Set(
    contentTokens(normalizeQuery(text)).filter((token) => token.length >= MIN_ENTITY_TOKEN),
  ),
];

/**
 * What one page says, counted (R6). Nothing here is a verdict: the numbers are what the
 * markup shows, and the codes in `signals` name features the page has rather than features it
 * ought to have. The body is the page's own — chrome that repeats across a template is
 * excluded by the extractor, so a navigation menu never counts as this page's list.
 */
export function measureContent(extraction: HtmlExtraction): ContentMeasurement {
  const body = extraction.contentBody;
  const subheadings = extraction.headings
    .filter((heading) => !heading.empty && (heading.level === 2 || heading.level === 3))
    .slice(0, MAX_SUBHEADINGS)
    .map((heading) => ({ level: heading.level as 2 | 3, text: heading.text }));

  const questionHeadings = extraction.headings
    .filter((heading) => !heading.empty && isQuestion(heading.text))
    .map((heading) => heading.text);

  const ctaActions = ctaActionsOf(extraction, 'static');

  const schemaTypes = new Set(extraction.structuredData.types);
  const text = extraction.visibleText;

  const signals: ContentSignal[] = [];
  if (schemaTypes.has('FAQPage') || schemaTypes.has('Question')) signals.push('faq_schema');
  if (questionHeadings.length >= 2) signals.push('faq_headings');
  if (questionHeadings.length > 0) signals.push('question_headings');
  if (AUTHOR_MARKERS.test(text) || schemaTypes.has('Person')) signals.push('author_named');
  if (DATE_MARKERS.test(text) || schemaTypes.has('Article')) signals.push('date_stated');
  if (SOURCE_MARKERS.test(text)) signals.push('sources_cited');
  if (body.figures > 0 || body.blockquotes > 0 || body.codeBlocks > 0)
    signals.push('examples_shown');
  if (body.lists > 0) signals.push('lists_used');
  if (body.tables > 0) signals.push('tables_used');
  if (body.images > 0) signals.push('media_used');
  if (ctaActions.length > 0) signals.push('cta_present');
  if (body.forms > 0) signals.push('form_present');

  return {
    title: extraction.title,
    content_word_count: body.wordCount,
    document_word_count: extraction.wordCount,
    body_from_main: body.mainDeclared,
    outline: {
      h1: extraction.h1,
      h1_count: extraction.headingCounts.h1,
      h2_count: extraction.headingCounts.h2,
      h3_count: extraction.headingCounts.h3,
      issue_codes: outlineIssues(extraction),
      subheadings,
    },
    paragraphs: body.paragraphs,
    lists: body.lists,
    list_items: body.listItems,
    tables: body.tables,
    figures: body.figures,
    images: body.images,
    forms: body.forms,
    question_headings: questionHeadings.slice(0, contentPolicy.maxQuestions),
    signals,
    cta_anchors: ctaActions.map((action) => action.label),
    cta_actions: ctaActions,
    entities: entitiesOf(extraction),
  };
}

/**
 * Codes, never prose. Each one names something the outline does that a reader would notice;
 * whether it matters is decided by a rule in `analyze.ts`, with the page's length in hand.
 */
function outlineIssues(extraction: HtmlExtraction): string[] {
  const codes: string[] = [];
  const counts = extraction.headingCounts;
  if (counts.h2 === 0 && counts.h3 > 0) codes.push('h3_without_h2');

  const levels = extraction.headings.filter((heading) => !heading.empty).map((h) => h.level);
  const firstH2 = levels.indexOf(2);
  const firstH3 = levels.indexOf(3);
  if (firstH3 !== -1 && (firstH2 === -1 || firstH3 < firstH2)) codes.push('h3_before_h2');

  const h2s = extraction.headings
    .filter((heading) => heading.level === 2 && !heading.empty)
    .map((heading) => heading.text.trim().toLowerCase());
  if (new Set(h2s).size < h2s.length) codes.push('duplicate_h2');

  // A "subheading" that is one short word is a label on a widget, not a section of the text.
  const labelLike = h2s.filter((text) => topicTokens(text).length === 0);
  if (h2s.length > 0 && labelLike.length === h2s.length) codes.push('h2_labels_only');

  return [...new Set(codes)].sort();
}

/**
 * The page's own vocabulary — the terms it actually repeats, with where they were read. It is
 * a frequency count over the text, not an entity recognizer: the report may say the page
 * keeps saying "аренда", and may not say the page is about the concept of renting.
 */
function entitiesOf(extraction: HtmlExtraction): ContentEntity[] {
  const counts = new Map<string, { count: number; sources: Set<string> }>();

  const add = (text: string, source: string): void => {
    for (const token of contentTokens(normalizeQuery(text))) {
      if (token.length < MIN_ENTITY_TOKEN) continue;
      const entry = counts.get(token) ?? { count: 0, sources: new Set<string>() };
      entry.count += 1;
      entry.sources.add(source);
      counts.set(token, entry);
    }
  };

  for (const heading of extraction.headings) {
    if (heading.empty) continue;
    add(heading.text, `h${heading.level}`);
  }
  add(extraction.visibleText.slice(0, 40_000), 'body');

  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1))
    .slice(0, contentPolicy.maxEntities)
    .map(([term, entry]) => ({ term, count: entry.count, sources: [...entry.sources].sort() }));
}
