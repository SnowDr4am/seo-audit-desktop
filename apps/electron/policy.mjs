// What the window may load and what it hands to the system, kept apart from Electron so it can be tested.

// The launcher hands over its local server's address with a one-time code; nothing else is ever loaded.
const SHELL_URL = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/\?code=[A-Za-z0-9_-]{16,128}$/;

export function shellUrl(value) {
  const match = SHELL_URL.exec(value ?? '');
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) return null;
  return value;
}

export function sameOrigin(target, origin) {
  try {
    return new URL(target).origin === origin;
  } catch {
    return false;
  }
}

// Only web links leave the window, to the system browser; file:, javascript: and custom schemes never do.
export function externalUrl(target) {
  try {
    const parsed = new URL(target);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}
