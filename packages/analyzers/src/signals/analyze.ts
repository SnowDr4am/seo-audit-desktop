import {
  CONTACT_ANCHOR_PATTERN,
  CURRENCY_MARKERS,
  DELIVERY_CUE_PATTERN,
  INN_PATTERN,
  LEGAL_FORM_PATTERN,
  OGRN_PATTERN,
  PLAN_CUE_PATTERN,
  PRIVACY_ANCHOR_PATTERN,
  PRIVACY_URL_PATTERN,
  PURCHASE_CUE_PATTERN,
  REVIEW_LINK_PATTERN,
  REVIEW_SCHEMA_TYPES,
  REVIEW_TEXT_PATTERN,
  SIGNAL_PRICE_PATTERN,
  siteSignalsPolicy,
  TERMS_ANCHOR_PATTERN,
  TERMS_URL_PATTERN,
  type AnalyticsProvider,
} from '@scanner/config';
import type {
  AnalyticsVerdict,
  CommercialPageSignal,
  Finding,
  PagePresence,
  PageRecord,
  SignalState,
  SiteSignalsData,
  TemplateCluster,
} from '@scanner/report-schema';
import type { HtmlExtraction } from '../html/extract.js';
import type { ScriptBundleEvidence } from './bundle.js';
import { detectContactChannels, detectFreeAccess, hasDirectChannel } from './ownSite.js';
import { analyzerFact, createFindingEmitter } from '../content/emit.js';
import { keyPageKindOf } from '../site/keyPages.js';

export const SITE_SIGNALS_ANALYSIS_VERSION = siteSignalsPolicy.version;

export type SiteSignalsInput = {
  pages: PageRecord[];
  extractions: Map<string, HtmlExtraction>;
  /** DOM after JavaScript, for the pages the render sample opened. */
  renderedExtractions?: Map<string, HtmlExtraction>;
  /** Same-origin scripts of the entry page and key pages, read by the site probe. */
  scriptBundles?: ScriptBundleEvidence | null;
  /** Sitemap URLs and internal link targets: what exists, whether or not it was read. */
  knownUrls: string[];
  seedUrl: string;
  market: string | null;
  templates: TemplateCluster[];
  evidenceForPage: (url: string) => string[];
  nextFindingId: () => string;
  generatedAt: string;
  rulesetVersion: string;
};

export type SiteSignalsAnalysis = { data: SiteSignalsData; findings: Finding[] };

const COMMERCIAL_PAGE_TYPES = new Set(['pricing', 'product']);
const SOCIAL_PROOF_PAGE_TYPES = new Set(['home', 'landing', 'pricing', 'product']);
const OFFER_TYPES = new Set(['Offer', 'AggregateOffer', 'PriceSpecification']);

/** The shared patterns may carry `g`, and a `test` on a global regex would keep `lastIndex`. */
const test = (pattern: RegExp, value: string): boolean =>
  new RegExp(pattern.source, pattern.flags.replace('g', '')).test(value);

