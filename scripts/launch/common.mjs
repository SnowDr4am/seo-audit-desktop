// What every step of the launcher shares: where things live, how a step reports, how a download is
// trusted and how "already done" is remembered.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WINDOWS = process.platform === 'win32';

// Everything under .scanner is disposable: deleting it costs a download and a rebuild. Audits live in the
// app data directory shared with the Tauri app and the CLI, never here.
export function layout(root = ROOT) {
  const base = path.join(root, '.scanner');
  return {
    root,
    base,
    runtime: path.join(base, 'runtime'),
    cache: path.join(base, 'cache'),
    downloads: path.join(base, 'cache', 'downloads'),
    logs: path.join(base, 'logs'),
    state: path.join(base, 'state'),
    profile: path.join(base, 'state', 'electron-profile'),
  };
}

// SCANNER_COLOR: the launch runs without a console of its own and its lines are shown in the user's window,
// which says whether it takes colour.
export const colour =
  (process.stdout.isTTY || process.env.SCANNER_COLOR === '1') && !process.env.NO_COLOR;
const paint = (code, text) => (colour ? `\x1b[${code}m${text}\x1b[0m` : text);
export const style = {
  ok: paint(32, '✓'),
  fail: paint(31, '✗'),
  step: paint(36, '›'),
  warn: paint(33, '!'),
};
export const bold = (text) => paint(1, text);
// relay: where a launch without a console sends its lines to be shown.
export const transcript = { log: null, relay: null };
export function print(text) {
  if (transcript.relay) transcript.relay(text);
  else console.log(text);
  // eslint-disable-next-line no-control-regex -- the colour codes paint() itself writes
  transcript.log?.write(`${text.replace(/\x1b\[\d+m/g, '')}\n`);
}
export const say = (icon, text) => print(`${icon} ${text}`);

export class LaunchError extends Error {
  constructor(title, ...hints) {
    super(title);
    this.hints = hints;
  }
}

// Output of a helper goes to the launcher's log, not the console: the console shows steps, the log
// shows why a step failed. windowsHide: the launch has no console on Windows, and a console program
// started from it without CREATE_NO_WINDOW would open a window of its own.
export function run(
  command,
  args,
  { cwd = ROOT, env = process.env, timeout = 600000, input, log } = {},
) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      log?.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      log?.write(chunk);
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({ status: -1, stdout, stderr: String(error.message) });
    });
    child.once('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr, timedOut });
    });
    // A child that exits before reading its input closes the pipe first; its exit status tells the story.
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

export const tail = (text, lines = 12) =>
  String(text || '')
    .trim()
    .split(/\r?\n/)
    .slice(-lines)
    .join('\n');

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

const DOWNLOAD_ATTEMPTS = 3;

// The file is trusted only by the checksum pinned in the launcher, never by what the server says about it.
export async function download(url, file, sha256, label) {
  if (fs.existsSync(file) && (await sha256File(file)) === sha256) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // A dropped connection or a timeout is retried; an answer like 404 is not going to change.
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchOnce(url, file, sha256, label);
    } catch (error) {
      if (!error.transient || attempt === DOWNLOAD_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
    }
  }
}

async function fetchOnce(url, file, sha256, label) {
  const partial = `${file}.part`;
  const failed = (error) =>
    Object.assign(
      new LaunchError(
        `Не удалось скачать ${label}: ${error.cause?.code || error.message}`,
        'Проверьте подключение к интернету и запустите снова.',
      ),
      { transient: true },
    );
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15 * 60 * 1000) });
  } catch (error) {
    throw failed(error);
  }
  if (!response.ok) {
    throw Object.assign(
      new LaunchError(`Не удалось скачать ${label}: сервер ответил ${response.status}`, url),
      {
        transient: response.status >= 500,
      },
    );
  }
  const out = fs.createWriteStream(partial);
  try {
    for await (const chunk of response.body) {
      if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
    }
  } catch (error) {
    out.destroy();
    fs.rmSync(partial, { force: true });
    throw failed(error);
  }
  await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
  if ((await sha256File(partial)) !== sha256) {
    fs.rmSync(partial, { force: true });
    throw new LaunchError(
      `Скачанный ${label} не совпал с ожидаемой контрольной суммой — файл удалён.`,
      'Это бывает при обрыве загрузки или подмене файла по дороге. Запустите снова.',
    );
  }
  fs.renameSync(partial, file);
  return file;
}

// Unpacks into a sibling directory and renames it into place: a directory that exists is a whole one.
export async function install(dir, version, unpack) {
  const marker = path.join(dir, '.scanner-version');
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === version) return false;
  const staging = `${dir}.staging`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  await unpack(staging);
  fs.writeFileSync(path.join(staging, '.scanner-version'), version);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(staging, dir);
  return true;
}

// Windows' own bsdtar reads zip and tar.gz alike; the one from Git Bash on PATH would not.
export async function untar(archive, dest) {
  const tar = WINDOWS
    ? path.join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
  const result = await run(tar, ['-xf', archive, '-C', dest]);
  if (result.status !== 0)
    throw new LaunchError(`Не удалось распаковать ${path.basename(archive)}`, tail(result.stderr));
}

export function fingerprint(...parts) {
  const hash = crypto.createHash('sha256');
  for (const part of parts)
    hash
      .update(typeof part === 'string' || Buffer.isBuffer(part) ? part : JSON.stringify(part))
      .update('\0');
  return hash.digest('hex');
}

const SKIPPED = new Set(['node_modules', 'dist', 'target', '.turbo']);

// Every file under the given paths, in a stable order; missing paths count as empty.
export function hashTree(root, entries) {
  const hash = crypto.createHash('sha256');
  const walk = (relative) => {
    const full = path.join(root, relative);
    if (!fs.existsSync(full)) return;
    if (fs.statSync(full).isDirectory()) {
      for (const name of fs.readdirSync(full).sort())
        if (!SKIPPED.has(name)) walk(path.join(relative, name));
      return;
    }
    hash
      .update(relative.split(path.sep).join('/'))
      .update('\0')
      .update(fs.readFileSync(full))
      .update('\0');
  };
  for (const entry of entries) walk(entry);
  return hash.digest('hex');
}

export class Stamps {
  constructor(file) {
    this.file = file;
    try {
      this.values = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      this.values = {};
    }
  }

  fresh(name, value) {
    return this.values[name] === value;
  }

  set(name, value) {
    this.values[name] = value;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2));
  }
}

const LOG_LIMIT = 5 * 1024 * 1024;

// POSIX modes only; on Windows the user profile's ACL is what keeps other users out.
export function restrictDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.chmodSync(dir, 0o700);
  } catch {
    // A file system without POSIX modes.
  }
}

// Logs name the sites audited and the paths of this machine: only their owner reads them.
export function openLog(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.log`);
  if (fs.existsSync(file) && fs.statSync(file).size > LOG_LIMIT) fs.renameSync(file, `${file}.1`);
  const fd = fs.openSync(file, 'a', 0o600);
  fs.writeSync(fd, `\n===== ${new Date().toISOString()} =====\n`);
  return { file, fd, write: (chunk) => fs.writeSync(fd, chunk) };
}

export function readLogTail(file, lines = 15) {
  try {
    return tail(fs.readFileSync(file, 'utf8').split('\n===== ').pop(), lines);
  } catch {
    return '';
  }
}
