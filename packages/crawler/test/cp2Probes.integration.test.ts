import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyExternalLinks } from '../src/externalLinks.js';
import { hostVariantsOf, probeHostVariants } from '../src/hostVariants.js';
import { probeTls } from '../src/tls.js';
import { probeTrailingSlash, trailingSlashVariantOf } from '../src/urlVariants.js';
import { selfSignedCertificate } from './selfSignedCertificate.js';

let server: http.Server;
let origin: string;
const requests: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    requests.push(url);

    if (url === '/ok') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html></html>');
      return;
    }
    if (url === '/moved') {
      res.writeHead(301, { location: '/ok' });
      res.end();
      return;
    }
    if (url === '/gone') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (url === '/boom') {
      res.writeHead(500);
      res.end();
      return;
    }
    if (url === '/redir/') {
      res.writeHead(301, { location: '/redir' });
      res.end();
      return;
    }
    if (url === '/canon/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<html><head><link rel="canonical" href="/canon"></head></html>`);
      return;
    }
    if (url === '/missing/') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (url === '/slow') {
      // Never answered: the probe must give up and record `unverified`, not "broken".
      return;
    }
    if (url === '/loop-a') {
      res.writeHead(302, { location: '/loop-b' });
      res.end();
      return;
    }
    if (url === '/loop-b') {
      res.writeHead(302, { location: '/loop-a' });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html></html>');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('external link verification', () => {
  it('separates reachable, redirecting and broken links', async () => {
    const report = await verifyExternalLinks(
      [
        { url: `${origin}/ok`, from: `${origin}/` },
        { url: `${origin}/moved`, from: `${origin}/` },
        { url: `${origin}/gone`, from: `${origin}/` },
        { url: `${origin}/boom`, from: `${origin}/` },
      ],
      { allowPrivateTargets: true },
    );

    const byUrl = new Map(report.records.map((record) => [record.url, record.state]));
    expect(byUrl.get(`${origin}/ok`)).toBe('ok');
    expect(byUrl.get(`${origin}/moved`)).toBe('redirect');
    expect(byUrl.get(`${origin}/gone`)).toBe('client_error');
    expect(byUrl.get(`${origin}/boom`)).toBe('server_error');
    expect(report.broken).toBe(2);
    expect(report.unique_urls).toBe(4);
  });

  it('records a timeout as unverified rather than as broken', async () => {
    // The probe's own budget owns the timeout, so an unanswered request ends the same way
    // whatever the caller asks for.
    const report = await verifyExternalLinks([{ url: `${origin}/slow`, from: `${origin}/` }], {
      allowPrivateTargets: true,
    });
    expect(report.records[0]!.state).toBe('unverified');
    expect(report.broken).toBe(0);
    expect(report.unverified).toBe(1);
  });

  it('stays inside its request budget', async () => {
    const many = Array.from({ length: 80 }, (_, index) => ({
      url: `${origin}/ok?i=${index}`,
      from: `${origin}/`,
    }));
    const report = await verifyExternalLinks(many, { allowPrivateTargets: true });
    expect(report.unique_urls).toBe(80);
    expect(report.checked).toBeLessThanOrEqual(report.budget);
    expect(report.checked).toBe(25);
  });

  it('remembers which pages linked to a URL', async () => {
    const report = await verifyExternalLinks(
      [
        { url: `${origin}/ok`, from: `${origin}/a` },
        { url: `${origin}/ok`, from: `${origin}/b` },
      ],
      { allowPrivateTargets: true },
    );
    expect(report.records[0]!.linked_from).toEqual([`${origin}/a`, `${origin}/b`]);
  });
});

describe('host variants', () => {
  it('checks only the known canonical variants', () => {
    expect(hostVariantsOf('https://www.example.com/some/path')).toEqual([
      'https://example.com/',
      'http://example.com/',
      'https://www.example.com/',
      'http://www.example.com/',
    ]);
  });

  it('reports what each variant answered without failing on the unreachable ones', async () => {
    const report = await probeHostVariants(`${origin}/`, { allowPrivateTargets: true });
    expect(report.checked).toBe(true);
    expect(report.variants.length).toBeGreaterThan(0);
    // 127.0.0.1 has no `www.` counterpart, so those variants stay honestly unverified.
    expect(report.variants.some((variant) => variant.state === 'unverified')).toBe(true);
  });
});

describe('trailing slash variants', () => {
  it('toggles the slash and leaves the root and query URLs alone', () => {
    expect(trailingSlashVariantOf('https://example.com/a')).toBe('https://example.com/a/');
    expect(trailingSlashVariantOf('https://example.com/a/')).toBe('https://example.com/a');
    expect(trailingSlashVariantOf('https://example.com/')).toBeNull();
    expect(trailingSlashVariantOf('https://example.com/a?x=1')).toBeNull();
  });

  it('tells a redirect, a canonical twin, a duplicate and a 404 apart', async () => {
    const report = await probeTrailingSlash(
      [`${origin}/redir`, `${origin}/canon`, `${origin}/dup`],
      { allowPrivateTargets: true },
    );
    const states = new Map(report.samples.map((sample) => [sample.url, sample.state]));
    expect(states.get(`${origin}/redir`)).toBe('redirects_to_original');
    expect(states.get(`${origin}/canon`)).toBe('serves_200_canonical_to_original');
    expect(states.get(`${origin}/dup`)).toBe('serves_200_duplicate');
    expect(report.duplicates).toBe(1);

    const missing = await probeTrailingSlash([`${origin}/missing`], { allowPrivateTargets: true });
    expect(missing.samples[0]?.state).toBe('not_found');
  });

  it('stays inside its request budget', async () => {
    const report = await probeTrailingSlash(
      Array.from({ length: 10 }, (_, index) => `${origin}/p${index}`),
      { allowPrivateTargets: true },
    );
    expect(report.samples.length).toBe(report.budget);
  });
});

describe('TLS probe', () => {
  it('reports an unreachable host as unknown instead of as a failure', async () => {
    const report = await probeTls('127.0.0.1', { allowPrivateTargets: true, port: 1 });
    expect(report.checked).toBe(true);
    expect(report.valid).toBeNull();
    expect(report.error_code).not.toBeNull();
  });

  it('reads a certificate from a live TLS endpoint', async () => {
    const { cert, key } = selfSignedCertificate();
    const tlsServer = https.createServer({ cert, key }, (_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => tlsServer.listen(0, '127.0.0.1', resolve));
    const port = (tlsServer.address() as AddressInfo).port;

    try {
      const report = await probeTls('127.0.0.1', { allowPrivateTargets: true, port });
      expect(report.checked).toBe(true);
      // A self-signed certificate must be reported as invalid, not silently accepted.
      expect(report.valid).toBe(false);
      expect(report.valid_to).not.toBeNull();
      expect(report.protocol).toMatch(/^TLSv/);
    } finally {
      await new Promise<void>((resolve) => tlsServer.close(() => resolve()));
    }
  });

  it('refuses a blocked host without opening a socket', async () => {
    const report = await probeTls('127.0.0.1', { allowPrivateTargets: false });
    expect(report.valid).toBeNull();
    expect(report.error_code).toBe('URL_HOST_BLOCKED');
  });
});
