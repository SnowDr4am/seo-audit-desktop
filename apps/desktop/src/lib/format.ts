const LOCALE = 'ru-RU';

const fullDate = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const shortDate = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** `04 сентября 2026 г. в 14:07` → `04 сентября 2026, 14:07`: the era and the preposition
 * are noise, and every timestamp in the app has to read the same way. */
const tidy = (value: string): string => value.replace(' г.', '').replace(' в ', ', ');

export const formatDateTime = (iso: string): string => tidy(fullDate.format(new Date(iso)));

export const formatShortDateTime = (iso: string): string => tidy(shortDate.format(new Date(iso)));

/** What the user typed is not what they want to read: `https://www.example.com/` → `example.com`. */
export function humanDomain(value: string): string {
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    return new URL(candidate).hostname.replace(/^www\./, '');
  } catch {
    return value;
  }
}

export const initialOf = (domain: string): string => domain.trim().charAt(0) || '?';

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
