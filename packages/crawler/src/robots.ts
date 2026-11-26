export type RobotsRule = { type: 'allow' | 'disallow'; path: string };

export type RobotsGroup = {
  userAgents: string[];
  rules: RobotsRule[];
  crawlDelaySeconds: number | null;
};

export type RobotsDocument = {
  url: string;
  status: number | null;
  /** `true` only when robots.txt was served as 2xx and parsed. 404 is a valid site state. */
  available: boolean;
  fetchedAt: string | null;
  groups: RobotsGroup[];
  sitemaps: string[];
  bytes: number;
  parseNotes: string[];
  errorCode: string | null;
};

export type RobotsState = 'allowed' | 'disallowed' | 'unknown';

export type RobotsVerdict = {
  state: RobotsState;
  /** The directive that decided it, verbatim, so a finding can quote the line. */
  rule: string | null;
  matchedUserAgent: string | null;
};

export const emptyRobots = (url: string): RobotsDocument => ({
  url,
  status: null,
  available: false,
  fetchedAt: null,
  groups: [],
  sitemaps: [],
  bytes: 0,
  parseNotes: [],
  errorCode: null,
});

const DIRECTIVE = /^([a-z-]+)\s*:\s*(.*)$/i;

/**
 * Parses the subset of robots.txt that decides crawlability: user-agent groups,
 * Allow/Disallow, Crawl-delay and Sitemap. Unknown directives are recorded, not obeyed.
 */
export function parseRobotsTxt(
  text: string,
): Pick<RobotsDocument, 'groups' | 'sitemaps' | 'parseNotes'> {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const parseNotes: string[] = [];

  let current: RobotsGroup | null = null;
  // Consecutive `User-agent` lines share one rule block; the first rule closes the header.
  let acceptingUserAgents = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split('#')[0]!.trim();
    if (line === '') continue;

    const match = DIRECTIVE.exec(line);
    if (match === null) {
      parseNotes.push(`unparsed_line:${line.slice(0, 80)}`);
      continue;
    }

    const field = match[1]!.toLowerCase();
    const value = match[2]!.trim();

    if (field === 'user-agent') {
      if (current === null || !acceptingUserAgents) {
        current = { userAgents: [], rules: [], crawlDelaySeconds: null };
        groups.push(current);
        acceptingUserAgents = true;
      }
      current.userAgents.push(value.toLowerCase());
      continue;
    }

    if (field === 'sitemap') {
      if (value !== '') sitemaps.push(value);
      continue;
    }

    if (current === null) {
      parseNotes.push(`directive_outside_group:${field}`);
      continue;
    }
    acceptingUserAgents = false;

    if (field === 'disallow' || field === 'allow') {
      current.rules.push({ type: field, path: value });
      continue;
    }
    if (field === 'crawl-delay') {
      const seconds = Number(value.replace(',', '.'));
      if (Number.isFinite(seconds) && seconds >= 0) current.crawlDelaySeconds = seconds;
      else parseNotes.push(`invalid_crawl_delay:${value.slice(0, 40)}`);
      continue;
    }
    parseNotes.push(`unsupported_directive:${field}`);
  }

  return { groups, sitemaps, parseNotes };
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${anchored ? '$' : ''}`);
}

const pathAndQuery = (url: string): string => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

function selectGroup(document: RobotsDocument, userAgentToken: string): RobotsGroup | null {
  const token = userAgentToken.toLowerCase();
  const named = document.groups.find((group) =>
    group.userAgents.some((agent) => agent !== '*' && token.includes(agent)),
  );
  if (named !== undefined) return named;
  return document.groups.find((group) => group.userAgents.includes('*')) ?? null;
}

/**
 * Google's longest-match rule: the most specific pattern wins, `Allow` wins a tie.
 * An empty `Disallow:` means "nothing is disallowed" and is treated as an allow of `/`.
 */
export function robotsVerdict(
  document: RobotsDocument,
  url: string,
  userAgentToken: string,
): RobotsVerdict {
  if (!document.available) return { state: 'unknown', rule: null, matchedUserAgent: null };

  const group = selectGroup(document, userAgentToken);
  if (group === null) return { state: 'unknown', rule: null, matchedUserAgent: null };

  const target = pathAndQuery(url);
  let best: { rule: RobotsRule; length: number } | null = null;

  for (const rule of group.rules) {
    if (rule.type === 'disallow' && rule.path === '') continue;
    const pattern = rule.path === '' ? '/' : rule.path;
    if (!patternToRegExp(pattern).test(target)) continue;
    const length = pattern.length;
    if (
      best === null ||
      length > best.length ||
      (length === best.length && rule.type === 'allow')
    ) {
      best = { rule, length };
    }
  }

  const matchedUserAgent = group.userAgents.join(', ');
  if (best === null) return { state: 'allowed', rule: null, matchedUserAgent };

  return {
    state: best.rule.type === 'allow' ? 'allowed' : 'disallowed',
    rule: `${best.rule.type === 'allow' ? 'Allow' : 'Disallow'}: ${best.rule.path}`,
    matchedUserAgent,
  };
}

export function crawlDelayMs(document: RobotsDocument, userAgentToken: string): number | null {
  const group = selectGroup(document, userAgentToken);
  if (group === null || group.crawlDelaySeconds === null) return null;
  return Math.round(group.crawlDelaySeconds * 1000);
}
