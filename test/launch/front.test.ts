// The user's window and the launch behind it: the window shows the launch's lines, goes once Scanner is open while
// the launch runs on, and calls the launch off when it goes before that.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { callOff, startLaunch, watchLaunch } from '../../scripts/launch/front.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FRONT = pathToFileURL(path.join(ROOT, 'scripts', 'launch', 'front.mjs')).href;

let dir: string;
let launched: ChildProcess[];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-front-'));
  launched = [];
});
afterEach(async () => {
  for (const child of launched) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.ref();
    child.kill();
    await gone;
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

// A launch in miniature, speaking to its front through the launcher's own channel.
function launch(mode: string) {
  const script = path.join(dir, 'launch.mjs');
  const out = path.join(dir, 'out');
  fs.writeFileSync(
    script,
    `import fs from 'node:fs';
import { toFront } from ${JSON.stringify(FRONT)};
const [mode, out] = process.argv.slice(2);
let opened = false;
fs.writeFileSync(out + '.pid', String(process.pid));
process.on('disconnect', () => { if (!opened) { fs.writeFileSync(out, 'called off'); process.exit(0); } });
toFront.send({ line: 'Зависимости' });
fs.writeFileSync(out, 'started');
if (mode === 'open') { opened = true; toFront.open(); }
setInterval(() => {}, 1000);
`,
  );
  const child = startLaunch(script, [mode, out], { cwd: os.tmpdir(), env: process.env });
  launched.push(child);
  return { child, out };
}

describe("the user's window and the launch behind it", { timeout: 20000 }, () => {
  it('shows the launch and goes once Scanner is open while the launch runs on', async () => {
    const { child, out } = launch('open');
    const lines: string[] = [];
    const result = await watchLaunch(child, { show: (line: string) => lines.push(line) });
    expect(result).toEqual({ open: true });
    expect(lines).toEqual(['Зависимости']);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(alive(child.pid!)).toBe(true);
    expect(fs.readFileSync(out, 'utf8')).toBe('started');
  });

  // On Windows a child that is not detached dies with its parent, so the launch — and every child it holds —
  // would go down the moment the user's window closed after Scanner had opened.
  it("keeps the launch running after the window's own process has ended", async () => {
    const { out } = launch('never');
    const script = path.join(dir, 'front.mjs');
    fs.writeFileSync(
      script,
      `import { startLaunch, watchLaunch } from ${JSON.stringify(FRONT)};
const child = startLaunch(${JSON.stringify(path.join(dir, 'launch.mjs'))}, ['open', ${JSON.stringify(`${out}.2`)}],
  { cwd: process.cwd(), env: process.env });
const result = await watchLaunch(child, { show: () => {} });
process.exit(result.open ? 0 : 1);
`,
    );
    const front = spawn(process.execPath, [script], { cwd: os.tmpdir(), stdio: 'ignore' });
    expect(await new Promise((resolve) => front.once('exit', resolve))).toBe(0);
    const pid = Number(fs.readFileSync(`${out}.2.pid`, 'utf8'));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      expect(alive(pid)).toBe(true);
    } finally {
      if (alive(pid)) process.kill(pid);
    }
  });

  it('calls the launch off when the window goes before Scanner is open', async () => {
    const { child, out } = launch('wait');
    const result = watchLaunch(child, { show: () => {} });
    while (!fs.existsSync(out)) await new Promise((resolve) => setTimeout(resolve, 50));
    callOff(child);
    expect(await result).toEqual({ code: 0 });
    expect(fs.readFileSync(out, 'utf8')).toBe('called off');
  });
});
