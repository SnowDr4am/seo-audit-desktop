import { describe, expect, it } from 'vitest';
import { probeDomainAge, type RdapFetcher } from '../src/rdap.js';

const bootstrap = JSON.stringify({
  services: [[['com'], ['https://rdap.example.com/']]],
});

const domain = JSON.stringify({
  events: [
    { eventAction: 'registration', eventDate: '2026-08-07T10:00:00Z' },
    { eventAction: 'expiration', eventDate: '2028-08-07T10:00:00Z' },
  ],
  entities: [
    { roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Example Registrar']]] },
  ],
});

const fetcherOf =
  (routes: Record<string, { status: number; body: string }>): RdapFetcher =>
  async (url) =>
    routes[url] ?? { status: 404, body: '' };

describe('domain age via RDAP', () => {
  const now = new Date('2026-09-01T10:00:00Z');

  it('reads the registration date from the registry, not from WHOIS', async () => {
    const report = await probeDomainAge(
      'www.example.com',
      fetcherOf({
        'https://data.iana.org/rdap/dns.json': { status: 200, body: bootstrap },
        'https://rdap.example.com/domain/example.com': { status: 200, body: domain },
      }),
      now,
    );
    expect(report).toMatchObject({
      checked: true,
      source: 'rdap',
      registered_at: '2026-08-07T10:00:00Z',
      age_days: 25,
      registrar: 'Example Registrar',
      expires_at: '2028-08-07T10:00:00Z',
    });
  });

  it('stays unknown for a zone the bootstrap does not serve', async () => {
    const report = await probeDomainAge(
      'example.zz',
      fetcherOf({ 'https://data.iana.org/rdap/dns.json': { status: 200, body: bootstrap } }),
      now,
    );
    expect(report).toMatchObject({ checked: false, reason_code: 'rdap_zone_not_served' });
  });

  it('never looks up a local fixture host', async () => {
    let called = false;
    const report = await probeDomainAge('127.0.0.1', async () => {
      called = true;
      return { status: 200, body: bootstrap };
    });
    expect(called).toBe(false);
    expect(report.reason_code).toBe('not_a_public_domain');
  });
});
