import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/logging/logger.js';
import { REDACTED, redact } from '../src/logging/redact.js';

describe('redact', () => {
  it('removes secrets by field name regardless of case', () => {
    expect(redact({ apiKey: 'abc', Authorization: 'Bearer x', nested: { token: 't' } })).toEqual({
      apiKey: REDACTED,
      Authorization: REDACTED,
      nested: { token: REDACTED },
    });
  });

  it('scrubs bearer and sk- values that arrive inside free text', () => {
    expect(redact('called with Bearer abc.def-123 and sk-livekey12345')).toBe(
      `called with ${REDACTED} and ${REDACTED}`,
    );
  });

  it('leaves ordinary values untouched', () => {
    expect(redact({ url: 'https://example.com', count: 3 })).toEqual({
      url: 'https://example.com',
      count: 3,
    });
  });
});

describe('createLogger', () => {
  it('writes JSON lines through the redaction layer', () => {
    const sink = vi.fn();
    createLogger({ sink, level: 'debug' }).info('provider call', { apiKey: 'secret-value' });

    const line = JSON.parse(sink.mock.calls[0]![0] as string) as Record<string, unknown>;
    expect(line['msg']).toBe('provider call');
    expect(line['apiKey']).toBe(REDACTED);
    expect(sink.mock.calls[0]![0]).not.toContain('secret-value');
  });
});
