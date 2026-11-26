import type { ReportViewModel } from '../viewModel.js';
import type { AnalystView } from '../analystViewModel.js';
import type {
  DevBriefView,
  DevPlanLabels,
  DevTaskNaming,
  DevTaskPlan,
  DevTaskView,
} from '../devBriefViewModel.js';
import type { DiffGroupView, DiffView } from '../diffViewModel.js';
import type { ActionPlanView } from '../actionPlanViewModel.js';
import type { AppendixTableView, ClientAppendixView } from '../appendixViewModel.js';
import {
  CheckYourselfSection,
  ComparisonSection,
  DecisionsSection,
  DemandSection,
  IndexSection,
  MainCover,
  MainFindingsSection,
  NextStepsSection,
  PagesSection,
  ReadinessSection,
} from './MainSections.js';

/** План страницы (R7) внутри задачи брифа — те же строки, что уходят в Markdown. */
function DevPlanRows({
  plan,
  labels,
}: {
  plan: DevTaskPlan;
  labels: DevPlanLabels;
}): React.JSX.Element {
  // "Оставить как есть" is not an instruction for an executor; only changes are printed.
  const naming = (label: string, entry: DevTaskNaming | null): React.JSX.Element | null =>
    entry === null || entry.action === 'keep' ? null : (
      <>
        <dt>{label}</dt>
        <dd>
          {entry.text}
          {entry.current === null ? null : (
            <span className="cell__sub">
              {labels.current}: {entry.current}
            </span>
          )}
        </dd>
      </>
    );
  const list = (label: string, items: string[]): React.JSX.Element | null =>
    items.length === 0 ? null : (
      <>
        <dt>{label}</dt>
        <dd>
          <ul className="finding__urls">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </dd>
      </>
    );
  return (
    <>
      {naming(labels.title, plan.title)}
      {naming(labels.h1, plan.h1)}
      {list(
        labels.blocks,
        plan.blocks.map((block) => `${block.topic} — ${block.evidence}`),
      )}
      {list(labels.questions, plan.questions)}
      {list(
        labels.supporting,
        plan.supporting.map((entry) => `«${entry.cluster}» — ${entry.use}`),
      )}
      {list(
        labels.links,
        plan.links.map((link) =>
          link.reason === '' ? link.path : `${link.path} — ${link.reason}`,
        ),
      )}
      {list(
        labels.separate,
        plan.separate.map((entry) => `${entry.path} — ${entry.reason}`),
      )}
      {list(
        labels.cover,
        plan.cover.map(
          (entry) =>
            `«${entry.cluster}» (${entry.query})${entry.reason === '' ? '' : ` — ${entry.reason}`}`,
        ),
      )}
    </>
  );
}

/**
 * Задание для разработчика. Раздел стоит сразу после выводов и намеренно повторяет то, что
 * уже сказано выше: выше — что измерено и почему это важно, здесь — что именно править и как
 * проверить. Читатели у этих двух блоков разные, и объединять их в один не получалось.
 */
