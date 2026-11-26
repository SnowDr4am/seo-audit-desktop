import tls from 'node:tls';
import { probeBudgets } from '@scanner/config';
import type { TlsReport } from '@scanner/report-schema';
import { assertHostAllowed, resolveAllowedAddress } from '@scanner/shared';

export type TlsProbeOptions = { allowPrivateTargets?: boolean; port?: number };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Certificate basics only (CP2 § 12): reachable over HTTPS, the certificate is currently
 * valid, it matches the hostname, and when it expires. This is technical availability and
 * trust information for an SEO report — it is deliberately not a security assessment, and
 * every unknown stays `null` rather than being reported as a pass.
 */
export function probeTls(hostname: string, options: TlsProbeOptions = {}): Promise<TlsReport> {
  const budget = probeBudgets.tls;
  return new Promise<TlsReport>((resolve) => {
    const unknown = (code: string): TlsReport => ({
      checked: true,
      valid: null,
      hostname_match: null,
      issuer: null,
      subject: null,
      valid_from: null,
      valid_to: null,
      days_until_expiry: null,
      protocol: null,
      error_code: code,
    });

    try {
      assertHostAllowed(hostname, options.allowPrivateTargets === true);
    } catch {
      resolve(unknown('URL_HOST_BLOCKED'));
      return;
    }

    // The same address guard the HTTP layer applies: a probe must not reach an address
    // `safeFetch` would have refused (SECURITY.md § 4).
    resolveAllowedAddress(hostname, {
      ...(options.allowPrivateTargets === undefined
        ? {}
        : { allowPrivateTargets: options.allowPrivateTargets }),
    }).then(
      () => {
        const socket = tls.connect(
          {
            host: hostname,
            port: options.port ?? 443,
            servername: hostname,
            timeout: budget.timeoutMs,
            // The handshake must complete either way: a rejected certificate is the finding.
            rejectUnauthorized: false,
          },
          () => {
            const certificate = socket.getPeerCertificate();
            const field = (value: string | string[] | undefined): string | null =>
              value === undefined ? null : Array.isArray(value) ? (value[0] ?? null) : value;
            const validTo = certificate.valid_to ?? null;
            const expiry = validTo === null ? null : Date.parse(validTo);
            const authorized = socket.authorized;
            const error = socket.authorizationError;

            resolve({
              checked: true,
              valid: authorized || error === undefined ? authorized : false,
              hostname_match:
                error === undefined ? authorized : String(error) !== 'ERR_TLS_CERT_ALTNAME_INVALID',
              issuer: field(certificate.issuer?.O) ?? field(certificate.issuer?.CN),
              subject: field(certificate.subject?.CN),
              valid_from: certificate.valid_from ?? null,
              valid_to: validTo,
              days_until_expiry:
                expiry === null || Number.isNaN(expiry)
                  ? null
                  : Math.floor((expiry - Date.now()) / DAY_MS),
              protocol: socket.getProtocol(),
              error_code: authorized ? null : error === undefined ? null : String(error),
            });
            socket.end();
          },
        );

        socket.setTimeout(budget.timeoutMs, () => {
          socket.destroy();
          resolve(unknown('REQUEST_TIMEOUT'));
        });
        socket.on('error', () => {
          socket.destroy();
          resolve(unknown('NETWORK_ERROR'));
        });
      },
      () => resolve(unknown('URL_ADDRESS_BLOCKED')),
    );
  });
}
