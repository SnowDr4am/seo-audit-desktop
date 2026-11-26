export type BadgeTone = 'neutral' | 'ok' | 'danger' | 'warning' | 'accent';

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
}): React.JSX.Element {
  return <span className={tone === 'neutral' ? 'badge' : `badge badge--${tone}`}>{children}</span>;
}
