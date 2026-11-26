import readline from 'node:readline';
import { AppError } from '@scanner/shared';
import { createRuntime } from './composition.js';
import { createHandlers } from './handlers.js';
import { WORKER_EVENTS } from '@scanner/report-schema';
import type { WorkerMessage, WorkerRequest } from './protocol.js';

/**
 * NDJSON over stdio (ADR-0003). stdout carries the protocol and nothing else — every log
 * line goes to stderr, otherwise a stray `console.log` would corrupt the stream.
 */
export function startWorkerServer(
  options: { dataDir?: string; resultDir?: string; allowPrivateTargets?: boolean } = {},
): void {
  const send = (message: WorkerMessage | Record<string, unknown>): void => {
    process.stdout.write(`${JSON.stringify(message)}\n`);
  };

  const runtime = createRuntime({
    ...(options.dataDir === undefined ? {} : { dataDir: options.dataDir }),
    ...(options.resultDir === undefined ? {} : { resultDir: options.resultDir }),
    ...(options.allowPrivateTargets === undefined
      ? {}
      : { allowPrivateTargets: options.allowPrivateTargets }),
  });

  const handlers = createHandlers(runtime, (event, payload) => send({ event, payload }));

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (trimmed === '') return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      runtime.logger.error('received a malformed request line');
      return;
    }

    const request = parsed as unknown as WorkerRequest;

    const handler = handlers[request.method];
    if (handler === undefined) {
      send({
        id: request.id,
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: `Unknown method ${request.method}` },
      });
      return;
    }

    handler(request.params ?? {})
      .then((result) => send({ id: request.id, ok: true, result }))
      .catch((error: unknown) => {
        const appError = AppError.from(error);
        runtime.logger.error('request failed', {
          method: request.method,
          code: appError.code,
          message: appError.message,
        });
        send({ id: request.id, ok: false, error: appError.toJSON() });
      });
  });

  rl.on('close', () => {
    runtime.close();
    process.exit(0);
  });

  runtime.logger.info('worker ready', { dataDir: runtime.dataDir });
  send({ event: WORKER_EVENTS.ready, payload: { dataDir: runtime.dataDir } });
}
