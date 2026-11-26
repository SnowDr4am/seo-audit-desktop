/**
 * Names the worker publishes on stdout and the desktop window listens for. Tauri v2 accepts
 * an event name made of alphanumerics, `-`, `/`, `:` and `_` and nothing else
 * (`tauri::event::EventName`): a dotted name is dropped by `AppHandle::emit` without an error
 * the window can observe, and the window's own `listen` call rejects. Both sides read the
 * names from here so the two can never disagree.
 */
export const WORKER_EVENTS = {
  ready: 'worker:ready',
  auditProgress: 'audit:progress',
} as const;

export const TAURI_EVENT_NAME = /^[\p{L}\p{N}\-/:_]+$/u;
