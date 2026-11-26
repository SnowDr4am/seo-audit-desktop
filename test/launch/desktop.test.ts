import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { diagnoseDesktop, graphicalSession } from '../../scripts/launch/desktop.mjs';
import { chromiumDirs, missingLibraries } from '../../scripts/launch/runtime.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

describe('why the window did not open', () => {
  it('names a refused sandbox and how to allow it, without switching it off', () => {
    const log =
      '[1234:FATAL:setuid_sandbox_host.cc(163)] The SUID sandbox helper binary was found, but is not configured correctly.';
    const text = diagnoseDesktop(
      log,
      '/home/u/scanner/node_modules/.pnpm/electron@1/node_modules/electron/dist/electron',
    ).join('\n');
    expect(text).toMatch(/песочниц/);
    expect(text).toContain(
      'chmod 4755 "/home/u/scanner/node_modules/.pnpm/electron@1/node_modules/electron/dist/chrome-sandbox"',
    );
    expect(diagnoseDesktop('No usable sandbox! Update your kernel')[0]).toMatch(/песочниц/);
  });

  it('names a missing desktop library', () => {
    const log =
      'electron: error while loading shared libraries: libnss3.so: cannot open shared object file';
    expect(diagnoseDesktop(log)[0]).toMatch(/libnss3\.so/);
  });

  it('recognises a session with no display, and root', () => {
    expect(diagnoseDesktop('Missing X server or $DISPLAY')[0]).toMatch(/графического сеанса/);
    expect(diagnoseDesktop('Running as root without --no-sandbox is not supported')[0]).toMatch(
      /root/,
    );
    expect(graphicalSession({}, 'linux')).toBe(false);
    expect(graphicalSession({ WAYLAND_DISPLAY: 'wayland-0' }, 'linux')).toBe(true);
    expect(graphicalSession({}, 'darwin')).toBe(true);
  });

  it('never runs the window without its sandbox', () => {
    const sources = [
      ...['main.mjs', 'desktop.mjs', 'guard.mjs'].map((name) =>
        path.join(ROOT, 'scripts', 'launch', name),
      ),
      path.join(ROOT, 'apps', 'electron', 'main.mjs'),
    ].map((file) => fs.readFileSync(file, 'utf8'));
    for (const source of sources)
      expect(source).not.toMatch(/no-sandbox'|sandbox: false|nodeIntegration: true/);
  });
});

describe('Chromium for audits', () => {
  it('knows the directories playwright makes for the pinned revisions', () => {
    const json = JSON.stringify({
      browsers: [
        { name: 'chromium', revision: '1234' },
        { name: 'chromium-headless-shell', revision: '1234' },
        { name: 'firefox', revision: '9' },
      ],
    });
    expect(chromiumDirs('/b', json)).toEqual([
      path.join('/b', 'chromium-1234'),
      path.join('/b', 'chromium_headless_shell-1234'),
    ]);
  });

  it('reads the libraries the loader could not find', () => {
    const ldd = `\tlinux-vdso.so.1 (0x00007ffd)\n\tlibnss3.so => not found\n\tlibc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x1)\n\tlibgbm.so.1 => not found\n`;
    expect(missingLibraries(ldd)).toEqual(['libnss3.so', 'libgbm.so.1']);
  });
});

describe('launcher files', () => {
  it('keeps the line endings each interpreter needs', () => {
    const attributes = fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8');
    for (const rule of [
      '*.sh text eol=lf',
      '*.command text eol=lf',
      '*.bat text eol=crlf',
      '*.ps1 text eol=crlf',
    ]) {
      expect(attributes).toContain(rule);
    }
    for (const name of ['LAUNCH_LIN.sh', 'LAUNCH_MAC.command', 'scripts/launch/bootstrap.sh']) {
      expect(fs.readFileSync(path.join(ROOT, name), 'utf8')).not.toContain('\r');
    }
    for (const name of ['LAUNCH_WIN.bat', 'scripts/launch/bootstrap.ps1']) {
      const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
      expect(text.replace(/\r\n/g, '')).not.toContain('\n');
    }
    // Windows PowerShell 5.1 reads a script without a BOM in the ANSI code page: the Russian messages would be noise.
    expect(fs.readFileSync(path.join(ROOT, 'scripts/launch/bootstrap.ps1')).subarray(0, 3)).toEqual(
      Buffer.from([0xef, 0xbb, 0xbf]),
    );
  });
});
