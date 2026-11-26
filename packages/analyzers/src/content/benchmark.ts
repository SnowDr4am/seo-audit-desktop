import { contentPolicy } from '@scanner/config';
import {
  evidenceFamiliesOf,
  familyOfDomain,
  isAnswerableQuestion,
  isApplicationScreen,
  subjectWordsOf,
  subtopicLabelRejections,
  type CompetitorPageProfile,
  type ContentBenchmarkRef,
  type ContentTopicExpectation,
  type PageType,
} from '@scanner/report-schema';
import { containmentFolded, sharesStem } from '../search/normalize.js';
import { isReadableProfile } from '../competitors/profile.js';
import { isCtaLabel, isQuestion, topicTokens } from './measure.js';

export { isApplicationScreen };

/**
 * Whether a subtopic is about the demand the page answers. Lexical and deliberately strict: a
 * block the Top carries on some other subject is not a gap in this page, and when the audit
 * cannot tell, it says nothing rather than commissioning a section.
 */
export function subtopicRelatesTo(topic: string, subject: readonly string[]): boolean {
  const words = subjectWordsOf(topic);
  return words.some((word) => subject.some((term) => sharesStem(word, term)));
}

/**
 * Two headings are the same subtopic when the shorter one's subject is contained in the
 * longer one. Containment rather than Jaccard, and folded over stems: «Доставка» and
 * «Доставка и оплата» are one section on two sites, and «нейросеть» and «нейросетью» are one
 * word — a symmetric measure would call both pairs different and the consensus would never
 * form across sites that word their headings differently.
 */
const SAME_TOPIC = 0.7;

const sameTopic = (a: readonly string[], b: readonly string[]): boolean =>
  Math.max(containmentFolded(a, b), containmentFolded(b, a)) >= SAME_TOPIC;

type TopicBucket = {
  label: string;
  tokens: string[];
  domains: Set<string>;
  urls: string[];
};

const quantile = (sorted: number[], share: number): number => {
  if (sorted.length === 0) return 0;
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[rank]!;
};

export type ComparableSet = {
  basis: 'cluster_ranking_pages' | 'page_type';
  profiles: CompetitorPageProfile[];
};

/**
 * Which competitor pages a page of the site is compared against. The pages that rank for the
 * cluster it is mapped to are the closest set the audit can produce, so they come first; a
 * page with no cluster — or whose cluster's ranking pages are too few — falls back to pages of
 * the same document type. `accept` narrows the set to the pages a caller can actually measure
 * on, so the thresholds are applied to the denominator that will be printed. `null` when
 * neither set clears `minTopPagesForExpectation` pages from `minTopDomainsForExpectation`
 * domains: an expectation drawn from fewer is one site's habit, not the Top's.
 */
export function comparableProfiles(
  profiles: CompetitorPageProfile[],
  target: { pageType: PageType; clusterId: string | null },
  accept: (profile: CompetitorPageProfile) => boolean = () => true,
): ComparableSet | null {
  const usable = profiles.filter(
    (profile) => !profile.is_target && isReadableProfile(profile) && accept(profile),
  );
  const enough = (set: CompetitorPageProfile[]): boolean =>
    set.length >= contentPolicy.minTopPagesForExpectation &&
    new Set(set.map((profile) => profile.domain)).size >= contentPolicy.minTopDomainsForExpectation;

  if (target.clusterId !== null) {
    const byCluster = usable.filter(
      (profile) => profile.role === 'ranking' && profile.cluster_id === target.clusterId,
    );
    if (enough(byCluster)) return { basis: 'cluster_ranking_pages', profiles: byCluster };
  }
  if (target.pageType === 'unknown') return null;
  const byType = usable.filter((profile) => profile.page_type === target.pageType);
  return enough(byType) ? { basis: 'page_type', profiles: byType } : null;
}

/**
 * What the read Top of one page type has in common (R6). The unit of consensus is the
 * *domain*, not the page: a shop with five cards that all carry a delivery block is one
 * opinion about delivery, and counting it five times would manufacture a consensus out of
 * one site's template.
 *
 * Nothing is derived when too few pages or too few domains were read — the honest answer to
 * "what belongs on this kind of page" is then that the audit does not know, and the caller
 * marks the page `page_only` rather than inventing a gap.
 */
