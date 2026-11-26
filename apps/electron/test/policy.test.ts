import { describe, expect, it } from 'vitest';

import { externalUrl, sameOrigin, shellUrl } from '../policy.mjs';

describe('what the Scanner window loads', () => {
  it('is only the local server the launcher started, opened with a one-time code', () => {
    const url = 'http://127.0.0.1:47631/?code=abcdefghijklmnopqrstuvwxyz012345';
    expect(shellUrl(url)).toBe(url);
    for (const other of [
      undefined,
      'http://localhost:47631/?code=abcdefghijklmnopqrstuvwxyz012345',
      'http://127.0.0.1.evil.example:47631/?code=abcdefghijklmnopqrstuvwxyz012345',
      'https://example.com/?code=abcdefghijklmnopqrstuvwxyz012345',
      'file:///etc/passwd',
      'http://127.0.0.1:99999/?code=abcdefghijklmnopqrstuvwxyz012345',
      'http://127.0.0.1:47631/?code=short',
    ]) {
      expect(shellUrl(other)).toBeNull();
    }
  });

  it('keeps navigation on its own origin and hands only web links to the system', () => {
    expect(sameOrigin('http://127.0.0.1:47631/audits', 'http://127.0.0.1:47631')).toBe(true);
    expect(sameOrigin('http://127.0.0.1:47632/', 'http://127.0.0.1:47631')).toBe(false);
    expect(sameOrigin('not a url', 'http://127.0.0.1:47631')).toBe(false);
    expect(externalUrl('https://example.com/page')).toBe('https://example.com/page');
    for (const unsafe of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'smb://host/share',
      'nonsense',
    ]) {
      expect(externalUrl(unsafe)).toBeNull();
    }
  });
});
