import { describe, expect, it } from 'vitest';
import { computeIndexability } from '../src/technical/indexability.js';

const base = {
  httpStatus: 200,
  isHtml: true,
  robotsState: 'allowed' as const,
  metaDirectives: [] as string[],
  xRobotsTag: null,
  canonicalState: 'self' as const,
};

describe('indexability', () => {
  it('is true when nothing blocks it', () => {
    expect(computeIndexability(base)).toEqual({ value: true, blocked_by: [], reason_code: null });
  });

  it('is false for a non-200 response, with the status as the reason', () => {
    expect(computeIndexability({ ...base, httpStatus: 404 })).toMatchObject({
      value: false,
      reason_code: 'http_404',
    });
  });

  it('is blocked by meta noindex', () => {
    expect(computeIndexability({ ...base, metaDirectives: ['noindex'] })).toMatchObject({
      value: false,
      blocked_by: ['meta'],
      reason_code: 'meta_noindex',
    });
  });

  it('is blocked by X-Robots-Tag: none', () => {
    expect(computeIndexability({ ...base, xRobotsTag: 'none' })).toMatchObject({
      blocked_by: ['header'],
      reason_code: 'x_robots_noindex',
    });
  });

  it('lists robots and meta separately when both apply', () => {
    expect(
      computeIndexability({ ...base, robotsState: 'disallowed', metaDirectives: ['noindex'] }),
    ).toMatchObject({ blocked_by: ['robots', 'meta'], reason_code: 'robots_disallow' });
  });

  it('treats a canonical to another URL as canonicalized away, not as an error', () => {
    expect(computeIndexability({ ...base, canonicalState: 'other' })).toMatchObject({
      value: false,
      blocked_by: ['canonical'],
      reason_code: 'canonicalized_to_other_url',
    });
  });

  it('does not treat an unknown robots verdict as a block', () => {
    expect(computeIndexability({ ...base, robotsState: 'unknown' }).value).toBe(true);
  });
});
