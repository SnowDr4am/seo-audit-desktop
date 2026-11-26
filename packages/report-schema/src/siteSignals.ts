import { z } from 'zod';
import { ANALYTICS_PROVIDERS } from '@scanner/config';

/**
 * Three states, never two. `not_detected_in_checked_html` is a statement about the pages this
 * audit read — a tag injected by a consent banner or a tag manager on a page the crawl never
 * opened is invisible to it — and `not_checked` means nothing was read that could answer.
 */
export const signalState = z.enum(['detected', 'not_detected_in_checked_html', 'not_checked']);
export type SignalState = z.infer<typeof signalState>;

/** Whether a page the signal lives on was read, exists but was not read, or was never seen. */
export const pagePresence = z.enum(['checked', 'exists_not_checked', 'not_found_in_known_urls']);
export type PagePresence = z.infer<typeof pagePresence>;

export const analyticsProviderSignal = z.object({
  provider: z.enum(ANALYTICS_PROVIDERS),
  ids: z.array(z.string()).default([]),
  pages: z.number().int().nonnegative(),
  /** Where the tag was seen: the raw HTML, the DOM after JavaScript, a same-origin script file. */
  sources: z.array(z.enum(['static', 'rendered', 'bundle'])).default([]),
});
export type AnalyticsProviderSignal = z.infer<typeof analyticsProviderSignal>;

/**
 * How far the audit could look for a tag, which is what an absence may be stated over.
 * `confirmed_absent` needs the entry page read raw, read after JavaScript and every same-origin
 * script it references read to the end: an SPA injects its counters from the bundle, and neither
 * the raw HTML nor a short render has to show them. Anything less is `not_confirmed`.
 */
export const analyticsVerdict = z.enum([
  'detected',
  'confirmed_absent',
  'not_confirmed',
  'not_checked',
]);
export type AnalyticsVerdict = z.infer<typeof analyticsVerdict>;

export const scriptBundleScanSignal = z.object({
  /** `complete` — every same-origin script of the entry page was read to its end. */
  state: z.enum(['complete', 'partial', 'not_checked']),
  scripts_referenced: z.number().int().nonnegative(),
  scripts_scanned: z.number().int().nonnegative(),
  bytes_scanned: z.number().int().nonnegative(),
  urls: z.array(z.string()).default([]),
});
export type ScriptBundleScanSignal = z.infer<typeof scriptBundleScanSignal>;

export const signalSource = z.enum(['static', 'rendered', 'bundle']);
export type SignalSource = z.infer<typeof signalSource>;

/**
 * Whether a visitor can use the product before paying. Signup credits are listed apart from a
 * trial because the client wording differs, and neither is a plan comparison. An empty result
 * is `not_found_on_checked_pages`, a statement about what was read; `absence_confirmed` says
 * whether that reading covered the entry page's scripts too.
 */
export const freeAccessState = z.enum([
  'explicit_trial',
  'free_credits_after_signup',
  'freemium',
  'not_found_on_checked_pages',
  'not_checked',
]);
export type FreeAccessState = z.infer<typeof freeAccessState>;

export const freeAccessSignal = z.object({
  state: freeAccessState,
  absence_confirmed: z.boolean().default(false),
  evidence: z
    .array(
      z.object({
        kind: z.enum(['explicit_trial', 'free_credits_after_signup', 'freemium']),
        source: signalSource,
        url: z.string(),
        snippet: z.string(),
      }),
    )
    .default([]),
});
export type FreeAccessSignal = z.infer<typeof freeAccessSignal>;

export const CONTACT_CHANNEL_KINDS = [
  'phone',
  'email',
  'messenger',
  'support_form',
  'support_section',
  'support_link',
] as const;
export type ContactChannelKind = (typeof CONTACT_CHANNEL_KINDS)[number];
export const DIRECT_CONTACT_KINDS: readonly ContactChannelKind[] = ['phone', 'email', 'messenger'];

export const contactChannelSignal = z.object({
  kind: z.enum(CONTACT_CHANNEL_KINDS),
  source: signalSource,
  url: z.string().nullable().default(null),
});
export type ContactChannelSignal = z.infer<typeof contactChannelSignal>;

