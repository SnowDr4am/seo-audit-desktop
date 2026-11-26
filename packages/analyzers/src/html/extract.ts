import { parse } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';
import { fingerprintPolicy, imagePolicy, LAYOUT_TAGS } from '@scanner/config';
import {
  dedupeAnalyticsTags,
  detectAnalyticsTags,
  type ExtractedAnalyticsTag,
} from '../signals/tags.js';

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
type TextNode = DefaultTreeAdapterMap['textNode'];

/** Subtrees that never contribute text a visitor would see on the page. */
const INVISIBLE_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'iframe',
  'object',
  'canvas',
]);

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'div',
  'dd',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'td',
  'th',
  'tr',
  'ul',
]);

/** Repeats on every page of a template, so nothing inside it describes *this* page. */
const CHROME_TAGS = new Set(['header', 'nav', 'footer', 'aside']);

const emptyContentBody = (mainDeclared: boolean): ExtractedContentBody => ({
  mainDeclared,
  textChars: 0,
  wordCount: 0,
  paragraphs: 0,
  lists: 0,
  orderedLists: 0,
  listItems: 0,
  tables: 0,
  tableRows: 0,
  figures: 0,
  blockquotes: 0,
  codeBlocks: 0,
  definitionLists: 0,
  images: 0,
  forms: 0,
  links: 0,
});

const isElement = (node: Node): node is Element =>
  'tagName' in node && typeof (node as Element).tagName === 'string';

const isText = (node: Node): node is TextNode => node.nodeName === '#text';

const childrenOf = (node: Node): Node[] =>
  'childNodes' in node ? ((node as { childNodes: Node[] }).childNodes ?? []) : [];

const attr = (element: Element, name: string): string | null =>
  element.attrs.find((candidate) => candidate.name === name)?.value ?? null;

export const collapseWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** Text of a subtree ignoring visibility rules — used for `<script>` and `<noscript>`,
 *  whose content is data about the page rather than text on it. */
function rawTextOf(node: Node): string {
  if (isText(node)) return node.value;
  let out = '';
  for (const child of childrenOf(node)) out += rawTextOf(child);
  return out;
}

function textOf(node: Node): string {
  if (isText(node)) return node.value;
  if (isElement(node) && INVISIBLE_TAGS.has(node.tagName)) return '';

  let out = '';
  for (const child of childrenOf(node)) {
    out += textOf(child);
    if (isElement(child) && BLOCK_TAGS.has(child.tagName)) out += ' ';
  }
  return out;
}

export type ExtractedLink = {
  href: string;
  anchor: string;
  rel: string[];
  nofollow: boolean;
};

export type ExtractedHreflang = { hreflang: string; href: string };

export type ExtractedHeading = { level: number; text: string; empty: boolean };

export type ExtractedImage = {
  src: string;
  alt: string | null;
  altEmpty: boolean;
  hasWidth: boolean;
  hasHeight: boolean;
  loading: string | null;
  srcset: boolean;
  dataUri: boolean;
};

/**
 * Content-independent description of how the document is built. Two pages produced by the
 * same template share it even when every word on them differs (CP2 § 1), which is exactly
 * what makes it usable as a fingerprint input.
 */
export type ExtractedStructure = {
  /** Layout tags in document order, consecutive repeats collapsed to `tag+`. */
  layout: string[];
  /** Heading levels in document order, consecutive repeats collapsed to `2+`. */
  headingPattern: string[];
  /** How many of each layout tag the document contains. */
  blockCounts: Record<string, number>;
  /** Most frequent class tokens with generated suffixes normalised away. */
  classTokens: { token: string; count: number }[];
  maxDepth: number;
};

/**
 * One JSON-LD entity the page declares, reduced to what can be checked against the page: its
 * type, the name it claims, and which properties it fills. Values other than names and dates
 * are not kept — the question asked of them is "is it there", never "is it right".
 */
export type ExtractedJsonLdEntity = {
  types: string[];
  /** `root` — declared at the top of a block, in `@graph` or as `mainEntity`; `nested` — inside another entity. */
  role: 'root' | 'nested';
  name: string | null;
  fields: string[];
  /** Keys filled across the entity's `offers`, whether one object or a list. */
  offerFields: string[];
  /** `FAQPage` questions: the text asked and whether an accepted answer carries text. */
  questions: { name: string | null; answered: boolean }[];
  datePublished: string | null;
  dateModified: string | null;
  authorName: string | null;
};

export type ExtractedStructuredData = {
  blockCount: number;
  types: string[];
  malformedCount: number;
  malformedSamples: string[];
  entities: ExtractedJsonLdEntity[];
};

