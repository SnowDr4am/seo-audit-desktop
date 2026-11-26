import { Icon, type IconName } from './Icon.js';

export type NavKey = 'overview' | 'settings';

export type Runtime = { appVersion: string; ready: boolean } | null;

const items: { key: NavKey; label: string; icon: IconName }[] = [
  { key: 'overview', label: 'Обзор', icon: 'grid' },
  { key: 'settings', label: 'Настройки', icon: 'settings' },
];

export function Sidebar({
  active,
  runtime,
  onNavigate,
}: {
  active: NavKey | null;
  runtime: Runtime;
  onNavigate: (key: NavKey) => void;
}): React.JSX.Element {
  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <span className="sidebar__mark">
          <Icon name="scan" size={17} />
        </span>
        <span>
          <span className="sidebar__name">Scanner</span>
          <span className="sidebar__tagline">SEO Audit</span>
        </span>
      </div>

      <nav>
        <div className="sidebar__section">Рабочая область</div>
        <div className="sidebar__nav">
          {items.map((item) => (
            <button
              key={item.key}
              className="sidebar__item"
              aria-current={active === item.key ? 'page' : undefined}
              onClick={() => onNavigate(item.key)}
            >
              <span className="sidebar__icon">
                <Icon name={item.icon} size={16} />
              </span>
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      <span className="sidebar__spacer" />

      <div className="sidebar__foot">
        <span className="sidebar__status">
          <span
            className={`status-dot status-dot--${runtime === null ? 'pending' : runtime.ready ? 'ok' : 'down'}`}
          />
          {runtime === null ? 'Запуск ядра' : runtime.ready ? 'Ядро готово' : 'Ядро недоступно'}
        </span>
        <span className="sidebar__version">
          Версия {runtime === null ? '—' : runtime.appVersion}
        </span>
      </div>
    </aside>
  );
}
