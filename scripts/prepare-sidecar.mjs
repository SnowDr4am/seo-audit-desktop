import { chmodSync, copyFileSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { resolveRust } from './lib/preflight.mjs';
import { done, main, relative, root, step } from './lib/workspace.mjs';

const binariesDir = path.join(root, 'apps/desktop/src-tauri/binaries');

/**
 * ADR-0004 variant A: the sidecar is a stock Node binary and the worker ships as JS.
 * Tauri requires the `-$TARGET_TRIPLE` suffix, and the triple is read from the toolchain
 * rather than hardcoded, so the same script works on every developer machine.
 */
const hostTriple = () => {
  const explicit = process.env.SCANNER_TARGET_TRIPLE;
  if (explicit !== undefined && explicit !== '') return explicit;
  return resolveRust().triple;
};

export const sidecarPath = (triple = hostTriple()) =>
  path.join(binariesDir, `node-${triple}${process.platform === 'win32' ? '.exe' : ''}`);

export const prepareSidecar = () => {
  const triple = hostTriple();
  const destination = sidecarPath(triple);
  const source = statSync(process.execPath);

  let current = null;
  try {
    current = statSync(destination);
  } catch {
    current = null;
  }

  if (current !== null && current.size === source.size && current.mtimeMs >= source.mtimeMs) {
    return { destination, copied: false };
  }

  mkdirSync(binariesDir, { recursive: true });
  copyFileSync(process.execPath, destination);
  if (process.platform !== 'win32') chmodSync(destination, 0o755);

  return { destination, copied: true };
};

if (import.meta.url === `file://${process.argv[1]}`) {
  await main(async () => {
    step('sidecar');
    const { destination, copied } = prepareSidecar();
    done(
      copied
        ? `${relative(destination)} (copied from ${process.execPath})`
        : `${relative(destination)} up to date`,
    );
  });
}
