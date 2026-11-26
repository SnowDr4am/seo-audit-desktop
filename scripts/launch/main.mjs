#!/usr/bin/env node
// What LAUNCH_WIN, LAUNCH_MAC and LAUNCH_LIN run once they have a Node.js: make sure the dependencies and builds
// match this folder, start the local server (apps/local-server, which runs the worker) and open the Scanner
// window (apps/electron) or a browser tab — and stop all of it when the window is closed.
// Started again while Scanner runs from this folder, it brings the running one forward and starts nothing.
//
// Two processes. The one started from the user's window checks for a running Scanner, then starts the launch
// proper (--supervise) without a console of its own and shows its progress. Once the Scanner window is open it
// ends, and the window it was shown in closes; the supervising process — the one holding every child — stops it
// all when the Scanner window is closed.
//
//   --check      prepare everything, start the server once, check it and the worker answer, stop — no window
//   --browser    open Scanner in the browser instead of its own window
//   --supervise  the launch proper, started by the launcher itself
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  LaunchError,
  ROOT,
  Stamps,
  bold,
  colour,
  layout,
  openLog,
  print,
  readLogTail,
  restrictDir,
  say,
  style,
  transcript,
} from './common.mjs';
import { diagnoseDesktop, graphicalSession } from './desktop.mjs';
import { callOff, closeMacTerminal, startLaunch, toFront, watchLaunch } from './front.mjs';
import { InstanceRecord, handshake, inspect, launchCode } from './instance.mjs';
import { PORT, freePort, portFree, portHolder } from './ports.mjs';
import { Session } from './processes.mjs';
import {
  ELECTRON_MAIN_DIR,
  SERVER_MAIN,
  UI_DIST,
  WORKER_BUNDLE,
  buildUi,
  buildWorker,
  checkSqlite,
  chromiumInstalled,
  chromiumLibraries,
  depsPresent,
  depsStamp,
  electronBinary,
  ensureElectron,
  ensurePnpm,
  installChromium,
  installDeps,
  uiBuilt,
  uiStamp,
  workerBuilt,
  workerStamp,
} from './runtime.mjs';
import { createAppPaths, resolveAppDataDir } from '../../packages/shared/src/paths.ts';

// Install scripts of packages and the tools they start call `node` by name: it must be this one, since a clean
// machine has no other.
process.env.PATH = [path.dirname(process.execPath), process.env.PATH].join(path.delimiter);
process.env.npm_config_update_notifier = 'false';

const SELF = fileURLToPath(import.meta.url);
const GUARD = path.join(ROOT, 'scripts', 'launch', 'guard.mjs');
const flags = new Set(process.argv.slice(2));
const SUPERVISE = flags.has('--supervise');
const dirs = layout();
const session = new Session();
const records = new InstanceRecord(path.join(dirs.state, 'instance.json'));
// The same directory the Tauri app and the CLI use: audits made here are theirs too.
const appPaths = createAppPaths(process.env.SCANNER_DATA_DIR || resolveAppDataDir());

const SERVER_READY = 60000;
// A window that closes this soon with an error did not start; one that ran longer was closed or crashed.
const DESKTOP_STARTUP = 20000;
// How long the server may take to stop the worker once told to (the worker closes its database).
const SERVER_GRACE = 15000;

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'];

const REQUIRED = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'apps/worker/build.mjs',
  'apps/worker/src/main.ts',
  'apps/desktop/index.html',
  'apps/desktop/vite.config.ts',
  'apps/local-server/src/main.mjs',
  'apps/electron/main.mjs',
  'scripts/launch/guard.mjs',
];

const step = (text) => say(style.step, `${text}…`);
const ok = (text) => say(style.ok, text);
const warn = (text, detail) => {
  say(style.warn, text);
  if (detail) print(detail.replace(/^/gm, '   '));
};

let log;
let record = null;
// The previous launch of this folder, when it did not get to clean up: its server may still be stopping.
let previous = null;
let stoppingWith = null;
// The user's window has been told Scanner is open and has gone: nothing is shown there any more.
let handedOff = false;

