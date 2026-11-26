// What a machine without a development setup needs, prepared under .scanner: a pinned pnpm, the workspace's
// dependencies (Electron's binary included), the worker bundle, the built UI and Chromium for audits. Every
// download is pinned to a version and a checksum; each step is skipped when its stamp says nothing changed.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

import {
  LaunchError,
  ROOT,
  WINDOWS,
  download,
  fingerprint,
  hashTree,
  install,
  run,
  tail,
  untar,
} from './common.mjs';

const target = () => `${process.platform}-${process.arch}`;

const PNPM_VERSION = '10.15.0';
const PNPM_SHA256 = '84c19e788d7d7ee248e4a6b7152f8ebba0f4fe7380a5f443ca17d76c030052d2';

const WORKER_DIR = path.join(ROOT, 'apps', 'worker');
const UI_DIR = path.join(ROOT, 'apps', 'desktop');
const ELECTRON_APP = path.join(ROOT, 'apps', 'electron');
export const SERVER_MAIN = path.join(ROOT, 'apps', 'local-server', 'src', 'main.mjs');
export const WORKER_BUNDLE = path.join(WORKER_DIR, 'dist', 'worker.cjs');
export const UI_DIST = path.join(UI_DIR, 'dist');
export const ELECTRON_MAIN_DIR = ELECTRON_APP;

export async function ensurePnpm(dirs) {
  const dir = path.join(dirs.runtime, `pnpm-${PNPM_VERSION}`);
  await install(dir, PNPM_VERSION, async (staging) => {
    const archive = await download(
      `https://registry.npmjs.org/pnpm/-/pnpm-${PNPM_VERSION}.tgz`,
      path.join(dirs.downloads, `pnpm-${PNPM_VERSION}.tgz`),
      PNPM_SHA256,
      'pnpm',
    );
    await untar(archive, staging);
  });
  const cli = path.join(dir, 'package', 'bin', 'pnpm.cjs');
  if (!fs.existsSync(cli))
    throw new LaunchError(`В каталоге pnpm нет bin/pnpm.cjs — удалите ${dir} и запустите снова.`);
  return cli;
}

const packageSources = () =>
  fs
    .readdirSync(path.join(ROOT, 'packages'))
    .sort()
    .flatMap((name) => [
      path.join('packages', name, 'src'),
      path.join('packages', name, 'package.json'),
    ]);

export const depsStamp = () =>
  fingerprint(
    fs.readFileSync(path.join(ROOT, 'pnpm-lock.yaml')),
    process.version,
    target(),
    PNPM_VERSION,
  );

