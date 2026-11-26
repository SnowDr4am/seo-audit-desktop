import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.js';

export type Failure = {
  title: string;
  hint: string | null;
  detail: string | null;
};

export function ErrorBanner({
  failure,
  onDismiss,
}: {
  failure: Failure;
  onDismiss: () => void;
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);

  // A new failure arrives collapsed: the previous one's details must not stay open.
  useEffect(() => setExpanded(false), [failure]);

  return (
    <div className="banner" role="alert">
      <span className="banner__icon">
        <Icon name="alert" size={18} />
      </span>
      <div className="banner__body">
        <div className="banner__title">{failure.title}</div>
        {failure.hint === null ? null : <div className="banner__hint">{failure.hint}</div>}
        {failure.detail === null ? null : (
          <>
            <button
              className="banner__toggle"
              onClick={() => setExpanded((open) => !open)}
              aria-expanded={expanded}
            >
              {expanded ? 'Скрыть подробности' : 'Подробнее'}
            </button>
            {expanded ? <pre className="banner__detail">{failure.detail}</pre> : null}
          </>
        )}
      </div>
      <button className="banner__close" onClick={onDismiss} aria-label="Закрыть">
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

export function Toast({
  message,
  action,
  onDismiss,
}: {
  message: string;
  action?: { label: string; onClick: () => void };
  onDismiss: () => void;
}): React.JSX.Element {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    const timer = window.setTimeout(() => dismiss.current(), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  return (
    <div className="toast" role="status">
      <span className="toast__icon">
        <Icon name="check" size={16} />
      </span>
      <span className="toast__message">{message}</span>
      {action === undefined ? null : (
        <button className="button button--ghost button--sm" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
