import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { download, hashTree, install, layout, Stamps } from '../../scripts/launch/common.mjs';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-common-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('layout', () => {
  it('keeps everything the launcher makes under .scanner of the folder', () => {
    const dirs = layout(dir);
    for (const place of [
      dirs.runtime,
      dirs.cache,
      dirs.downloads,
      dirs.logs,
      dirs.state,
      dirs.profile,
    ]) {
      expect(place.startsWith(path.join(dir, '.scanner') + path.sep)).toBe(true);
    }
  });
});

describe('downloads', () => {
  const body = Buffer.from('portable runtime');
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  let server: http.Server;
  let url: string;
  let requests = 0;
  beforeAll(async () => {
    server = http.createServer((request, response) => {
      requests++;
      if (request.url === '/missing') return void response.writeHead(404).end();
      // The first request of /flaky loses its connection, as a network hiccup would.
      if (request.url === '/flaky' && requests % 2 === 1) return void request.socket.destroy();
      response.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}/file`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('keeps a file whose checksum matches the pinned one', async () => {
    const file = await download(url, path.join(dir, 'a'), sha, 'test');
    expect(fs.readFileSync(file)).toEqual(body);
  });

  it('retries a dropped connection, not an answer that will not change', async () => {
    requests = 0;
    const file = await download(url.replace('/file', '/flaky'), path.join(dir, 'c'), sha, 'test');
    expect(fs.readFileSync(file)).toEqual(body);
    expect(requests).toBe(2);
    requests = 0;
    await expect(
      download(url.replace('/file', '/missing'), path.join(dir, 'd'), sha, 'test'),
    ).rejects.toThrow(/404/);
    expect(requests).toBe(1);
  }, 20000);

  it('throws away a file whose checksum does not', async () => {
    await expect(download(url, path.join(dir, 'b'), '0'.repeat(64), 'test')).rejects.toThrow(
      /контрольной суммой/,
    );
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

describe('installation', () => {
  it('is done once per version and never leaves half a directory', async () => {
    const target = path.join(dir, 'tool');
    let runs = 0;
    await install(target, '1', async (staging: string) => {
      runs++;
      fs.writeFileSync(path.join(staging, 'bin'), '');
    });
    await install(target, '1', async () => {
      runs++;
    });
    expect(runs).toBe(1);
    await expect(
      install(target, '2', async () => {
        throw new Error('network');
      }),
    ).rejects.toThrow();
    expect(fs.existsSync(path.join(target, 'bin'))).toBe(true);
  });
});

describe('what needs redoing', () => {
  it('notices a changed source file and nothing else', () => {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'a.tsx'), 'one');
    const first = hashTree(dir, ['src', 'missing.json']);
    expect(hashTree(dir, ['src', 'missing.json'])).toBe(first);
    fs.mkdirSync(path.join(dir, 'src', 'node_modules'));
    fs.writeFileSync(path.join(dir, 'src', 'node_modules', 'x.js'), 'ignored');
    expect(hashTree(dir, ['src', 'missing.json'])).toBe(first);
    fs.writeFileSync(path.join(dir, 'src', 'a.tsx'), 'two');
    expect(hashTree(dir, ['src', 'missing.json'])).not.toBe(first);
  });

  it('remembers finished steps across launches', () => {
    const file = path.join(dir, 'stamps.json');
    new Stamps(file).set('deps', 'abc');
    expect(new Stamps(file).fresh('deps', 'abc')).toBe(true);
    expect(new Stamps(file).fresh('deps', 'def')).toBe(false);
    fs.writeFileSync(file, '{ broken');
    expect(new Stamps(file).fresh('deps', 'abc')).toBe(false);
  });
});
