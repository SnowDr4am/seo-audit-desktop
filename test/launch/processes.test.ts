// Shutdown of what one launch started: in order, gracefully where the child can, and whole process trees.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Session } from '../../scripts/launch/processes.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-proc-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

async function gone(pid: number, timeout = 10000): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (!alive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

// A child that records the order it was stopped in once the launcher's pipe closes.
const polite = (
  file: string,
  name: string,
): string => `process.stdin.resume(); process.stdin.on('end', () => {
  require('fs').appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(name)} + '\\n'); process.exit(0); });`;

describe('launch session', { timeout: 30000 }, () => {
  it('stops children newest first, letting each finish on its own', async () => {
    const order = path.join(dir, 'order');
    const session = new Session();
    for (const name of ['first', 'server', 'desktop'])
      session.start(name, process.execPath, ['-e', polite(order, name)]);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await session.stop();
    expect(fs.readFileSync(order, 'utf8').trim().split('\n')).toEqual([
      'desktop',
      'server',
      'first',
    ]);
  });

  it('ends a child that ignores the request, together with what it started', async () => {
    const pidFile = path.join(dir, 'grandchild');
    const stubborn = `const {spawn} = require('child_process');
      const g = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: 'ignore'});
      require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(g.pid));
      process.stdin.on('end', () => {}); process.stdin.resume(); setInterval(() => {}, 1000);`;
    const session = new Session();
    const entry = session.start('stubborn', process.execPath, ['-e', stubborn], { grace: 500 });
    while (!fs.existsSync(pidFile)) await new Promise((resolve) => setTimeout(resolve, 50));
    const grandchild = Number(fs.readFileSync(pidFile, 'utf8'));
    await session.stop();
    expect(await gone(entry.child.pid)).toBe(true);
    expect(await gone(grandchild)).toBe(true);
  });

  it('touches nothing it did not start', async () => {
    const outsider = (await import('node:child_process')).spawn(
      process.execPath,
      ['-e', 'setInterval(() => {}, 1000)'],
      { stdio: 'ignore' },
    );
    try {
      const session = new Session();
      session.start('own', process.execPath, ['-e', polite(path.join(dir, 'x'), 'own')]);
      await session.stop();
      expect(alive(outsider.pid!)).toBe(true);
    } finally {
      outsider.kill();
    }
  });

  it(
    'clears what a child left behind when it ended on its own',
    { skip: process.platform === 'win32' },
    async () => {
      const pidFile = path.join(dir, 'orphan');
      const leaver = `const {spawn} = require('child_process');
      const g = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: 'ignore'});
      require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(g.pid)); process.exit(0);`;
      const session = new Session();
      const entry = session.start('leaver', process.execPath, ['-e', leaver]);
      await entry.done;
      const orphan = Number(fs.readFileSync(pidFile, 'utf8'));
      expect(alive(orphan)).toBe(true);
      await session.stop();
      expect(await gone(orphan)).toBe(true);
    },
  );

  // Windows kills a parent's non-detached children with it (Node keeps them in a job): the core would die mid-call
  // with the launcher. A child of the session outlives its launcher and stops on its own, the way it is told to.
  it('lets a child stop on its own when the launcher is killed outright', async () => {
    const stopped = path.join(dir, 'stopped');
    const script = path.join(dir, 'launcher.mjs');
    fs.writeFileSync(
      script,
      `import { Session } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'scripts', 'launch', 'processes.mjs')).href)};
new Session().start('child', process.execPath, ['-e', ${JSON.stringify(polite(stopped, 'stopped'))}]);
setInterval(() => {}, 1000);
`,
    );
    const launcher = (await import('node:child_process')).spawn(process.execPath, [script], {
      stdio: 'ignore',
    });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    launcher.kill('SIGKILL');
    const deadline = Date.now() + 10000;
    while (!fs.existsSync(stopped) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fs.existsSync(stopped)).toBe(true);
  });

  it('reports a child that dies on its own, but not the ones it stops', async () => {
    const session = new Session();
    const died: unknown[] = [];
    session.start('crash', process.execPath, ['-e', 'process.exit(3)'], {
      onExit: (entry: { code: unknown }) => died.push(entry.code),
    });
    const quiet = session.start(
      'quiet',
      process.execPath,
      ['-e', polite(path.join(dir, 'y'), 'quiet')],
      { onExit: () => died.push('quiet') },
    );
    while (!died.length) await new Promise((resolve) => setTimeout(resolve, 50));
    await session.stop();
    await quiet.done;
    expect(died).toEqual([3]);
  });
});
