import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createAppPaths, resolveAppDataDir } from '../packages/shared/src/paths.ts';

const require = createRequire(new URL('../packages/report-renderer/package.json', import.meta.url));
const paths = createAppPaths(process.env.SCANNER_DATA_DIR ?? resolveAppDataDir());

const cli = path.join(path.dirname(require.resolve('playwright-core/package.json')), 'cli.js');

const result = spawnSync(process.execPath, [cli, 'install', 'chromium'], {
  stdio: 'inherit',
  env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: paths.browsersDir },
});

if (result.status !== 0) {
  console.error(`\nChromium installation failed (exit ${result.status}).`);
  process.exit(result.status ?? 1);
}

console.log(`\nChromium installed into ${paths.browsersDir}`);
