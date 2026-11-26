import { Icon } from './Icon.js';

export type StageState = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export function ProgressBar({ percent }: { percent: number }): React.JSX.Element {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className="progress"
      data-indeterminate={clamped === 0}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="progress__bar" style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function StageRow({
  label,
  state,
}: {
  label: string;
  state: StageState;
}): React.JSX.Element {
  return (
    <div className="stage" data-state={state}>
      <span className="stage__mark">
        {state === 'completed' ? <Icon name="check" size={13} /> : null}
        {state === 'running' ? (
          <span className="spinner" style={{ width: 12, height: 12 }} />
        ) : null}
        {state === 'failed' ? <Icon name="close" size={12} /> : null}
        {state === 'pending' || state === 'skipped' ? <span className="stage__dot" /> : null}
      </span>
      <span className="stage__name">{label}</span>
    </div>
  );
}
