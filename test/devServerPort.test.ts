import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  classifyPort,
  devServerPort,
  ensureDevPortAvailable,
  isOurDevServer,
} from '../scripts/lib/devServer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** High enough to stay clear of anything the developer's machine is likely to be running. */
const port = 34_217;

const holder = (
  overrides: Partial<{ pid: number; command: string | null; cwd: string | null }>,
) => ({
  pid: 4242,
  command: `node ${root}/node_modules/vite/bin/vite.js`,
  cwd: path.join(root, 'apps/desktop'),
  ...overrides,
});

describe('dev server port', () => {
  it('reads the port Tauri actually loads', () => {
    const conf = JSON.parse(
      fs.readFileSync(path.join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'),
    ) as { build: { devUrl: string } };

    expect(devServerPort()).toBe(Number(new URL(conf.build.devUrl).port));
  });

  it('matches the port vite.config.ts pins, so neither side can drift alone', () => {
    const config = fs.readFileSync(path.join(root, 'apps/desktop/vite.config.ts'), 'utf8');

    expect(config).toContain(`port: ${devServerPort()}`);
    expect(config).toContain('strictPort: true');
  });
});

describe('port holder classification', () => {
  it('treats an unheld port as free', () => {
    expect(classifyPort({ holders: [], viteResponds: false, shellRunning: false }).kind).toBe(
      'free',
    );
  });

  it('reports the app as running when our dev server answers and the shell is up', () => {
    const verdict = classifyPort({
      holders: [holder({})],
      viteResponds: true,
      shellRunning: true,
    });

    expect(verdict.kind).toBe('running');
  });

  it('treats our dev server as orphaned once the shell is gone', () => {
    const verdict = classifyPort({
      holders: [holder({})],
      viteResponds: true,
      shellRunning: false,
    });

    expect(verdict.kind).toBe('orphaned');
  });

  it('treats a dev server that no longer answers as orphaned', () => {
    const verdict = classifyPort({
      holders: [holder({})],
      viteResponds: false,
      shellRunning: true,
    });

    expect(verdict.kind).toBe('orphaned');
  });

  it('never claims a process from another checkout', () => {
    const outsider = holder({
      cwd: '/home/someone/other',
      command: 'node /home/someone/other/vite.js',
    });

    expect(isOurDevServer(outsider)).toBe(false);
    expect(
      classifyPort({ holders: [outsider], viteResponds: true, shellRunning: false }),
    ).toMatchObject({ kind: 'foreign', holders: [outsider] });
  });

  it('never claims an unrelated process that merely runs from this checkout', () => {
    const ours = holder({ command: `node ${root}/scripts/doctor.mjs` });

    expect(isOurDevServer(ours)).toBe(false);
    expect(classifyPort({ holders: [ours], viteResponds: false, shellRunning: false }).kind).toBe(
      'foreign',
    );
  });
});

describe('ensureDevPortAvailable', () => {
  it('explains an occupied port instead of letting Vite emit EADDRINUSE', async () => {
    // A listener from outside the checkout, so the preflight can only ever report it.
    const squatter = spawn(
      process.execPath,
      [
        '-e',
        "require('net').createServer().listen(Number(process.argv[1]), '127.0.0.1', () => console.log('up')); setInterval(() => {}, 1000);",
        String(port),
      ],
      { cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'ignore'] },
    );

    try {
      await new Promise<void>((resolve, reject) => {
        squatter.stdout.once('data', () => resolve());
        squatter.once('error', reject);
      });

      await expect(ensureDevPortAvailable(port)).rejects.toThrow(
        new RegExp(`Port ${port} is taken by a process`),
      );
    } finally {
      squatter.kill('SIGKILL');
    }
  });

  it('passes straight through when the port is free', async () => {
    await expect(ensureDevPortAvailable(port)).resolves.toBeUndefined();
  });
});