/**
 * A heading and what follows it up to the next heading, in the page body. `firstBlock` is the
 * first block of text after the heading — the place a direct answer to a question heading
 * sits — and `firstStructure` says whether that first block was a paragraph, a list or a table.
 */
export type ExtractedSection = {
  level: number;
  heading: string;
  firstBlock: string;
  firstStructure: 'paragraph' | 'list' | 'table' | null;
  /** Words of `firstBlock` inside links: a block that is mostly links is navigation. */
  firstBlockLinkWords: number;
  words: number;
};

/**
 * An element a visitor acts on: a link, a button, a submit or anything declaring
 * `role="button"`. `label` is its visible text, or its `aria-label`/`title`/`value` when it has
 * none, so an icon button still says what it does.
 */
export type ExtractedAction = {
  kind: 'button' | 'submit' | 'role_button' | 'anchor';
  label: string;
  /** False inside header, navigation, footer or aside chrome. */
  inBody: boolean;
};

/**
 * A `<form>` reduced to what tells a message form from a login or a search box: whether it takes
 * free text, and the words its id, name, class and action use about itself.
 */
export type ExtractedForm = {
  attributes: string;
  hasTextarea: boolean;
  hasEmailField: boolean;
};

/** `<details><summary>` pairs — the accordion an FAQ is usually built from. */
export type ExtractedAccordion = { question: string; answer: string };

export type ExtractedSocial = {
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  ogType: string | null;
  ogUrl: string | null;
  twitterCard: string | null;
  twitterTitle: string | null;
  twitterDescription: string | null;
  twitterImage: string | null;
};

/**
 * The document's own body, told apart from its chrome. Menus, headers and footers repeat on
 * every page of a template: counting their `<ul>`s as the page's lists would make every site
 * look well structured, and counting their words would make every thin page look long.
 * The boundary is `<main>` when the markup declares one, and "outside header/nav/footer/aside"
 * when it does not — the page's own answer first, our guess only as a fallback.
 */
export type ExtractedContentBody = {
  /** `true` when the page declared `<main>`; the counts below then come from inside it. */
  mainDeclared: boolean;
  textChars: number;
  wordCount: number;
  paragraphs: number;
  lists: number;
  /** `<ol>` only — numbered steps, as opposed to any list. */
  orderedLists: number;
  listItems: number;
  tables: number;
  tableRows: number;
  figures: number;
  blockquotes: number;
  codeBlocks: number;
  definitionLists: number;
  images: number;
  forms: number;
  /** Internal and external anchors inside the body, chrome navigation excluded. */
  links: number;
};

export type HtmlExtraction = {
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  descriptionLength: number;
  metaRobots: string | null;
  /** Lower-cased directives from every `<meta name=robots|googlebot|yandex>` on the page. */
  robotsDirectives: string[];
  canonical: string | null;
  metaRefresh: string | null;
  lang: string | null;
  h1: string | null;
  h1Count: number;
  h1s: string[];
  headingCounts: Record<'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', number>;
  hreflang: ExtractedHreflang[];
  headings: ExtractedHeading[];
  images: ExtractedImage[];
  imagesTruncated: boolean;
  structure: ExtractedStructure;
  links: ExtractedLink[];
  actions: ExtractedAction[];
  structuredData: ExtractedStructuredData;
  social: ExtractedSocial;
  textChars: number;
  wordCount: number;
  visibleText: string;
  /** Counts taken inside the document body rather than across the whole markup. */
  contentBody: ExtractedContentBody;
  /** The body's own text, chrome excluded, capped at `BODY_TEXT_LIMIT` characters. */
  contentBodyText: string;
  /** Headings of the body with the text that follows them (R8). */
  sections: ExtractedSection[];
  accordions: ExtractedAccordion[];
  /** Publication dates the markup states outside JSON-LD: `article:*_time` and `<time>`. */
  dates: { published: string | null; modified: string | null; timeElements: number };
  /** Markers that a client-side framework owns the document body (AUDIT_PIPELINE.md § 4). */
  spaMarkers: string[];
  noscriptChars: number;
  scriptCount: number;
  /** Analytics tags the markup loads: script `src`, inline snippets, noscript pixels, iframes. */
  analyticsTags: ExtractedAnalyticsTag[];
  /** `<script src>` and `<link rel=modulepreload>` references, as written, in document order. */
  scriptSrcs: string[];
  /** Element ids, lower-cased: the in-page targets a `#support` link can land on. */
  elementIds: string[];
  forms: ExtractedForm[];
  htmlBytes: number;
};

const ROBOTS_META_NAMES = new Set(['robots', 'googlebot', 'yandex', 'yandexbot', 'bingbot']);

