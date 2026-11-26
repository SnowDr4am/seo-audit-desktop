import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { nullLogger } from '@scanner/shared';
import { createCruxFieldProvider, parseCruxRecord } from '../src/performance/crux.js';

const fixture = JSON.parse(
  fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'crux-url-record.json'),
    'utf8',
  ),
) as unknown;

/** Every call in this file answers from a fixture; nothing reaches the network. */
const fakeFetch = (status: number, body: unknown, seen: RequestInit[] = []): typeof fetch =>
  (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(init ?? {});
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;

describe('CrUX field provider (fixtures only)', () => {
  it('reads p75 per metric, the scope and the collection period', () => {
    const answer = parseCruxRecord(fixture);

    expect(answer.state).toBe('ok');
    if (answer.state !== 'ok') return;
    expect(answer.record.scope).toBe('url');
    expect(answer.record.formFactor).toBe('PHONE');
    expect(answer.record.collectionPeriod).toEqual({
      firstDate: '2026-08-14',
      lastDate: '2026-09-10',
    });
    expect(answer.record.p75).toEqual({ lcp: 3120, inp: 240, cls: 0.31, ttfb: 910, fcp: 1900 });
  });

  it('treats a 404 as "no field data", not as a failure', async () => {
    const field = createCruxFieldProvider({
      apiKey: 'test-key',
      logger: nullLogger,
      fetchImpl: fakeFetch(404, { error: { code: 404, status: 'NOT_FOUND' } }),
    });

    expect(await field.query({ origin: 'https://example.com' })).toEqual({ state: 'no_data' });
    expect(field.usage()).toMatchObject({ requests: 1, failures: 0 });
  });

  it('sends the key in a header, never in the URL', async () => {
    const seen: RequestInit[] = [];
    const field = createCruxFieldProvider({
      apiKey: 'test-key',
      logger: nullLogger,
      fetchImpl: fakeFetch(200, fixture, seen),
    });

    await field.query({ url: 'https://example.com/' });
    expect((seen[0]?.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-key');
    expect(JSON.parse(String(seen[0]?.body))).toEqual({
      url: 'https://example.com/',
      formFactor: 'PHONE',
    });
  });
});
