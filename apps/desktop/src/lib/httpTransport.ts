/**
 * The worker bridge over HTTP, for the UI served by apps/local-server (LAUNCH_* launchers: the Electron window
 * or a browser tab). Same calls as the Tauri commands, same error shape: a rejected promise carries the
 * worker's error serialized as a string, as Tauri's `invoke` does.
 *
 * The page is opened with a one-time `?code=`, exchanged here for the launch's token, which is kept in
 * sessionStorage and sent as a header — never a cookie, so another site cannot make the browser attach it.
 */

const TOKEN_KEY = 'scanner.session';

type Answer = { ok: true; result: unknown } | { ok: false; error: unknown };

const failure = (message: string): string => JSON.stringify({ code: 'HTTP_ERROR', message });

const readStored = (): string | null => {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

const store = (token: string): void => {
  try {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Without storage the page still works until it is reloaded.
  }
};

async function acquireToken(): Promise<string> {
  const location = new URL(window.location.href);
  const code = location.searchParams.get('code');
  if (code !== null) {
    // Spent on first use: the address left in history and in the address bar opens nothing.
    location.searchParams.delete('code');
    window.history.replaceState(null, '', `${location.pathname}${location.search}${location.hash}`);
    const response = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }).catch(() => null);
    if (response?.ok === true) {
      const { token } = (await response.json()) as { token: string };
      store(token);
      return token;
    }
  }
  const stored = readStored();
  if (stored !== null) return stored;
  throw failure('Сеанс Scanner не открыт: запустите Scanner заново файлом LAUNCH_*.');
}

let pendingToken: Promise<string> | null = null;

const sessionToken = (): Promise<string> => {
  pendingToken ??= acquireToken().catch((error: unknown) => {
    pendingToken = null;
    throw error;
  });
  return pendingToken;
};

async function post(path: string, body: unknown): Promise<unknown> {
  const token = await sessionToken();
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw failure('Scanner не отвечает: окно запуска закрыто или приложение остановлено.');
  }
  const answer = (await response.json().catch(() => null)) as Answer | null;
  if (answer === null) throw failure(`Scanner ответил ${response.status}`);
  if (!answer.ok)
    throw typeof answer.error === 'string' ? answer.error : JSON.stringify(answer.error);
  return answer.result;
}

export const httpRequest = <T>(method: string, params: Record<string, unknown>): Promise<T> =>
  post('/api/worker', { method, params }) as Promise<T>;

/** Absolute address of a report, signed for a while so it opens outside the page too. */
export async function reportLink(auditId: string, download: boolean): Promise<string> {
  const { url } = (await post(`/api/report/${encodeURIComponent(auditId)}/link`, { download })) as {
    url: string;
  };
  return new URL(url, window.location.origin).href;
}

const isReportLink = (target: string): boolean => {
  try {
    const url = new URL(target);
    return url.origin === window.location.origin && url.pathname.startsWith('/api/report/');
  } catch {
    return false;
  }
};

/** Electron hands it to the system browser; a browser opens it in a new tab with its own PDF viewer. */
export function openReport(target: string): Promise<void> {
  if (!isReportLink(target))
    return Promise.reject(failure('only generated PDF reports can be opened'));
  window.open(target, '_blank', 'noopener');
  return Promise.resolve();
}

/** The browser's own download: Electron asks where to save it, a browser saves it to Downloads. */
export async function downloadReport(auditId: string, suggestedName: string): Promise<string> {
  const link = await reportLink(auditId, true);
  const anchor = document.createElement('a');
  anchor.href = link;
  anchor.download = suggestedName;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // The ticket is for the report, not for the way it is delivered: the same link without `download` views it.
  const view = new URL(link);
  view.searchParams.delete('download');
  return view.href;
}

export type SseEvent = { event: string; data: string };

/** Splits a text/event-stream buffer into complete events; `rest` is the unfinished tail. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n?/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length > 0) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

const RETRY_MIN = 1000;
const RETRY_MAX = 15000;

/**
 * EventSource cannot send a header, so the stream is read with fetch. A dropped stream reconnects until the
 * returned function is called.
 */
export function httpListen<T>(name: string, handler: (payload: T) => void): Promise<() => void> {
  const controller = new AbortController();
  let stopped = false;

  const follow = async (): Promise<void> => {
    let delay = RETRY_MIN;
    while (!stopped) {
      try {
        const token = await sessionToken();
        const response = await fetch('/api/events', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok || response.body === null) throw new Error(`events: ${response.status}`);
        delay = RETRY_MIN;
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const parsed = parseSse(buffer + value);
          buffer = parsed.rest;
          for (const event of parsed.events) {
            if (event.event === name) handler(JSON.parse(event.data) as T);
          }
        }
      } catch {
        if (stopped) return;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, RETRY_MAX);
    }
  };

  void follow();
  return Promise.resolve(() => {
    stopped = true;
    controller.abort();
  });
}
