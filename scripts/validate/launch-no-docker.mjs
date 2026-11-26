import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from './lib.mjs';

// A disposable clean checkout with spaces in its path. No app data or API keys are copied.
// Docker traps prove that neither preparation nor the worker handshake invokes a container tool.
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner launch '));
const checkout = path.join(temporary, 'project');
const excluded = new Set([
  'node_modules',
  '.git',
  '.scanner',
  'audits',
  'dist',
  'target',
  'resources',
  '.codex',
  '.agents',
]);
fs.cpSync(ROOT, checkout, {
  recursive: true,
  filter: (source) =>
    !excluded.has(path.basename(source)) && !path.basename(source).startsWith('.env'),
});
const bin = path.join(temporary, 'bin');
fs.mkdirSync(bin);
const marker = path.join(temporary, 'container-invoked');
for (const name of ['docker', 'docker-compose', 'podman']) {
  fs.writeFileSync(
    path.join(bin, `${name}${process.platform === 'win32' ? '.cmd' : ''}`),
    process.platform === 'win32'
      ? `@echo off\r\necho invoked>"${marker}"\r\nexit /b 127\r\n`
      : `#!/bin/sh\nprintf invoked > '${marker}'\nexit 127\n`,
    { mode: 0o755 },
  );
}
const env = {
  ...process.env,
  PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
  DOCKER_HOST: 'tcp://127.0.0.1:1',
  SCANNER_DATA_DIR: path.join(temporary, 'data'),
  SCANNER_IN_TERMINAL: '1',
};
for (const key of [
  'OPENROUTER_API_KEY',
  'YANDEX_SEARCH_API_KEY',
  'YANDEX_FOLDER_ID',
  'CRUX_API_KEY',
])
  delete env[key];
console.log(`Clean launch directory: ${checkout}`);
const windows = process.platform === 'win32';
const command = windows ? 'powershell.exe' : '/bin/sh';
const args = windows
  ? [
      '-NoProfile',
      '-Command',
      `& '${path.join(checkout, 'LAUNCH_WIN.bat').replaceAll("'", "''")}' --check --browser; exit $LASTEXITCODE`,
    ]
  : [
      path.join(checkout, process.platform === 'darwin' ? 'LAUNCH_MAC.command' : 'LAUNCH_LIN.sh'),
      '--check',
      '--browser',
    ];
for (const pass of ['cold', 'warm']) {
  const started = Date.now();
  const child = spawn(command, args, { cwd: checkout, env, stdio: 'inherit' });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (code !== 0 || fs.existsSync(marker))
    throw new Error(
      `Launch ${pass} failed: exit=${code}, container invoked=${fs.existsSync(marker)}`,
    );
  console.log(
    `${pass}: PASS (${((Date.now() - started) / 1000).toFixed(1)}s), no container invocation.`,
  );
}
console.log(`Artifacts kept for inspection: ${temporary}`);
