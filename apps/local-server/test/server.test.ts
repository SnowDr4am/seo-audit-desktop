import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { signTicket, verifyTicket } from '../src/security.mjs';
import { createShellServer } from '../src/server.mjs';
import { WorkerClient } from '../src/worker.mjs';

const TOKEN = 'a'.repeat(64);
const AUDIT = '01K5Y0Z8Q2W3E4R5T6Y7V8A9B0';
const OTHER = '01K5Y0Z8Q2W3E4R5T6Y7V8A9B1';

// A worker speaking the real NDJSON protocol (apps/worker/src/server.ts), with a few methods of its own.
const FAKE_WORKER = `
const fs = require('fs'); const path = require('path'); const readline = require('readline');
const dataDir = process.argv[process.argv.indexOf('--data-dir') + 1];
const resultDir = process.argv[process.argv.indexOf('--result-dir') + 1];
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'test.echo') return send({ id, ok: true, result: params });
  if (method === 'test.fail') return send({ id, ok: false, error: { code: 'AUDIT_NOT_FOUND', message: 'nope' } });
  if (method === 'test.emit') { send({ event: 'audit:progress', payload: { percent: 42 } }); return send({ id, ok: true, result: null }); }
  if (method === 'test.crash') process.exit(3);
  if (method === 'report.export') {
    if (params.auditId === '${OTHER}') return send({ id, ok: true, result: { pdfPath: path.join(dataDir, 'elsewhere.pdf') } });
    fs.mkdirSync(resultDir, { recursive: true });
    const file = path.join(resultDir, params.auditId + '.pdf');
    fs.writeFileSync(file, '%PDF-1.4 test');
    return send({ id, ok: true, result: { pdfPath: file } });
  }
  send({ id, ok: false, error: { code: 'INTERNAL_ERROR', message: 'Unknown method ' + method } });
});
process.stdin.on('end', () => process.exit(0));
`;

let dir: string;
let dataDir: string;
let uiDir: string;
let resultDir: string;
let worker: WorkerClient;
let shell: ReturnType<typeof createShellServer>;
let port: number;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-server-'));
  dataDir = path.join(dir, 'data');
  uiDir = path.join(dir, 'ui');
  resultDir = path.join(dir, 'result');
  fs.mkdirSync(resultDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'audits'), { recursive: true });
  fs.mkdirSync(path.join(uiDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(uiDir, 'index.html'), '<!doctype html><title>Scanner</title>');
  fs.writeFileSync(path.join(uiDir, 'assets', 'app.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(dataDir, 'elsewhere.pdf'), '%PDF-1.4 outside');
  const script = path.join(dir, 'worker.cjs');
  fs.writeFileSync(script, FAKE_WORKER);
  worker = new WorkerClient({
    command: process.execPath,
    args: [script, '--data-dir', dataDir, '--result-dir', resultDir],
    cwd: dir,
    env: process.env,
    onEvent: (name: string, payload: unknown) => shell.broadcast(name, payload),
  });
  shell = createShellServer({
    port: 0,
    token: TOKEN,
    instance: 'launch-1',
    worker,
    uiDir,
    resultDir,
  });
  port = await shell.listen();
});

afterEach(async () => {
  await shell.close();
  await worker.stop(2000);
  fs.rmSync(dir, { recursive: true, force: true });
});

type Reply = { status: number; headers: http.IncomingHttpHeaders; body: string };

function call(
  method: string,
  pathname: string,
  { headers = {}, body }: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: pathname,
        headers: { Host: `127.0.0.1:${port}`, ...headers },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (text += chunk));
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text }),
        );
      },
    );
    request.on('error', reject);
    if (body !== undefined) {
      request.setHeader('Content-Type', 'application/json');
      request.end(JSON.stringify(body));
    } else request.end();
  });
}

const auth = { Authorization: `Bearer ${TOKEN}` };
const rpc = (method: string, params: unknown = {}, headers: Record<string, string> = auth) =>
  call('POST', '/api/worker', { headers, body: { method, params } });

