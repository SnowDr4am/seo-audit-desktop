import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { SetupError, done, root, step } from './workspace.mjs';

const tauriConf = path.join(root, 'apps/desktop/src-tauri/tauri.conf.json');

/**
 * `devUrl` is what the shell actually loads, so it — not vite.config.ts — is the source of the
 * port. Moving the dev server elsewhere would point Tauri at a blank window, which is why this
 * never falls back to "just take another port".
 */
export const devServerPort = () => {
  const conf = JSON.parse(fs.readFileSync(tauriConf, 'utf8'));
  const port = Number(new URL(conf.build.devUrl).port);
  if (!Number.isInteger(port) || port <= 0) {
    throw new SetupError(
      `Could not read a dev-server port out of tauri.conf.json → build.devUrl (${conf.build.devUrl}).`,
    );
  }
  return port;
};

const tryCommand = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error !== undefined) return null;
  return result.stdout ?? '';
};

const uniqueInts = (values) => [...new Set(values.map(Number).filter(Number.isInteger))];

const pidsFromLsof = (port) => {
  const out = tryCommand('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
  return out === null ? null : uniqueInts(out.split('\n').filter(Boolean));
};

const pidsFromSs = (port) => {
  const out = tryCommand('ss', ['-lptnH', `sport = :${port}`]);
  if (out === null) return null;
  return uniqueInts([...out.matchAll(/pid=(\d+)/g)].map((match) => match[1]));
};

const pidsFromNetstat = (port) => {
  const out = tryCommand('netstat', ['-ano']);
  if (out === null) return null;
  const pids = [];
  for (const line of out.split('\n')) {
    if (!/\bLISTENING\b/.test(line)) continue;
    const columns = line.trim().split(/\s+/);
    const local = columns[1] ?? '';
    if (local.endsWith(`:${port}`)) pids.push(columns[columns.length - 1]);
  }
  return uniqueInts(pids);
};

const commandOf = (pid) => {
  const posix = tryCommand('ps', ['-o', 'args=', '-p', String(pid)]);
  if (posix !== null && posix.trim() !== '') return posix.trim();

  const windows = tryCommand('wmic', [
    'process',
    'where',
    `ProcessId=${pid}`,
    'get',
    'CommandLine',
    '/value',
  ]);
  const match = windows === null ? null : /CommandLine=(.*)/.exec(windows);
  return match === null ? null : match[1].trim();
};

const cwdOf = (pid) => {
  if (process.platform === 'linux') {
    try {
      return fs.readlinkSync(`/proc/${pid}/cwd`);
    } catch {
      return null;
    }
  }
  const out = tryCommand('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']);
  const match = out === null ? null : /^n(.+)$/m.exec(out);
  return match === null ? null : match[1];
};

const listenersOn = (port) => {
  const pids = pidsFromLsof(port) ?? pidsFromSs(port) ?? pidsFromNetstat(port) ?? [];
  return pids.map((pid) => ({ pid, command: commandOf(pid), cwd: cwdOf(pid) }));
};

const insideWorkspace = (value) =>
  value !== null && (value === root || value.startsWith(root + path.sep));

/**
 * Deliberately conservative: a process only counts as ours when it both runs out of this
 * checkout and looks like the Vite dev server. Anything else is reported, never signalled —
 * killing an unrelated listener would be a far worse dev experience than refusing to start.
 */
export const isOurDevServer = (holder) =>
  (insideWorkspace(holder.cwd) || (holder.command !== null && holder.command.includes(root))) &&
  holder.command !== null &&
  /\bvite\b/.test(holder.command);

/** Pure, so the three-way decision can be tested without occupying a real port. */
export const classifyPort = ({ holders, viteResponds, shellRunning }) => {
  if (holders.length === 0) return { kind: 'free', holders: [] };

  const foreign = holders.filter((holder) => !isOurDevServer(holder));
  if (foreign.length > 0) return { kind: 'foreign', holders: foreign };
  if (viteResponds && shellRunning) return { kind: 'running', holders };
  return { kind: 'orphaned', holders };
};

const viteResponds = async (port) => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/@vite/client`, {
      signal: AbortSignal.timeout(1500),
    });
    return response.ok;
  } catch {
    return false;
  }
};

/**
 * The Tauri shell of this checkout: `cargo run` under src-tauri, or the debug binary it built.
 * Its presence is what separates "the app is already open" from "a dev server outlived it".
 */
const shellRunning = () => {
  const out = tryCommand('ps', ['-eo', 'pid=,args=']);
  if (out === null) return false;

  const own = new Set([process.pid, process.ppid]);
  return out.split('\n').some((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (match === null) return false;
    const [, pid, command] = match;
    if (own.has(Number(pid))) return false;
    return command.includes(root) && /(tauri|src-tauri)/.test(command);
  });
};

const describe = (holders) =>
  holders
    .map((holder) => `  PID ${holder.pid}  ${holder.command ?? '(command unavailable)'}`)
    .join('\n');

const stopHolders = async (holders, port) => {
  for (const holder of holders) {
    try {
      process.kill(holder.pid, 'SIGTERM');
    } catch {
      // Already gone between listing and signalling — the port check below is the real verdict.
    }
  }

  for (let waited = 0; waited < 5000; waited += 250) {
    await delay(250);
    if (listenersOn(port).length === 0) return true;
  }
  return false;
};

/**
 * Runs before Tauri starts Vite. Vite is configured with `strictPort`, so without this the
 * developer gets a bare EADDRINUSE from a child process three levels down.
 */
export const ensureDevPortAvailable = async (port) => {
  const verdict = classifyPort({
    holders: listenersOn(port),
    viteResponds: await viteResponds(port),
    shellRunning: shellRunning(),
  });

  if (verdict.kind === 'free') return;

  if (verdict.kind === 'foreign') {
    throw new SetupError(
      `Port ${port} is taken by a process that is not this workspace's dev server:\n\n${describe(verdict.holders)}`,
      `Tauri loads the app from http://localhost:${port} (apps/desktop/src-tauri/tauri.conf.json → build.devUrl),\n` +
        'so the port cannot be moved without moving that too. Free it and run `make launch` again:\n' +
        `  kill ${verdict.holders.map((holder) => holder.pid).join(' ')}`,
    );
  }

  if (verdict.kind === 'running') {
    throw new SetupError(
      `Scanner is already running: its dev server holds port ${port}.\n\n${describe(verdict.holders)}`,
      'Use the window that is already open, or stop it (Ctrl-C in the terminal running it)\n' +
        'and run `make launch` again.',
    );
  }

  step(`Port ${port} is held by a dev server left over from an earlier run — stopping it`);
  if (!(await stopHolders(verdict.holders, port))) {
    throw new SetupError(
      `The leftover dev server on port ${port} did not exit:\n\n${describe(verdict.holders)}`,
      `Stop it by hand, then run \`make launch\` again:\n  kill -9 ${verdict.holders
        .map((holder) => holder.pid)
        .join(' ')}`,
    );
  }
  done(`port ${port} released`);
};
