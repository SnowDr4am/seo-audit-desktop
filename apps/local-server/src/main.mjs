// Started by the launcher (scripts/launch/main.mjs):
//   node main.mjs --port <port> --data-dir <dir> --worker <worker.cjs> --ui <dist>
// with SCANNER_SHELL_TOKEN and SCANNER_SHELL_INSTANCE in its environment. It stops, and stops the worker, once
// its stdin closes: the launcher holds that pipe, and it closes however the launcher ends.
import path from 'node:path';
import process from 'node:process';

import { createShellServer } from './server.mjs';
import { WorkerClient } from './worker.mjs';

const argOf = (name) => {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
};

const port = Number(argOf('--port'));
const dataDir = argOf('--data-dir');
const resultDir = path.resolve(process.cwd(), 'result');
const workerBundle = argOf('--worker');
const uiDir = argOf('--ui');
const token = process.env.SCANNER_SHELL_TOKEN ?? '';
const instance = process.env.SCANNER_SHELL_INSTANCE ?? '';

if (
  !Number.isInteger(port) ||
  port <= 0 ||
  !dataDir ||
  !workerBundle ||
  !uiDir ||
  token.length < 32 ||
  !instance
) {
  console.error(
    'usage: main.mjs --port <port> --data-dir <dir> --worker <worker.cjs> --ui <dist> ' +
      '(SCANNER_SHELL_TOKEN, SCANNER_SHELL_INSTANCE in the environment)',
  );
  process.exit(2);
}

const log = (text) => process.stderr.write(text);

// The worker gets neither the token nor the launch id: it has no use for them.
const workerEnv = { ...process.env };
delete workerEnv.SCANNER_SHELL_TOKEN;
delete workerEnv.SCANNER_SHELL_INSTANCE;

let shell;
const worker = new WorkerClient({
  command: process.execPath,
  args: [workerBundle, '--data-dir', dataDir, '--result-dir', resultDir],
  cwd: process.cwd(),
  env: workerEnv,
  onEvent: (name, payload) => shell?.broadcast(name, payload),
  onLog: log,
});

shell = createShellServer({
  port,
  token,
  instance,
  worker,
  uiDir,
  resultDir,
  log,
});

let stopping = null;
const stop = () => {
  stopping ??= (async () => {
    await shell.close();
    await worker.stop();
    process.exit(0);
  })();
  return stopping;
};

process.stdin.on('end', stop);
process.stdin.on('error', stop);
process.stdin.resume();
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, stop);

try {
  await shell.listen();
} catch (error) {
  log(`cannot listen on 127.0.0.1:${port}: ${error.code || error.message}\n`);
  process.exit(error.code === 'EADDRINUSE' ? 3 : 1);
}
worker.ensure();
log(`listening on 127.0.0.1:${port}\n`);
