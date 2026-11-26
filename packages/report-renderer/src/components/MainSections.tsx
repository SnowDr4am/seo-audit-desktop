import type { MainReportView, MainTableView } from '../mainViewModel.js';
import type { ReportViewModel } from '../viewModel.js';
import type { ActionPlanView } from '../actionPlanViewModel.js';

function MainTable({
  table,
  numeric = [],
  className = 'grid',
}: {
  table: MainTableView;
  /** Columns aligned right: counts and shares read down a column, not across it. */
  numeric?: number[];
  className?: string;
}): React.JSX.Element {
  return (
    <>
      <table className={className}>
        <thead>
          <tr>
            {table.head.map((cell, index) => (
              <th key={cell} className={numeric.includes(index) ? 'num' : undefined}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.join('|')}>
              {row.map((cell, index) => (
                <td
                  key={`${index}-${cell}`}
                  className={
                    numeric.includes(index) ? 'num' : index === 0 ? 'field__value' : undefined
                  }
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.note === null ? null : <p className="table-note">{table.note}</p>}
    </>
  );
}

/**
 * The first page: one sentence of diagnosis and two numbers, the way a specialist opens a
 * commercial audit. Audit ids, schema versions and data freshness are for whoever checks the
 * audit, and they are printed in the appendix instead.
 */
export function MainCover({ vm }: { vm: ReportViewModel }): React.JSX.Element {
  const cover = vm.main.cover;
  return (
    <header className="cover cover--main">
      <div className="cover__brand">
        {vm.brand.name} · {vm.brand.productName}
      </div>
      <h1 className="cover__title">{cover.title}</h1>
      <div className="cover__target">{cover.siteLine}</div>
      <p className="cover__intro">{cover.intro}</p>
      <p className="diagnosis">{cover.diagnosis}</p>
      <div className="scores">
        {cover.scores.map((score) => (
          <div className="score-card" key={score.key}>
            <div className="score-card__value">{score.value}</div>
            <div className="score-card__caption">{score.caption}</div>
            <div className="score-card__label">{score.label}</div>
          </div>
        ))}
      </div>
      <p className="scores__note">{cover.scoresNote}</p>
      {cover.numbers.length === 0 ? null : (
        <div className="metrics metrics--cover">
          {cover.numbers.map((metric) => (
            <div className="metric" key={metric.key}>
              <div className="metric__value">{metric.value}</div>
              <div className="metric__label">{metric.label}</div>
            </div>
          ))}
        </div>
      )}
    </header>
  );
}

export function DemandSection({ view }: { view: MainReportView['demand'] }): React.JSX.Element {
  if (!view.available) {
    return (
      <section className="flowing">
        <h2>{view.title}</h2>
        <p className="disclaimer">{view.unavailableNote}</p>
      </section>
    );
  }
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      <p className="lead">{view.intro}</p>
      {view.metrics.length === 0 ? null : (
        <div className="metrics">
          {view.metrics.map((metric) => (
            <div className="metric" key={metric.key}>
              <div className="metric__value">{metric.value}</div>
              <div className="metric__label">{metric.label}</div>
            </div>
          ))}
        </div>
      )}
      {view.directions === null ? null : <MainTable table={view.directions} numeric={[1, 2]} />}
      {view.top === null ? null : (
        <div className="keep-with-next">
          <h3 className="subhead">{view.topTitle}</h3>
          <MainTable table={view.top} numeric={[1, 2]} />
        </div>
      )}
      {view.positions === null ? null : (
        <div className="keep-with-next">
          <h3 className="subhead">{view.positionsTitle}</h3>
          <MainTable table={view.positions} numeric={[1]} />
        </div>
      )}
    </section>
  );
}

export function IndexSection({ view }: { view: MainReportView['index'] }): React.JSX.Element {
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      {view.lines.map((line) => (
        <p className="lead" key={line}>
          {line}
        </p>
      ))}
      {view.table === null ? null : <MainTable table={view.table} />}
      {view.brandLine === null ? null : <p className="lead">{view.brandLine}</p>}
    </section>
  );
}

export function PagesSection({
  view,
}: {
  view: MainReportView['pages'];
}): React.JSX.Element | null {
  if (view === null) return null;
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      <p className="lead">{view.intro}</p>
      <MainTable table={view.table} numeric={[1, 2, 3, 4]} />
    </section>
  );
}

export function ComparisonSection({
  view,
}: {
  view: MainReportView['comparison'];
}): React.JSX.Element {
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      {view.table === null ? (
        <p className="disclaimer">{view.unavailableNote}</p>
      ) : (
        <>
          <MainTable table={view.table} className="grid grid--compare" />
          {view.conclusion === null ? null : <p className="conclusion">{view.conclusion}</p>}
        </>
      )}
    </section>
  );
}

