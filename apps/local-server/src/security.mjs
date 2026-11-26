// What the local server accepts, as pure functions. The server listens on 127.0.0.1 only, but any web page the
// user opens can still send requests there: a foreign Host is DNS rebinding, a foreign or `null` Origin is a
// cross-site request, and neither ever gets past these checks.
import crypto from 'node:crypto';

const LOOPBACK_NAMES = ['127.0.0.1', 'localhost'];

export const allowedHost = (host, port) =>
  LOOPBACK_NAMES.some((name) => host === `${name}:${port}`);

const allowedOrigins = (port) => LOOPBACK_NAMES.map((name) => `http://${name}:${port}`);

// No Origin at all is a same-origin GET or a program that is not a browser; a present one must be ours.
export const allowedOrigin = (origin, port) =>
  origin === undefined || allowedOrigins(port).includes(origin);

// Fetch metadata, where the browser sends it: nothing reaches the API from another site.
export const allowedFetchSite = (site) =>
  site === undefined || site === 'same-origin' || site === 'none';

export function sameSecret(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function bearer(header) {
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header ?? '');
  return match ? match[1] : null;
}

// The worker's own audit ids are ULIDs; nothing else ever names a report on disk.
export const validAuditId = (value) =>
  typeof value === 'string' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(value);

const TICKET_TTL = 60 * 60 * 1000;

const ticketMac = (secret, auditId, expires) =>
  crypto.createHmac('sha256', secret).update(`report\0${auditId}\0${expires}`).digest('base64url');

// A report link that works outside the page (a new tab, the system browser), where no header can be sent: it
// opens that one report and nothing else, and only for a while.
export function signTicket(secret, auditId, now = Date.now(), ttl = TICKET_TTL) {
  const expires = now + ttl;
  return `${expires}.${ticketMac(secret, auditId, expires)}`;
}

export function verifyTicket(secret, auditId, ticket, now = Date.now()) {
  const match = /^(\d{1,16})\.([A-Za-z0-9_-]+)$/.exec(ticket ?? '');
  if (!match) return false;
  const expires = Number(match[1]);
  return expires > now && sameSecret(match[2], ticketMac(secret, auditId, expires));
}
