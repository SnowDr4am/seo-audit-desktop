// The processes one launch starts, and only those. Each is started in its own process group with a pipe
// to the launcher on stdin: the launcher stops them in order, and if the launcher itself dies the pipe
// closes and each one shuts down on its own (the local server, and guard.mjs for the window).
import { spawn } from 'node:child_process';
import process from 'node:process';

import { WINDOWS, run } from './common.mjs';

function sweep(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // The group is already empty.
  }
}

function killTree(pid) {
  if (!pid) return Promise.resolve();
  if (WINDOWS) return run('taskkill', ['/PID', String(pid), '/T', '/F'], { timeout: 30000 });
  sweep(pid);
  return Promise.resolve();
}

export class Session {
  constructor() {
    this.children = [];
    this.stopping = null;
  }

  // grace: how long the child may take to finish on its own once told to stop, in milliseconds.
  start(name, command, args, { env = process.env, cwd, log, grace = 10000, onExit } = {}) {
    // detached: out of the console's reach (Ctrl+C and a closed window reach the launcher only, which then stops
    // everyone in order), off Windows a process group of its own to stop as a whole, and on Windows out of the job
    // Node puts its other children in, which dies with the launcher and takes them without a chance to stop. With
    // no console of its own, the child starts console programs only with windowsHide (CREATE_NO_WINDOW), or they
    // would open windows.
    const child = spawn(command, args, {
      env,
      cwd,
      detached: true,
      windowsHide: true,
      stdio: ['pipe', log?.fd ?? 'ignore', log?.fd ?? 'ignore'],
    });
    const entry = { name, child, grace, exited: false, code: null };
    entry.done = new Promise((resolve) => {
      child.once('error', (error) => {
        entry.exited = true;
        entry.error = error;
        resolve();
      });
      child.once('exit', (code, signal) => {
        entry.exited = true;
        entry.code = code ?? signal;
        resolve();
      });
    });
    entry.done.then(() => {
      if (!this.stopping) onExit?.(entry);
    });
    child.stdin.on('error', () => {});
    this.children.push(entry);
    return entry;
  }

  async stopOne(entry) {
    // A child that ended on its own may have left what it started in its process group.
    if (entry.exited) {
      if (!WINDOWS) sweep(entry.child.pid);
      return;
    }
    entry.child.stdin.end();
    const timer = new Promise((resolve) => setTimeout(resolve, entry.grace, 'timeout'));
    if ((await Promise.race([entry.done, timer])) === 'timeout') {
      await killTree(entry.child.pid);
      await entry.done;
    }
  }

  // Newest first: the window, then the local server, which stops the worker once its own pipe closes.
  stop() {
    this.stopping ??= (async () => {
      for (const entry of [...this.children].reverse()) await this.stopOne(entry);
    })();
    return this.stopping;
  }
}
