import { toolchainEnv } from './lib/preflight.mjs';
import { main, run } from './lib/workspace.mjs';
import { prepareRuntime } from './prepare-runtime.mjs';

await main(async () => {
  // A release build never trusts the freshness heuristic: an mtime comparison that is even
  // slightly wrong ships a worker bundle that is not the source in the tree.
  const { rust } = prepareRuntime({ force: true });

  run('pnpm', ['--filter', '@scanner/desktop', 'run', 'build'], { env: toolchainEnv(rust) });
});
