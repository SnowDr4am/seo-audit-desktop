import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';

/** Must stay in sync with `tauri.conf.json#identifier`: both resolve the same directory. */
export const APP_IDENTIFIER = 'app.ceoscanner.desktop';

/**
 * Mirrors Tauri v2 `app_data_dir()` so the worker started from the CLI reads and writes
 * the same database as the worker started by the desktop shell.
 */
export function resolveAppDataDir(identifier: string = APP_IDENTIFIER): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming');
    return path.join(appData, identifier);
  }
  if (process.platform === 'darwin') {
    return path.join(homedir(), 'Library', 'Application Support', identifier);
  }
  const xdg = process.env.XDG_DATA_HOME;
  const base = xdg !== undefined && xdg !== '' ? xdg : path.join(homedir(), '.local', 'share');
  return path.join(base, identifier);
}

export type AppPaths = {
  dataDir: string;
  databaseFile: string;
  secretKeyFile: string;
  auditsDir: string;
  browsersDir: string;
  auditDir: (auditId: string) => string;
  auditResultFile: (auditId: string) => string;
  auditPdfFile: (auditId: string) => string;
};

export function createAppPaths(dataDir: string): AppPaths {
  const auditsDir = path.join(dataDir, 'audits');
  const auditDir = (auditId: string): string => path.join(auditsDir, auditId);
  return {
    dataDir,
    databaseFile: path.join(dataDir, 'scanner.db'),
    // The key that encrypts provider credentials stored in the database (secretBox.ts). It lives
    // in a file, not in the database, so a copy of scanner.db alone reveals nothing.
    secretKeyFile: path.join(dataDir, 'secret.key'),
    auditsDir,
    browsersDir: path.join(dataDir, 'browsers'),
    auditDir,
    auditResultFile: (auditId) => path.join(auditDir(auditId), 'audit.json'),
    auditPdfFile: (auditId) => path.join(auditDir(auditId), 'report.pdf'),
  };
}

/** Logs carry a hash instead of the URL itself so target paths never leak into log files. */
export const hashUrl = (url: string): string =>
  createHash('sha256').update(url).digest('hex').slice(0, 16);
