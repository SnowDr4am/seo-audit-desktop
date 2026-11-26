import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { parseTargetUrl, resolveAllowedAddress } from '../src/net/urlGuard.js';

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    return error instanceof AppError ? error.code : 'NOT_AN_APP_ERROR';
  }
  return 'NO_ERROR';
};

describe('parseTargetUrl', () => {
  it('adds https:// when the scheme is missing', () => {
    expect(parseTargetUrl('example.com').toString()).toBe('https://example.com/');
  });

  it.each(['file:///etc/passwd', 'ftp://example.com', 'javascript:alert(1)', 'data:text/html,x'])(
    'rejects %s',
    (input) => {
      expect(codeOf(() => parseTargetUrl(input))).toBe('URL_SCHEME_NOT_ALLOWED');
    },
  );

  it('rejects empty input', () => {
    expect(codeOf(() => parseTargetUrl('   '))).toBe('URL_INVALID');
  });

  it('rejects embedded credentials', () => {
    expect(codeOf(() => parseTargetUrl('https://user:pass@example.com'))).toBe('URL_INVALID');
  });

  it('drops the fragment', () => {
    expect(parseTargetUrl('https://example.com/a#b').toString()).toBe('https://example.com/a');
  });
});

describe('resolveAllowedAddress', () => {
  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 as const }];

  it.each(['localhost', 'app.localhost', 'printer.local', 'db.internal'])(
    'blocks host %s by name',
    async (host) => {
      await expect(resolveAllowedAddress(host, { lookup: publicLookup })).rejects.toMatchObject({
        code: 'URL_HOST_BLOCKED',
      });
    },
  );

  it.each(['127.0.0.1', '169.254.169.254', '10.1.2.3'])(
    'blocks literal address %s without touching DNS',
    async (host) => {
      await expect(resolveAllowedAddress(host, { lookup: publicLookup })).rejects.toMatchObject({
        code: 'URL_ADDRESS_BLOCKED',
      });
    },
  );

  it('blocks a public hostname that resolves into a private range', async () => {
    await expect(
      resolveAllowedAddress('rebind.example.com', {
        lookup: async () => [{ address: '192.168.0.10', family: 4 as const }],
      }),
    ).rejects.toMatchObject({ code: 'URL_ADDRESS_BLOCKED' });
  });

  it('blocks when any resolved address is private, even if another one is public', async () => {
    await expect(
      resolveAllowedAddress('mixed.example.com', {
        lookup: async () => [
          { address: '93.184.216.34', family: 4 as const },
          { address: '169.254.169.254', family: 4 as const },
        ],
      }),
    ).rejects.toMatchObject({ code: 'URL_ADDRESS_BLOCKED' });
  });

  it('returns the address the connection must be pinned to', async () => {
    await expect(resolveAllowedAddress('example.com', { lookup: publicLookup })).resolves.toEqual({
      address: '93.184.216.34',
      family: 4,
    });
  });

  it('surfaces resolver failures as a domain error', async () => {
    await expect(
      resolveAllowedAddress('nx.example.com', {
        lookup: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    ).rejects.toMatchObject({ code: 'DNS_RESOLUTION_FAILED' });
  });
});
