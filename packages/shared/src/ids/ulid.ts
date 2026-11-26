import { randomBytes } from 'node:crypto';

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TIME_LEN = 10;
const RANDOM_LEN = 16;

function encodeTime(now: number): string {
  let out = '';
  let value = now;
  for (let i = TIME_LEN - 1; i >= 0; i -= 1) {
    out = ENCODING[value % 32]! + out;
    value = Math.floor(value / 32);
  }
  return out;
}

function encodeRandom(): string {
  const bytes = randomBytes(RANDOM_LEN);
  let out = '';
  for (let i = 0; i < RANDOM_LEN; i += 1) {
    out += ENCODING[bytes[i]! % 32]!;
  }
  return out;
}

/** Lexicographically sortable id: audit history sorts by id without a separate sort column. */
export function ulid(now: number = Date.now()): string {
  return encodeTime(now) + encodeRandom();
}