const LAYOUT_TAG_SET: ReadonlySet<string> = new Set(LAYOUT_TAGS);

const HEADING_LEVEL: Record<string, number> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

/**
 * Class names generated by a bundler carry a per-build hash (`css-1a2b3c`, `Hero_root__x7Yz`).
 * The hash is noise for a fingerprint; the readable stem is the part the template owns.
 */
export function normalizeClassToken(token: string): string {
  const lower = token.toLowerCase();
  return lower
    .replace(/(^|[-_])[0-9a-f]{5,}($|[-_])/g, '$1*$2')
    .replace(/\d{2,}/g, '#')
    .slice(0, 48);
}

/** Longest repeating window collapsed, so `section,h2` × 3 and × 30 describe one shape. */
const MAX_REPEAT_WINDOW = 4;

/**
 * A list of 3 articles and a list of 30 are the same template, so a block that repeats
 * back-to-back is written once and marked `+`. Windows up to four tags long are recognised,
 * which covers the usual `section,h2,p` style card (CP2 § 1).
 */
function collapseRuns(tokens: string[]): string[] {
  const out: string[] = [];
  let index = 0;

  while (index < tokens.length) {
    let collapsed = false;
    for (let size = 1; size <= MAX_REPEAT_WINDOW; size += 1) {
      if (index + size * 2 > tokens.length) break;
      const window = tokens.slice(index, index + size);
      let end = index + size;
      while (
        end + size <= tokens.length &&
        window.every((token, offset) => tokens[end + offset] === token)
      ) {
        end += size;
      }
      if (end === index + size) continue;
      out.push(...window.slice(0, size - 1), `${window[size - 1]}+`);
      index = end;
      collapsed = true;
      break;
    }
    if (collapsed) continue;
    out.push(tokens[index]!);
    index += 1;
  }

  return out;
}

const SPA_ROOT_IDS = new Set(['root', 'app', '__next', '__nuxt', 'q-app', 'svelte']);

const MAX_JSON_LD_ENTITIES = 24;
const MAX_FAQ_QUESTIONS = 40;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const listOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];

const textValue = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? collapseWhitespace(value).slice(0, 200) : null;

const typesOf = (record: Record<string, unknown>): string[] =>
  listOf(record['@type']).filter((item): item is string => typeof item === 'string');

/** A `name` that is a string, or an object carrying one — `author`, `publisher` are either. */
const nameOf = (value: unknown): string | null => {
  for (const item of listOf(value)) {
    const direct = textValue(item);
    if (direct !== null) return direct;
    const record = asRecord(item);
    const nested = record === null ? null : textValue(record['name']);
    if (nested !== null) return nested;
  }
  return null;
};

/**
 * What a site sells, as markup says it. Their price, rating and reviews are nested inside them
 * (`offers`, `aggregateRating`, `review`) and are read into the page's types from there: a
 * product card with its Offer inside declares an Offer as surely as one at the top level.
 */
const OFFERING_TYPES = new Set([
  'Product',
  'ProductGroup',
  'SoftwareApplication',
  'WebApplication',
  'MobileApplication',
  'Service',
]);

/** Types that describe a part of another entity, never what a page is about on their own. */
const PART_TYPES = new Set(['Question', 'Answer', 'ListItem', 'Offer', 'AggregateOffer']);

function entityOf(
  record: Record<string, unknown>,
  role: ExtractedJsonLdEntity['role'],
): ExtractedJsonLdEntity | null {
  const types = typesOf(record);
  if (types.length === 0 || types.every((type) => PART_TYPES.has(type))) return null;
  const offerFields = new Set<string>();
  for (const offer of listOf(record['offers'])) {
    const fields = asRecord(offer);
    if (fields === null) continue;
    for (const [key, value] of Object.entries(fields)) {
      if (!key.startsWith('@') && value !== null && value !== '') offerFields.add(key);
    }
  }
  const questions = types.includes('FAQPage')
    ? listOf(record['mainEntity'])
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => item !== null)
        .slice(0, MAX_FAQ_QUESTIONS)
        .map((question) => ({
          name: textValue(question['name']),
          answered: listOf(question['acceptedAnswer']).some(
            (answer) => textValue(asRecord(answer)?.['text']) !== null,
          ),
        }))
    : [];
  return {
    types: [...types].sort(),
    role,
    name: textValue(record['name']) ?? textValue(record['headline']),
    fields: Object.keys(record)
      .filter((key) => !key.startsWith('@') && record[key] !== null && record[key] !== '')
      .sort(),
    offerFields: [...offerFields].sort(),
    questions,
    datePublished: textValue(record['datePublished']),
    dateModified: textValue(record['dateModified']),
    authorName: nameOf(record['author']),
  };
}