// ---------------------------------------------------------------- one Scanner per folder

const desktopArgs = () => [
  GUARD,
  electronBinary(),
  ELECTRON_MAIN_DIR,
  `--user-data-dir=${dirs.profile}`,
];

function desktopEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

// The running Scanner is brought forward rather than started twice. Its window is a single-instance Electron app
// with this same profile: starting it again only tells the running one to show itself, and the new process
// exits at once. In the browser, a new tab is opened with a fresh one-time code.
async function bringForward(running) {
  if (running.desktop && electronBinary()) {
    spawn(electronBinary(), [ELECTRON_MAIN_DIR, `--user-data-dir=${dirs.profile}`], {
      env: desktopEnv(),
      cwd: ROOT,
      detached: true,
      stdio: 'ignore',
    })
      .on('error', () => {})
      .unref();
  } else {
    openBrowser(await launchCode(running.port, running.token));
  }
  ok(`Scanner уже запущен из этой папки — показываю его (http://127.0.0.1:${running.port}).`);
}

// Returns true when a running Scanner of this folder took the request and this launch has nothing more to do.
// claim: record this launch as the running one (the supervising process); without it, only look.
async function joinRunning(claim) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const found = records.read();
    const state = await inspect(found);
    if (state === 'running') {
      await bringForward(found);
      return true;
    }
    if (state === 'starting') {
      ok(
        'Scanner из этой папки уже запускается в другом окне — дождитесь его, второй запуск не нужен.',
      );
      return true;
    }
    if (state === 'unknown') {
      throw new LaunchError(
        `Scanner из этой папки уже запущен (процесс ${found.pid}), но не отвечает.`,
        'Закройте окно Scanner или окно его запуска и запустите снова.',
        `Если такого процесса нет, удалите ${records.file} и запустите снова.`,
      );
    }
    if (!claim) return false;
    if (state === 'stale') {
      previous = found;
      records.discard();
    }
    record = records.claim();
    if (record) return false;
  }
  throw new LaunchError('Два запуска Scanner из этой папки одновременно — этот уступает другому.');
}

// ---------------------------------------------------------------- the user's window

// Started by a double click, the window closes with the launcher: the reason must stay readable.
async function pauseOnError() {
  if (!process.env.SCANNER_PAUSE_ON_ERROR || !process.stdin.isTTY) return;
  process.stdout.write('\nНажмите Enter, чтобы закрыть окно.');
  await new Promise((resolve) => process.stdin.once('data', resolve));
}

// Shows the launch proper and goes once it says the Scanner window is open, leaving it running.
async function watch() {
  const child = startLaunch(SELF, [...process.argv.slice(2), '--supervise'], {
    cwd: ROOT,
    env: { ...process.env, SCANNER_COLOR: colour ? '1' : '' },
  });
  // Ctrl+C or a closed window before Scanner is open: the launch stops, and this waits for it to finish stopping.
  for (const signal of SIGNALS) process.removeAllListeners(signal).on(signal, () => callOff(child));
  const result = await watchLaunch(child);
  if (result.open) {
    closeMacTerminal();
    process.exit(0);
  }
  if (result.code !== 0) await pauseOnError();
  process.exit(result.code);
}

function handOff() {
  ok(bold('Scanner открыт.'));
  print('   Это окно закроется само. Остановить Scanner — закрыть его окно.');
  handedOff = true;
  transcript.relay = null;
  toFront.open();
}

// ---------------------------------------------------------------- steps

