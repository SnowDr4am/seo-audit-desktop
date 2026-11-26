import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { safeFetch, type SafeFetchLimits } from '../src/net/safeFetch.js';

const limits: SafeFetchLimits = {
  maxResponseBytes: 64 * 1024,
  maxDecompressedBytes: 128 * 1024,
  maxCompressionRatio: 100,
  maxRedirects: 3,
  requestTimeoutMs: 5_000,
};

// The fixture server is on loopback, which the guard blocks by design — the explicit
// opt-in from SECURITY.md § 2.5 is what makes a deterministic local test possible.
const fetchOptions = { limits, userAgent: 'test-agent', allowPrivateTargets: true };

let server: http.Server;
let origin: string;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? '/';

    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>ok</title><h1>Заголовок</h1>');
      return;
    }
    if (url === '/hop1') {
      res.writeHead(301, { location: '/hop2' });
      res.end();
      return;
    }
    if (url === '/hop2') {
      res.writeHead(302, { location: '/' });
      res.end();
      return;
    }
    if (url === '/loop') {
      res.writeHead(302, { location: '/loop' });
      res.end();
      return;
    }
    // A chain that never repeats a URL, so only the hop budget can end it.
    const chain = /^\/chain\/(\d+)$/.exec(url ?? '');
    if (chain !== null) {
      res.writeHead(302, { location: `/chain/${Number(chain[1]) + 1}` });
      res.end();
      return;
    }
    if (url === '/gzip') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-encoding': 'gzip',
      });
      res.end(gzipSync(Buffer.from('<title>сжато</title>')));
      return;
    }
    if (url === '/huge') {
      // Chunked, so there is no content-length at all: the cap has to work off the bytes
      // actually read from the socket.
      res.writeHead(200, { 'content-type': 'text/html' });
      const chunk = Buffer.alloc(16 * 1024, 'a');
      for (let i = 0; i < 32; i += 1) res.write(chunk);
      res.end();
      return;
    }
    if (url === '/cp1251') {
      res.writeHead(200, { 'content-type': 'text/html; charset=windows-1251' });
      res.end(Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2])); // "Привет" in windows-1251
      return;
    }
    if (url === '/notfound') {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('missing');
      return;
    }

    res.writeHead(500);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('safeFetch against a local fixture server', () => {
  it('returns status, body and timing for a plain response', async () => {
    const response = await safeFetch(`${origin}/`, fetchOptions);
    expect(response.status).toBe(200);
    expect(response.body).toContain('Заголовок');
    expect(response.finalUrl).toBe(`${origin}/`);
    expect(response.redirectChain).toEqual([]);
    expect(response.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('follows redirects manually and records the chain', async () => {
    const response = await safeFetch(`${origin}/hop1`, fetchOptions);
    expect(response.status).toBe(200);
    expect(response.finalUrl).toBe(`${origin}/`);
    expect(response.redirectChain).toEqual([
      { url: `${origin}/hop1`, status: 301 },
      { url: `${origin}/hop2`, status: 302 },
    ]);
  });

  // Two different failures, and the difference is whose fault it is: a chain that returns to a
  // URL it already visited can never resolve however high the hop limit is, while a chain that
  // keeps going is only ever stopped by our own budget.
  it('names a redirect that returns to a URL it already visited a loop', async () => {
    await expect(safeFetch(`${origin}/loop`, fetchOptions)).rejects.toMatchObject({
      code: 'REDIRECT_LOOP',
    });
  });

  it('stops a non-repeating redirect chain at the configured limit', async () => {
    await expect(safeFetch(`${origin}/chain/1`, fetchOptions)).rejects.toMatchObject({
      code: 'REDIRECT_LIMIT_EXCEEDED',
    });
  });

  it('decompresses gzip responses', async () => {
    const response = await safeFetch(`${origin}/gzip`, fetchOptions);
    expect(response.body).toContain('сжато');
  });

  it('caps the body at the byte limit set for the crawler', async () => {
    const response = await safeFetch(`${origin}/huge`, fetchOptions);
    expect(response.truncated).toBe(true);
    expect(response.bytesRead).toBeLessThanOrEqual(limits.maxResponseBytes + 65_536);
  });

  it('decodes a non-UTF-8 charset declared in the response header', async () => {
    const response = await safeFetch(`${origin}/cp1251`, fetchOptions);
    expect(response.body).toBe('Привет');
  });

  it('returns non-2xx responses instead of throwing — the status is itself a finding', async () => {
    const response = await safeFetch(`${origin}/notfound`, fetchOptions);
    expect(response.status).toBe(404);
  });

  it('refuses a loopback target when the private-target opt-in is off', async () => {
    await expect(
      safeFetch(`${origin}/`, { limits, userAgent: 'test-agent' }),
    ).rejects.toMatchObject({ code: 'URL_ADDRESS_BLOCKED' });
  });
});
