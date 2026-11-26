import { ru, type MessageKey } from './ru.js';

export type ReportLocale = 'ru';

const catalogs: Record<ReportLocale, Record<string, string>> = { ru };

export type Translate = (key: string, fallback?: string) => string;

export function createTranslator(locale: ReportLocale): Translate {
  const catalog = catalogs[locale];
  return (key, fallback) => catalog[key] ?? fallback ?? key;
}

export type { MessageKey };