function preflightFiles() {
  const missing = REQUIRED.filter((name) => !fs.existsSync(path.join(ROOT, name)));
  if (missing.length) {
    throw new LaunchError(
      `В папке проекта не хватает файлов: ${missing.join(', ')}.`,
      'Файлы проекта удалены или повреждены. Скопируйте папку проекта заново.',
    );
  }
  for (const dir of [dirs.runtime, dirs.cache, dirs.logs, dirs.state, appPaths.dataDir]) {
    const probe = path.join(dir, `.write-${process.pid}`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(probe, '');
      fs.rmSync(probe);
    } catch (error) {
      throw new LaunchError(
        `Нет доступа на запись в ${dir}: ${error.code || error.message}.`,
        dir === appPaths.dataDir
          ? 'Это папка данных Scanner в профиле пользователя. Проверьте права на неё.'
          : 'Переместите папку проекта туда, куда у вашего пользователя есть права записи (например, в «Документы»).',
      );
    }
  }
  // Logs, the instance record (it holds the launch's token) and the window profile are this user's alone.
  restrictDir(dirs.base);
}

async function prepare() {
  const stamps = new Stamps(path.join(dirs.state, 'stamps.json'));

  step('Зависимости');
  const deps = depsStamp();
  if (!stamps.fresh('deps', deps) || !depsPresent()) {
    const pnpm = await ensurePnpm(dirs);
    say(style.step, 'Устанавливаю зависимости (pnpm-lock.yaml). Первый раз — несколько минут…');
    await installDeps(dirs, pnpm, log);
    stamps.set('deps', deps);
  }
  await checkSqlite(log);
  ok('Зависимости актуальны');

  let electron = null;
  if (!flags.has('--browser')) {
    try {
      electron =
        electronBinary() ??
        (say(style.step, 'Скачиваю Electron (окно приложения)…'), await ensureElectron(dirs, log));
      ok('Electron на месте');
    } catch (error) {
      warn(
        `Окна приложения не будет: ${error.message}`,
        [...(error.hints ?? []), 'Scanner откроется в браузере.'].filter(Boolean).join('\n'),
      );
    }
  }

  step('Сборка');
  const worker = workerStamp();
  if (!stamps.fresh('worker', worker) || !workerBuilt()) {
    await buildWorker(log);
    stamps.set('worker', worker);
  }
  const ui = uiStamp();
  if (!stamps.fresh('ui', ui) || !uiBuilt()) {
    say(style.step, 'Собираю интерфейс…');
    await buildUi(log);
    stamps.set('ui', ui);
  }
  ok('Worker и интерфейс собраны');

  step('Chromium для аудитов');
  if (!chromiumInstalled(appPaths.browsersDir)) {
    say(style.step, 'Скачиваю Chromium (~300 МБ)…');
    await installChromium(appPaths.browsersDir, log);
  }
  const missing = await chromiumLibraries(appPaths.browsersDir, log);
  if (missing) {
    warn(
      'Chromium не запустится: в системе не хватает библиотек. Аудиты будут падать, история и отчёты доступны.',
      missing.join('\n'),
    );
  } else {
    ok(`Chromium на месте (${appPaths.browsersDir})`);
  }

  step('Ключи провайдеров');
  ok('Задаются во вкладке «Настройки» приложения (хранятся в data-каталоге, не в .env)');
  return { electron };
}

// The port this folder's Scanner last ran on is taken again, so its address does not change between launches. One
// still held by the previous launch of this folder is waited for: its server stops on its own once that launcher
// is gone. Held by another program, the nearest free port above is used and remembered from then on.
async function choosePort() {
  const saved = Number(portState().values.port);
  const preferred = Number.isInteger(saved) && saved > 0 && saved < 65536 ? saved : PORT;
  const deadline = Date.now() + 90000;
  while (
    previous?.port === preferred &&
    !(await portFree(preferred)) &&
    (await handshake(previous.port, previous.token)) === previous.id &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const port = await freePort(preferred);
  if (port !== preferred) {
    const holder = await portHolder(preferred);
    warn(
      `Порт ${preferred} занят ${holder ? `программой ${holder}` : 'другой программой'} — Scanner переходит на ${port} и дальше будет открываться на нём.`,
    );
  }
  portState().set('port', port);
  return port;
}

const portState = () => new Stamps(path.join(dirs.state, 'stamps.json'));

async function api(port, method, params) {
  const response = await fetch(`http://127.0.0.1:${port}/api/worker`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${record.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params }),
    signal: AbortSignal.timeout(60000),
  });
  return response.json();
}

