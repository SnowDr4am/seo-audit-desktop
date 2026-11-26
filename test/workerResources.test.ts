import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import { assertWorkerResources, stageWorkerResources } from '../scripts/build-worker-resources.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcTauri = path.join(root, 'apps/desktop/src-tauri');
const staged = path.join(srcTauri, 'resources/worker');

beforeAll(() => {
  stageWorkerResources({ force: true });
});

describe('worker resource staging', () => {
  it('creates exactly what the packaged worker needs to require', () => {
    expect(fs.existsSync(path.join(staged, 'worker.cjs'))).toBe(true);
    expect(fs.existsSync(path.join(staged, 'package.json'))).toBe(true);

    for (const external of ['better-sqlite3', 'playwright-core']) {
      expect(fs.existsSync(path.join(staged, 'node_modules', external, 'package.json'))).toBe(true);
    }
    expect(
      fs.existsSync(
        path.join(staged, 'node_modules/better-sqlite3/build/Release/better_sqlite3.node'),
      ),
    ).toBe(true);
  });

  it('is a no-op when nothing changed', () => {
    expect(stageWorkerResources().staged).toBe(false);
  });

  it('restages a directory that was deleted by hand', () => {
    fs.rmSync(staged, { recursive: true, force: true });

    expect(stageWorkerResources().staged).toBe(true);
    expect(fs.existsSync(path.join(staged, 'worker.cjs'))).toBe(true);
  });

  it('restages when the bundle changes', () => {
    const bundle = path.join(root, 'apps/worker/dist/worker.cjs');
    const original = fs.readFileSync(bundle);

    try {
      fs.appendFileSync(bundle, '\n// probe\n');
      expect(stageWorkerResources().staged).toBe(true);
    } finally {
      fs.writeFileSync(bundle, original);
      stageWorkerResources({ force: true });
    }
  });

  it('reports an incomplete tree with a remedy instead of a stack trace', () => {
    fs.rmSync(path.join(staged, 'worker.cjs'), { force: true });

    expect(() => assertWorkerResources()).toThrowError(/Worker resource preparation failed/);
    try {
      assertWorkerResources();
    } catch (error) {
      expect((error as { remedy: string }).remedy).toContain('make prepare');
    }

    stageWorkerResources({ force: true });
  });
});

describe('tauri resource contract', () => {
  const config = JSON.parse(fs.readFileSync(path.join(srcTauri, 'tauri.conf.json'), 'utf8')) as {
    bundle: { resources: Record<string, string> };
  };

  it('declares the directory the staging script writes', () => {
    const entries = Object.entries(config.bundle.resources);
    expect(entries).toHaveLength(1);

    const [source, destination] = entries[0]!;
    expect(path.resolve(srcTauri, source)).toBe(staged);
    expect(destination).toBe('worker/');
  });

  it('agrees with the path the Rust side resolves at runtime', () => {
    const worker = fs.readFileSync(path.join(srcTauri, 'src/worker.rs'), 'utf8');
    expect(worker).toContain('resource_dir');
    expect(worker).toContain('.join("worker").join("worker.cjs")');
  });
});
