// Runs a program that has no graceful stop of its own (the Electron window) and ends it when the launcher goes:
// the launcher holds a pipe on this process's stdin, and the pipe closes however the launcher stops — a clean
// exit, Ctrl+C, a closed console window or a crash.
import { spawn } from 'node:child_process';
import process from 'node:process';

const [command, ...args] = process.argv.slice(2);
// Not windowsHide: for a GUI program on Windows that is SW_HIDE, and its window would start hidden. The window is
// no console program, so it opens no console either.
const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const stop = () => {
  if (child.exitCode === null && child.signalCode === null) child.kill();
};
process.stdin.on('end', stop);
process.stdin.on('error', stop);
process.stdin.resume();
for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, stop);
child.once('error', (error) => {
  console.error(`${command}: ${error.message}`);
  process.exit(127);
});
child.once('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
