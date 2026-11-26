import { spawn } from 'node:child_process';
import path from 'node:path';

import { devServerPort, ensureDevPortAvailable } from './lib/devServer.mjs';
import { toolchainEnv } from './lib/preflight.mjs';
import { main, root } from './lib/workspace.mjs';
import { prepareRuntime } from './prepare-runtime.mjs';

await main(async () => {
  const { rust, workerBundle } = prepareRuntime();
  await ensureDevPortAvailable(devServerPort());

  const children = [];
  const shutdown = () => {
    for (const child of children) child.kill('SIGTERM');
  };

  // esbuild rebuilds the bundle on change; the Rust side watches the file and restarts the
  // worker process (SCANNER_WORKER_WATCH), so a worker edit needs no manual step.
  const watcher = spawn(process.execPath, ['build.mjs', '--watch'], {
    cwd: path.join(root, 'apps/worker'),
    stdio: 'inherit',
  });
  children.push(watcher);

  // In dev the shell runs the worker bundle straight from the workspace; the packaged app
  // falls back to its resource directory (see src-tauri/src/worker.rs).
  const app = spawn('pnpm', ['--filter', '@scanner/desktop', 'run', 'dev'], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      ...toolchainEnv(rust),
      SCANNER_WORKER_JS: workerBundle,
      SCANNER_WORKER_WATCH: '1',
      SCANNER_RESULT_DIR: path.join(root, 'result'),
    },
  });
  children.push(app);

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  app.on('exit', (code, signal) => {
    watcher.kill('SIGTERM');
    process.exit(code ?? (signal === null ? 1 : 0));
  });
});
