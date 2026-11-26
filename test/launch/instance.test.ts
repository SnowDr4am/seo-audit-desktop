// One Scanner per folder, and a port that never makes it fail: a busy preferred port is walked around, and the
// running Scanner is recognised by its server's answer to this launch's token, not by a port merely being taken.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InstanceRecord, bootTime, inspect } from '../../scripts/launch/instance.mjs';
import { anyPort, freePort, portFree, portHolder } from '../../scripts/launch/ports.mjs';

const TOKEN = 't'.repeat(64);
let dir: string;
const servers: net.Server[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-instance-'));
});
afterEach(async () => {
  for (const server of servers.splice(0)) {
    (server as http.Server).closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

async function occupy(port: number): Promise<net.Server> {
  const server = net.createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  servers.push(server);
  return server;
}

// A server that answers /api/health the way apps/local-server does — to its own token only.
async function shellServer(instance: string, token = TOKEN): Promise<number> {
  const server = http.createServer((request, response) => {
    if (request.url !== '/api/health' || request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ instance }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return (server.address() as net.AddressInfo).port;
}

describe('the port of a launch', () => {
  it('keeps the preferred port while free and moves to the nearest free one when taken', async () => {
    let base = await anyPort();
    while (!(await portFree(base + 1)) || base > 65000) base = await anyPort();
    expect(await freePort(base)).toBe(base);
    await occupy(base);
    expect(await freePort(base)).toBe(base + 1);
  });

  it('names the program that holds a port', async () => {
    const port = ((await occupy(0)).address() as net.AddressInfo).port;
    const holder = await portHolder(port);
    // lsof or ss may be missing on a minimal system; when found, the holder is this very process.
    if (holder !== null) expect(holder).toContain(String(process.pid));
  });
});

describe('the running Scanner of this folder', () => {
  const file = () => path.join(dir, 'state', 'instance.json');

  it('is recorded by one launch only, owner-readable, and removed by that launch only', () => {
    const records = new InstanceRecord(file());
    const first = records.claim(111);
    expect(first).toBeTruthy();
    expect(first.token).toMatch(/^[0-9a-f]{64}$/);
    if (process.platform !== 'win32') expect(fs.statSync(file()).mode & 0o777).toBe(0o600);
    expect(records.claim(222)).toBeNull();
    records.release({ id: 'someone-else' });
    expect(fs.existsSync(file())).toBe(true);
    records.release(first);
    expect(fs.existsSync(file())).toBe(false);
  });

  it('is nobody when nothing is recorded', async () => {
    expect(await inspect(null)).toBe('none');
  });

  it('is stale when its launcher is gone', async () => {
    const record = {
      id: 'a',
      pid: 999999,
      boot: bootTime(),
      phase: 'running',
      port: 1,
      token: TOKEN,
    };
    expect(await inspect(record, { isAlive: () => false })).toBe('stale');
  });

  it('is stale when it was recorded before this boot, whatever process now has its PID', async () => {
    const record = {
      id: 'a',
      pid: process.pid,
      boot: bootTime() - 3600000,
      phase: 'running',
      port: 1,
      token: TOKEN,
    };
    expect(await inspect(record)).toBe('stale');
  });

  it('is starting while its launcher lives and its server is not up yet', async () => {
    const record = {
      id: 'a',
      pid: process.pid,
      boot: bootTime(),
      phase: 'starting',
      port: null,
      token: TOKEN,
    };
    expect(await inspect(record)).toBe('starting');
  });

  it('is running when its server answers as that very launch', async () => {
    const port = await shellServer('launch-1');
    const record = {
      id: 'launch-1',
      pid: process.pid,
      boot: bootTime(),
      phase: 'running',
      port,
      token: TOKEN,
    };
    expect(await inspect(record)).toBe('running');
  });

  it('is not taken for running when the port answers as someone else', async () => {
    const record = {
      id: 'launch-1',
      pid: process.pid,
      boot: bootTime(),
      phase: 'running',
      port: 0,
      token: TOKEN,
    };
    expect(await inspect({ ...record, port: await shellServer('another-launch') })).toBe('unknown');
    // A program that holds the port but does not speak HTTP at all.
    const silent = await occupy(0);
    expect(await inspect({ ...record, port: (silent.address() as net.AddressInfo).port })).toBe(
      'unknown',
    );
    // A Scanner of another launch: it does not answer to this launch's token.
    expect(await inspect({ ...record, port: await shellServer('launch-1', 'x'.repeat(64)) })).toBe(
      'unknown',
    );
  });
});
