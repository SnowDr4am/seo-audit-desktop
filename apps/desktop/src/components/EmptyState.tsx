import { Icon, type IconName } from './Icon.js';

export function EmptyState({
  icon,
  title,
  description,
}: {
  icon: IconName;
  title: string;
  description: string;
}): React.JSX.Element {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={18} />
      </span>
      <p className="empty-state__title">{title}</p>
      <p className="empty-state__description">{description}</p>
    </div>
  );
}