export function buildContentExpectations(input: {
  basis: 'cluster_ranking_pages' | 'page_type';
  pageType: PageType;
  /** Already narrowed by the caller to the set it claims is comparable. */
  competitorProfiles: CompetitorPageProfile[];
  /**
   * Evidence families over every competitor page read, not just this narrowed set: the legal
   * pages that show two domains are one product sit outside any page-type comparison.
   */
  families?: Map<string, string>;
}): {
  benchmark: Omit<ContentBenchmarkRef, 'expectations'> | null;
  topics: { label: string; tokens: string[]; domains: string[]; urls: string[] }[];
} {
  const pages = input.competitorProfiles.filter(
    (profile) => !profile.is_target && isReadableProfile(profile),
  );
  const domains = new Set(pages.map((profile) => profile.domain));
  const families = input.families ?? evidenceFamiliesOf(input.competitorProfiles);
  const sources = new Set(pages.map((profile) => familyOfDomain(families, profile.domain)));

  if (
    pages.length < contentPolicy.minTopPagesForExpectation ||
    sources.size < contentPolicy.minTopDomainsForExpectation
  ) {
    return { benchmark: null, topics: [] };
  }

  const buckets: TopicBucket[] = [];
  for (const page of pages) {
    // An application screen still counts as a page of the Top; its headings are widget
    // labels ("Не хватает 0", "Результат:") and say nothing about what a document should cover.
    if (isApplicationScreen(page)) continue;
    const domain = familyOfDomain(families, page.domain);
    // One page contributes a subtopic once, however many times it repeats the heading.
    const seen = new Set<TopicBucket>();
    for (const heading of page.headings) {
      if (heading.level !== 2 && heading.level !== 3) continue;
      if (heading.text.trim().length < contentPolicy.minTopicChars) continue;
      if (subtopicLabelRejections(heading.text).length > 0) continue;
      // «Как выбрать…» opens with an action stem and is still a question, not a button.
      if (isCtaLabel(heading.text) && !isAnswerableQuestion(heading.text)) continue;
      const tokens = topicTokens(heading.text);
      if (tokens.length === 0) continue;

      const match = buckets.find((bucket) => sameTopic(bucket.tokens, tokens));
      if (match === undefined) {
        const created: TopicBucket = {
          label: heading.text.trim(),
          tokens,
          domains: new Set([domain]),
          urls: [page.url],
        };
        buckets.push(created);
        seen.add(created);
        continue;
      }
      if (!seen.has(match)) {
        match.domains.add(domain);
        if (!match.urls.includes(page.url)) match.urls.push(page.url);
        seen.add(match);
      }
      // The shortest wording is the one least likely to carry a brand or a price.
      if (heading.text.trim().length < match.label.length) match.label = heading.text.trim();
    }
  }

  const byDomain = (predicate: (profile: CompetitorPageProfile) => boolean): number => {
    const hits = new Set(pages.filter(predicate).map((profile) => profile.domain));
    return Number((hits.size / domains.size).toFixed(3));
  };

  const contentWords = pages.map((profile) => profile.content_word_count).sort((a, b) => a - b);

  const topics = buckets
    .filter((bucket) => bucket.domains.size >= contentPolicy.minSubtopicDomains)
    .filter((bucket) => bucket.domains.size / sources.size >= contentPolicy.topicPrevalence)
    .sort((a, b) => b.domains.size - a.domains.size || (a.label < b.label ? -1 : 1))
    .slice(0, contentPolicy.maxExpectedTopics)
    .map((bucket) => ({
      label: bucket.label,
      tokens: bucket.tokens,
      domains: [...bucket.domains].sort(),
      urls: bucket.urls.slice(0, 4),
    }));

  return {
    benchmark: {
      basis: input.basis,
      page_type: input.pageType,
      pages_measured: pages.length,
      domains: domains.size,
      content_words: {
        median: quantile(contentWords, 0.5),
        p25: quantile(contentWords, 0.25),
        p75: quantile(contentWords, 0.75),
      },
      question_prevalence: byDomain((profile) =>
        profile.headings.some((heading) => isQuestion(heading.text)),
      ),
      list_prevalence: byDomain((profile) => profile.content_lists > 0),
      table_prevalence: byDomain((profile) => profile.content_tables > 0),
    },
    topics,
  };
}

/** Whether the audited page covers a subtopic, on its own headings or in its own body text. */
export function coversTopic(
  topicTokenSet: string[],
  pageHeadingTokens: string[][],
  bodyTokens: Set<string>,
): boolean {
  if (pageHeadingTokens.some((tokens) => sameTopic(tokens, topicTokenSet))) return true;
  // Checked against the body as well, so a page that answers the question in a paragraph
  // without a heading is not reported as a page that does not answer it.
  return topicTokenSet.every((token) => bodyTokens.has(token));
}

export function expectationsFor(
  topics: { label: string; tokens: string[]; domains: string[]; urls: string[] }[],
  comparedDomains: number,
  covered: (tokens: string[]) => boolean,
): ContentTopicExpectation[] {
  return topics.map((topic) => ({
    topic: topic.label,
    present_on: topic.domains.length,
    of: comparedDomains,
    evidence_urls: topic.urls,
    covered: covered(topic.tokens),
  }));
}