function collectJsonLd(blocks: string[]): ExtractedStructuredData {
  const types = new Set<string>();
  const entities: ExtractedJsonLdEntity[] = [];
  const malformedSamples: string[] = [];
  let malformedCount = 0;

  const walkTypes = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walkTypes(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    const type = record['@type'];
    if (typeof type === 'string') types.add(type);
    if (Array.isArray(type)) for (const item of type) if (typeof item === 'string') types.add(item);
    for (const key of ['@graph', 'mainEntity', 'itemListElement']) {
      if (key in record) walkTypes(record[key]);
    }
    if (typesOf(record).some((entry) => OFFERING_TYPES.has(entry))) {
      for (const key of ['offers', 'aggregateRating', 'review']) {
        if (key in record) walkTypes(record[key]);
      }
    }
  };

  /**
   * Entities from the same places `walkTypes` reads types from, minus list items, plus the
   * organisation behind an article (`publisher`) — the one nested entity that names who
   * stands behind the page.
   */
  const walkEntities = (value: unknown, role: ExtractedJsonLdEntity['role']): void => {
    for (const item of listOf(value)) {
      const record = asRecord(item);
      if (record === null) continue;
      if (entities.length < MAX_JSON_LD_ENTITIES) {
        const entity = entityOf(record, role);
        if (entity !== null) entities.push(entity);
      }
      walkEntities(record['@graph'], 'root');
      if (!typesOf(record).includes('FAQPage')) walkEntities(record['mainEntity'], 'root');
      walkEntities(record['publisher'], 'nested');
    }
  };

  for (const block of blocks) {
    const trimmed = block.trim();
    if (trimmed === '') continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      walkTypes(parsed);
      walkEntities(parsed, 'root');
    } catch (error) {
      malformedCount += 1;
      if (malformedSamples.length < 3) {
        malformedSamples.push(
          `${(error as Error).message} · ${collapseWhitespace(trimmed).slice(0, 120)}`,
        );
      }
    }
  }

  return {
    blockCount: blocks.length,
    types: [...types].sort(),
    malformedCount,
    malformedSamples,
    entities,
  };
}

const FIRST_BLOCK_KIND: Record<string, ExtractedSection['firstStructure']> = {
  p: 'paragraph',
  blockquote: 'paragraph',
  ul: 'list',
  ol: 'list',
  dl: 'list',
  table: 'table',
};
const FIRST_BLOCK_LIMIT = 600;
const MAX_SECTIONS = 80;
const MAX_ACCORDIONS = 40;
/** Enough body text for every pattern the content and GEO stages run over it. */
export const BODY_TEXT_LIMIT = 40_000;

const countWords = (value: string): number => {
  const trimmed = value.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
};

/**
 * Heading → the text under it, for one notion of "the body". The first block after a heading
 * is whatever opens the section: a `<p>`, a list, a table — or, on markup built from `<div>`s,
 * the first run of text up to the end of the block element that holds it.
 */
function createSectionTracker() {
  type Draft = ExtractedSection & {
    state: 'waiting' | 'capturing' | 'done';
    captureNode: Node | null;
  };
  const sections: Draft[] = [];
  let current: Draft | null = null;

  return {
    heading(level: number, heading: string): void {
      if (sections.length >= MAX_SECTIONS) {
        current = null;
        return;
      }
      current = {
        level,
        heading,
        firstBlock: '',
        firstStructure: null,
        firstBlockLinkWords: 0,
        words: 0,
        state: 'waiting',
        captureNode: null,
      };
      sections.push(current);
    },
    elementStart(node: Node, tag: string): void {
      const kind = FIRST_BLOCK_KIND[tag];
      if (current === null || current.state !== 'waiting' || kind === undefined) return;
      current.state = 'capturing';
      current.firstStructure = kind;
      current.captureNode = node;
    },
    text(value: string, inLink: boolean): void {
      if (current === null) return;
      current.words += countWords(value);
      if (current.state === 'waiting' && value.trim() !== '') {
        current.state = 'capturing';
        current.firstStructure = 'paragraph';
        current.captureNode = null;
      }
      if (current.state === 'capturing' && current.firstBlock.length < FIRST_BLOCK_LIMIT) {
        current.firstBlock += value;
        if (inLink) current.firstBlockLinkWords += countWords(value);
      }
    },
    elementEnd(node: Node, tag: string): void {
      if (current === null || current.state !== 'capturing') return;
      if (current.captureNode === node) {
        current.state = 'done';
        return;
      }
      if (current.captureNode === null && BLOCK_TAGS.has(tag) && current.firstBlock.trim() !== '') {
        current.state = 'done';
      } else if (BLOCK_TAGS.has(tag)) {
        current.firstBlock += ' ';
      }
    },
    list(): ExtractedSection[] {
      return sections.map((draft) => ({
        level: draft.level,
        heading: draft.heading,
        firstBlock: collapseWhitespace(draft.firstBlock).slice(0, FIRST_BLOCK_LIMIT),
        firstStructure: draft.firstStructure,
        firstBlockLinkWords: draft.firstBlockLinkWords,
        words: draft.words,
      }));
    },
  };
}