const resolve = (href: string, base: string): string | null => {
  try {
    const url = new URL(href, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
};

const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
};

type CheckedPage = {
  page: PageRecord;
  url: string;
  staticExtraction: HtmlExtraction;
  rendered: HtmlExtraction | null;
  sides: HtmlExtraction[];
};

export function analyzeSiteSignals(input: SiteSignalsInput): SiteSignalsAnalysis {
  const policy = siteSignalsPolicy;
  const sample = (urls: Iterable<string>): string[] =>
    [...new Set(urls)].sort().slice(0, policy.maxSampleUrls);

  const checked: CheckedPage[] = [];
  for (const page of input.pages) {
    if (page.error_code !== null || page.http_status < 200 || page.http_status >= 300) continue;
    const staticExtraction = input.extractions.get(page.normalized_url);
    if (staticExtraction === undefined) continue;
    const rendered = input.renderedExtractions?.get(page.normalized_url) ?? null;
    checked.push({
      page,
      url: page.normalized_url,
      staticExtraction,
      rendered,
      sides: rendered === null ? [staticExtraction] : [staticExtraction, rendered],
    });
  }
  const checkedUrls = new Set(checked.map((entry) => entry.url));
  const seedChecked = checked.find((entry) => entry.url === input.seedUrl) ?? null;
  const renderedCount = checked.filter((entry) => entry.rendered !== null).length;

  /** Link targets with the anchor that pointed at them, from every side of every read page. */
  const linkTargets: { url: string; anchor: string }[] = [];
  for (const entry of checked) {
    for (const side of entry.sides) {
      for (const link of side.links) {
        const url = resolve(link.href, entry.url);
        if (url !== null) linkTargets.push({ url, anchor: link.anchor });
      }
    }
  }
  const known = new Set([...input.knownUrls, ...checkedUrls, ...linkTargets.map((l) => l.url)]);

  // ── Site profile ────────────────────────────────────────────────────────────
  const pricingKnown = [...known].filter((url) => keyPageKindOf(url)?.kind === 'pricing');
  const offerPriceOf = (extraction: HtmlExtraction): boolean =>
    extraction.structuredData.types.some((type) => OFFER_TYPES.has(type)) ||
    extraction.structuredData.entities.some((entity) =>
      entity.offerFields.some((field) => /price/i.test(field)),
    );
  const priceVisibleOn = (entry: CheckedPage): boolean =>
    entry.sides.some((side) => test(SIGNAL_PRICE_PATTERN, side.visibleText));
  const cuePages = checked.filter((entry) =>
    entry.sides.some(
      (side) =>
        test(PLAN_CUE_PATTERN, side.visibleText) || test(PURCHASE_CUE_PATTERN, side.visibleText),
    ),
  );

  const reasons: string[] = [];
  if (pricingKnown.length > 0) reasons.push('pricing_page_known');
  if (checked.some((entry) => COMMERCIAL_PAGE_TYPES.has(entry.page.page_type))) {
    reasons.push('commercial_page_type');
  }
  if (checked.some((entry) => entry.sides.some(offerPriceOf))) reasons.push('offer_schema');
  if (checked.some(priceVisibleOn)) reasons.push('price_visible');
  if (cuePages.length >= policy.minCuePagesForCommercial) reasons.push('plan_or_purchase_cues');

  const kind: SiteSignalsData['site_profile']['kind'] =
    reasons.length > 0 ? 'commercial' : checked.length === 0 ? 'unknown' : 'informational';
  const commercial = kind === 'commercial';

  const hostTld = (() => {
    try {
      return new URL(input.seedUrl).hostname.split('.').pop()?.toLowerCase() ?? '';
    } catch {
      return '';
    }
  })();
  const seedLang = seedChecked?.staticExtraction.lang ?? null;
  const ruJurisdiction =
    input.market === 'RU' ||
    (seedLang !== null && /^ru\b/i.test(seedLang)) ||
    policy.ruTlds.includes(hostTld);

  const { emit, findings } = createFindingEmitter({
    templates: input.templates,
    evidenceForPage: input.evidenceForPage,
    nextFindingId: input.nextFindingId,
    generatedAt: input.generatedAt,
    rulesetVersion: input.rulesetVersion,
    scopeTotal: () => scopeTotal,
  });
  let scopeTotal = 0;
  const evidenceOf = (urls: string[]): string[] => [
    ...new Set(urls.flatMap((url) => input.evidenceForPage(url))),
  ];

  // ── Analytics ───────────────────────────────────────────────────────────────
  const bundles = input.scriptBundles ?? null;
  type TagSource = 'static' | 'rendered' | 'bundle';
  const providers = new Map<
    AnalyticsProvider,
    { ids: Set<string>; pages: Set<string>; sources: Set<TagSource> }
  >();
  const pagesWithTag = new Set<string>();
  const recordTag = (
    tag: { provider: AnalyticsProvider; id: string | null },
    pageUrl: string,
    source: TagSource,
  ): void => {
    const bucket = providers.get(tag.provider) ?? {
      ids: new Set<string>(),
      pages: new Set<string>(),
      sources: new Set<TagSource>(),
    };
    if (tag.id !== null) bucket.ids.add(tag.id);
    bucket.pages.add(pageUrl);
    bucket.sources.add(source);
    providers.set(tag.provider, bucket);
    pagesWithTag.add(pageUrl);
  };
  for (const entry of checked) {
    const sides: ['static' | 'rendered', HtmlExtraction | null][] = [
      ['static', entry.staticExtraction],
      ['rendered', entry.rendered],
    ];
    for (const [source, side] of sides) {
      if (side === null) continue;
      for (const tag of side.analyticsTags) recordTag(tag, entry.url, source);
    }
  }
  for (const record of bundles?.records ?? []) {
    if (!checkedUrls.has(record.pageUrl)) continue;
    for (const tag of record.scan?.analyticsTags ?? []) recordTag(tag, record.pageUrl, 'bundle');
  }

  const analyticsVerdict: AnalyticsVerdict =
    checked.length === 0
      ? 'not_checked'
      : pagesWithTag.size > 0
        ? 'detected'
        : seedChecked !== null && seedChecked.rendered !== null && bundles?.state === 'complete'
          ? 'confirmed_absent'
          : 'not_confirmed';
  // `not_detected_in_checked_html` is kept for what the verdict confirms, so every reader of the
  // three-state field treats an unconfirmed absence as unchecked rather than as missing.
  const analyticsState: SignalState =
    analyticsVerdict === 'detected'
      ? 'detected'
      : analyticsVerdict === 'confirmed_absent'
        ? 'not_detected_in_checked_html'
        : 'not_checked';
  const withoutTag = checked.filter((entry) => !pagesWithTag.has(entry.url)).map((e) => e.url);
  const bundleScan: SiteSignalsData['analytics']['bundle_scan'] = {
    state: bundles?.state ?? 'not_checked',
    scripts_referenced: bundles?.scriptsReferenced ?? 0,
    scripts_scanned: (bundles?.records ?? []).filter((record) => record.status === 'scanned')
      .length,
    bytes_scanned: (bundles?.records ?? [])
      .filter((record) => record.status === 'scanned')
      .reduce((sum, record) => sum + record.bytes, 0),
    urls: sample((bundles?.records ?? []).map((record) => record.url)),
  };

  if (analyticsVerdict === 'confirmed_absent' && seedChecked !== null) {
    scopeTotal = checked.length;
    emit('TECH.ANALYTICS.NOT_DETECTED', {
      urls: checked.map((entry) => entry.url),
      siteWide: true,
      severity: 'low',
      confidence: 'medium',
      facts: [
        analyzerFact(
          'signals.analytics_not_detected',
          {
            static_pages_checked: checked.length,
            rendered_pages_checked: renderedCount,
            entry_page_rendered: true,
            scripts_scanned: bundleScan.scripts_scanned,
          },
          evidenceOf([input.seedUrl]),
        ),
      ],
      inference: {
        code: 'signals.tag_may_load_outside_checked_html',
        basedOn: ['signals.analytics_not_detected'],
        contested: true,
      },
      recommendation: { code: 'signals.verify_analytics_tags' },
    });
  }

  // ── Commercial ──────────────────────────────────────────────────────────────
  const commercialEntries = checked.filter(
    (entry) =>
      COMMERCIAL_PAGE_TYPES.has(entry.page.page_type) ||
      keyPageKindOf(entry.url)?.kind === 'pricing',
  );
  const pageSignals: (CommercialPageSignal & { offerPrice: boolean })[] = commercialEntries.map(
    (entry) => {
      const staticText = entry.staticExtraction.visibleText;
      const renderedText = entry.rendered?.visibleText ?? null;
      const prices = [staticText, renderedText ?? '']
        .flatMap((text) => [...text.matchAll(new RegExp(SIGNAL_PRICE_PATTERN.source, 'giu'))])
        .map((match) => match[0]);
      const texts = [staticText, renderedText ?? ''];
      return {
        url: entry.url,
        page_type: entry.page.page_type,
        key_page_kind: keyPageKindOf(entry.url)?.kind ?? null,
        price_static: test(SIGNAL_PRICE_PATTERN, staticText),
        price_rendered: renderedText === null ? null : test(SIGNAL_PRICE_PATTERN, renderedText),
        currencies: CURRENCY_MARKERS.filter((marker) =>
          prices.some((price) => test(marker.pattern, price)),
        ).map((marker) => marker.code),
        offer_schema: entry.sides.some(
          (side) =>
            side.structuredData.types.some((type) => OFFER_TYPES.has(type)) ||
            side.structuredData.entities.some((entity) => entity.offerFields.length > 0),
        ),
        offerPrice: entry.sides.some(offerPriceOf),
        plan_cues: texts.some((text) => test(PLAN_CUE_PATTERN, text)),
        purchase_cues: texts.some((text) => test(PURCHASE_CUE_PATTERN, text)),
        delivery_cues: texts.some((text) => test(DELIVERY_CUE_PATTERN, text)),
      };
    },
  );
  const isPricing = (row: CommercialPageSignal): boolean =>
    row.page_type === 'pricing' || row.key_page_kind === 'pricing';
  const pricingRows = pageSignals.filter(isPricing);
  const priceState: SignalState =
    pageSignals.length === 0
      ? 'not_checked'
      : pageSignals.some((row) => row.price_static || row.price_rendered === true)
        ? 'detected'
        : 'not_detected_in_checked_html';

  const hidden = pricingRows.filter(
    (row) => !row.price_static && row.price_rendered !== true && !row.offerPrice,
  );
  if (hidden.length > 0) {
    scopeTotal = pricingRows.length;
    emit('COMMERCIAL.PRICE.NOT_VISIBLE', {
      urls: hidden.map((row) => row.url),
      // Without a render the price may still be drawn by JavaScript; only a checked DOM makes
      // the absence firm.
      confidence: hidden.every((row) => row.price_rendered === false) ? 'high' : 'medium',
      facts: [
        analyzerFact(
          'signals.pricing_page_without_price',
          hidden.map((row) => ({ url: row.url, rendered_checked: row.price_rendered !== null })),
          evidenceOf(hidden.map((row) => row.url)),
        ),
      ],
      inference: {
        code: 'signals.visitor_cannot_see_cost',
        basedOn: ['signals.pricing_page_without_price'],
      },
      recommendation: { code: 'signals.show_prices_in_html' },
    });
  }

  const renderOnly = pageSignals.filter((row) => !row.price_static && row.price_rendered === true);
  if (renderOnly.length > 0) {
    scopeTotal = pageSignals.filter((row) => row.price_rendered !== null).length;
    emit('COMMERCIAL.PRICE.ONLY_AFTER_RENDER', {
      urls: renderOnly.map((row) => row.url),
      facts: [
        analyzerFact(
          'signals.price_only_in_rendered_dom',
          renderOnly.map((row) => row.url),
          evidenceOf(renderOnly.map((row) => row.url)),
        ),
      ],
      inference: {
        code: 'signals.price_depends_on_javascript',
        basedOn: ['signals.price_only_in_rendered_dom'],
        contested: true,
      },
      recommendation: { code: 'signals.render_prices_on_server' },
    });
  }

  const noOffer = pageSignals.filter(
    (row) => (row.price_static || row.price_rendered === true) && !row.offer_schema,
  );
  if (noOffer.length > 0) {
    scopeTotal = pageSignals.length;
    emit('COMMERCIAL.OFFER_SCHEMA.MISSING', {
      urls: noOffer.map((row) => row.url),
      confidence: 'medium',
      facts: [
        analyzerFact(
          'signals.price_without_offer_markup',
          noOffer.map((row) => ({ url: row.url, currencies: row.currencies })),
          evidenceOf(noOffer.map((row) => row.url)),
        ),
      ],
      recommendation: { code: 'signals.add_offer_markup' },
    });
  }

  // ── Trust ───────────────────────────────────────────────────────────────────
  const presenceOf = (urlPattern: RegExp, anchorPattern: RegExp) => {
    const candidates = new Set<string>();
    for (const url of known) {
      if (keyPageKindOf(url)?.kind === 'legal' && test(urlPattern, pathOf(url))) {
        candidates.add(url);
      }
    }
    for (const link of linkTargets) {
      if (test(anchorPattern, link.anchor)) candidates.add(link.url);
    }
    const read = [...candidates].filter((url) => checkedUrls.has(url));
    const presence: PagePresence =
      read.length > 0
        ? 'checked'
        : candidates.size > 0
          ? 'exists_not_checked'
          : 'not_found_in_known_urls';
    return { presence, urls: sample(read.length > 0 ? read : candidates) };
  };
  const termsPage = presenceOf(TERMS_URL_PATTERN, TERMS_ANCHOR_PATTERN);
  const privacyPage = presenceOf(PRIVACY_URL_PATTERN, PRIVACY_ANCHOR_PATTERN);

  const ownSitePages = checked.map((entry) => ({
    url: entry.url,
    static: entry.staticExtraction,
    rendered: entry.rendered,
  }));
  const contactChannels = detectContactChannels({ pages: ownSitePages, bundles });
  const contactKinds = new Set<string>(contactChannels.map((channel) => channel.kind));
  const directContact = hasDirectChannel(contactChannels);
  const legalMarkers = new Set<string>();
  const proofMarkers = new Set<string>();
  for (const entry of checked) {
    for (const side of entry.sides) {
      if (test(INN_PATTERN, side.visibleText)) legalMarkers.add('inn');
      if (test(OGRN_PATTERN, side.visibleText)) legalMarkers.add('ogrn');
      if (test(LEGAL_FORM_PATTERN, side.visibleText)) legalMarkers.add('legal_form');
      if (test(REVIEW_TEXT_PATTERN, side.visibleText)) proofMarkers.add('reviews_text');
      // The same three rules the competitor factors apply to these very pages: without the
      // link rule the two layers could answer differently about one site (review § 4.4).
      if (side.links.some((link) => test(REVIEW_LINK_PATTERN, link.href))) {
        proofMarkers.add('reviews_link');
      }
      if (side.structuredData.types.some((type) => REVIEW_SCHEMA_TYPES.includes(type))) {
        proofMarkers.add('review_schema');
      }
    }
  }

  const contactPages = [...known].filter((url) => keyPageKindOf(url)?.kind === 'contact');
  const contactLinks = linkTargets.filter((link) => test(CONTACT_ANCHOR_PATTERN, link.anchor));
  const contactPageUrls = [...new Set([...contactPages, ...contactLinks.map((l) => l.url)])];
  const contactUnread = contactPageUrls.some((url) => !checkedUrls.has(url));

  /**
   * Having a contacts or support page and having a way to write to somebody are two facts, and
   * the report states them separately: `/support/` full of help articles is the first without
   * being the second (review § 4.3).
   */
  const readContactPages = contactPageUrls.filter((url) => checkedUrls.has(url));
  const contactPage = {
    presence: (readContactPages.length > 0
      ? 'checked'
      : contactPageUrls.length > 0
        ? 'exists_not_checked'
        : 'not_found_in_known_urls') as PagePresence,
    urls: sample(readContactPages.length > 0 ? readContactPages : contactPageUrls),
  };

  // An entry page a framework draws, read neither after JavaScript nor through its scripts, has
  // not been shown to lack a contact block.
  const seedUnreadable =
    seedChecked !== null &&
    seedChecked.rendered === null &&
    seedChecked.staticExtraction.spaMarkers.length > 0 &&
    bundles?.state !== 'complete';
  const contactsState: SignalState =
    contactChannels.length > 0
      ? 'detected'
      : checked.length === 0 || contactUnread || seedUnreadable
        ? 'not_checked'
        : 'not_detected_in_checked_html';

  const freeAccess = detectFreeAccess({ seedUrl: input.seedUrl, pages: ownSitePages, bundles });

  // The offer and the contacts page are where registration details are published; a site whose
  // offer exists but was never opened has not been shown to lack them.
  const legalState: SignalState =
    legalMarkers.size > 0
      ? 'detected'
      : checked.length === 0 || termsPage.presence === 'exists_not_checked' || contactUnread
        ? 'not_checked'
        : 'not_detected_in_checked_html';

  /**
   * «Реквизиты» is a registration number, not the letters «ООО» somewhere in a sentence. The
   * broad marker set answered «Реквизиты — обнаружено» on a site that publishes neither an ИНН
   * nor an ОГРН, and a recommendation to publish them was then printed as already done
   * (review § 4.3).
   */
  const registrationMarkers = [...legalMarkers].filter(
    (marker) => marker === 'inn' || marker === 'ogrn',
  );
  const registrationState: SignalState =
    registrationMarkers.length > 0
      ? 'detected'
      : checked.length === 0 || termsPage.presence === 'exists_not_checked' || contactUnread
        ? 'not_checked'
        : 'not_detected_in_checked_html';

  const proofScope = checked.filter((entry) => SOCIAL_PROOF_PAGE_TYPES.has(entry.page.page_type));
  const proofState: SignalState =
    proofMarkers.size > 0
      ? 'detected'
      : proofScope.length === 0
        ? 'not_checked'
        : 'not_detected_in_checked_html';

  const siteWideUrls = checked.map((entry) => entry.url);
  const seedEvidence = evidenceOf([input.seedUrl, ...termsPage.urls]);

  /**
   * The finding says «реквизиты», so it is keyed on the registration numbers — the same field the
   * analyst guard reads. A company form in a sentence identifies nobody a buyer can look up.
   */
  if (commercial && ruJurisdiction && registrationState === 'not_detected_in_checked_html') {
    scopeTotal = checked.length;
    emit('TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED', {
      urls: siteWideUrls,
      siteWide: true,
      confidence: 'medium',
      facts: [
        analyzerFact(
          'signals.operator_details_not_found',
          {
            pages_checked: checked.length,
            terms_page: termsPage.presence,
            terms_urls: termsPage.urls,
            legal_form_found: legalMarkers.has('legal_form'),
          },
          seedEvidence,
        ),
      ],
      inference: {
        code: 'signals.buyer_cannot_identify_seller',
        basedOn: ['signals.operator_details_not_found'],
      },
      recommendation: { code: 'signals.publish_operator_details' },
    });
  }

  if (commercial && seedChecked !== null) {
    for (const [code, page, factCode, recommendation] of [
      [
        'TRUST.LEGAL.TERMS_NOT_FOUND',
        termsPage,
        'signals.terms_page_not_found',
        'signals.publish_terms',
      ],
      [
        'TRUST.LEGAL.PRIVACY_NOT_FOUND',
        privacyPage,
        'signals.privacy_page_not_found',
        'signals.publish_privacy_policy',
      ],
    ] as const) {
      if (page.presence !== 'not_found_in_known_urls') continue;
      scopeTotal = 1;
      emit(code, {
        urls: [input.seedUrl],
        siteWide: true,
        confidence: 'medium',
        facts: [
          analyzerFact(
            factCode,
            { known_urls: known.size, pages_checked: checked.length },
            evidenceOf([input.seedUrl]),
          ),
        ],
        recommendation: { code: recommendation },
      });
    }
  }

  if (commercial && contactsState === 'not_detected_in_checked_html') {
    scopeTotal = checked.length;
    emit('TRUST.CONTACTS.NOT_FOUND', {
      urls: siteWideUrls,
      siteWide: true,
      confidence: 'medium',
      facts: [
        analyzerFact(
          'signals.contacts_not_found',
          { pages_checked: checked.length, rendered_pages_checked: renderedCount },
          evidenceOf([input.seedUrl]),
        ),
      ],
      recommendation: { code: 'signals.publish_contacts' },
    });
  }

  if (commercial && contactsState === 'detected' && !directContact && !contactUnread) {
    scopeTotal = checked.length;
    emit('TRUST.CONTACTS.NO_DIRECT_CHANNEL', {
      urls: [input.seedUrl],
      siteWide: true,
      severity: 'low',
      confidence: 'medium',
      facts: [
        analyzerFact(
          'signals.contact_channels_without_direct',
          {
            channels: [...new Set(contactChannels.map((channel) => channel.kind))].sort(),
            pages_checked: checked.length,
          },
          evidenceOf([input.seedUrl]),
        ),
      ],
      recommendation: { code: 'signals.add_direct_contact' },
    });
  }

  if (commercial && proofState === 'not_detected_in_checked_html') {
    scopeTotal = proofScope.length;
    emit('TRUST.SOCIAL_PROOF.NOT_FOUND', {
      urls: proofScope.map((entry) => entry.url),
      siteWide: true,
      severity: 'low',
      confidence: 'low',
      facts: [
        analyzerFact(
          'signals.social_proof_not_found',
          proofScope.map((entry) => entry.url).slice(0, policy.maxSampleUrls),
          evidenceOf(proofScope.map((entry) => entry.url)),
        ),
      ],
      inference: {
        code: 'signals.social_proof_supports_choice',
        basedOn: ['signals.social_proof_not_found'],
        contested: true,
      },
      recommendation: { code: 'signals.show_social_proof' },
    });
  }

  const pageTypes = [...new Set(checked.map((entry) => entry.page.page_type))].sort();

  return {
    data: {
      version: SITE_SIGNALS_ANALYSIS_VERSION,
      scope: {
        static_pages_checked: checked.length,
        rendered_pages_checked: renderedCount,
        page_types_checked: pageTypes,
      },
      site_profile: { kind, ru_jurisdiction: ruJurisdiction, reasons },
      analytics: {
        state: analyticsState,
        providers: [...providers.entries()]
          .sort((a, b) => (a[0] < b[0] ? -1 : 1))
          .map(([provider, bucket]) => ({
            provider,
            ids: [...bucket.ids].sort(),
            pages: bucket.pages.size,
            sources: [...bucket.sources].sort(),
          })),
        pages_with_tag: pagesWithTag.size,
        sample_urls_without_tag: sample(withoutTag),
        verdict: analyticsVerdict,
        bundle_scan: bundleScan,
      },
      commercial: {
        price_state: priceState,
        pricing_pages_known: new Set([...pricingKnown, ...pricingRows.map((row) => row.url)]).size,
        pricing_pages_checked: pricingRows.length,
        pages: pageSignals.slice(0, policy.maxSampleUrls * 3).map((row) => ({
          url: row.url,
          page_type: row.page_type,
          key_page_kind: row.key_page_kind,
          price_static: row.price_static,
          price_rendered: row.price_rendered,
          currencies: row.currencies,
          offer_schema: row.offer_schema,
          plan_cues: row.plan_cues,
          purchase_cues: row.purchase_cues,
          delivery_cues: row.delivery_cues,
        })),
        free_access: freeAccess,
      },
      trust: {
        contacts: {
          state: contactsState,
          kinds: [...contactKinds].sort(),
          channels: contactChannels,
          direct: directContact,
        },
        contact_page: contactPage,
        registration_ids: { state: registrationState, markers: registrationMarkers.sort() },
        legal_details: { state: legalState, markers: [...legalMarkers].sort() },
        terms_page: termsPage,
        privacy_page: privacyPage,
        social_proof: { state: proofState, markers: [...proofMarkers].sort() },
      },
    },
    findings,
  };
}
