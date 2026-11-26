import { Icon, type IconName } from './Icon.js';

export type ButtonProps = {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit';
  title?: string;
};

/**
 * The label keeps its box while loading and the spinner is laid over it, so a button never
 * changes width mid-action.
 */
export function Button({
  children,
  onClick,
  variant = 'primary',
  size = 'md',
  icon,
  disabled = false,
  loading = false,
  type = 'button',
  title,
}: ButtonProps): React.JSX.Element {
  const classes = ['button'];
  if (variant !== 'primary') classes.push(`button--${variant}`);
  if (size !== 'md') classes.push(`button--${size}`);

  return (
    <button
      type={type}
      className={classes.join(' ')}
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading}
      title={title}
    >
      {loading ? (
        <span className="button__spinner">
          <span className="spinner" />
        </span>
      ) : null}
      <span className="button__content" data-loading={loading}>
        {icon === undefined ? null : <Icon name={icon} />}
        {children}
      </span>
    </button>
  );
}
