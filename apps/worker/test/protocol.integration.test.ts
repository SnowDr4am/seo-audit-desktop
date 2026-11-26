import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const workerBundle = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../dist/worker.cjs',
);

let child: ChildProcessWithoutNullStreams;
let dataDir: string;
let resultDir: string;
let server: http.Server;
let origin: string;
let nextId = 1;

const pending = new Map<string, (message: Record<string, unknown>) => void>();
const events: { event: string; payload: unknown }[] = [];

const call = (method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
  const id = String(nextId++);
  return new Promise((resolve, reject) => {
    pending.set(id, (message) => {
      if (message['ok'] === true) resolve(message['result']);
      else reject(message['error']);
    });
    child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
  });
};

beforeAll(async () => {
  if (!fs.existsSync(workerBundle)) {
    throw new Error('run `pnpm --filter @scanner/worker run build` before this test');
  }

  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html><head><title>Воркер</title></head><body><h1>Проверка</h1></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-worker-'));
  resultDir = path.join(dataDir, 'result');
  child = spawn(
    process.execPath,
    [workerBundle, '--data-dir', dataDir, '--result-dir', resultDir, '--allow-private-targets'],
    {
      stdio: ['pipe', 'pipe', 'pipe'],
      /**
       * The worker loads the repository `.env` when it finds one, which on a developer
       * machine means this test used to run a full audit against the live Yandex and OpenRouter
       * APIs — 145 seconds of paid calls to prove that NDJSON goes over a pipe. What is
       * under test here is the protocol: the framing, the error mapping, the progress
       * events, the in-memory result and the PDF export. None of that needs a provider, and
       * the deterministic stages exercise every one of those paths.
       *
       * So the child is given an environment with no credentials in it. The provider stages
       * then record themselves as `skipped`, which keeps the stage list — the thing this
       * test actually asserts on — exactly as long as it is in production.
       */
      env: {
        ...process.env,
        SCANNER_NO_DOTENV: '1',
        OPENROUTER_API_KEY: '',
        YANDEX_SEARCH_API_KEY: '',
        CRUX_API_KEY: '',
        GSC_OAUTH_CLIENT_ID: '',
        YANDEX_WEBMASTER_CLIENT_ID: '',
      },
    },
  ) as ChildProcessWithoutNullStreams;

  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line) as Record<string, unknown>;
    const id = message['id'];
    if (typeof id === 'string') {
      pending.get(id)?.(message);
      pending.delete(id);
      return;
    }
    events.push({ event: String(message['event']), payload: message['payload'] });
  });

});

