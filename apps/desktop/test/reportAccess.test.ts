import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const read = (relative: string): string =>
  fs.readFileSync(path.join(desktopDir, '..', relative), 'utf8');

const capability = JSON.parse(read('src-tauri/capabilities/default.json')) as {
  permissions: (string | { identifier: string })[];
};

const identifiers = capability.permissions.map((permission) =>
  typeof permission === 'string' ? permission : permission.identifier,
);

/**
 * Regression guard for "Not allowed to open path": granting `opener:allow-open-path` enables
 * the plugin command with an empty scope, so every path is denied. Reports are opened by the
 * shell's own command instead, which checks the path against the app data directory.
 */
describe('report access', () => {
  it('does not expose the opener and dialog plugin commands to the webview', () => {
    for (const identifier of identifiers) {
      expect(identifier.startsWith('opener:')).toBe(false);
      expect(identifier.startsWith('dialog:')).toBe(false);
    }
  });

  it('grants no filesystem access and no wildcard scope', () => {
    const serialized = JSON.stringify(capability);
    expect(identifiers.some((identifier) => identifier.startsWith('fs:'))).toBe(false);
    expect(serialized).not.toContain('/**');
    expect(serialized).not.toContain('$HOME');
  });

  /**
   * The worker sidecar is spawned from Rust, where the ACL does not apply, so the window needs
   * no shell permission at all. Granting `shell:allow-spawn` with `args: true` — which it once
   * had — would hand a compromised page a Node process with arguments of its choosing.
   */
  it('grants the webview no way to spawn a process', () => {
    expect(identifiers.some((identifier) => identifier.startsWith('shell:'))).toBe(false);
    expect(read('src-tauri/src/worker.rs')).toContain('.sidecar("node")');
  });

  it('registers the guarded report commands in the invoke handler', () => {
    const lib = read('src-tauri/src/lib.rs');
    for (const command of ['audit_pdf_path', 'export_artifact', 'open_artifact']) {
      expect(lib).toContain(`artifacts::${command}`);
    }
  });

  it('confines the opener guard to the result directory', () => {
    const artifacts = read('src-tauri/src/artifacts.rs');
    expect(artifacts).toContain('RESULT_DIR');
    expect(artifacts).toContain('canonicalize');
  });

  it('keeps the frontend off the opener and dialog plugins', () => {
    const sources = fs
      .readdirSync(path.join(desktopDir, '..', 'src'), { recursive: true, encoding: 'utf8' })
      .filter((entry) => entry.endsWith('.ts') || entry.endsWith('.tsx'))
      .map((entry) => read(path.join('src', entry)));

    for (const source of sources) {
      expect(source).not.toContain('@tauri-apps/plugin-opener');
      expect(source).not.toContain('@tauri-apps/plugin-dialog');
    }
  });
});
