// The local server behind the LAUNCH_* launchers: the built UI and the worker bridge the Tauri shell provides,
// over HTTP on 127.0.0.1, for the Electron window or a browser tab.
//
// Access. Every API call carries this launch's token as `Authorization: Bearer`. The page gets it by exchanging a
// one-time code from the URL it was opened with (POST /api/session) and keeps it in sessionStorage: a header
// cannot be attached by another site the way a cookie is, so there is no CSRF to defend against, and the long-
// lived token never appears in a URL, a process list or browser history — only a code that is spent on first use.
// Report PDFs are opened outside the page (a tab, the system browser), where no header can be sent: those get a
// short-lived link signed for one report (security.mjs signTicket).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import {
  allowedFetchSite,
  allowedHost,
  allowedOrigin,
  bearer,
  sameSecret,
  signTicket,
  validAuditId,
  verifyTicket,
} from './security.mjs';

const BODY_LIMIT = 1024 * 1024;
const CODE_TTL = 2 * 60 * 1000;
const HEARTBEAT = 15000;

// The same policy as tauri.conf.json, plus what a page served over HTTP needs said explicitly.
const CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const COMMON_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  // A report link carries its ticket in the query: it must not travel on as a Referer.
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  response.writeHead(status, {
    ...COMMON_HEADERS,
    'Content-Type':
      typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(payload);
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(new HttpError(413, 'request body too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'malformed JSON'));
      }
    });
    request.on('error', reject);
  });
}

// Resolves symlinks and `..` before comparing, so the check sees the file the system would actually open.
function insideDir(root, file) {
  let realRoot;
  let realFile;
  try {
    realRoot = fs.realpathSync(root);
    realFile = fs.realpathSync(file);
  } catch {
    return null;
  }
  const relative = path.relative(realRoot, realFile);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return realFile;
}