afterAll(async () => {
  child.kill();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('worker NDJSON protocol over stdio', () => {
  it('announces itself and answers a ping', async () => {
    await expect
      .poll(() => events.some((entry) => entry.event === 'worker:ready'), { timeout: 4000 })
      .toBe(true);

    const pong = (await call('worker.ping')) as { protocol: number; dataDir: string };
    expect(pong.protocol).toBe(1);
    expect(pong.dataDir).toBe(dataDir);
  });

  it('reports the analyst model as not configured without a live call', async () => {
    const check = (await call('llm.check')) as {
      configured: boolean;
      available: boolean;
      reason: string;
      model: string;
    };
    expect(check.configured).toBe(false);
    expect(check.available).toBe(false);
    expect(check.reason).toBe('not_configured');
    // Even with no key, the name of the model that would be used is reported for the warning.
    expect(check.model).not.toBe('');
  });

  it('lists all three choices and checks each independently over IPC', async () => {
    const catalogue = (await call('llm.models')) as { models: { modelId: string }[] };
    expect(catalogue.models.map((model) => model.modelId)).toEqual([
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-opus-5.5',
      'google/gemini-3.1-pro-preview',
    ]);
    const checks = await Promise.all(
      catalogue.models.map(({ modelId }) => call('llm.check', { modelId })),
    );
    for (const [index, check] of checks.entries()) {
      expect(check).toMatchObject({
        modelId: catalogue.models[index]!.modelId,
        available: false,
        reason: 'not_configured',
      });
    }
    await expect(call('audit.run', { url: origin, modelId: 'unsupported' })).rejects.toMatchObject({
      code: 'PROVIDER_MODEL_UNAVAILABLE',
    });
  });

  it('saves credentials and applies them without a restart', async () => {
    const before = (await call('settings.get')) as {
      settings: Record<string, unknown>;
      effective: { analyst: boolean };
    };
    expect(before.effective.analyst).toBe(false);

    const saved = (await call('settings.save', {
      settings: { openrouterApiKey: 'test-openrouter', yandexFolderId: '  b1g  ' },
    })) as { settings: Record<string, unknown>; effective: { analyst: boolean } };
    expect(saved.settings['openrouterApiKey']).toBe('test-openrouter');
    expect(saved.settings['yandexFolderId']).toBe('b1g');
    // reloadCredentials ran, so the analyst is now configured for the next audit.
    expect(saved.effective.analyst).toBe(true);

    const after = (await call('settings.get')) as { settings: Record<string, unknown> };
    expect(after.settings['openrouterApiKey']).toBe('test-openrouter');
    // Encrypted in the database, keyed by a file — never a plaintext settings.json.
    expect(fs.existsSync(path.join(dataDir, 'secret.key'))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'settings.json'))).toBe(false);
    // Restore the offline setup before running an audit later in this file.
    await call('settings.save', { settings: {} });
  });

  it('answers an unknown method with an error rather than crashing', async () => {
    await expect(call('nope.nothing')).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    await expect(call('worker.ping')).resolves.toBeTruthy();
  });

  it('reports a rejected URL as a typed error', async () => {
    await expect(call('audit.run', { url: 'file:///etc/passwd' })).rejects.toMatchObject({
      code: 'URL_SCHEME_NOT_ALLOWED',
    });
  });

  it('runs without provider keys, emits progress, keeps only the PDF and exposes no history', async () => {
    const outcome = (await call('audit.run', { url: origin })) as {
      auditId: string;
      pdfPath: string | null;
      result: { page_inventory: { pages: { raw: { title: string } | null }[] } };
      stages: { stage: string; status: string }[];
    };

    expect(events.filter((entry) => entry.event === 'audit:progress').length).toBeGreaterThan(3);
    expect(outcome.pdfPath).not.toBeNull();
    expect(fs.existsSync(outcome.pdfPath as string)).toBe(true);
    expect(path.dirname(outcome.pdfPath as string)).toBe(resultDir);
    expect(outcome.result.page_inventory.pages[0]?.raw?.title).toBe('Воркер');
    // CP3 added the search stages between TECHNICAL and REPORT, CP4 three more, CP5 the
    // analyst, R2 the two extra mapping/scoring passes, R6 the content stage, then the index check.
    expect(outcome.stages).toHaveLength(24);
    // Every stage that needs a provider is skipped, and every stage that does not is run —
    // which is what makes the run short enough to be a test rather than an errand.
    const skipped = outcome.stages.filter((record) => record.status === 'skipped');
    expect(skipped.map((record) => record.stage)).toContain('WORDSTAT_EXPANSION');
    await expect(call('audit.list')).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    await expect(call('audit.get', { auditId: outcome.auditId })).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
    expect(fs.existsSync(path.join(dataDir, 'audits'))).toBe(false);
    // Chromium starts twice — the rendered sample and the lab measurement — and renders the
    // PDF once. That is the floor, and 60s is several times it.
  }, 60_000);

  it('copies a generated PDF without retaining the audit data', async () => {
    const files = fs.readdirSync(resultDir).filter((file) => file.endsWith('.pdf'));
    const auditId = files[0]!.replace(/\.pdf$/, '');
    const destination = path.join(dataDir, 'exported.pdf');
    const exported = (await call('report.export', { auditId, destinationPath: destination })) as {
      pdfPath: string;
    };

    expect(exported.pdfPath).toBe(destination);
    expect(fs.readFileSync(destination).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
