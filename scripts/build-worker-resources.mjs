import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

import { SetupError, done, main, relative, root, step } from './lib/workspace.mjs';

const resourcesDir = path.join(root, 'apps/desktop/src-tauri/resources');
const target = path.join(resourcesDir, 'worker');
const stampFile = path.join(resourcesDir, '.worker-stamp.json');
const bundle = path.join(root, 'apps/worker/dist/worker.cjs');

/**
 * Packages that must stay real directories next to the bundle: `better-sqlite3` carries a
 * native binding and `playwright-core` resolves its browser registry from its own package
 * root. Everything else is already inside `worker.cjs` (ADR-0004).
 */
const EXTERNALS = ['better-sqlite3', 'playwright-core'];

/** Bumped whenever the staged layout changes, so an old tree is restaged instead of trusted. */
const LAYOUT_VERSION = 2;

const require = createRequire(path.join(root, 'apps/worker/package.json'));

/**
 * Every package the externals reach, not just the ones they name. `better-sqlite3` requires
 * `bindings`, which requires `file-uri-to-path`; staging one level deep left that last one
 * behind, and an installed app opened no database at all — the workspace `node_modules` hid
 * it, because a bundle run from the checkout resolves up the tree until it finds the store.
 */
const runtimeClosure = () => {
  const closure = new Map();
  const visit = (name, resolver) => {
    if (closure.has(name)) return;
    let packageRoot;
    try {
      packageRoot = path.dirname(resolver.resolve(`${name}/package.json`));
    } catch {
      // An optional dependency the platform did not install is not a packaging error.
      return;
    }
    closure.set(name, packageRoot);

    const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
    const own = createRequire(path.join(packageRoot, 'package.json'));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) visit(dependency, own);
  };

  for (const name of EXTERNALS) visit(name, require);
  return closure;
};

const currentStamp = () => {
  const externals = {};
  for (const [name, packageRoot] of [...runtimeClosure()].sort()) {
    const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
    externals[name] = manifest.version;
  }

  return {
    layout: LAYOUT_VERSION,
    bundle: createHash('sha256').update(readFileSync(bundle)).digest('hex'),
    externals,
  };
};

const stagedTreeIsIntact = () =>
  existsSync(path.join(target, 'worker.cjs')) &&
  existsSync(path.join(target, 'package.json')) &&
  [...runtimeClosure().keys()].every((name) =>
    existsSync(path.join(target, 'node_modules', name, 'package.json')),
  );

const readStamp = () => {
  try {
    return JSON.parse(readFileSync(stampFile, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * Stages `resources/worker`, the directory `tauri.conf.json` declares as a bundle resource.
 * Tauri's build script refuses to run when that path is missing, so this must complete
 * before `tauri dev` or `tauri build` — in dev as well as in a production build.
 */
export const stageWorkerResources = ({ force = false } = {}) => {
  if (!existsSync(bundle)) {
    throw new SetupError(
      `Worker bundle is missing: ${relative(bundle)}`,
      'Build it:\n  pnpm run worker:build',
    );
  }

  const stamp = currentStamp();
  if (!force && stagedTreeIsIntact()) {
    const previous = readStamp();
    if (previous !== null && JSON.stringify(previous) === JSON.stringify(stamp)) {
      return { target, staged: false };
    }
  }

  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });

  cpSync(bundle, path.join(target, 'worker.cjs'));

  for (const [name, packageRoot] of runtimeClosure()) {
    cpSync(packageRoot, path.join(target, 'node_modules', name), {
      recursive: true,
      dereference: true,
    });
  }

  writeFileSync(
    path.join(target, 'package.json'),
    `${JSON.stringify({ name: 'scanner-worker-runtime', private: true, main: 'worker.cjs' }, null, 2)}\n`,
  );

  writeFileSync(stampFile, `${JSON.stringify(stamp, null, 2)}\n`);

  return { target, staged: true };
};

/**
 * Loads the staged tree the way the installed app does — from inside `resources/worker`, with
 * no workspace above it to fall back on. Counting directories is not enough: the tree that
 * shipped without `file-uri-to-path` had every package the stamp asked for and still could
 * not open a database.
 */
const stagedTreeLoads = () => {
  const probe = [...EXTERNALS].map((name) => `require(${JSON.stringify(name)})`).join(';');
  const result = spawnSync(process.execPath, ['-e', probe], { cwd: target, encoding: 'utf8' });
  return result.status === 0
    ? null
    : (result.stderr ?? '').split('\n').find((line) => line.trim() !== '') ||
        'the staged worker tree did not load';
};

export const assertWorkerResources = () => {
  if (!stagedTreeIsIntact()) {
    throw new SetupError(
      `Worker resource preparation failed: ${relative(target)} is incomplete.`,
      'Rebuild it:\n  make prepare',
    );
  }
  const failure = stagedTreeLoads();
  if (failure !== null) {
    throw new SetupError(
      `The staged worker tree does not load on its own: ${failure}`,
      `Restage it:\n  node scripts/build-worker-resources.mjs --force`,
    );
  }
  return target;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  await main(async () => {
    step('worker resources');
    const result = stageWorkerResources({ force: process.argv.includes('--force') });
    done(
      result.staged
        ? `staged in ${relative(result.target)}`
        : `${relative(result.target)} up to date`,
    );
  });
}
