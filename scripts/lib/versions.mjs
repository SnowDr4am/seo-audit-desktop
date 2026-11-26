import { readFileSync } from 'node:fs';
import path from 'node:path';

import { SetupError, relative, root } from './workspace.mjs';

/**
 * The five places a release version is written. Tauri reads `tauri.conf.json`, cargo reads
 * `Cargo.toml`, and the worker reports its own to the window — none of them can derive the
 * value from another, so the only thing that keeps them together is checking that they agree.
 */
const MANIFESTS = [
  { file: 'package.json', read: (text) => JSON.parse(text).version },
  { file: 'apps/desktop/package.json', read: (text) => JSON.parse(text).version },
  { file: 'apps/worker/package.json', read: (text) => JSON.parse(text).version },
  { file: 'apps/desktop/src-tauri/tauri.conf.json', read: (text) => JSON.parse(text).version },
  {
    file: 'apps/desktop/src-tauri/Cargo.toml',
    read: (text) => /^version\s*=\s*"([^"]+)"/m.exec(text)?.[1],
  },
];

const appVersion = () =>
  JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;

export const checkVersions = () => {
  const found = MANIFESTS.map(({ file, read }) => ({
    file,
    version: read(readFileSync(path.join(root, file), 'utf8')),
  }));

  const expected = appVersion();
  const drifted = found.filter((entry) => entry.version !== expected);
  if (drifted.length > 0) {
    throw new SetupError(
      `App version disagrees across manifests (root package.json says ${expected}).`,
      drifted
        .map((entry) => `  ${relative(path.join(root, entry.file))}: ${entry.version}`)
        .join('\n'),
    );
  }
  return expected;
};
