import { Icon } from './Icon.js';

/** One collapsed row that opens in place: the screen stays a list until the reader asks for more. */
export function Disclosure({
  title,
  meta,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <details className="disclosure">
      <summary className="disclosure__summary">
        <Icon name="chevronRight" size={14} />
        <span className="disclosure__title">{title}</span>
        {meta === undefined ? null : <span className="disclosure__meta">{meta}</span>}
      </summary>
      <div className="disclosure__body">{children}</div>
    </details>
  );
}

/** Label/value pairs inside an opened row. A row with no value is not printed. */
export function DetailRows({
  rows,
}: {
  rows: { label: string; value: React.ReactNode | null }[];
}): React.JSX.Element {
  return (
    <dl className="detail-rows">
      {rows
        .filter((row) => row.value !== null && row.value !== '')
        .map((row) => (
          <div className="detail-rows__row" key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
    </dl>
  );
}