const viteCli = () => path.join(UI_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

export const depsPresent = () =>
  fs.existsSync(viteCli()) &&
  fs.existsSync(path.join(WORKER_DIR, 'node_modules', 'esbuild')) &&
  fs.existsSync(path.join(WORKER_DIR, 'node_modules', 'better-sqlite3')) &&
  fs.existsSync(path.join(ELECTRON_APP, 'node_modules', 'electron', 'package.json'));

// pnpm keeps its store and caches in .scanner on a machine that has none; a checkout a developer already
// installed keeps the store it was installed from, or pnpm would purge node_modules to switch stores.
function pnpmArgs(dirs) {
  const args = [
    'install',
    '--frozen-lockfile',
    '--reporter=append-only',
    '--config.confirmModulesPurge=false',
  ];
  if (!fs.existsSync(path.join(ROOT, 'node_modules', '.modules.yaml'))) {
    args.push(`--store-dir=${path.join(dirs.cache, 'pnpm-store')}`);
  }
  args.push(
    `--config.cache-dir=${path.join(dirs.cache, 'pnpm-cache')}`,
    `--config.state-dir=${path.join(dirs.cache, 'pnpm-state')}`,
  );
  return args;
}

export async function installDeps(dirs, pnpm, log) {
  const result = await run(process.execPath, [pnpm, ...pnpmArgs(dirs)], { log, timeout: 1800000 });
  if (result.status !== 0 || !depsPresent()) {
    const detail = tail(`${result.stdout}\n${result.stderr}`);
    const hints = [detail];
    if (/ERR_PNPM_OUTDATED_LOCKFILE|frozen-lockfile/i.test(detail)) {
      hints.push(
        'pnpm-lock.yaml не соответствует package.json. Верните файлы проекта в исходное состояние.',
      );
    } else {
      hints.push('Проверьте подключение к интернету и запустите снова.');
    }
    throw new LaunchError('Не удалось установить зависимости (pnpm install).', ...hints);
  }
}

// better-sqlite3 is a native module: its prebuilt binary must match this Node's ABI. When no prebuilt exists
// for the platform, pnpm compiled it — and without a compiler that failed silently until the worker starts.
export async function checkSqlite(log) {
  const probe = await run(
    process.execPath,
    ['-e', "require('better-sqlite3')(':memory:').close()"],
    {
      cwd: WORKER_DIR,
      log,
      timeout: 60000,
    },
  );
  if (probe.status === 0) return;
  const compiler =
    process.platform === 'darwin'
      ? 'Command Line Tools: xcode-select --install'
      : WINDOWS
        ? '«Visual Studio Build Tools» с компонентом «Desktop development with C++»'
        : 'python3, make и g++ (Ubuntu/Debian: sudo apt-get install -y python3 make g++)';
  throw new LaunchError(
    `Модуль базы данных better-sqlite3 не загружается под Node.js ${process.version}.`,
    tail(probe.stderr, 6),
    'Готовой сборки для этой системы не нашлось, а собрать её на месте не удалось.',
    `Для сборки нужны: ${compiler}. Установите и удалите папку node_modules, затем запустите снова.`,
  );
}

const ELECTRON_ATTEMPTS = 4;

const electronPackage = () => {
  try {
    return fs.realpathSync(path.join(ELECTRON_APP, 'node_modules', 'electron'));
  } catch {
    return null;
  }
};

// require('electron') downloads a missing binary on the spot, silently and once: the files are read instead.
export function electronBinary() {
  const dir = electronPackage();
  if (!dir) return null;
  try {
    const binary = path.join(
      dir,
      'dist',
      fs.readFileSync(path.join(dir, 'path.txt'), 'utf8').trim(),
    );
    return fs.existsSync(binary) ? binary : null;
  } catch {
    return null;
  }
}

// pnpm does not run Electron's install script (pnpm-workspace.yaml onlyBuiltDependencies); the binary comes from
// GitHub's release CDN, whose connections now and then time out: a few tries before giving up.
export async function ensureElectron(dirs, log) {
  const dir = electronPackage();
  if (!dir) throw new LaunchError('Пакет electron не установлен.');
  const env = { ...process.env, electron_config_cache: path.join(dirs.cache, 'electron') };
  let result;
  for (let attempt = 1; attempt <= ELECTRON_ATTEMPTS && !electronBinary(); attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
    result = await run(process.execPath, [path.join(dir, 'install.js')], {
      cwd: dir,
      env,
      log,
      timeout: 900000,
    });
  }
  if (!electronBinary()) {
    throw new LaunchError(
      `Не удалось скачать Electron (попыток: ${ELECTRON_ATTEMPTS}).`,
      tail(result?.stderr || ''),
      'Проверьте подключение к GitHub и запустите снова.',
    );
  }
  return electronBinary();
}

export const workerStamp = () =>
  hashTree(ROOT, [
    'apps/worker/src',
    'apps/worker/build.mjs',
    'apps/worker/package.json',
    'pnpm-lock.yaml',
    ...packageSources(),
  ]);

export const workerBuilt = () => fs.existsSync(WORKER_BUNDLE);

export async function buildWorker(log) {
  const result = await run(process.execPath, [path.join(WORKER_DIR, 'build.mjs')], {
    cwd: WORKER_DIR,
    log,
    timeout: 600000,
  });
  if (result.status !== 0 || !workerBuilt()) {
    throw new LaunchError(
      'Не удалось собрать worker (apps/worker).',
      tail(result.stderr || result.stdout),
    );
  }
}

export const uiStamp = () =>
  hashTree(ROOT, [
    'apps/desktop/src',
    'apps/desktop/index.html',
    'apps/desktop/vite.config.ts',
    'apps/desktop/package.json',
    'pnpm-lock.yaml',
    ...packageSources(),
  ]);

export const uiBuilt = () => fs.existsSync(path.join(UI_DIST, 'index.html'));

// The same `vite build` as `pnpm --filter @scanner/desktop vite:build`, without the type check: that one is for
// developers.
export async function buildUi(log) {
  const result = await run(process.execPath, [viteCli(), 'build'], {
    cwd: UI_DIR,
    log,
    timeout: 900000,
  });
  if (result.status !== 0 || !uiBuilt()) {
    throw new LaunchError(
      'Не удалось собрать интерфейс (apps/desktop).',
      tail(result.stderr || result.stdout),
    );
  }
}

// ---------------------------------------------------------------- Chromium for audits

function playwright() {
  const require = createRequire(path.join(WORKER_DIR, 'package.json'));
  const dir = path.dirname(require.resolve('playwright-core/package.json'));
  return { dir, cli: path.join(dir, 'cli.js') };
}

// The directories `playwright install chromium` makes for the pinned revisions, as browsers.json names them.
export function chromiumDirs(browsersDir, browsersJson) {
  const { browsers } = JSON.parse(browsersJson);
  return ['chromium', 'chromium-headless-shell']
    .map((name) => browsers.find((entry) => entry.name === name))
    .filter(Boolean)
    .map((entry) => path.join(browsersDir, `${entry.name.replace(/-/g, '_')}-${entry.revision}`));
}

export function chromiumInstalled(browsersDir) {
  const dirs = chromiumDirs(
    browsersDir,
    fs.readFileSync(path.join(playwright().dir, 'browsers.json'), 'utf8'),
  );
  return (
    dirs.length > 0 && dirs.every((dir) => fs.existsSync(path.join(dir, 'INSTALLATION_COMPLETE')))
  );
}

export async function installChromium(browsersDir, log) {
  const result = await run(process.execPath, [playwright().cli, 'install', 'chromium'], {
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersDir },
    log,
    timeout: 1800000,
  });
  if (result.status !== 0 || !chromiumInstalled(browsersDir)) {
    throw new LaunchError(
      'Не удалось скачать Chromium для аудитов.',
      tail(result.stderr || result.stdout),
      'Проверьте подключение к интернету и запустите снова.',
    );
  }
}