/** Every card has the same four parts in the same order; a reader learns the shape once. */
export function MainFindingsSection({
  view,
}: {
  view: MainReportView['findings'];
}): React.JSX.Element | null {
  if (view.items.length === 0) return null;
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      <p className="lead">{view.intro}</p>
      {view.items.map((item) => (
        <article className="main-finding" key={item.actionIds[0]}>
          <h3 className="main-finding__title">
            <span className="main-finding__number">{item.number}</span>
            {item.title}
          </h3>
          {item.urgencyLead === null ? null : (
            <p className="main-finding__urgent">{item.urgencyLead}</p>
          )}
          <p className="main-finding__part">
            <b>{view.labels.why}</b> {item.why}
          </p>
          <p className="main-finding__part">
            <b>{view.labels.risk}</b> {item.risk}
          </p>
          <div className="main-finding__fact">
            {item.facts.map((fact) => (
              <p key={fact}>{fact}</p>
            ))}
          </div>
          <p className="main-finding__part">
            <b>{view.labels.todo}</b> {item.todo}
          </p>
        </article>
      ))}
      {view.moreNote === null ? null : <p className="disclaimer">{view.moreNote}</p>}
    </section>
  );
}

export function CheckYourselfSection({
  view,
}: {
  view: MainReportView['checkYourself'];
}): React.JSX.Element | null {
  if (view === null) return null;
  return (
    <section>
      <h2>{view.title}</h2>
      <p className="lead">{view.intro}</p>
      <ul className="questions">
        {view.questions.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
      {view.outro === null ? null : <p className="lead">{view.outro}</p>}
    </section>
  );
}

export function ReadinessSection({
  view,
}: {
  view: MainReportView['readiness'];
}): React.JSX.Element {
  return (
    <section>
      <h2>{view.title}</h2>
      <div className="verdict">
        <p className="verdict__head">{view.verdict}</p>
        <p>{view.body}</p>
        {view.foundationsLead === null ? null : (
          <>
            <p>{view.foundationsLead}</p>
            <ul>
              {view.foundations.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        )}
        {view.context === null ? null : <p>{view.context}</p>}
      </div>
    </section>
  );
}

export function NextStepsSection({
  view,
}: {
  view: MainReportView['nextSteps'];
}): React.JSX.Element {
  return (
    <section>
      <h2>{view.title}</h2>
      {view.steps.length === 0 ? (
        <p className="lead">{view.emptyLabel}</p>
      ) : (
        <ol className="steps">
          {view.steps.map((step) => (
            <li key={step.text}>{step.text}</li>
          ))}
        </ol>
      )}
      {view.after === null ? null : <p className="lead">{view.after}</p>}
    </section>
  );
}

/** Questions the audit named and left to a specialist: listed, never numbered among the work. */
/** Title and H1 usually stall for the same reason; one line then says it once. */
function reviewLinesOf(metadata: ActionPlanView['decisions'][number]['metadata']): string[] {
  const notes = metadata.filter((entry) => entry.reviewNote !== null);
  if (notes.length === 0) return [];
  if (notes.length > 1 && notes.every((entry) => entry.reviewNote === notes[0]!.reviewNote)) {
    return [`${notes.map((entry) => entry.fieldLabel).join(' и ')}: ${notes[0]!.reviewNote}`];
  }
  return notes.map((entry) => `${entry.fieldLabel}: ${entry.reviewNote}`);
}

export function DecisionsSection({ view }: { view: ActionPlanView }): React.JSX.Element | null {
  if (view.decisions.length === 0) return null;
  return (
    <section className="flowing">
      <h2>{view.decisionsTitle}</h2>
      <p className="disclaimer">{view.decisionsNote}</p>
      <table className="grid">
        <tbody>
          {view.decisions.map((group) => (
            <tr key={group.id}>
              <td style={{ width: '6%' }}>{group.order}</td>
              <td className="field__value" style={{ width: '64%' }}>
                {group.title}
                <span className="cell__sub">
                  {group.landing === null || group.landing.candidatePaths.length === 0
                    ? group.whereLabel
                    : group.landing.candidatePaths.join(', ')}
                </span>
                {reviewLinesOf(group.metadata).map((line) => (
                  <span className="cell__sub" key={line}>
                    {line}
                  </span>
                ))}
              </td>
              <td style={{ width: '30%' }}>{group.ownerLabel}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
