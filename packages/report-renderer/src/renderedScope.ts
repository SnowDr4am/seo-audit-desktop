import type { Translate } from './i18n/index.js';

/**
 * Every list the report cuts short carries one of these. `total` is the population the audit
 * measured, `shown` is what the page prints, and the rule the whole report follows is that a
 * number stated next to a table is either computed over `shown` or names `total` in words.
 * Silently quoting one while rendering the other is what made the report contradict itself
 * ("22 из 27" beside a table of 10 rows) — R1.
 */
export type RenderedScope = {
  total: number;
  shown: number;
  truncated: boolean;
  /** «Показано 40 из 102», and `null` when the table prints everything it counted. */
  label: string | null;
};

/** A rendered subset and the description of its cut, produced together so they cannot drift. */
export type Rendered<T> = { items: T[]; scope: RenderedScope };

const fill = (template: string, params: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );

export function renderedScope(
  total: number,
  shown: number,
  t: Translate,
  n: (value: number) => string = String,
): RenderedScope {
  const truncated = shown < total;
  return {
    total,
    shown,
    truncated,
    label: truncated ? fill(t('scope.shown_of'), { shown: n(shown), total: n(total) }) : null,
  };
}

export function takeRendered<T>(
  items: T[],
  limit: number,
  t: Translate,
  n: (value: number) => string = String,
): Rendered<T> {
  const shown = items.slice(0, limit);
  return { items: shown, scope: renderedScope(items.length, shown.length, t, n) };
}
