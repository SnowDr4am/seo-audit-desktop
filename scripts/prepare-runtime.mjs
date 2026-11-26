import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { assertWorkerResources, stageWorkerResources } from './build-worker-resources.mjs';
import { checkNode, checkTauriSystemDeps, resolveRust } from './lib/preflight.mjs';
import { checkVersions } from './lib/versions.mjs';
import { done, main, relative, root, run, step } from './lib/workspace.mjs';
import { prepareSidecar } from './prepare-sidecar.mjs';

const workerDir = path.join(root, 'apps/worker');
const bundle = path.join(workerDir, 'dist/worker.cjs');

const newestMtime = (target) => {
  let newest = 0;
  const visit = (entry) => {
    const stats = statSync(entry);
    if (stats.isDirectory()) {
      for (const name of readdirSync(entry)) visit(path.join(entry, name));
      return;
    }
    if (stats.mtimeMs > newest) newest = stats.mtimeMs;
  };
  try {
    visit(target);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
  return newest;
};

/** Everything esbuild pulls into `worker.cjs`: the worker itself plus every workspace package. */
const bundleSources = () => {
  const sources = [
    path.join(workerDir, 'src'),
    path.join(workerDir, 'build.mjs'),
    path.join(workerDir, 'package.json'),
  ];
  const packagesDir = path.join(root, 'packages');
  for (const name of readdirSync(packagesDir)) {
    sources.push(path.join(packagesDir, name, 'src'));
    sources.push(path.join(packagesDir, name, 'package.json'));
  }
  return sources;
};

const bundleIsFresh = () => {
  let built;
  try {
    built = statSync(bundle).mtimeMs;
  } catch {
    return false;
  }
  return bundleSources().every((source) => newestMtime(source) <= built);
};

export const prepareRuntime = ({ force = false } = {}) => {
  checkNode();
  const rust = resolveRust();
  checkTauriSystemDeps();

  step('app version');
  done(`${checkVersions()} — manifests agree`);

  step('worker bundle');
  if (force || !bundleIsFresh()) {
    run(process.execPath, ['build.mjs'], { cwd: workerDir });
  } else {
    done(`${relative(bundle)} up to date`);
  }

  step('node sidecar');
  const sidecar = prepareSidecar();
  done(
    sidecar.copied
      ? `${relative(sidecar.destination)} (copied from ${process.execPath})`
      : `${relative(sidecar.destination)} up to date`,
  );

  step('tauri resources');
  const resources = stageWorkerResources({ force });
  done(
    resources.staged
      ? `staged ${relative(resources.target)}`
      : `${relative(resources.target)} up to date`,
  );

  assertWorkerResources();
  return { rust, workerBundle: bundle };
};

if (import.meta.url === `file://${process.argv[1]}`) {
  await main(async () => {
    prepareRuntime({ force: process.argv.includes('--force') });
    console.log('\nRuntime resources are ready. Start the app with: make launch');
  });
}