const MAX_ACTIONS = 80;
const MAX_SCRIPT_SRCS = 50;
const MAX_ELEMENT_IDS = 300;
const MAX_FORMS = 20;
const MAX_ACTION_LABEL = 120;

function actionOf(node: Element, tag: string, inBody: boolean): ExtractedAction | null {
  const role = attr(node, 'role')?.toLowerCase() ?? null;
  const type = attr(node, 'type')?.toLowerCase() ?? null;
  let kind: ExtractedAction['kind'] | null = null;
  if (role === 'button') kind = 'role_button';
  else if (tag === 'button') kind = type === 'submit' ? 'submit' : 'button';
  else if (tag === 'input' && (type === 'submit' || type === 'button')) {
    kind = type === 'submit' ? 'submit' : 'button';
  } else if (tag === 'a' && attr(node, 'href') !== null) kind = 'anchor';
  if (kind === null) return null;

  const label =
    collapseWhitespace(tag === 'input' ? (attr(node, 'value') ?? '') : textOf(node)) ||
    collapseWhitespace(attr(node, 'aria-label') ?? attr(node, 'title') ?? '');
  return label === '' ? null : { kind, label: label.slice(0, MAX_ACTION_LABEL), inBody };
}

/**
 * Pure function over a raw HTML string — no network, no providers (ARCHITECTURE.md § 3),
 * so it stays testable against fixtures alone. The same function reads a rendered DOM
 * serialization, which is what makes the raw/rendered diff an apples-to-apples comparison.
 */
