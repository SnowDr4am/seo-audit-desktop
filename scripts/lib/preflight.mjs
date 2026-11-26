import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SetupError, capture } from './workspace.mjs';

const APT_PACKAGES =
  'libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev \\\n  libayatana-appindicator3-dev librsvg2-dev pkg-config';

/** pkg-config names that Tauri 2 links against on Linux; the rest come in as their dependencies. */
const LINUX_PKG_CONFIG = ['webkit2gtk-4.1', 'javascriptcoregtk-4.1', 'libsoup-3.0', 'gtk+-3.0'];

export const checkNode = () => {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 22) {
    throw new SetupError(
      `Node ${process.versions.node} is too old — the worker bundle targets Node 22.`,
      'Install Node 22 LTS or newer, then run: make setup',
    );
  }
};

/**
 * rustup installs into ~/.cargo/bin but does not touch the shell profile of every login
 * shell, so a working toolchain is often invisible to a non-interactive `make`. Finding it
 * here keeps `make launch` working without asking the developer to fix their PATH first.
 */
export const resolveRust = () => {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const fallbackDir = path.join(os.homedir(), '.cargo', 'bin');

  const onPath = capture('rustc', ['--print', 'host-tuple']);
  if (onPath !== null) return { triple: onPath, binDir: null };

  const fallback = path.join(fallbackDir, `rustc${suffix}`);
  if (existsSync(fallback)) {
    const triple = capture(fallback, ['--print', 'host-tuple']);
    if (triple !== null) return { triple, binDir: fallbackDir };
  }

  throw new SetupError(
    'Rust toolchain not found (rustc is required for the sidecar target triple and the Tauri build).',
    `Install it:\n  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh\n\nAlready installed? Put it on PATH:\n  export PATH="$HOME/.cargo/bin:$PATH"`,
  );
};

/** Merge into a child env so cargo/rustc are reachable even when the parent shell lacks them. */
export const toolchainEnv = (rust) =>
  rust.binDir === null ? {} : { PATH: `${rust.binDir}${path.delimiter}${process.env.PATH ?? ''}` };

export const checkTauriSystemDeps = () => {
  if (process.platform !== 'linux') return;

  if (capture('pkg-config', ['--version']) === null) {
    throw new SetupError(
      'pkg-config is missing, so the Tauri system dependencies cannot be verified.',
      `Install the Tauri 2 system dependencies:\n  sudo apt install -y ${APT_PACKAGES}`,
    );
  }

  const missing = LINUX_PKG_CONFIG.filter(
    (name) => capture('pkg-config', ['--exists', name]) === null,
  );
  if (missing.length > 0) {
    throw new SetupError(
      `Missing Tauri system dependencies: ${missing.join(', ')}.`,
      `Install them:\n  sudo apt install -y ${APT_PACKAGES}\n\nOn other distributions see https://v2.tauri.app/start/prerequisites/`,
    );
  }
};

export const checkPnpm = () => {
  if (capture('pnpm', ['--version']) === null) {
    throw new SetupError(
      'pnpm is not installed.',
      'Install it without root:\n  mkdir -p ~/.local/bin && corepack enable --install-directory ~/.local/bin pnpm',
    );
  }
};
