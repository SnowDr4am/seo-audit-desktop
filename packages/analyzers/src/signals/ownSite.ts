import {
  CONTACT_ANCHOR_PATTERN,
  EMAIL_PATTERN,
  MESSENGER_HREF_PATTERN,
  PHONE_PATTERN,
  SUPPORT_FORM_ATTR_PATTERN,
  SUPPORT_HEADING_PATTERN,
  SUPPORT_SECTION_ID_PATTERN,
  type FreeAccessKind,
} from '@scanner/config';
import {
  DIRECT_CONTACT_KINDS,
  type CompetitorPageProfile,
  type ContactChannelKind,
  type ContactChannelSignal,
  type FreeAccessSignal,
  type SignalSource,
} from '@scanner/report-schema';
import type { HtmlExtraction } from '../html/extract.js';
import { isReadableProfile } from '../competitors/profile.js';
import { keyPageKindOf } from '../site/keyPages.js';
import { freeAccessMatchesOf, type ScriptBundleEvidence } from './bundle.js';

export type OwnSitePage = {
  url: string;
  static: HtmlExtraction;
  rendered: HtmlExtraction | null;
};

const test = (pattern: RegExp, value: string): boolean =>
  new RegExp(pattern.source, pattern.flags.replace('g', '')).test(value);

/** Below this much text an entry page has not been read well enough for its silence to count. */
const MIN_ENTRY_TEXT_CHARS = 200;

const sidesOf = (page: OwnSitePage): [SignalSource, HtmlExtraction][] =>
  page.rendered === null
    ? [['static', page.static]]
    : [
        ['static', page.static],
        ['rendered', page.rendered],
      ];

const fragmentOf = (href: string): string | null => {
  const index = href.indexOf('#');
  if (index === -1) return null;
  const fragment = href.slice(index + 1).trim();
  return fragment === '' ? null : decodeURIComponent(fragment).toLowerCase();
};

/**
 * Every way to reach somebody the checked pages and the site's scripts show, each kind once per
 * source. A support section or a message form is a channel even with no address printed next to
 * it; a link labelled «Контакты» to another page is not, because the page it opens answers that.
 */
export function detectContactChannels(input: {
  pages: OwnSitePage[];
  bundles: ScriptBundleEvidence | null;
}): ContactChannelSignal[] {
  const found = new Map<string, ContactChannelSignal>();
  const add = (kind: ContactChannelKind, source: SignalSource, url: string | null): void => {
    const key = `${kind}|${source}`;
    if (!found.has(key)) found.set(key, { kind, source, url });
  };

  for (const page of input.pages) {
    for (const [source, side] of sidesOf(page)) {
      for (const link of side.links) {
        const href = link.href.trim().toLowerCase();
        if (href.startsWith('tel:')) add('phone', source, page.url);
        if (href.startsWith('mailto:')) add('email', source, page.url);
        if (test(MESSENGER_HREF_PATTERN, href)) add('messenger', source, page.url);
        const fragment = fragmentOf(href);
        if (
          fragment !== null &&
          (test(SUPPORT_SECTION_ID_PATTERN, fragment) ||
            (href.startsWith('#') && test(CONTACT_ANCHOR_PATTERN, link.anchor)))
        ) {
          add('support_link', source, page.url);
        }
      }
      if (test(PHONE_PATTERN, side.visibleText)) add('phone', source, page.url);
      if (test(EMAIL_PATTERN, side.visibleText)) add('email', source, page.url);

      const sectionById = side.elementIds.some((id) => test(SUPPORT_SECTION_ID_PATTERN, id));
      const sectionByHeading = side.headings.some(
        (heading) => !heading.empty && test(SUPPORT_HEADING_PATTERN, heading.text.trim()),
      );
      if (sectionById || sectionByHeading) add('support_section', source, page.url);

      const contactPage = keyPageKindOf(page.url)?.kind === 'contact';
      if (
        side.forms.some(
          (form) =>
            form.hasTextarea &&
            (contactPage ||
              sectionById ||
              sectionByHeading ||
              test(SUPPORT_FORM_ATTR_PATTERN, form.attributes)),
        )
      ) {
        add('support_form', source, page.url);
      }
    }
  }

  for (const record of input.bundles?.records ?? []) {
    if ((record.scan?.supportForm.length ?? 0) > 0) add('support_form', 'bundle', record.url);
  }

  return [...found.values()].sort((a, b) =>
    a.kind === b.kind ? (a.source < b.source ? -1 : 1) : a.kind < b.kind ? -1 : 1,
  );
}

