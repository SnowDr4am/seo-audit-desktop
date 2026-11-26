// One running Scanner per folder. The launch that runs it is recorded in .scanner/state/instance.json: the
// launcher's PID, the boot it belongs to, a random id handed to the local server, the server's port and the
// launch's token. A second launch reads the record and asks the server on the recorded port who it is — the port
// answering is not proof, the server answering to this launch's token with the recorded id is — and then brings
// the running Scanner forward instead of starting another one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

// A record written before the machine last started names processes of another boot: its PID, if alive,
// is somebody else's now.
const BOOT_SLACK = 120000;
export const bootTime = () => Date.now() - os.uptime() * 1000;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const newToken = () => crypto.randomBytes(32).toString('hex');

export class InstanceRecord {
  constructor(file) {
    this.file = file;
  }

  read() {
    try {
      const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return value && typeof value === 'object' && Number.isInteger(value.pid) ? value : null;
    } catch {
      return null;
    }
  }

  // Created exclusively: of two launches started at the same moment, one records itself and one reads it.
  // 0600: the record holds the token that opens this launch's server.
  claim(pid = process.pid) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const record = {
      id: crypto.randomUUID(),
      pid,
      boot: bootTime(),
      phase: 'starting',
      port: null,
      token: newToken(),
      startedAt: new Date().toISOString(),
    };
    try {
      fs.writeFileSync(this.file, JSON.stringify(record, null, 2), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code === 'EEXIST') return null;
      throw error;
    }
    return record;
  }

  // Only the launch that owns the record changes or removes it.
  update(record, patch) {
    const current = this.read();
    if (!current || current.id !== record.id) return record;
    const next = { ...current, ...patch };
    const temporary = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, this.file);
    return next;
  }

  release(record) {
    const current = this.read();
    if (current && record && current.id === record.id) fs.rmSync(this.file, { force: true });
  }

  discard() {
    fs.rmSync(this.file, { force: true });
  }
}

// The server's own answer on /api/health: it answers only to this launch's token, and names the launch's id.
export async function handshake(port, token, timeout = 3000) {
  if (!port || !token) return null;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return null;
    const body = await response.json();
    return typeof body?.instance === 'string' ? body.instance : null;
  } catch {
    return null;
  }
}

// What the recorded launch is now:
//   none     — no record
//   stale    — its launcher is gone (or belongs to a boot before this one); what it started stops on its own
//   starting — alive and still coming up
//   running  — alive, and its server answers as that very launch
//   unknown  — alive by PID, but its server does not answer as the recorded launch
export async function inspect(record, { isAlive = alive, boot = bootTime() } = {}) {
  if (!record) return 'none';
  if (Math.abs((record.boot || 0) - boot) > BOOT_SLACK || !isAlive(record.pid)) return 'stale';
  if (record.phase !== 'running') return 'starting';
  return (await handshake(record.port, record.token)) === record.id ? 'running' : 'unknown';
}

// A one-time code that opens the UI of the running server: the long-lived token never appears in a URL.
export async function launchCode(port, token) {
  const response = await fetch(`http://127.0.0.1:${port}/api/launch-code`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`launch-code: ${response.status}`);
  const { code } = await response.json();
  return `http://127.0.0.1:${port}/?code=${encodeURIComponent(code)}`;
}
