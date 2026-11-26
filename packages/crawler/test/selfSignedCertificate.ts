import { generateKeyPairSync, sign } from 'node:crypto';

/**
 * A throwaway certificate minted in-process for the TLS probe test. Node can generate keys but
 * not certificates, and shelling out to `openssl` turns an unrelated CLI dependency into a test
 * failure, so the few dozen bytes of X.509 around the key are assembled here. Nothing here ships.
 */

const der = (tag: number, content: Buffer): Buffer => {
  if (content.length < 0x80) return Buffer.concat([Buffer.from([tag, content.length]), content]);
  const length: number[] = [];
  for (let rest = content.length; rest > 0; rest = Math.floor(rest / 256))
    length.unshift(rest % 256);
  return Buffer.concat([Buffer.from([tag, 0x80 | length.length, ...length]), content]);
};

const sequence = (...parts: Buffer[]): Buffer => der(0x30, Buffer.concat(parts));
const set = (...parts: Buffer[]): Buffer => der(0x31, Buffer.concat(parts));
const integer = (value: Buffer): Buffer =>
  der(0x02, (value[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value);
const bitString = (value: Buffer): Buffer => der(0x03, Buffer.concat([Buffer.from([0]), value]));
const octetString = (value: Buffer): Buffer => der(0x04, value);
const utf8String = (value: string): Buffer => der(0x0c, Buffer.from(value, 'utf8'));
const explicit = (index: number, value: Buffer): Buffer => der(0xa0 | index, value);
const nullValue = Buffer.from([0x05, 0x00]);

const oid = (dotted: string): Buffer => {
  const parts = dotted.split('.').map(Number);
  const bytes = [parts[0]! * 40 + parts[1]!];
  for (const part of parts.slice(2)) {
    const chunks = [part % 128];
    for (let rest = Math.floor(part / 128); rest > 0; rest = Math.floor(rest / 128))
      chunks.unshift((rest % 128) | 0x80);
    bytes.push(...chunks);
  }
  return der(0x06, Buffer.from(bytes));
};

const utcTime = (at: Date): Buffer => {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp =
    pad(at.getUTCFullYear() % 100) +
    pad(at.getUTCMonth() + 1) +
    pad(at.getUTCDate()) +
    pad(at.getUTCHours()) +
    pad(at.getUTCMinutes()) +
    pad(at.getUTCSeconds()) +
    'Z';
  return der(0x17, Buffer.from(stamp, 'ascii'));
};

const pem = (label: string, body: Buffer): string =>
  `-----BEGIN ${label}-----\n${(body.toString('base64').match(/.{1,64}/g) ?? []).join('\n')}\n-----END ${label}-----\n`;

const commonName = (value: string): Buffer =>
  sequence(set(sequence(oid('2.5.4.3'), utf8String(value))));

const extension = (id: string, value: Buffer): Buffer => sequence(oid(id), octetString(value));

/** Self-signed, RSA-2048/SHA-256, valid for a day, with `127.0.0.1` as an IP SAN. */
export function selfSignedCertificate(): { cert: string; key: string } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spki = publicKey.export({ type: 'spki', format: 'der' });

  const signatureAlgorithm = sequence(oid('1.2.840.113549.1.1.11'), nullValue);
  const name = commonName('127.0.0.1');
  const now = Date.now();
  const subjectAltName = extension('2.5.29.17', sequence(der(0x87, Buffer.from([127, 0, 0, 1]))));
  const basicConstraints = extension('2.5.29.19', sequence());

  const tbs = sequence(
    explicit(0, integer(Buffer.from([2]))),
    integer(Buffer.from([0x01])),
    signatureAlgorithm,
    name,
    sequence(utcTime(new Date(now - 60_000)), utcTime(new Date(now + 24 * 60 * 60 * 1000))),
    name,
    spki,
    explicit(3, sequence(subjectAltName, basicConstraints)),
  );

  const signature = sign('sha256', tbs, privateKey);

  return {
    cert: pem('CERTIFICATE', sequence(tbs, signatureAlgorithm, bitString(signature))),
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}
