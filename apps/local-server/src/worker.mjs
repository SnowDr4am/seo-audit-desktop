// The worker as the Tauri shell runs it (src-tauri/src/worker.rs): `node <worker.cjs> --data-dir <dir>`, NDJSON
// over stdio. Requests are matched to responses by id; lines without an id are events.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const closed = () => ({ code: 'INTERNAL_ERROR', message: 'worker closed the connection' });

export class WorkerClient {
  // onEvent(name, payload); onLog(text) — the worker's stderr.
  constructor({ command, args, cwd, env, onEvent = () => {}, onLog = () => {} }) {
    Object.assign(this, { command, args, cwd, env, onEvent, onLog });
    this.child = null;
    this.pending = new Map();
    this.nextId = 1;
  }

  get running() {
    return this.child !== null;
  }

  // Started on first use and again after a crash, so one failed audit does not leave the window dead.
  ensure() {
    if (this.child) return this.child;
    const child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    child.stdin.on('error', () => {});
    child.stderr.on('data', (chunk) => this.onLog(String(chunk)));
    readline
      .createInterface({ input: child.stdout, crlfDelay: Infinity })
      .on('line', (line) => this.receive(line));
    const gone = (reason) => {
      if (this.child !== child) return;
      this.child = null;
      if (reason) this.onLog(`worker: ${reason}\n`);
      for (const resolve of this.pending.values()) resolve({ ok: false, error: closed() });
      this.pending.clear();
    };
    child.once('error', (error) => gone(error.message));
    child.once('exit', (code, signal) => gone(`exited (${code ?? signal})`));
    return child;
  }

  receive(line) {
    const text = line.trim();
    if (!text) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof message?.id === 'string') {
      const resolve = this.pending.get(message.id);
      if (!resolve) return;
      this.pending.delete(message.id);
      resolve(
        message.ok === true
          ? { ok: true, result: message.result ?? null }
          : { ok: false, error: message.error ?? null },
      );
    } else if (typeof message?.event === 'string') {
      this.onEvent(message.event, message.payload ?? null);
    }
  }

  // Resolves to {ok, result} or {ok: false, error}; never rejects.
  request(method, params = {}) {
    const child = this.ensure();
    const id = String(this.nextId++);
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  }

  // Closing stdin is the worker's own way to stop (server.ts closes the database and exits); a worker that does
  // not go within the grace period is killed.
  async stop(grace = 10000) {
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.stdin.end();
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, grace, 'timeout');
    });
    if ((await Promise.race([exited, timeout])) === 'timeout') {
      child.kill('SIGKILL');
      await exited;
    }
    clearTimeout(timer);
  }
}