function crashed(entry) {
  const file = path.join(dirs.logs, `${entry.name}.log`);
  say(style.fail, `${entry.name}: неожиданно завершился (код ${entry.code}).`);
  const detail = readLogTail(file);
  if (detail) print(detail.replace(/^/gm, '   '));
  print(`   Полный журнал: ${file}`);
  void shutdown(1);
}

async function startServer() {
  step('Запуск Scanner');
  const port = await choosePort();
  record = records.update(record, { port });
  const serverLog = openLog(dirs.logs, 'server');
  const env = {
    ...process.env,
    SCANNER_SHELL_TOKEN: record.token,
    SCANNER_SHELL_INSTANCE: record.id,
    PLAYWRIGHT_BROWSERS_PATH: appPaths.browsersDir,
  };
  const args = [
    SERVER_MAIN,
    '--port',
    String(port),
    '--data-dir',
    appPaths.dataDir,
    '--worker',
    WORKER_BUNDLE,
    '--ui',
    UI_DIST,
  ];
  const server = session.start('server', process.execPath, args, {
    env,
    cwd: ROOT,
    log: serverLog,
    grace: SERVER_GRACE,
    onExit: crashed,
  });
  const deadline = Date.now() + SERVER_READY;
  while ((await handshake(port, record.token)) !== record.id) {
    if (server.exited) {
      throw new LaunchError(
        server.code === 3
          ? `Порт ${port} заняли, пока Scanner запускался.`
          : 'Сервер Scanner завершился при запуске.',
        server.code === 3 ? 'Запустите снова.' : readLogTail(serverLog.file),
        `Журнал: ${serverLog.file}`,
      );
    }
    if (Date.now() > deadline)
      throw new LaunchError(
        `Сервер Scanner не ответил за ${SERVER_READY / 1000} с.`,
        readLogTail(serverLog.file),
      );
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  // The worker starts with the server; its first answer proves the bundle, better-sqlite3 and the data directory.
  const ping = await api(port, 'worker.ping', {}).catch((error) => ({
    ok: false,
    error: { message: error.message },
  }));
  if (!ping?.ok) {
    throw new LaunchError(
      `Worker Scanner не отвечает: ${ping?.error?.message ?? 'нет ответа'}.`,
      readLogTail(serverLog.file),
      `Журнал: ${serverLog.file}`,
    );
  }
  ok(
    `Scanner ${ping.result.appVersion} работает: http://127.0.0.1:${port}, данные — ${ping.result.dataDir}`,
  );
  record = records.update(record, { phase: 'running' });
  return port;
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    .on('error', () => {})
    .unref();
}

// A browser tab has no close event the launch can hear, so the server is asked who is looking: every open tab of
// Scanner holds its event stream. Once none is left for a while — a reload reconnects well within that — and no
// audit is running, Scanner stops as if its window had been closed.
const TAB_GONE = 30000;
const FIRST_TAB = 180000;
const TAB_POLL = 3000;

async function viewersOf(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { Authorization: `Bearer ${record.token}` },
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function stayInBrowser(port, reason) {
  ok(reason);
  print(
    `   Если вкладка не открылась: запустите LAUNCH_* ещё раз — откроется новая (адрес http://127.0.0.1:${port}).`,
  );
  print(
    `   ${bold('Чтобы остановить Scanner, закройте его вкладку — через полминуты он остановится сам — или это окно (Ctrl+C).')}`,
  );
  const started = Date.now();
  let seen = false;
  let lastAttended = started;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, TAB_POLL));
    if (stoppingWith !== null) return;
    const health = await viewersOf(port);
    const now = Date.now();
    if (health === null) continue;
    if (health.viewers > 0) seen = true;
    if (health.viewers > 0 || health.busy) lastAttended = now;
    if (now - lastAttended > (seen ? TAB_GONE : FIRST_TAB)) {
      ok(seen ? 'Вкладка Scanner закрыта.' : 'Вкладка Scanner так и не открылась.');
      return;
    }
  }
}

