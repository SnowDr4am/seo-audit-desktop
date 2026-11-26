import { existsSync, readdirSync } from 'node:fs';

import { assertWorkerResources } from './build-worker-resources.mjs';
import { checkNode, checkPnpm, checkTauriSystemDeps, resolveRust } from './lib/preflight.mjs';
import { checkVersions } from './lib/versions.mjs';
import { main, relative } from './lib/workspace.mjs';
import { sidecarPath } from './prepare-sidecar.mjs';
import { createAppPaths, resolveAppDataDir } from '../packages/shared/src/paths.ts';

const check = (label, probe) => {
  try {
    console.log(`  ok   ${label} — ${probe()}`);
    return true;
  } catch (error) {
    console.log(`  FAIL ${label} — ${error.message}`);
    if (error.remedy) console.log(`       ${error.remedy.split('\n').join('\n       ')}`);
    return false;
  }
};

await main(async () => {
  console.log('Toolchain');
  let ok = check('node', () => {
    checkNode();
    return process.versions.node;
  });
  ok =
    check('pnpm', () => {
      checkPnpm();
      return 'installed';
    }) && ok;
  ok =
    check('rust', () => {
      const rust = resolveRust();
      return rust.binDir === null ? rust.triple : `${rust.triple} (from ${rust.binDir})`;
    }) && ok;
  ok =
    check('tauri system deps', () => {
      checkTauriSystemDeps();
      return process.platform === 'linux' ? 'present' : 'not required on this platform';
    }) && ok;
  ok = check('app version', () => `${checkVersions()} in every manifest`) && ok;

  console.log('\nRuntime resources');
  ok =
    check('node sidecar', () => {
      const destination = sidecarPath();
      if (!existsSync(destination))
        throw new Error(`missing ${relative(destination)} — run: make prepare`);
      return relative(destination);
    }) && ok;
  ok = check('worker resources', () => relative(assertWorkerResources())) && ok;

  const browsersDir = createAppPaths(resolveAppDataDir()).browsersDir;
  const browsersInstalled = existsSync(browsersDir) && readdirSync(browsersDir).length > 0;
  console.log(
    browsersInstalled
      ? `  ok   chromium — ${browsersDir}`
      : `  warn chromium — not installed in ${browsersDir}\n       Audits will fail until you run: make setup`,
  );

  if (!ok) {
    console.log('\nSome checks failed — see the fix above each FAIL line.');
    process.exit(1);
  }
  console.log('\nReady. Start the app with: make launch');
});
