import { probeBudgets } from '@scanner/config';
import { AppError } from '@scanner/shared';
import type { DomainReport } from '@scanner/report-schema';
import { fetchRawPage, type FetchPageOptions } from './fetchPage.js';

const BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';

export type RdapFetcher = (url: string) => Promise<{ status: number; body: string }>;

type Bootstrap = { services?: [string[], string[]][] };

type RdapEvent = { eventAction?: string; eventDate?: string };
type RdapEntity = { roles?: string[]; vcardArray?: [string, [string, unknown, string, unknown][]] };
type RdapDomain = { events?: RdapEvent[]; entities?: RdapEntity[] };

const unknown = (reason: string): DomainReport => ({
  checked: false,
  registered_at: null,
  age_days: null,
  registrar: null,
  expires_at: null,
  source: 'none',
  reason_code: reason,
});

const eventDate = (domain: RdapDomain, action: string): string | null =>
  domain.events?.find((event) => event.eventAction === action)?.eventDate ?? null;

const registrarOf = (domain: RdapDomain): string | null => {
  const entity = domain.entities?.find((entry) => entry.roles?.includes('registrar'));
  const name = entity?.vcardArray?.[1]?.find((field) => field[0] === 'fn')?.[3];
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
};

const RESERVED_SUFFIX = /\.(localhost|local|test|example|invalid|internal)$/i;

/** An IP literal, a single label or a reserved suffix has no registration to look up. */
export const isPublicName = (host: string): boolean =>
  host.includes('.') &&
  !/^[\d.]+$/.test(host) &&
  !host.includes(':') &&
  !RESERVED_SUFFIX.test(host) &&
  host.toLowerCase() !== 'localhost';

/** The registrable name: `www.` dropped; a longer host is tried label by label down to two. */
const candidatesOf = (host: string): string[] => {
  const labels = host
    .toLowerCase()
    .replace(/^www\./, '')
    .split('.');
  const out: string[] = [];
  for (let start = 0; labels.length - start >= 2; start += 1) {
    out.push(labels.slice(start).join('.'));
  }
  return out;
};

export const defaultRdapFetcher =
  (options: FetchPageOptions = {}): RdapFetcher =>
  async (url) => {
    const response = await fetchRawPage(url, {
      ...options,
      accept: 'application/rdap+json, application/json',
      limits: {
        ...(options.limits ?? {}),
        requestTimeoutMs: probeBudgets.rdap.timeoutMs,
      } as never,
      retry: null,
    });
    return { status: response.status, body: response.body };
  };

/**
 * Registration date through RDAP, the registries' own structured answer. Public WHOIS is not
 * used: for some zones (`.ai` among them) it returns the date the zone was created, not the
 * domain, and an audit that says «домену 30 лет» about a month-old site is worse than silence.
 */
export async function probeDomainAge(
  host: string,
  fetcher: RdapFetcher,
  now: Date = new Date(),
): Promise<DomainReport> {
  const budget = probeBudgets.rdap;
  if (budget.maxRequests < 2) return unknown('probe_disabled');
  if (!isPublicName(host)) return unknown('not_a_public_domain');
  const deadline = Date.now() + budget.wallClockMs;
  let requests = 0;

  try {
    const bootstrap = await fetcher(BOOTSTRAP_URL);
    requests += 1;
    if (bootstrap.status !== 200) return unknown('rdap_bootstrap_unavailable');
    const services = (JSON.parse(bootstrap.body) as Bootstrap).services ?? [];

    for (const name of candidatesOf(host)) {
      const tld = name.split('.').pop()!;
      const base = services.find(([tlds]) => tlds.includes(tld))?.[1][0];
      if (base === undefined) return unknown('rdap_zone_not_served');
      if (requests >= budget.maxRequests || Date.now() >= deadline) {
        return unknown('PROBE_BUDGET_EXHAUSTED');
      }
      const response = await fetcher(`${base.replace(/\/?$/, '/')}domain/${name}`);
      requests += 1;
      if (response.status === 404) continue;
      if (response.status !== 200) return unknown(`rdap_http_${response.status}`);

      const domain = JSON.parse(response.body) as RdapDomain;
      const registered = eventDate(domain, 'registration');
      const registeredMs = registered === null ? Number.NaN : Date.parse(registered);
      return {
        checked: true,
        registered_at: registered,
        age_days: Number.isNaN(registeredMs)
          ? null
          : Math.max(0, Math.floor((now.getTime() - registeredMs) / 86_400_000)),
        registrar: registrarOf(domain),
        expires_at: eventDate(domain, 'expiration'),
        source: 'rdap',
        reason_code: registered === null ? 'rdap_no_registration_event' : null,
      };
    }
    return unknown('rdap_domain_not_found');
  } catch (error) {
    return unknown(AppError.from(error).code);
  }
}
