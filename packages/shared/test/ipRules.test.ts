import { describe, expect, it } from 'vitest';
import { classifyBlockedIp, isPublicUnicastIp } from '../src/net/ipRules.js';

describe('classifyBlockedIp', () => {
  it.each([
    ['127.0.0.1', 'loopback'],
    ['127.1.2.3', 'loopback'],
    ['10.0.0.1', 'private'],
    ['172.16.0.1', 'private'],
    ['172.31.255.255', 'private'],
    ['192.168.1.1', 'private'],
    ['169.254.169.254', 'link_local'],
    ['100.64.0.1', 'cgnat'],
    ['0.0.0.0', 'unspecified'],
    ['224.0.0.1', 'multicast'],
    ['255.255.255.255', 'broadcast'],
    ['::1', 'loopback'],
    ['fc00::1', 'unique_local'],
    ['fe80::1', 'link_local'],
    ['ff02::1', 'multicast'],
  ])('blocks %s as %s', (address, reason) => {
    expect(classifyBlockedIp(address)).toBe(reason);
  });

  it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'])(
    'allows public address %s',
    (address) => {
      expect(isPublicUnicastIp(address)).toBe(true);
    },
  );

  it('unwraps IPv4-mapped IPv6 before applying the IPv4 ranges', () => {
    expect(classifyBlockedIp('::ffff:10.0.0.1')).toBe('private');
    expect(classifyBlockedIp('::ffff:127.0.0.1')).toBe('loopback');
    expect(classifyBlockedIp('::ffff:8.8.8.8')).toBeNull();
  });

  it('treats 172.32.0.1 as public — the private block ends at 172.31', () => {
    expect(classifyBlockedIp('172.32.0.1')).toBeNull();
  });
});
