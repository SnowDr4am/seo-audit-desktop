import { redact, redactString } from './redact.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogContext = Record<string, unknown>;

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
  child(context: LogContext): Logger;
}

export type LogSink = (line: string) => void;

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type CreateLoggerOptions = {
  /** stdout carries the NDJSON IPC protocol, so logs must go somewhere else. */
  sink?: LogSink;
  level?: LogLevel;
  base?: LogContext;
};

export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const sink = options.sink ?? ((line) => process.stderr.write(`${line}\n`));
  const minLevel = LEVEL_ORDER[options.level ?? 'info'];
  const base = options.base ?? {};

  const write = (level: LogLevel, message: string, context?: LogContext): void => {
    if (LEVEL_ORDER[level] < minLevel) return;
    const payload = {
      ts: new Date().toISOString(),
      level,
      // The message goes through the same filter as the context. A caller that interpolates a
      // provider error into the string would otherwise write past a layer whose whole job is
      // that nothing reaches a log line (SECURITY.md § 6).
      msg: redactString(message),
      ...(redact({ ...base, ...context }) as LogContext),
    };
    sink(JSON.stringify(payload));
  };

  return {
    debug: (m, c) => write('debug', m, c),
    info: (m, c) => write('info', m, c),
    warn: (m, c) => write('warn', m, c),
    error: (m, c) => write('error', m, c),
    child: (context) => createLogger({ ...options, sink, base: { ...base, ...context } }),
  };
}

export const nullLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => nullLogger,
};
