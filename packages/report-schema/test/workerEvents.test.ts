import { describe, expect, it } from 'vitest';
import { TAURI_EVENT_NAME, WORKER_EVENTS } from '../src/workerEvents.js';

describe('worker event names', () => {
  it.each(Object.entries(WORKER_EVENTS))('%s is a legal Tauri event name', (_key, name) => {
    expect(name).toMatch(TAURI_EVENT_NAME);
  });

  it('rejects the dotted form Tauri silently drops', () => {
    expect('audit.progress').not.toMatch(TAURI_EVENT_NAME);
  });
});
