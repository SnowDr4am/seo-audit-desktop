// The Scanner window of the LAUNCH_* launchers: a sandboxed window onto the local server they started
// (apps/local-server), nothing more. Closing it quits, and the launcher then stops the server and the worker.
// Started again while it runs (a second launch from the same folder), it only brings the running window forward.
import { app, BrowserWindow, shell } from 'electron';
import fs from 'node:fs';

import { externalUrl, sameOrigin, shellUrl } from './policy.mjs';

let window = null;

function openExternal(target) {
  const url = externalUrl(target);
  if (url) void shell.openExternal(url);
}

// The launcher keeps its own console window open until Scanner is on screen, then closes it: this tells it so.
function announceShown() {
  const file = process.env.SCANNER_SHOWN_FILE;
  if (!file) return;
  try {
    fs.writeFileSync(file, String(process.pid));
  } catch {
    // The launcher's window then simply stays open.
  }
}

function bringForward() {
  console.log('second launch: bringing the window forward');
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function createWindow(url) {
  const origin = new URL(url).origin;
  window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 880,
    minHeight: 620,
    title: 'Scanner — SEO Audit',
    show: false,
    backgroundColor: '#ffffff',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.setMenuBarVisibility(false);
  // On Wayland without a GPU `ready-to-show` of a window created hidden may never come: the page is loaded and
  // nothing is on screen. Showing must not depend on it alone.
  let shown = false;
  const reveal = () => {
    if (shown || !window || window.isDestroyed()) return;
    shown = true;
    window.show();
    announceShown();
  };
  window.once('ready-to-show', reveal);
  window.webContents.once('did-finish-load', reveal);
  window.on('closed', () => {
    window = null;
  });
  // Report PDFs and every outside link open in the system browser; the window shows Scanner and nothing else.
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    openExternal(target);
    return { action: 'deny' };
  });
  const keepHome = (event, target) => {
    if (sameOrigin(target, origin)) return;
    event.preventDefault();
    openExternal(target);
  };
  window.webContents.on('will-navigate', keepHome);
  window.webContents.on('will-redirect', keepHome);
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  window.webContents.session.setPermissionCheckHandler(() => false);
  return window.loadURL(url);
}

// Some Linux GPU stacks crash the GPU process and blank the window; this interface does not need the GPU.
app.disableHardwareAcceleration();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', bringForward);
  app.on('window-all-closed', () => app.quit());
  app
    .whenReady()
    .then(() => {
      const url = shellUrl(process.env.SCANNER_SHELL_URL);
      if (!url)
        throw new Error(
          `Недопустимый адрес Scanner: ${process.env.SCANNER_SHELL_URL ?? '(не задан)'}`,
        );
      return createWindow(url);
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