export const hasDirectChannel = (channels: readonly ContactChannelSignal[]): boolean =>
  channels.some((channel) => DIRECT_CONTACT_KINDS.includes(channel.kind));

const KIND_ORDER: readonly FreeAccessKind[] = [
  'explicit_trial',
  'free_credits_after_signup',
  'freemium',
];

/**
 * Whether the site lets a visitor use the product before paying, read from the same pages and
 * scripts as every other own-site signal. Silence is only `absence_confirmed` when the entry
 * page was read with enough text, its scripts were read to the end, and a page a framework draws
 * was also seen after JavaScript.
 */
export function detectFreeAccess(input: {
  seedUrl: string;
  pages: OwnSitePage[];
  bundles: ScriptBundleEvidence | null;
}): FreeAccessSignal {
  const evidence: FreeAccessSignal['evidence'] = [];
  const seen = new Set<string>();
  const push = (kind: FreeAccessKind, source: SignalSource, url: string, snippet: string): void => {
    const key = `${kind}|${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    evidence.push({ kind, source, url, snippet });
  };

  for (const page of input.pages) {
    for (const [source, side] of sidesOf(page)) {
      for (const match of freeAccessMatchesOf(side.visibleText)) {
        push(match.kind, source, page.url, match.snippet);
      }
    }
  }
  for (const record of input.bundles?.records ?? []) {
    for (const match of record.scan?.freeAccess ?? []) {
      push(match.kind, 'bundle', record.url, match.snippet);
    }
  }

  const kind = KIND_ORDER.find((candidate) => evidence.some((entry) => entry.kind === candidate));
  if (kind !== undefined) return { state: kind, absence_confirmed: false, evidence };
  if (input.pages.length === 0) return { state: 'not_checked', absence_confirmed: false, evidence };

  const entry = input.pages.find((page) => page.url === input.seedUrl) ?? null;
  const entryText = Math.max(entry?.static.textChars ?? 0, entry?.rendered?.textChars ?? 0);
  const drawnByScript = (entry?.static.spaMarkers.length ?? 0) > 0;
  const absenceConfirmed =
    entry !== null &&
    entryText >= MIN_ENTRY_TEXT_CHARS &&
    input.bundles?.state === 'complete' &&
    (!drawnByScript || entry.rendered !== null);
  return { state: 'not_found_on_checked_pages', absence_confirmed: absenceConfirmed, evidence };
}

const FREE_ACCESS_PRESENT = new Set<FreeAccessSignal['state']>([
  'explicit_trial',
  'free_credits_after_signup',
  'freemium',
]);

/**
 * The site's own profiles, told what the site-wide detectors know. A page profile reads one
 * page's static text; signup credits named only in a bundle, or a support section the menu links
 * to, are facts about the same business, and a gap built without them would contradict the
 * report's own signals. An absence the detectors could not confirm is not left standing as one.
 */
export function applyOwnSiteSignals(
  profiles: CompetitorPageProfile[],
  signals: { freeAccess: FreeAccessSignal; contactChannels: readonly ContactChannelSignal[] },
): CompetitorPageProfile[] {
  const carrier = profiles.find(isReadableProfile) ?? null;
  const freeAccessPresent = FREE_ACCESS_PRESENT.has(signals.freeAccess.state);
  const channelCodes = [
    ...new Set(signals.contactChannels.map((channel) => `channel_${channel.kind}`)),
  ].sort();

  return profiles.map((profile) => {
    const commercial = { ...profile.commercial };
    const trial = commercial.demo_or_trial;
    if (freeAccessPresent && profile === carrier) {
      commercial.demo_or_trial = {
        state: 'present',
        evidence: [
          ...new Set([...(trial?.evidence ?? []), `free_access_${signals.freeAccess.state}`]),
        ],
      };
    } else if (
      !freeAccessPresent &&
      !signals.freeAccess.absence_confirmed &&
      trial?.state === 'absent'
    ) {
      commercial.demo_or_trial = { state: 'unknown', evidence: [] };
    }
    const contacts = commercial.contacts_support;
    if (channelCodes.length > 0 && profile === carrier && contacts?.state !== 'present') {
      commercial.contacts_support = { state: 'present', evidence: channelCodes };
    }
    return { ...profile, commercial };
  });
}
