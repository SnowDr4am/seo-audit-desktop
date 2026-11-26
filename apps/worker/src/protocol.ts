import type { AppErrorJson } from '@scanner/shared';

export type WorkerRequest = {
  id: string;
  method: string;
  params?: Record<string, unknown>;
};

type WorkerResponse =
  { id: string; ok: true; result: unknown } | { id: string; ok: false; error: AppErrorJson };

type WorkerEvent = { event: string; payload: unknown };

export type WorkerMessage = WorkerResponse | WorkerEvent;

export const PROTOCOL_VERSION = 1;
