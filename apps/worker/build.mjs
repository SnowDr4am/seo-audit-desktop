import { build, context } from 'esbuild';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8')).version;
const outdir = resolve(here, 'dist');
mkdirSync(outdir, { recursive: true });

const watch = process.argv.includes('--watch');

/**
 * `better-sqlite3` ships a native .node binding and `playwright-core` resolves its browser
 * registry relative to its own package directory. Bundling either one breaks that resolution,
 * so both stay external and are shipped as real packages next to the bundle (ADR-0004).
 */
const options = {
  entryPoints: {
    worker: resolve(here, 'src/main.ts'),
    cli: resolve(here, 'src/cli.ts'),
  },
  outdir,
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  // The release package ships only the bundle, so a production sourceMappingURL would point
  // at a file that is not there. Maps stay in the watch build, which runs from the checkout.
  sourcemap: watch,
  external: ['better-sqlite3', 'playwright-core'],
  // The version the worker reports to the window comes from its manifest, so a release bump
  // is one edit per manifest and never a literal left behind in the source.
  define: { __APP_VERSION__: JSON.stringify(version) },
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
  // A map left over from an earlier watch build would still be staged as a release artifact.
  for (const name of readdirSync(outdir)) {
    if (name.endsWith('.map')) rmSync(resolve(outdir, name));
  }
}
