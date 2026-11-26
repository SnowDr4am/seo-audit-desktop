import { describe, expect, it } from 'vitest';
import { probeLlmsTxt, type LlmsTxtFetcher } from '../src/llmsTxt.js';

const answer =
  (status: number, contentType: string | null, body: string): LlmsTxtFetcher =>
  async () => ({ status, contentType, body });

describe('llms.txt probe', () => {
  it('finds a text file at the root of the site', async () => {
    const asked: string[] = [];
    const report = await probeLlmsTxt('https://www.example.com/ru/', async (url) => {
      asked.push(url);
      return { status: 200, contentType: 'text/plain; charset=utf-8', body: '# Lumee\n' };
    });
    expect(asked).toEqual(['https://www.example.com/llms.txt']);
    expect(report).toMatchObject({ checked: true, state: 'present', status: 200, bytes: 8 });
  });

  it('calls a 404 missing', async () => {
    const report = await probeLlmsTxt('https://example.com/', answer(404, 'text/html', 'Not found'));
    expect(report).toMatchObject({ checked: true, state: 'missing', reason_code: 'not_found' });
  });

  it('does not take the HTML shell an SPA serves for every path for the file', async () => {
    const report = await probeLlmsTxt(
      'https://example.com/',
      answer(200, 'text/html', '<!doctype html><html><body><div id="root"></div></body></html>'),
    );
    expect(report).toMatchObject({ state: 'missing', reason_code: 'html_served' });
  });

  it('says nothing about a server error', async () => {
    const report = await probeLlmsTxt('https://example.com/', answer(503, 'text/html', ''));
    expect(report).toMatchObject({ checked: true, state: 'unknown', reason_code: 'http_503' });
  });

  it('never asks a local fixture host', async () => {
    let called = false;
    const report = await probeLlmsTxt('http://127.0.0.1:4000/', async () => {
      called = true;
      return { status: 404, contentType: null, body: '' };
    });
    expect(called).toBe(false);
    expect(report).toMatchObject({ checked: false, reason_code: 'not_a_public_domain' });
  });
});