describe('who may talk to the local server', () => {
  it('refuses a foreign Host — DNS rebinding — even with the token', async () => {
    const reply = await call('GET', '/api/health', {
      headers: { ...auth, Host: `evil.example:${port}` },
    });
    expect(reply.status).toBe(421);
    expect((await call('GET', '/', { headers: { Host: 'evil.example' } })).status).toBe(421);
  });

  it('refuses a foreign or null Origin, and a cross-site fetch', async () => {
    expect((await rpc('test.echo', {}, { ...auth, Origin: 'https://evil.example' })).status).toBe(
      403,
    );
    expect((await rpc('test.echo', {}, { ...auth, Origin: 'null' })).status).toBe(403);
    expect(
      (await rpc('test.echo', {}, { ...auth, Origin: `http://127.0.0.1:${port + 1}` })).status,
    ).toBe(403);
    expect((await rpc('test.echo', {}, { ...auth, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(
      403,
    );
    expect(
      (await rpc('test.echo', { a: 1 }, { ...auth, Origin: `http://localhost:${port}` })).status,
    ).toBe(200);
  });

  it('answers the API only to this launch token', async () => {
    expect((await call('GET', '/api/health')).status).toBe(401);
    expect(
      (await call('GET', '/api/health', { headers: { Authorization: `Bearer ${'b'.repeat(64)}` } }))
        .status,
    ).toBe(401);
    expect((await rpc('test.echo', {}, {})).status).toBe(401);
    const health = await call('GET', '/api/health', { headers: auth });
    expect(JSON.parse(health.body)).toMatchObject({ instance: 'launch-1' });
  });

  it('hands the token for a one-time code, once', async () => {
    const code = shell.issueCode();
    const first = await call('POST', '/api/session', {
      body: { code },
      headers: { Origin: `http://127.0.0.1:${port}` },
    });
    expect(JSON.parse(first.body)).toEqual({ token: TOKEN });
    expect((await call('POST', '/api/session', { body: { code } })).status).toBe(401);
    expect((await call('POST', '/api/session', { body: { code: 'guess' } })).status).toBe(401);
    const stolen = shell.issueCode();
    expect(
      (
        await call('POST', '/api/session', {
          body: { code: stolen },
          headers: { Origin: 'https://evil.example' },
        })
      ).status,
    ).toBe(403);
  });
});

describe('the worker bridge', () => {
  it('passes requests and the worker answers through, errors included', async () => {
    expect(JSON.parse((await rpc('test.echo', { url: 'https://example.com' })).body)).toEqual({
      ok: true,
      result: { url: 'https://example.com' },
    });
    expect(JSON.parse((await rpc('test.fail')).body)).toEqual({
      ok: false,
      error: { code: 'AUDIT_NOT_FOUND', message: 'nope' },
    });
    expect(
      (await call('POST', '/api/worker', { headers: auth, body: { method: '../x', params: {} } }))
        .status,
    ).toBe(400);
  });

  it('keeps writing a report anywhere on disk off the bridge, as the Tauri shell does', async () => {
    const reply = await rpc('report.export', {
      auditId: AUDIT,
      destinationPath: path.join(dir, 'out.pdf'),
    });
    expect(reply.status).toBe(403);
    expect(fs.existsSync(path.join(dir, 'out.pdf'))).toBe(false);
  });

  it('reports a worker that died instead of hanging, and starts a new one', async () => {
    expect(JSON.parse((await rpc('test.crash')).body)).toMatchObject({
      ok: false,
      error: { message: 'worker closed the connection' },
    });
    expect(JSON.parse((await rpc('test.echo', { again: true })).body)).toEqual({
      ok: true,
      result: { again: true },
    });
  });

  it('streams worker events to the page', async () => {
    const received = new Promise<string>((resolve, reject) => {
      const request = http.get(
        { host: '127.0.0.1', port, path: '/api/events', headers: auth },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            text += chunk;
            if (text.includes('event: audit:progress')) {
              request.destroy();
              resolve(text);
            }
          });
        },
      );
      request.on('error', (error) =>
        error.message.includes('socket hang up') ? undefined : reject(error),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await rpc('test.emit');
    expect(await received).toContain('data: {"percent":42}');
  });

  it('counts the open pages, so the launcher can stop once the last tab is closed', async () => {
    const viewers = async () =>
      JSON.parse((await call('GET', '/api/health', { headers: auth })).body).viewers;
    expect(await viewers()).toBe(0);
    const request = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: auth });
    request.on('error', () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await viewers()).toBe(1);
    request.destroy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await viewers()).toBe(0);
  });
});

describe('report PDFs', () => {
  it('are opened by a signed link to that one report, inline or as a download', async () => {
    const link = JSON.parse(
      (await call('POST', `/api/report/${AUDIT}/link`, { headers: auth, body: {} })).body,
    );
    expect(link.ok).toBe(true);
    const inline = await call('GET', link.result.url);
    expect(inline.status).toBe(200);
    expect(inline.headers['content-type']).toBe('application/pdf');
    expect(inline.headers['content-disposition']).toMatch(/^inline/);
    expect(inline.body).toBe('%PDF-1.4 test');
    const download = await call('GET', `${link.result.url}&download=1`);
    expect(download.headers['content-disposition']).toMatch(/^attachment/);
  });

  it('are refused without a valid ticket, with a ticket of another report, or an expired one', async () => {
    await call('POST', `/api/report/${AUDIT}/link`, { headers: auth, body: {} });
    expect((await call('GET', `/api/report/${AUDIT}.pdf`, { headers: auth })).status).toBe(403);
    const forOther = signTicket(TOKEN, OTHER);
    expect((await call('GET', `/api/report/${AUDIT}.pdf?ticket=${forOther}`)).status).toBe(403);
    const expired = signTicket(TOKEN, AUDIT, Date.now() - 2 * 60 * 60 * 1000);
    expect((await call('GET', `/api/report/${AUDIT}.pdf?ticket=${expired}`)).status).toBe(403);
    const forged = signTicket('c'.repeat(64), AUDIT);
    expect((await call('GET', `/api/report/${AUDIT}.pdf?ticket=${forged}`)).status).toBe(403);
    expect(verifyTicket(TOKEN, AUDIT, signTicket(TOKEN, AUDIT))).toBe(true);
  });

  it('never come from outside the result directory', async () => {
    // The worker names a file outside: no link.
    const outside = JSON.parse(
      (await call('POST', `/api/report/${OTHER}/link`, { headers: auth, body: {} })).body,
    );
    expect(outside.ok).toBe(false);
    const ticket = signTicket(TOKEN, OTHER);
    // Only audit ids name a report.
    expect((await call('GET', `/api/report/..%2F..%2Fsecret.pdf?ticket=${ticket}`)).status).toBe(
      404,
    );
    expect(
      (await call('POST', '/api/report/..%2Fx/link', { headers: auth, body: {} })).status,
    ).toBe(404);
  });

  it('does not serve a report symlink pointing outside the result directory', async ({ skip }) => {
    try {
      fs.symlinkSync(path.join(dataDir, 'elsewhere.pdf'), path.join(resultDir, `${OTHER}.pdf`));
    } catch (error) {
      if (process.platform === 'win32' && (error as NodeJS.ErrnoException).code === 'EPERM') {
        skip(true, 'Creating file symlinks requires Windows Developer Mode or elevation');
        return;
      }
      throw error;
    }
    const ticket = signTicket(TOKEN, OTHER);
    expect((await call('GET', `/api/report/${OTHER}.pdf?ticket=${ticket}`)).status).toBe(404);
  });
});

describe('the UI', () => {
  it('is served with its security policy, and one page for any route', async () => {
    const index = await call('GET', '/');
    expect(index.status).toBe(200);
    expect(index.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(index.headers['x-frame-options']).toBe('DENY');
    expect((await call('GET', '/audits/123')).body).toContain('<title>Scanner</title>');
    expect((await call('GET', '/assets/app.js')).body).toBe('console.log(1)');
    expect((await call('GET', '/assets/missing.js')).status).toBe(404);
  });

  it('never serves a file outside its directory', async () => {
    for (const probe of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/..%5csecret.txt',
    ]) {
      const reply = await call('GET', probe);
      expect(reply.body).not.toBe('secret');
    }
  });
});
