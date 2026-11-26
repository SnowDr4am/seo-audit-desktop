import { describe, expect, it } from 'vitest';

import { parseSse } from '../src/lib/httpTransport.js';

describe('the event stream of the local server', () => {
  it('yields complete events and keeps the unfinished tail', () => {
    const first = parseSse(
      ': connected\n\nevent: audit:progress\ndata: {"percent":1}\n\nevent: audit:prog',
    );
    expect(first.events).toEqual([{ event: 'audit:progress', data: '{"percent":1}' }]);
    const second = parseSse(`${first.rest}ress\ndata: {"percent":2}\n\n: ping\n\n`);
    expect(second.events).toEqual([{ event: 'audit:progress', data: '{"percent":2}' }]);
    expect(second.rest).toBe('');
  });

  it('reads CRLF streams and multi-line data', () => {
    expect(parseSse('data: a\r\ndata: b\r\n\r\n').events).toEqual([
      { event: 'message', data: 'a\nb' },
    ]);
  });
});
