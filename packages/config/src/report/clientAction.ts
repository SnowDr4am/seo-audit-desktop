import type { PageTypeId } from '../site/classification.js';
/**
 * The one place a client-facing task is allowed to come from, and the lines it is held to.
 *
 * Before this policy existed, six sections of the report each decided on their own what to
 * tell the reader: the plan of work built tasks from findings, the developer brief built them
 * from page plans, the executive summary built them from opportunities, and none of them knew
 * what the others had said. That produced both halves of the same defect — a measured LCP
 * problem that never reached the brief, and a Title rewrite on unverified semantics that did.
 *
 * Everything here decides whether a sentence may be printed as an instruction, and in what
 * order instructions are read. None of it is tuned to a site.
 */
export const CLIENT_ACTION_POLICY_VERSION = 'client_actions@2';

export type ClientActionPolicy = {
  version: string;
  /**
   * Ranking weights. Priority is `impact × confidence × actionability × risk`, and effort is
   * deliberately absent: a task is not more important because it is cheap. "Add an analytics
   * tag" above "two pages compete for the site's largest demand" was exactly that mistake.
   */
  impactWeight: Record<'high' | 'medium' | 'low', number>;
  confidenceWeight: Record<'high' | 'medium' | 'low', number>;
  /** A decision somebody still has to make ranks below a task that can be carried out. */
  actionabilityWeight: Record<'actionable' | 'needs_review' | 'informational' | 'withheld', number>;
  /** A move that removes or redirects a page is discounted: being wrong there costs a page. */
  destructiveRiskWeight: number;
  /**
   * SEO levels (`SEO_TIERS`) due «Сейчас» and «Далее». Up to level 3 the site is not yet
   * something a search engine can read in full, so that work cannot wait; levels 4–6 are what
   * makes it win once it is read; the rest is polish.
   */
  nowMaxTier: number;
  nextMaxTier: number;
  /** The speed level: its own horizon rule, because a lab reading is not a ranking signal. */
  speedTier: number;
  /**
   * How much a page type is worth inside one SEO level. The pages people land on from search
   * and pay on come before articles and listings: a thin landing loses the query it was built
   * for, a thin article loses one of many long-tail visits. Types not listed weigh 1.
   */
  pageKindWeight: Partial<Record<PageTypeId, number>>;
  /** The level whose work is split into «посадочные» and «блог» when one finding spans both. */
  contentTier: number;
  /**
   * The level content work moves to when it touches only articles and listings: after
   * commercial and trust, because a long-tail visit is worth less than a landing that converts.
   */
  longTailContentTier: number;
  /** Clusters named in one landing decision before the rest are counted instead of listed. */
  maxClusterLabels: number;
  /**
   * Landing-mapping confidence a metadata change must clear before it may be handed to a
   * developer as a ready instruction. Below it the page keeps its wording and an SEO
   * specialist is asked to look.
   */
  metadataMinMappingConfidence: number;
  /**
   * Demand of a cluster at or above which an unresolved landing overlap is material enough
   * that the report owes the reader a next step rather than a diagnostic row.
   */
  materialOverlapFrequency: number;
  /**
   * Head-query frequency at or above which a cluster with no page becomes a «create the page»
   * task in the plan rather than a row in the opportunity table.
   */
  landingCreateMinFrequency: number;
};

export const clientActionPolicy: ClientActionPolicy = {
  version: CLIENT_ACTION_POLICY_VERSION,
  impactWeight: { high: 3, medium: 2, low: 1 },
  confidenceWeight: { high: 3, medium: 2, low: 1 },
  actionabilityWeight: { actionable: 3, needs_review: 2, informational: 1, withheld: 0 },
  destructiveRiskWeight: 0.7,
  nowMaxTier: 3,
  nextMaxTier: 6,
  speedTier: 10,
  pageKindWeight: { home: 3, landing: 3, pricing: 3, product: 3, category: 2 },
  contentTier: 5,
  longTailContentTier: 7,
  maxClusterLabels: 3,
  metadataMinMappingConfidence: 0.7,
  materialOverlapFrequency: 1_000,
  landingCreateMinFrequency: 1_000,
};