// worker: {request(method, params) → {ok, result|error}, running}. token: this launch's secret. instance: the
// launch's id, reported on /api/health so a second launch recognises this one.
export function createShellServer({
  port,
  token,
  instance,
  worker,
  uiDir,
  resultDir,
  log = () => {},
}) {
  const codes = new Map();
  const streams = new Set();
  // Audits under way: a browser tab closed mid-audit must not stop the launch that is running it.
  let auditsRunning = 0;

  const issueCode = () => {
    const code = crypto.randomBytes(24).toString('base64url');
    codes.set(code, Date.now() + CODE_TTL);
    return code;
  };

  const spendCode = (code) => {
    const now = Date.now();
    for (const [known, expires] of codes) if (expires <= now) codes.delete(known);
    if (typeof code !== 'string' || !codes.has(code)) return false;
    codes.delete(code);
    return true;
  };

  const broadcast = (name, payload) => {
    const frame = `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const stream of streams) stream.write(frame);
  };

  const authorised = (request) => sameSecret(bearer(request.headers.authorization), token);

  // The worker writes only PDFs to the workspace result directory.
  const reportFile = (auditId) => {
    const file = insideDir(resultDir, path.join(resultDir, `${auditId}.pdf`));
    return file && file.toLowerCase().endsWith('.pdf') ? file : null;
  };

  async function workerCall(body) {
    const { method, params = {} } = body ?? {};
    if (typeof method !== 'string' || !/^[a-zA-Z]+\.[a-zA-Z]+$/.test(method))
      throw new HttpError(400, 'invalid method');
    if (params === null || typeof params !== 'object' || Array.isArray(params))
      throw new HttpError(400, 'invalid params');
    // Writing the report anywhere on disk is the user's decision; in the Tauri shell it is taken in a native save
    // dialog, here in the browser's own download. The generic bridge must not carry it (src-tauri/src/lib.rs).
    if (method === 'report.export' && 'destinationPath' in params) {
      throw new HttpError(
        403,
        'report.export destinationPath is not available over the worker bridge',
      );
    }
    if (method !== 'audit.run') return worker.request(method, params);
    auditsRunning += 1;
    try {
      return await worker.request(method, params);
    } finally {
      auditsRunning -= 1;
    }
  }

  async function reportLink(auditId, download) {
    const answer = await worker.request('report.export', { auditId });
    if (!answer.ok) return answer;
    const produced =
      typeof answer.result?.pdfPath === 'string'
        ? insideDir(resultDir, answer.result.pdfPath)
        : null;
    if (!produced || produced !== reportFile(auditId)) {
      return {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'report is outside the audits directory' },
      };
    }
    const query = new URLSearchParams({ ticket: signTicket(token, auditId) });
    if (download) query.set('download', '1');
    return { ok: true, result: { url: `/api/report/${auditId}.pdf?${query}` } };
  }

  function serveReport(request, response, auditId, query) {
    if (!verifyTicket(token, auditId, query.get('ticket')))
      throw new HttpError(403, 'invalid or expired report link');
    const file = reportFile(auditId);
    if (!file) throw new HttpError(404, 'report not found');
    const disposition = query.get('download') === '1' ? 'attachment' : 'inline';
    response.writeHead(200, {
      ...COMMON_HEADERS,
      'Content-Type': 'application/pdf',
      'Content-Length': fs.statSync(file).size,
      'Content-Disposition': `${disposition}; filename="seo-audit-${auditId}.pdf"`,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(response);
  }

  function events(request, response) {
    response.writeHead(200, {
      ...COMMON_HEADERS,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    response.write(': connected\n\n');
    streams.add(response);
    const heartbeat = setInterval(() => response.write(': ping\n\n'), HEARTBEAT);
    request.on('close', () => {
      clearInterval(heartbeat);
      streams.delete(response);
    });
  }

  function serveStatic(request, response, pathname) {
    if (!uiDir) throw new HttpError(404, 'not found');
    let relative;
    try {
      relative = decodeURIComponent(pathname);
    } catch {
      throw new HttpError(400, 'bad path');
    }
    const candidate = path.join(uiDir, path.normalize(relative));
    let file =
      candidate.startsWith(path.join(uiDir, path.sep)) || candidate === uiDir ? candidate : null;
    if (file && (!fs.existsSync(file) || fs.statSync(file).isDirectory())) file = null;
    // The UI is one page: any path without a file of its own is that page.
    if (!file) {
      if (path.extname(relative)) throw new HttpError(404, 'not found');
      file = path.join(uiDir, 'index.html');
    }
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const html = type.startsWith('text/html');
    response.writeHead(200, {
      ...COMMON_HEADERS,
      'Content-Type': type,
      'Cache-Control': html ? 'no-store' : 'max-age=3600',
      ...(html ? { 'Content-Security-Policy': CSP } : {}),
    });
    if (request.method === 'HEAD') return response.end();
    fs.createReadStream(file).pipe(response);
  }

  async function route(request, response) {
    if (!allowedHost(request.headers.host, port)) throw new HttpError(421, 'unexpected host');
    if (!allowedOrigin(request.headers.origin, port))
      throw new HttpError(403, 'cross-origin request refused');
    const url = new URL(request.url, `http://127.0.0.1:${port}`);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        throw new HttpError(405, 'method not allowed');
      return serveStatic(request, response, pathname);
    }
    if (!allowedFetchSite(request.headers['sec-fetch-site']))
      throw new HttpError(403, 'cross-site request refused');

    const report = /^\/api\/report\/([^/]+)\.pdf$/.exec(pathname);
    if (report && request.method === 'GET') {
      if (!validAuditId(report[1])) throw new HttpError(404, 'report not found');
      return serveReport(request, response, report[1], url.searchParams);
    }

    if (pathname === '/api/session' && request.method === 'POST') {
      const body = await readJson(request);
      if (!spendCode(body?.code)) throw new HttpError(401, 'invalid or used launch code');
      return send(response, 200, { token });
    }

    if (!authorised(request)) throw new HttpError(401, 'unauthorised');

    if (pathname === '/api/health' && request.method === 'GET') {
      // viewers and busy let the launcher stop Scanner once its last browser tab is closed.
      return send(response, 200, {
        instance,
        worker: worker.running,
        viewers: streams.size,
        busy: auditsRunning > 0,
      });
    }
    if (pathname === '/api/launch-code' && request.method === 'POST') {
      return send(response, 200, { code: issueCode() });
    }
    if (pathname === '/api/worker' && request.method === 'POST') {
      return send(response, 200, await workerCall(await readJson(request)));
    }
    if (pathname === '/api/events' && request.method === 'GET') {
      return events(request, response);
    }
    const link = /^\/api\/report\/([^/]+)\/link$/.exec(pathname);
    if (link && request.method === 'POST') {
      if (!validAuditId(link[1])) throw new HttpError(404, 'report not found');
      const body = await readJson(request);
      return send(response, 200, await reportLink(link[1], body?.download === true));
    }
    throw new HttpError(404, 'not found');
  }

  const server = http.createServer((request, response) => {
    route(request, response).catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) log(`request failed: ${error.stack || error}\n`);
      if (!response.headersSent)
        send(response, status, {
          ok: false,
          error: { code: 'HTTP_ERROR', message: error.message },
        });
      else response.destroy();
    });
  });

  return {
    server,
    issueCode,
    broadcast,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
          server.off('error', reject);
          // Port 0 (tests) binds to any free one: Host and Origin are checked against the port actually bound.
          port = server.address().port;
          resolve(port);
        });
      }),
    close: () =>
      new Promise((resolve) => {
        for (const stream of streams) stream.end();
        streams.clear();
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