async function browserInstead(port, lines, detail) {
  record = records.update(record, { desktop: false });
  if (lines)
    warn(
      lines[0],
      [...lines.slice(1), detail ? `Журнал окна: ${detail}` : ''].filter(Boolean).join('\n'),
    );
  openBrowser(await launchCode(port, record.token));
  await stayInBrowser(port, 'Scanner открыт в браузере.');
}

// The launch lasts exactly as long as the window's process.
async function openDesktop(port, electron) {
  step('Открываю окно Scanner');
  if (!graphicalSession())
    return browserInstead(port, diagnoseDesktop('Missing X server or $DISPLAY'));
  const desktopLog = openLog(dirs.logs, 'desktop');
  // Written by the window once it is on screen: apps/electron/main.mjs.
  const shownFile = path.join(dirs.state, 'desktop-shown');
  fs.rmSync(shownFile, { force: true });
  const env = desktopEnv({
    SCANNER_SHELL_URL: await launchCode(port, record.token),
    SCANNER_SHOWN_FILE: shownFile,
  });
  const started = Date.now();
  const desktop = session.start('desktop', process.execPath, desktopArgs(), {
    env,
    cwd: ROOT,
    log: desktopLog,
  });
  record = records.update(record, { desktop: true });
  while (!desktop.exited && !fs.existsSync(shownFile))
    await new Promise((resolve) => setTimeout(resolve, 250));
  if (!desktop.exited) handOff();
  await desktop.done;
  if (stoppingWith !== null) return;
  if (desktop.code !== 0 && !handedOff && Date.now() - started < DESKTOP_STARTUP) {
    await browserInstead(
      port,
      diagnoseDesktop(readLogTail(desktopLog.file, 60), electron),
      desktopLog.file,
    );
  }
}

// ---------------------------------------------------------------- lifecycle

async function shutdown(code) {
  if (stoppingWith !== null) return;
  stoppingWith = code;
  if (session.children.some((entry) => !entry.exited)) {
    step('Останавливаю Scanner');
    await session.stop();
    ok('Scanner остановлен');
  }
  log?.write(`exit ${code}\n`);
  records.release(record);
  process.exit(code);
}

function report(error) {
  if (error instanceof LaunchError) {
    say(style.fail, error.message);
    for (const hint of error.hints.filter(Boolean)) print(String(hint).replace(/^/gm, '   '));
  } else {
    say(style.fail, `Непредвиденная ошибка: ${error.stack || error}`);
  }
  if (log) print(`   Журнал: ${log.file}`);
}

// In the user's window: a running Scanner is shown instead of starting another, then the launch.
async function main() {
  process.title = 'Scanner';
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  print(`\n${bold(`Scanner ${version} — запуск`)}\n`);
  for (const signal of SIGNALS) process.on(signal, () => process.exit(130));
  preflightFiles();
  if (await joinRunning(false)) return process.exit(0);
  log = openLog(dirs.logs, 'launcher');
  transcript.log = log;
  await watch();
}

// The launch proper: no console of its own, the user's window shows what it prints until Scanner is open.
async function supervise() {
  transcript.relay = (line) => toFront.send({ line });
  for (const signal of SIGNALS) process.on(signal, () => void shutdown(0));
  // The user's window gone before Scanner opened (closed, or Ctrl+C there): the launch is called off.
  process.on('disconnect', () => {
    if (!handedOff) void shutdown(0);
  });
  log = openLog(dirs.logs, 'launcher');
  transcript.log = log;
  if (await joinRunning(true)) return shutdown(0);
  const { electron } = await prepare();
  const port = await startServer();
  if (flags.has('--check')) {
    ok('Проверка пройдена: всё готово к запуску (--check).');
    return shutdown(0);
  }
  if (!electron) await browserInstead(port, null);
  else await openDesktop(port, electron);
  await shutdown(0);
}

(SUPERVISE ? supervise() : main()).catch(async (error) => {
  if (stoppingWith !== null) return;
  report(error);
  if (SUPERVISE) return shutdown(1);
  await pauseOnError();
  process.exit(1);
});
