import { Icon, type IconName } from './Icon.js';

export function Metric({
  label,
  value,
  icon,
  hint,
  muted = false,
}: {
  label: string;
  value: string;
  icon: IconName;
  hint?: string;
  muted?: boolean;
}): React.JSX.Element {
  return (
    <div className="metric">
      <span className="metric__icon">
        <Icon name={icon} size={15} />
      </span>
      <div className="metric__label">{label}</div>
      <div className={muted ? 'metric__value metric__value--muted' : 'metric__value'} title={value}>
        {value}
      </div>
      {hint === undefined ? null : <div className="metric__hint">{hint}</div>}
    </div>
  );
}