function DevTaskCard({
  task,
  labels,
  planLabels,
}: {
  task: DevTaskView;
  labels: DevBriefView['labels'];
  planLabels: DevPlanLabels;
}): React.JSX.Element {
  return (
    <div className="dev-task">
      <div className="dev-task__title">
        <span className="dev-task__rank">{task.rank}</span>
        {task.title}
      </div>
      <dl className="dev-task__body">
        <dt>{labels.where}</dt>
        <dd>{task.where.join(', ')}</dd>
        {task.problem === '' ? null : (
          <>
            <dt>{labels.problem}</dt>
            <dd>{task.problem}</dd>
          </>
        )}
        <dt>{labels.action}</dt>
        <dd>{task.action}</dd>
        {task.plan === null ? null : <DevPlanRows plan={task.plan} labels={planLabels} />}
        {task.why === null ? null : (
          <>
            <dt>{labels.why}</dt>
            <dd>{task.why}</dd>
          </>
        )}
        {task.check === '' ? null : (
          <>
            <dt>{labels.check}</dt>
            <dd>{task.check}</dd>
          </>
        )}
        {task.source === null ? null : (
          <>
            <dt>{labels.source}</dt>
            <dd>{task.source}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

/**
 * Задание для разработчика: каждая developer-owned задача единого слоя, которую аудит признал
 * исполнимой, — и ничего сверх того. Обещание «можно переслать целиком» печатается только
 * тогда, когда в блоке действительно все такие задачи.
 */
function DevBriefSection({ view }: { view: DevBriefView }): React.JSX.Element | null {
  if (view.tasks.length === 0 && view.planTasks.length === 0) return null;
  return (
    <section className="dev">
      <h2>{view.title}</h2>
      <p className="disclaimer">{view.description}</p>
      {view.tasks.map((task) => (
        <DevTaskCard key={task.id} task={task} labels={view.labels} planLabels={view.planLabels} />
      ))}
      {view.planTasks.length === 0 ? null : (
        <>
          <h3 className="subhead">{view.planSectionTitle}</h3>
          <p className="disclaimer">{view.planSectionNote}</p>
          {view.planTasks.map((task) => (
            <DevTaskCard
              key={task.id}
              task={task}
              labels={view.labels}
              planLabels={view.planLabels}
            />
          ))}
        </>
      )}
    </section>
  );
}

/**
 * R13. Задачи, а не находки: группы уже собраны и упорядочены детерминированно в audit-core,
 * здесь только раскладка. У каждой группы напечатано, почему она стоит на своём месте.
 */
function ActionTaskBody({
  group,
  labels,
}: {
  group: ActionPlanView['horizons'][number]['groups'][number];
  labels: ActionPlanView['labels'];
}): React.JSX.Element {
  return (
    <>
      <dl className="dev-task__body">
        {group.whatText === null ? null : (
          <>
            <dt>{labels.what}</dt>
            <dd>{group.whatText}</dd>
          </>
        )}
        <dt>{labels.where}</dt>
        <dd>{group.whereLabel}</dd>
        {group.landing === null ? null : <LandingDecisionRows landing={group.landing} />}
        {group.metadata.flatMap((entry) => [
          <dt key={`${entry.fieldLabel}-label`}>{entry.fieldLabel}</dt>,
          <dd key={`${entry.fieldLabel}-value`}>
            {entry.proposed ?? entry.reviewNote}
            {entry.current === null ? null : (
              <span className="cell__sub">сейчас: {entry.current}</span>
            )}
          </dd>,
        ])}
        <dt>{labels.why}</dt>
        <dd>
          {group.whyText}
          {group.findingTitles.length === 0 ? null : (
            <span className="cell__sub">{group.findingTitles.join(' · ')}</span>
          )}
        </dd>
        {group.checkText === null || group.checkText === '' ? null : (
          <>
            <dt>{labels.check}</dt>
            <dd>{group.checkText}</dd>
          </>
        )}
      </dl>
      {group.dependsOnLabel === null ? null : (
        <p className="finding__note">{group.dependsOnLabel}</p>
      )}
    </>
  );
}

/**
 * Решение по посадочным печатается целиком или не печатается вовсе: какая страница остаётся,
 * какие сводятся на неё и что проверить до редиректа. «Оставить одну посадочную» без имени
 * страницы — не задача, а риск потерять страницу.
 */
function LandingDecisionRows({
  landing,
}: {
  landing: NonNullable<ActionPlanView['horizons'][number]['groups'][number]['landing']>;
}): React.JSX.Element {
  return (
    <>
      {landing.preferredPath === null ? (
        <>
          <dt>{'Страницы-кандидаты'}</dt>
          <dd>
            <ul className="finding__urls">
              {landing.candidatePaths.map((path) => (
                <li key={path}>{path}</li>
              ))}
            </ul>
          </dd>
        </>
      ) : (
        <>
          <dt>{'Основная посадочная'}</dt>
          <dd>{landing.preferredPath}</dd>
          <dt>{'Вторая страница'}</dt>
          <dd>{landing.secondaryPaths.join(', ')}</dd>
          <dt>{'До редиректа'}</dt>
          <dd>
            <ul className="finding__urls">
              {landing.redirectChecklist.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </dd>
        </>
      )}
      <dt>{'Направление спроса'}</dt>
      <dd>{landing.clusterLabel}</dd>
    </>
  );
}

/**
 * R13. Задачи, а не находки: единый слой задач уже упорядочен и разложен по горизонтам, здесь
 * только вёрстка. Задача, по которой решение ещё не принято, помечена явно — и помечена так же
 * во всех остальных разделах, потому что источник у них один.
 */
function ActionPlanSection({ view }: { view: ActionPlanView }): React.JSX.Element | null {
  if (!view.available) return null;
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      <p className="disclaimer">{view.description}</p>
      {view.horizons
        .filter((horizon) => horizon.groups.length > 0)
        .map((horizon) => (
          <div key={horizon.key}>
            <h3 className="subhead">{horizon.label}</h3>
            {horizon.key === 'later' ? (
              <table className="grid">
                <thead>
                  <tr>
                    <th style={{ width: '6%' }}>{'№'}</th>
                    <th style={{ width: '50%' }}>{view.labels.what}</th>
                    <th style={{ width: '24%' }}>{'Статус'}</th>
                    <th style={{ width: '20%' }}>{'Ответственный'}</th>
                  </tr>
                </thead>
                <tbody>
                  {horizon.groups.map((group) => (
                    <tr key={group.id}>
                      <td style={{ width: '6%' }}>{group.order}</td>
                      <td className="field__value" style={{ width: '50%' }}>
                        {group.title}
                        <span className="cell__sub">{group.whereLabel}</span>
                        {group.items.map((item) => (
                          <span className="cell__sub" key={`${item.title}-${item.whereLabel}`}>
                            {`• ${item.title} — ${item.whereLabel}`}
                          </span>
                        ))}
                      </td>
                      <td style={{ width: '24%' }}>{group.statusLabel ?? group.scopeLabel}</td>
                      <td style={{ width: '20%' }}>{group.ownerLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {(horizon.key === 'later' ? [] : horizon.groups).map((group, index) => (
              <article
                className={index === 0 ? 'finding finding--after-heading' : 'finding'}
                key={group.id}
              >
                <header className="finding__head">
                  <span
                    className={`sev sev--${group.severity === 'critical' || group.severity === 'high' ? 'error' : 'warn'}`}
                  >
                    {group.order}
                  </span>
                  <span className="finding__scope">{group.scopeLabel}</span>
                  <span className="finding__category">{group.kindLabel}</span>
                  <span className="finding__affected">{group.ownerLabel}</span>
                </header>
                <h3 className="finding__title">{group.title}</h3>
                {group.statusLabel === null ? null : (
                  <p className="finding__inference">{group.statusLabel}</p>
                )}
                {group.provisionalLabel === null ? null : (
                  <p className="finding__inference">{group.provisionalLabel}</p>
                )}
                <ActionTaskBody group={group} labels={view.labels} />
                {group.items.length === 0 ? null : (
                  <ul className="finding__urls">
                    {group.items.map((item) => (
                      <li key={`${item.title}-${item.whereLabel}`}>
                        {item.title} — {item.whereLabel}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        ))}
      <p className="disclaimer">{view.disclaimer}</p>
    </section>
  );
}

function DiffGroup({ group }: { group: DiffGroupView }): React.JSX.Element {
  return (
    <article className="finding">
      <h3 className="finding__title">{group.title}</h3>
      {group.rows.length === 0 ? (
        <p className="finding__note">{group.emptyLabel}</p>
      ) : (
        <ul className="finding__urls">
          {group.rows.map((row, index) => (
            <li key={`${row.label}-${index}`}>
              {row.label} — {row.value}
              {row.note === null ? '' : ` (${row.note})`}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function QualityBanner({ vm }: { vm: ReportViewModel }): React.JSX.Element | null {
  if (vm.quality === null || vm.quality.banner === null) return null;
  return (
    <section className="warnings">
      <h2>{vm.quality.banner}</h2>
      <ul>
        {/* Раскодированный код гейта: сам код остаётся в report_quality и в приложении. */}
        {vm.quality.failed.map((check) => (
          <li key={check.code}>
            {check.label}
            {check.humanMessage === null ? null : ` — ${check.humanMessage}`}
          </li>
        ))}
      </ul>
    </section>
  );
}

const DEMAND_WIDTHS = ['32%', '16%', '34%', '18%'];
const GAP_WIDTHS = ['24%', '22%', '22%', '32%'];
const REMAINING_WIDTHS = ['28%', '22%', '36%', '14%'];

function AppendixTable({
  view,
  widths,
}: {
  view: AppendixTableView;
  widths: string[];
}): React.JSX.Element {
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      {view.intro === null ? null : <p className="disclaimer">{view.intro}</p>}
      <table className="grid">
        <thead>
          <tr>
            {view.head.map((cell, index) => (
              <th key={cell} style={{ width: widths[index] }}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => (
                <td key={index} className={index === 0 ? 'field__value' : undefined}>
                  {cell}
                  {row.sub[index] === null || row.sub[index] === undefined ? null : (
                    <span className="cell__sub">{row.sub[index]}</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {view.note === null ? null : <p className="disclaimer">{view.note}</p>}
    </section>
  );
}

/**
 * Only a comparison that says something: what was fixed, what appeared, what is still there
 * and what was not looked at again. The measurement-scope rows stay on the desktop screen.
 */
function ChangesSection({
  view,
  title,
}: {
  view: DiffView;
  title: string;
}): React.JSX.Element | null {
  if (!view.available) return null;
  const groups = [view.fixed, view.appeared, view.remaining, view.notRechecked].filter(
    (group) => group.rows.length > 0,
  );
  if (groups.length === 0) return null;
  return (
    <section className="flowing">
      <h2>{title}</h2>
      {groups.map((group) => (
        <DiffGroup key={group.title} group={group} />
      ))}
    </section>
  );
}

function MethodSection({ view }: { view: ClientAppendixView['method'] }): React.JSX.Element {
  return (
    <section className="flowing">
      <h2>{view.title}</h2>
      <ul className="methodology">
        {view.checked.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {view.notChecked.length === 0 ? null : (
        <>
          <h3 className="subhead">{'Что не проверялось'}</h3>
          <ul className="methodology">
            {view.notChecked.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * The analyst's narrative synthesis — the one LLM-written part of the report. It reads over the
 * whole measured audit and says, in words, what the numbers mean: the assessment, the root causes
 * and what to do first. Every AI-written line sits under a badge so it stays distinguishable from
 * measurement, and the priority order is explicitly the plan's, not a second one. When no analysis
 * exists the block says so honestly instead of leaving a hole.
 */
function AnalystSection({
  view,
  title,
}: {
  view: AnalystView;
  title: string;
}): React.JSX.Element | null {
  // No completed analysis → the section is omitted entirely. The client report stays whole and
  // deterministic; the reason the analysis is missing lives on the desktop view, not here.
  if (!view.available) return null;

  return (
    <section className="flowing">
      <h2>{title}</h2>
      <div className="analyst__lede">
        <div className="analyst__badge">{view.disclaimer}</div>
        {view.summary === null && view.assessmentFallback !== null ? (
          <div className="analyst__assessment">
            <p className="analyst__note">{view.assessmentFallback}</p>
          </div>
        ) : null}
        {view.summary === null ? null : (
          <div className="analyst__assessment">
            <p className="analyst__body">{view.summary}</p>
            {view.constraint === null ? null : (
              <p className="analyst__constraint">
                {view.readinessLabel === null ? null : <>{view.readinessLabel} · </>}
                {view.constraint}
              </p>
            )}
          </div>
        )}
      </div>

      {view.rootCauses.length === 0 ? null : (
        <div className="keep-with-next">
          <h3>Главные причины</h3>
          {view.rootCauses.map((cause) => (
            <div className="analyst__item" key={cause.id}>
              <p className="analyst__title">{cause.title}</p>
              <p className="analyst__body">{cause.explanation}</p>
              <p className="analyst__meta">
                {cause.claimLabel} · {cause.confidenceLabel}
                {cause.evidence.length === 0
                  ? null
                  : ` · ${cause.evidence.map((ref) => `${ref.kindLabel}: ${ref.label}`).join('; ')}`}
              </p>
            </div>
          ))}
        </div>
      )}

      {view.priorities.length === 0 ? null : (
        <div className="keep-with-next">
          <h3>{view.prioritiesHeading}</h3>
          <p className="disclaimer">{view.prioritiesNote}</p>
          {view.priorities.map((priority) => (
            <div className="analyst__item" key={priority.rank}>
              <p className="analyst__title">
                <span className="analyst__rank">{priority.rank}.</span> {priority.title}
              </p>
              <p className="analyst__body">{priority.action}</p>
              {priority.whyNow === null ? null : <p className="analyst__body">{priority.whyNow}</p>}
            </div>
          ))}
        </div>
      )}

      {view.observations.length === 0 ? null : (
        <div className="keep-with-next">
          <h3>Дополнительно</h3>
          <ul className="exec__list">
            {view.observations.map((observation) => (
              <li key={observation.text}>{observation.text}</li>
            ))}
          </ul>
        </div>
      )}

      {view.doNotConclude.length === 0 &&
      view.uncertainties.length === 0 &&
      view.rankingCoverageNote === null ? null : (
        <div className="analyst__caution">
          {view.rankingCoverageNote === null ? null : (
            <p className="disclaimer">{view.rankingCoverageNote}</p>
          )}
          {view.doNotConclude.length === 0 ? null : (
            <div className="keep-with-next">
              <p className="exec__head">Что пока нельзя утверждать</p>
              <ul className="exec__list">
                {view.doNotConclude.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {view.uncertainties.length === 0 ? null : (
            <div className="keep-with-next">
              <p className="exec__head">Что осталось непроверенным</p>
              <ul className="exec__list">
                {view.uncertainties.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function Report({ vm }: { vm: ReportViewModel }): React.JSX.Element {
  const appendix = vm.clientAppendix;
  return (
    <div className="page">
      <MainCover vm={vm} />

      <QualityBanner vm={vm} />

      <DemandSection view={vm.main.demand} />
      <IndexSection view={vm.main.index} />
      <ComparisonSection view={vm.main.comparison} />
      <PagesSection view={vm.main.pages} />
      <MainFindingsSection view={vm.main.findings} />
      <CheckYourselfSection view={vm.main.checkYourself} />
      <ReadinessSection view={vm.main.readiness} />
      <NextStepsSection view={vm.main.nextSteps} />

      <AnalystSection view={vm.analyst} title={vm.titles.analyst} />

      <ActionPlanSection view={vm.actionPlan} />

      <DevBriefSection view={vm.devBrief} />

      {/* The appendix is reference for whoever carries the plan out. Scores, confidence
          levels, collection budgets and raw dumps stay in the view model for the desktop. */}
      <section className="appendix-divider">
        <h2>{vm.titles.appendixDivider}</h2>
        <p className="disclaimer">{vm.appendixHint}</p>
      </section>

      <DecisionsSection view={vm.actionPlan} />
      {appendix.demandMap === null ? null : (
        <AppendixTable view={appendix.demandMap} widths={DEMAND_WIDTHS} />
      )}
      {appendix.competitorGaps === null ? null : (
        <AppendixTable view={appendix.competitorGaps} widths={GAP_WIDTHS} />
      )}
      {appendix.remaining === null ? null : (
        <AppendixTable view={appendix.remaining} widths={REMAINING_WIDTHS} />
      )}
      <ChangesSection view={vm.changes} title={vm.titles.changes} />
      <MethodSection view={appendix.method} />
    </div>
  );
}