export function extractFromHtml(html: string): HtmlExtraction {
  const document = parse(html) as unknown as Node;

  let title: string | null = null;
  let metaDescription: string | null = null;
  let metaRobots: string | null = null;
  let canonical: string | null = null;
  let metaRefresh: string | null = null;
  let lang: string | null = null;
  let h1: string | null = null;
  let visibleText = '';
  let noscriptChars = 0;
  let scriptCount = 0;
  const analyticsTags: ExtractedAnalyticsTag[] = [];
  const scriptSrcs: string[] = [];
  const elementIds = new Set<string>();
  const forms: ExtractedForm[] = [];
  let openForm: ExtractedForm | null = null;
  let openFormNode: Node | null = null;

  const robotsDirectives = new Set<string>();
  const h1s: string[] = [];
  const headingCounts = { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 };
  const hreflang: ExtractedHreflang[] = [];
  const headings: ExtractedHeading[] = [];
  const images: ExtractedImage[] = [];
  const layoutTokens: string[] = [];
  const headingTokens: string[] = [];
  const blockCounts: Record<string, number> = {};
  const classCounts = new Map<string, number>();
  const links: ExtractedLink[] = [];
  let imageCount = 0;
  let maxDepth = 0;
  const jsonLdBlocks: string[] = [];
  const spaMarkers = new Set<string>();
  const dates: HtmlExtraction['dates'] = { published: null, modified: null, timeElements: 0 };
  const accordions: ExtractedAccordion[] = [];
  let accordion: ExtractedAccordion | null = null;
  let accordionNode: Node | null = null;
  let insideSummary = 0;
  let insideHeading = 0;
  let insideAnchor = 0;
  const actions: ExtractedAction[] = [];
  const mainSections = createSectionTracker();
  const outsideSections = createSectionTracker();
  const social: ExtractedSocial = {
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    ogType: null,
    ogUrl: null,
    twitterCard: null,
    twitterTitle: null,
    twitterDescription: null,
    twitterImage: null,
  };

  const readMeta = (element: Element): void => {
    const name = attr(element, 'name')?.toLowerCase() ?? null;
    const property = attr(element, 'property')?.toLowerCase() ?? null;
    const httpEquiv = attr(element, 'http-equiv')?.toLowerCase() ?? null;
    const content = attr(element, 'content');
    if (content === null) return;

    if (name === 'description' && metaDescription === null) {
      metaDescription = collapseWhitespace(content);
    }
    if (name !== null && ROBOTS_META_NAMES.has(name)) {
      if (name === 'robots' && metaRobots === null) metaRobots = collapseWhitespace(content);
      for (const directive of content.split(',')) {
        const value = directive.trim().toLowerCase();
        if (value !== '') robotsDirectives.add(value);
      }
    }
    if (httpEquiv === 'refresh') metaRefresh = collapseWhitespace(content);

    const key = property ?? name;
    if (key === 'article:published_time' && dates.published === null) {
      dates.published = content.trim().slice(0, 40);
    }
    if (key === 'article:modified_time' && dates.modified === null) {
      dates.modified = content.trim().slice(0, 40);
    }
    if (key === 'og:title') social.ogTitle = collapseWhitespace(content);
    if (key === 'og:description') social.ogDescription = collapseWhitespace(content);
    if (key === 'og:image') social.ogImage = content.trim();
    if (key === 'og:type') social.ogType = collapseWhitespace(content);
    if (key === 'og:url') social.ogUrl = content.trim();
    if (key === 'twitter:card') social.twitterCard = collapseWhitespace(content);
    if (key === 'twitter:title') social.twitterTitle = collapseWhitespace(content);
    if (key === 'twitter:description') social.twitterDescription = collapseWhitespace(content);
    if (key === 'twitter:image') social.twitterImage = content.trim();
  };

  const readLink = (element: Element): void => {
    const rel = attr(element, 'rel')?.toLowerCase() ?? '';
    const href = attr(element, 'href');
    if (href === null) return;
    if (rel.split(/\s+/).includes('modulepreload') && scriptSrcs.length < MAX_SCRIPT_SRCS) {
      scriptSrcs.push(href.trim());
    }
    if (rel.split(/\s+/).includes('canonical') && canonical === null) canonical = href.trim();
    if (rel.split(/\s+/).includes('alternate')) {
      const value = attr(element, 'hreflang');
      if (value !== null) hreflang.push({ hreflang: value.trim(), href: href.trim() });
    }
  };

  /**
   * Two parallel tallies, because which one is the page's body is only known once the whole
   * document has been walked: `<main>` if the markup declared one, otherwise everything
   * outside header/nav/footer/aside.
   */
  const mainBody = emptyContentBody(true);
  const outsideChrome = emptyContentBody(false);
  let mainDeclared = false;
  let insideMain = 0;
  let insideChrome = 0;
  let mainText = '';
  let outsideChromeText = '';

  const countBody = (tag: string): void => {
    const targets: ExtractedContentBody[] = [];
    if (insideMain > 0) targets.push(mainBody);
    if (insideChrome === 0) targets.push(outsideChrome);
    for (const body of targets) {
      if (tag === 'p') body.paragraphs += 1;
      else if (tag === 'ul' || tag === 'ol') {
        body.lists += 1;
        if (tag === 'ol') body.orderedLists += 1;
      } else if (tag === 'li') body.listItems += 1;
      else if (tag === 'table') body.tables += 1;
      else if (tag === 'tr') body.tableRows += 1;
      else if (tag === 'figure') body.figures += 1;
      else if (tag === 'blockquote') body.blockquotes += 1;
      else if (tag === 'pre' || tag === 'code') body.codeBlocks += 1;
      else if (tag === 'dl') body.definitionLists += 1;
      else if (tag === 'img') body.images += 1;
      else if (tag === 'form') body.forms += 1;
      else if (tag === 'a') body.links += 1;
    }
  };

  const walk = (node: Node, depth: number): void => {
    if (isText(node)) {
      visibleText += node.value;
      if (insideMain > 0) mainText += node.value;
      if (insideChrome === 0) outsideChromeText += node.value;
      if (insideHeading === 0) {
        if (insideMain > 0) mainSections.text(node.value, insideAnchor > 0);
        if (insideChrome === 0) outsideSections.text(node.value, insideAnchor > 0);
      }
      if (accordion !== null) {
        if (insideSummary > 0) accordion.question += node.value;
        else if (accordion.answer.length < FIRST_BLOCK_LIMIT) accordion.answer += node.value;
      }
      return;
    }

    if (isElement(node)) {
      const tag = node.tagName;
      if (depth > maxDepth) maxDepth = depth;

      if (tag === 'html' && lang === null) lang = attr(node, 'lang');

      if (tag === 'script') {
        scriptCount += 1;
        const type = attr(node, 'type')?.toLowerCase() ?? '';
        if (type === 'application/ld+json') jsonLdBlocks.push(rawTextOf(node));
        if (attr(node, 'id') === '__NEXT_DATA__') spaMarkers.add('__NEXT_DATA__');
        const src = attr(node, 'src');
        if (src !== null && src.trim() !== '' && scriptSrcs.length < MAX_SCRIPT_SRCS) {
          scriptSrcs.push(src.trim());
        }
        if (src !== null) analyticsTags.push(...detectAnalyticsTags(src, 'url', 'script_src'));
        else if (type !== 'application/ld+json') {
          analyticsTags.push(...detectAnalyticsTags(rawTextOf(node), 'text', 'inline_script'));
        }
        return;
      }
      if (tag === 'noscript') {
        const inner = rawTextOf(node);
        noscriptChars += collapseWhitespace(inner).length;
        analyticsTags.push(...detectAnalyticsTags(inner, 'text', 'noscript'));
        return;
      }
      if (tag === 'iframe') {
        const src = attr(node, 'src');
        if (src !== null) analyticsTags.push(...detectAnalyticsTags(src, 'url', 'iframe'));
      }
      if (INVISIBLE_TAGS.has(tag)) return;

      if (tag === 'main') {
        mainDeclared = true;
        insideMain += 1;
      }
      if (CHROME_TAGS.has(tag)) insideChrome += 1;
      countBody(tag);
      if (tag === 'a') insideAnchor += 1;
      if (actions.length < MAX_ACTIONS) {
        const action = actionOf(node, tag, insideChrome === 0);
        if (action !== null) actions.push(action);
      }

      const inBody = insideMain > 0 || insideChrome === 0;
      if (tag === 'time' && attr(node, 'datetime') !== null) dates.timeElements += 1;
      if (tag === 'details' && accordion === null && inBody && accordions.length < MAX_ACCORDIONS) {
        accordion = { question: '', answer: '' };
        accordionNode = node;
      }
      if (tag === 'summary' && accordion !== null) insideSummary += 1;
      if (insideMain > 0) mainSections.elementStart(node, tag);
      if (insideChrome === 0) outsideSections.elementStart(node, tag);

      if (LAYOUT_TAG_SET.has(tag)) {
        layoutTokens.push(tag);
        blockCounts[tag] = (blockCounts[tag] ?? 0) + 1;
      }
      for (const token of (attr(node, 'class') ?? '').split(/\s+/)) {
        if (token === '') continue;
        const normalized = normalizeClassToken(token);
        classCounts.set(normalized, (classCounts.get(normalized) ?? 0) + 1);
      }

      if (tag === 'img') {
        imageCount += 1;
        if (images.length < imagePolicy.maxPerPage) {
          const alt = attr(node, 'alt');
          const src = attr(node, 'src') ?? attr(node, 'data-src') ?? '';
          images.push({
            src: src.trim().slice(0, 500),
            alt,
            altEmpty: alt !== null && alt.trim() === '',
            hasWidth: attr(node, 'width') !== null,
            hasHeight: attr(node, 'height') !== null,
            loading: attr(node, 'loading'),
            srcset: attr(node, 'srcset') !== null,
            dataUri: src.trim().toLowerCase().startsWith('data:'),
          });
        }
      }

      const id = attr(node, 'id');
      if (id !== null && SPA_ROOT_IDS.has(id.toLowerCase())) spaMarkers.add(`#${id}`);
      if (id !== null && id.trim() !== '' && elementIds.size < MAX_ELEMENT_IDS) {
        elementIds.add(id.trim().toLowerCase());
      }
      if (tag === 'form' && openForm === null && forms.length < MAX_FORMS) {
        openForm = {
          attributes: ['id', 'name', 'class', 'action', 'aria-label']
            .map((name) => attr(node, name) ?? '')
            .join(' ')
            .trim()
            .slice(0, 300),
          hasTextarea: false,
          hasEmailField: false,
        };
        openFormNode = node;
      }
      if (openForm !== null && tag === 'textarea') openForm.hasTextarea = true;
      if (openForm !== null && tag === 'input' && attr(node, 'type')?.toLowerCase() === 'email') {
        openForm.hasEmailField = true;
      }
      if (attr(node, 'data-reactroot') !== null) spaMarkers.add('data-reactroot');
      if (attr(node, 'data-server-rendered') !== null) spaMarkers.add('data-server-rendered');

      if (tag === 'title') {
        if (title === null) {
          const value = collapseWhitespace(textOf(node));
          if (value !== '') title = value;
        }
        return;
      }
      if (tag === 'meta') {
        readMeta(node);
        return;
      }
      if (tag === 'link') {
        readLink(node);
        return;
      }
      if (tag === 'a') {
        const href = attr(node, 'href');
        if (href !== null) {
          const rel = (attr(node, 'rel') ?? '')
            .toLowerCase()
            .split(/\s+/)
            .filter((value) => value !== '');
          links.push({
            href: href.trim(),
            anchor: collapseWhitespace(textOf(node)).slice(0, 160),
            rel,
            nofollow: rel.includes('nofollow'),
          });
        }
      }
      if (
        tag === 'h1' ||
        tag === 'h2' ||
        tag === 'h3' ||
        tag === 'h4' ||
        tag === 'h5' ||
        tag === 'h6'
      ) {
        headingCounts[tag] += 1;
        const value = collapseWhitespace(textOf(node));
        headings.push({
          level: HEADING_LEVEL[tag]!,
          text: value.slice(0, 160),
          empty: value === '',
        });
        headingTokens.push(String(HEADING_LEVEL[tag]));
        if (tag === 'h1') {
          h1s.push(value);
          // The first *non-empty* h1: markup often opens with an empty heading around a logo.
          if (h1 === null && value !== '') h1 = value;
        }
        if (value !== '') {
          if (insideMain > 0) mainSections.heading(HEADING_LEVEL[tag]!, value.slice(0, 160));
          if (insideChrome === 0) outsideSections.heading(HEADING_LEVEL[tag]!, value.slice(0, 160));
        }
        insideHeading += 1;
      }
    }

    for (const child of childrenOf(node)) {
      walk(child, depth + 1);
      if (isElement(child) && BLOCK_TAGS.has(child.tagName)) {
        visibleText += ' ';
        if (insideMain > 0) mainText += ' ';
        if (insideChrome === 0) outsideChromeText += ' ';
      }
    }

    if (isElement(node)) {
      const tag = node.tagName;
      if (HEADING_LEVEL[tag] !== undefined) insideHeading -= 1;
      if (insideMain > 0) mainSections.elementEnd(node, tag);
      if (insideChrome === 0) outsideSections.elementEnd(node, tag);
      if (tag === 'summary' && insideSummary > 0) insideSummary -= 1;
      if (node === accordionNode && accordion !== null) {
        const question = collapseWhitespace(accordion.question);
        if (question !== '') {
          accordions.push({ question, answer: collapseWhitespace(accordion.answer) });
        }
        accordion = null;
        accordionNode = null;
      }
      if (tag === 'main') insideMain -= 1;
      if (tag === 'a') insideAnchor -= 1;
      if (node === openFormNode && openForm !== null) {
        forms.push(openForm);
        openForm = null;
        openFormNode = null;
      }
      if (CHROME_TAGS.has(tag)) insideChrome -= 1;
    }
  };

  walk(document, 0);

  const classTokens = [...classCounts.entries()]
    .filter(([, count]) => count >= fingerprintPolicy.minClassTokenCount)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, fingerprintPolicy.maxClassTokens)
    .map(([token, count]) => ({ token, count }));

  const structure: ExtractedStructure = {
    layout: collapseRuns(layoutTokens).slice(0, fingerprintPolicy.maxLayoutTokens),
    headingPattern: collapseRuns(headingTokens),
    blockCounts,
    classTokens,
    maxDepth,
  };

  const collapsed = collapseWhitespace(visibleText);
  const words = collapsed === '' ? 0 : collapsed.split(/\s+/).length;

  const contentBody = mainDeclared ? mainBody : outsideChrome;
  const bodyText = collapseWhitespace(mainDeclared ? mainText : outsideChromeText);
  contentBody.mainDeclared = mainDeclared;
  contentBody.textChars = bodyText.length;
  contentBody.wordCount = bodyText === '' ? 0 : bodyText.split(/\s+/).length;

  return {
    title,
    titleLength: title === null ? 0 : (title as string).length,
    metaDescription,
    descriptionLength: metaDescription === null ? 0 : (metaDescription as string).length,
    metaRobots,
    robotsDirectives: [...robotsDirectives].sort(),
    canonical,
    metaRefresh,
    lang,
    h1,
    h1Count: headingCounts.h1,
    h1s,
    headingCounts,
    hreflang,
    headings,
    images,
    imagesTruncated: imageCount > images.length,
    structure,
    links,
    actions,
    structuredData: collectJsonLd(jsonLdBlocks),
    social,
    textChars: collapsed.length,
    wordCount: words,
    visibleText: collapsed,
    contentBody,
    contentBodyText: bodyText.slice(0, BODY_TEXT_LIMIT),
    sections: (mainDeclared ? mainSections : outsideSections).list(),
    accordions,
    dates,
    spaMarkers: [...spaMarkers].sort(),
    noscriptChars,
    scriptCount,
    analyticsTags: dedupeAnalyticsTags(analyticsTags),
    scriptSrcs,
    elementIds: [...elementIds].sort(),
    forms,
    htmlBytes: Buffer.byteLength(html, 'utf8'),
  };
}
