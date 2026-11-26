// The two halves of a launch. The front is the process in the operator's window; the launch proper runs without
// a console of its own, holds every child, and tells the front what to show and what to ask over an IPC channel.
// Once Scanner's window is open the front goes, and the window it ran in closes with it. Before that, the front
// going (its window closed, Ctrl+C there) calls the launch off.
import { spawn, spawnSync } from 'node:child_process';
import process from 'node:process';
import readline from 'node:readline';

// null: nobody at a console to answer.
const askConsole = (question) =>
  new Promise((resolve) => {
    if (!process.stdin.isTTY) return resolve(null);
    const lines = readline.createInterface({ input: process.stdin, output: process.stdout });
    lines.question(question, (answer) => {
      lines.close();
      resolve(answer);
    });
  });

// Out of the front's console and terminal session, and on Windows out of the job Node puts its children in, which
// dies with the front and would take the launch — and every child the launch holds — with it. Detached, the launch
// has no console at all on Windows: console programs it starts are started without a window (common.mjs run,
// processes.mjs Session.start).
export function startLaunch(script, args, { cwd, env }) {
  return spawn(process.execPath, [script, ...args], {
    cwd,
    env,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
}

// Resolves {open: true} once the launch says Scanner is open (the front is to go and leave the launch running), or
// {code} when the launch ended before that.
export function watchLaunch(
  child,
  { show = (line) => console.log(line), answer = askConsole } = {},
) {
  return new Promise((resolve) => {
    child.on('message', async (message) => {
      if ('line' in message) show(message.line);
      else if ('ask' in message) {
        const reply = await answer(message.ask);
        if (child.connected) child.send({ answer: reply });
      } else if (message.open) {
        child.disconnect();
        child.unref();
        resolve({ open: true });
      }
    });
    child.once('exit', (code) => resolve({ code: code ?? 1 }));
  });
}

export const callOff = (child) => {
  if (child.connected) child.disconnect();
};

// Terminal on macOS keeps a window open after its program ends. Ours is closed by its tty, from a process out of
// that tty's session a moment after the front is gone — nothing of it left running in the window by then.
export function closeMacTerminal() {
  if (
    process.platform !== 'darwin' ||
    process.env.TERM_PROGRAM !== 'Apple_Terminal' ||
    !process.stdin.isTTY
  )
    return;
  const tty = spawnSync('tty', [], {
    stdio: ['inherit', 'pipe', 'ignore'],
    encoding: 'utf8',
  }).stdout?.trim();
  if (!/^\/dev\/ttys\d+$/.test(tty || '')) return;
  const script = [
    'tell application "Terminal"',
    'repeat with w in windows',
    'repeat with t in tabs of w',
    `if tty of t is "${tty}" then`,
    'close w',
    'return',
    'end if',
    'end repeat',
    'end repeat',
    'end tell',
  ];
  spawn('/bin/sh', ['-c', `sleep 1; osascript ${script.map((line) => `-e '${line}'`).join(' ')}`], {
    detached: true,
    stdio: 'ignore',
  })
    .on('error', () => {})
    .unref();
}

// The launch's side of the channel.
export const toFront = {
  send(message) {
    if (process.connected) process.send(message);
  },
  // null: no front to ask, or it went before answering.
  ask(question) {
    if (!process.connected) return Promise.resolve(null);
    return new Promise((resolve) => {
      const done = (value) => {
        process.off('message', answered);
        process.off('disconnect', gone);
        resolve(value);
      };
      const answered = (message) => {
        if ('answer' in message) done(message.answer);
      };
      const gone = () => done(null);
      process.on('message', answered);
      process.once('disconnect', gone);
      this.send({ ask: question });
    });
  },
  open() {
    this.send({ open: true });
  },
};
