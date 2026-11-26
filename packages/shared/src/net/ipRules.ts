import { isIP } from 'node:net';

export type IpBlockReason =
  | 'loopback'
  | 'private'
  | 'link_local'
  | 'cgnat'
  | 'unspecified'
  | 'broadcast'
  | 'multicast'
  | 'reserved'
  | 'unique_local'
  | 'not_an_ip';

function parseIpv4(value: string): number[] | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function classifyIpv4(octets: number[]): IpBlockReason | null {
  const [a, b] = octets as [number, number, number, number];
  if (a === 0) return 'unspecified';
  if (a === 127) return 'loopback';
  if (a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 169 && b === 254) return 'link_local';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 192 && b === 0) return 'reserved';
  if (a === 198 && (b === 18 || b === 19)) return 'reserved';
  if (a >= 224 && a <= 239) return 'multicast';
  if (a >= 240) return a === 255 && octets.every((o) => o === 255) ? 'broadcast' : 'reserved';
  return null;
}

/** Expands `::ffff:10.0.0.1` and `::10.0.0.1` so the IPv4 rules apply to them too. */
function unwrapIpv4Mapped(value: string): string | null {
  const match = /^::(?:ffff:)?((?:\d{1,3}\.){3}\d{1,3})$/i.exec(value);
  return match ? match[1]! : null;
}

function expandIpv6(value: string): number[] | null {
  const withoutZone = value.split('%')[0]!;
  const halves = withoutZone.split('::');
  if (halves.length > 2) return null;

  const toGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups: number[] = [];
    for (const chunk of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(chunk)) return null;
      groups.push(parseInt(chunk, 16));
    }
    return groups;
  };

  const head = toGroups(halves[0]!);
  const tail = halves.length === 2 ? toGroups(halves[1]!) : [];
  if (head === null || tail === null) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;

  const fill = 8 - head.length - tail.length;
  if (fill < 0) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}

function classifyIpv6(groups: number[]): IpBlockReason | null {
  const first = groups[0]!;
  if (groups.every((g) => g === 0)) return 'unspecified';
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return 'loopback';

  // `::ffff:10.0.0.1` and `::ffff:a00:1` are the same address; only the first spelling looks
  // like an IPv4 literal. A resolver that answers in the second form would otherwise walk an
  // internal address past the IPv4 rules entirely.
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const embedded = [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff];
    return classifyIpv4(embedded) ?? null;
  }

  if ((first & 0xfe00) === 0xfc00) return 'unique_local';
  if ((first & 0xffc0) === 0xfe80) return 'link_local';
  if ((first & 0xff00) === 0xff00) return 'multicast';
  return null;
}

/**
 * SECURITY.md § 2.2. Returns the reason an address must not be connected to,
 * or `null` when the address is a routable public unicast address.
 */
export function classifyBlockedIp(address: string): IpBlockReason | null {
  const mapped = unwrapIpv4Mapped(address);
  const candidate = mapped ?? address;
  const kind = isIP(candidate);

  if (kind === 4) {
    const octets = parseIpv4(candidate);
    return octets === null ? 'not_an_ip' : classifyIpv4(octets);
  }
  if (kind === 6) {
    const groups = expandIpv6(candidate);
    return groups === null ? 'not_an_ip' : classifyIpv6(groups);
  }
  return 'not_an_ip';
}

export const isPublicUnicastIp = (address: string): boolean => classifyBlockedIp(address) === null;