export const commercialPageSignal = z.object({
  url: z.string(),
  page_type: z.string(),
  /** `pricing` when the URL says so, whatever CLASSIFY concluded about the markup. */
  key_page_kind: z.string().nullable().default(null),
  price_static: z.boolean(),
  /** `null` when the page was not rendered, so "only after render" could not be tested. */
  price_rendered: z.boolean().nullable(),
  currencies: z.array(z.string()).default([]),
  offer_schema: z.boolean(),
  plan_cues: z.boolean(),
  purchase_cues: z.boolean(),
  delivery_cues: z.boolean(),
});
export type CommercialPageSignal = z.infer<typeof commercialPageSignal>;

export const legalPageSignal = z.object({
  presence: pagePresence,
  urls: z.array(z.string()).default([]),
});

export const siteSignalsData = z.object({
  version: z.string(),
  scope: z.object({
    static_pages_checked: z.number().int().nonnegative(),
    rendered_pages_checked: z.number().int().nonnegative(),
    page_types_checked: z.array(z.string()).default([]),
  }),
  /**
   * Which expectations apply at all. A price is asked of a site that sells something, and an
   * operator's registration details of a commercial site under Russian jurisdiction — nobody
   * else gets a finding for lacking them.
   */
  site_profile: z.object({
    kind: z.enum(['commercial', 'informational', 'unknown']),
    ru_jurisdiction: z.boolean(),
    reasons: z.array(z.string()).default([]),
  }),
  analytics: z.object({
    state: signalState,
    providers: z.array(analyticsProviderSignal).default([]),
    pages_with_tag: z.number().int().nonnegative(),
    sample_urls_without_tag: z.array(z.string()).default([]),
    /** `null` on audits written before the verdict existed; `state` is then all there is. */
    verdict: analyticsVerdict.nullable().default(null),
    bundle_scan: scriptBundleScanSignal.default({
      state: 'not_checked',
      scripts_referenced: 0,
      scripts_scanned: 0,
      bytes_scanned: 0,
      urls: [],
    }),
  }),
  commercial: z.object({
    price_state: signalState,
    pricing_pages_known: z.number().int().nonnegative(),
    pricing_pages_checked: z.number().int().nonnegative(),
    pages: z.array(commercialPageSignal).default([]),
    /** `null` on audits written before free access was read. */
    free_access: freeAccessSignal.nullable().default(null),
  }),
  /**
   * Five separate questions, because a recommendation built from one answer to all of them
   * asked a site that publishes its offer and runs a support page to «добавить контакты,
   * способы связи и реквизиты» (review § 4.3). A page a visitor can write to, a page that
   * exists under `/support/`, a company named in the text and a registration number printed
   * next to it are four different facts about a site, and only the last of them is «реквизиты».
   */
  trust: z.object({
    /**
     * A visitor can reach somebody: `tel:`, `mailto:`, a messenger, or a support form or section
     * on the page. `direct` is whether any of the first three is among them — `null` on audits
     * that only knew those three.
     */
    contacts: z.object({
      state: signalState,
      kinds: z.array(z.string()).default([]),
      channels: z.array(contactChannelSignal).default([]),
      direct: z.boolean().nullable().default(null),
    }),
    /**
     * A contacts or support page exists. Having one is not having a way to write to anybody —
     * `/support/` full of articles is a support page with no contact method on it.
     */
    contact_page: legalPageSignal.default({
      presence: 'not_found_in_known_urls',
      urls: [],
    }),
    /** Registration numbers — ИНН, ОГРН. This, and only this, is what «реквизиты» means. */
    registration_ids: z
      .object({ state: signalState, markers: z.array(z.string()).default([]) })
      .default({ state: 'not_checked', markers: [] }),
    /** The wider signal: anything that identifies the operator, a company form included. */
    legal_details: z.object({ state: signalState, markers: z.array(z.string()).default([]) }),
    terms_page: legalPageSignal,
    privacy_page: legalPageSignal,
    social_proof: z.object({ state: signalState, markers: z.array(z.string()).default([]) }),
  }),
});
export type SiteSignalsData = z.infer<typeof siteSignalsData>;