function findFile(dir, names) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && names.includes(entry.name)) return full;
    if (entry.isDirectory()) {
      const found = findFile(full, names);
      if (found) return found;
    }
  }
  return null;
}

// `ldd` lines of the libraries the loader could not find: the ones Chromium needs from the system.
export const missingLibraries = (lddOutput) =>
  [...String(lddOutput).matchAll(/^\s*(\S+)\s+=>\s+not found/gm)].map((match) => match[1]);

// Chromium on Linux needs system libraries (NSS, ATK, GBM, …) that only the administrator can install. Returns
// null when nothing is missing, or the lines telling how to fix it.
export async function chromiumLibraries(browsersDir, log) {
  if (process.platform !== 'linux') return null;
  const dirs = chromiumDirs(
    browsersDir,
    fs.readFileSync(path.join(playwright().dir, 'browsers.json'), 'utf8'),
  );
  const missing = new Set();
  for (const dir of dirs) {
    const binary = findFile(dir, ['chrome-headless-shell', 'headless_shell', 'chrome']);
    if (!binary) continue;
    const result = await run('ldd', [binary], { timeout: 30000 });
    for (const library of missingLibraries(result.stdout)) missing.add(library);
  }
  if (!missing.size) return null;
  const lines = [`Не хватает системных библиотек: ${[...missing].join(', ')}.`];
  const plan = await run(
    process.execPath,
    [playwright().cli, 'install-deps', '--dry-run', 'chromium'],
    { log, timeout: 60000 },
  );
  const packages = tail(plan.stdout, 200)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[a-z0-9][a-z0-9.+-]+$/.test(line));
  if (plan.status === 0 && packages.length) {
    lines.push(
      'Установите их (нужны права администратора):',
      `  sudo apt-get install -y ${packages.join(' ')}`,
    );
  } else {
    lines.push(
      'Установите пакеты с этими библиотеками пакетным менеджером системы (нужны права администратора).',
    );
  }
  return lines;
}
