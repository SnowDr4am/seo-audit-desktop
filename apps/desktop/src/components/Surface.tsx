export type SurfaceProps = {
  children: React.ReactNode;
  padded?: boolean;
  raised?: boolean;
};

export function Surface({
  children,
  padded = true,
  raised = true,
}: SurfaceProps): React.JSX.Element {
  const classes = ['surface'];
  if (padded) classes.push('surface--padded');
  if (raised) classes.push('surface--raised');
  return <div className={classes.join(' ')}>{children}</div>;
}

export type SectionHeaderProps = {
  title: string;
  description?: string;
  action?: React.ReactNode;
};

export function SectionHeader({
  title,
  description,
  action,
}: SectionHeaderProps): React.JSX.Element {
  return (
    <div className="section-header">
      <div>
        <h2 className="section-header__title">{title}</h2>
        {description === undefined ? null : (
          <p className="section-header__description">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}
