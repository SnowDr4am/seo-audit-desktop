import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppPaths, resolveAppDataDir } from '@scanner/shared';
import { createPlaywrightLabProvider } from '../src/performance.js';

const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;
const chromium = fs.existsSync(browsersDir) && fs.readdirSync(browsersDir).length > 0;

let server: http.Server;
let origin: string;

const SCRIPT = `/* ${'x'.repeat(60_000)} */ setTimeout(() => {
  const banner = document.createElement('div');
  banner.style.height = '240px';
  banner.textContent = 'Баннер, вставленный после загрузки';
  document.body.insertBefore(banner, document.body.firstChild);
}, 400);`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end(SCRIPT);
      return;
    }
    if (req.url === '/style.css') {
      res.writeHead(200, { 'content-type': 'text/css' });
      res.end(`body { font-family: sans-serif; } /* ${'y'.repeat(20_000)} */`);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<html><head><link rel="stylesheet" href="/style.css"></head><body>
      <h1>Страница для замера</h1>
      <p>${'Основной текст страницы, который станет самым крупным элементом. '.repeat(30)}</p>
      <script src="/app.js"></script></body></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe.skipIf(!chromium)('lab performance provider (local Chromium, no network)', () => {
  it('measures a throttled cold load and states the conditions it measured under', async () => {
    const lab = createPlaywrightLabProvider({
      browsersDir,
      allowPrivateTargets: true,
      navigationTimeoutMs: 30_000,
      settleMs: 3_000,
      maxSubresources: 50,
    });
    try {
      const run = await lab.measure(`${origin}/`);

      expect(run.status).toBe(200);
      expect(run.metrics.lcpMs).toBeGreaterThan(0);
      expect(run.metrics.fcpMs).toBeGreaterThan(0);
      expect(run.metrics.ttfbMs).toBeGreaterThan(0);
      // The banner pushes the text down after paint: a real, measured shift.
      expect(run.metrics.cls).toBeGreaterThan(0);
      expect(run.conditions.profile).toBe('mobile_slow_4g');
      expect(run.conditions.cpuSlowdown).toBe(4);

      const script = run.resources.find((row) => row.type === 'script');
      expect(script?.bytes).toBeGreaterThan(50_000);
      expect(run.renderBlocking.map((entry) => entry.url)).toContain(`${origin}/style.css`);
      // A page load has no interaction, so the lab result carries no INP at all.
      expect(Object.keys(run.metrics)).not.toContain('inpMs');
    } finally {
      await lab.close();
    }
  }, 60_000);
});
