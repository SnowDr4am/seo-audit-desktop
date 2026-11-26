// The local server's port. Scanner keeps one address: the port it last ran on (47631 on the first launch) is
// taken again, and only when another program holds it does Scanner move to the nearest free port above — which
// is then remembered, so the address stays the same on the launches after that.
import net from 'node:net';
import process from 'node:process';

import { run } from './common.mjs';

const HOST = '127.0.0.1';
export const PORT = 47631;
// How far above the preferred port to look before letting the system pick any free one.
const SPAN = 50;

export const portFree = (port, host = HOST) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, host, () => server.close(() => resolve(true)));
  });

export async function anyPort(host = HOST) {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, host, resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function freePort(preferred = PORT, { span = SPAN, host = HOST } = {}) {
  for (let port = preferred; port <= Math.min(preferred + span, 65535); port++) {
    if (await portFree(port, host)) return port;
  }
  return anyPort(host);
}

// Best effort: which process listens on the port, as the system's own tool reports it. null when it cannot tell.
export async function portHolder(port, platform = process.platform) {
  if (platform === 'win32') {
    const listing = await run('netstat', ['-ano', '-p', 'TCP'], { timeout: 15000 });
    const line = listing.stdout
      .split(/\r?\n/)
      .find((row) => new RegExp(`:${port}\\s+\\S+\\s+LISTENING`, 'i').test(row));
    const pid = line?.trim().split(/\s+/).pop();
    if (!pid) return null;
    const task = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      timeout: 15000,
    });
    const name = task.stdout.split(',')[0]?.replace(/"/g, '').trim();
    return name ? `${name} (PID ${pid})` : `PID ${pid}`;
  }
  const lsof = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'], {
    timeout: 15000,
  });
  if (lsof.status === 0) {
    const pid = lsof.stdout.match(/^p(\d+)/m)?.[1];
    const name = lsof.stdout.match(/^c(.+)$/m)?.[1];
    if (pid) return name ? `${name} (PID ${pid})` : `PID ${pid}`;
  }
  const ss = await run('ss', ['-ltnpH', `sport = :${port}`], { timeout: 15000 });
  const match = ss.stdout.match(/users:\(\("([^"]+)",pid=(\d+)/);
  return match ? `${match[1]} (PID ${match[2]})` : null;
}
