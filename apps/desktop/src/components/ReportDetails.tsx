import type {
  ActionPlanView,
  ContentView,
  DevPlanLabels,
  DevTaskNaming,
  DevTaskPlan,
  FindingView,
  GeoView,
  MetricCellView,
  PerformanceView,
  SearchIntentView,
} from '@scanner/report-renderer';
import { DetailRows, Disclosure } from './Disclosure.js';
import { StatusBadge, type BadgeTone } from './StatusBadge.js';

const severityTone = (severity: string): BadgeTone =>
  severity === 'critical' || severity === 'high'
    ? 'danger'
    : severity === 'info'
      ? 'neutral'
      : 'warning';

/**
 * A finding as the reader checks it: what was measured, what that is read to mean, and what to
 * do. The reading is marked when it is contested — on screen as in the PDF, an interpretation
 * never passes for a measurement.
 */
function FindingDetails({ finding }: { finding: FindingView }): React.JSX.Element {
  return (
    <>
      {finding.description === '' ? null : <p className="note">{finding.description}</p>}
      <DetailRows
        rows={[
          ...finding.facts.map((fact) => ({
            label: fact.label,
            value: <span className="fact-value">{fact.value}</span>,
          })),
          {
            label: 'Трактовка',
            value:
              finding.inference === null || finding.inference === '' ? null : (
                <>
                  {finding.inference}
                  {finding.contested ? <span className="note"> · спорная трактовка</span> : null}
                </>
              ),
          },
          { label: 'Что сделать', value: finding.recommendation },
          { label: 'Охват', value: `${finding.affectedLabel} · ${finding.scopeLabel}` },
        ]}
      />
    </>
  );
}

function FindingList({ findings }: { findings: FindingView[] }): React.JSX.Element {
  return (
    <div className="disclosure-list">
      {findings.map((finding) => (
        <Disclosure
          key={finding.id}
          title={finding.title}
          meta={
            <StatusBadge tone={severityTone(finding.severity)}>{finding.severityLabel}</StatusBadge>
          }
        >
          <FindingDetails finding={finding} />
        </Disclosure>
      ))}
    </div>
  );
}

const namingValue = (naming: DevTaskNaming | null, current: string): React.ReactNode | null =>
  naming === null ? null : (
    <>
      {naming.text}
      {naming.current === null ? null : (
        <span className="detail-rows__sub">
          {current}: {naming.current}
        </span>
      )}
    </>
  );

const listValue = (items: string[]): React.ReactNode | null =>
  items.length === 0 ? null : (
    <ul className="cluster-detail__list">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

/** The page plan (R7) as the brief states it: the same builder, the same wording. */
export function PlanDetails({
  plan,
  labels,
}: {
  plan: DevTaskPlan;
  labels: DevPlanLabels;
}): React.JSX.Element {
  return (
    <DetailRows
      rows={[
        { label: labels.title, value: namingValue(plan.title, labels.current) },
        { label: labels.h1, value: namingValue(plan.h1, labels.current) },
        {
          label: labels.blocks,
          value: listValue(plan.blocks.map((block) => `${block.topic} — ${block.evidence}`)),
        },
        { label: labels.questions, value: listValue(plan.questions) },
        {
          label: labels.links,
          value: listValue(
            plan.links.map((link) =>
              link.reason === '' ? link.path : `${link.path} — ${link.reason}`,
            ),
          ),
        },
        {
          label: labels.separate,
          value: listValue(plan.separate.map((entry) => `${entry.path} — ${entry.reason}`)),
        },
        {
          label: labels.cover,
          value: listValue(
            plan.cover.map((entry) => `«${entry.cluster}» (${entry.query}) — ${entry.reason}`),
          ),
        },
      ]}
    />
  );
}

/**
 * R6/R7 on screen: every analysed page with what it was compared against, the gaps with their
 * denominators and the plan; then the content findings with their facts. Enough to act on a
 * recommendation without exporting the PDF, which still carries the full evidence appendix.
 */
export function ContentPanel({
  view,
  findings,
  planLabels,
}: {
  view: ContentView;
  findings: FindingView[];
  planLabels: DevPlanLabels;
}): React.JSX.Element {
  if (!view.available) {
    return <p className="note">{view.unavailableLabel ?? view.statusLabel}</p>;
  }
  return (
    <>
      <div className="inline-metrics">
        {view.metrics.map((metric) => (
          <span key={metric.key}>
            <b>{metric.value}</b> {metric.label}
            {metric.hint === null ? null : <span className="note"> · {metric.hint}</span>}
          </span>
        ))}
      </div>
      {view.benchmarkNote === null ? null : <p className="note">{view.benchmarkNote}</p>}

      <h4 className="subhead">Страницы</h4>
      <div className="disclosure-list">
        {view.pages.map((page) => (
          <Disclosure
            key={page.url}
            title={page.clusterLabel ?? page.path}
            meta={`${page.pageTypeLabel} · ${page.path}`}
          >
            <DetailRows
              rows={[
                { label: 'Эталон', value: page.scopeLabel },
                { label: 'Основа сравнения', value: page.basisLabel },
                {
                  label: 'Объём',
                  value: `${page.words} слов${page.topWordsLabel === null ? '' : ` · ${page.topWordsLabel}`}`,
                },
                { label: 'Структура', value: page.outlineLabel },
                {
                  label: 'Есть на странице',
                  value: page.signalLabels.length === 0 ? null : page.signalLabels.join(', '),
                },
                {
                  label: 'Подтемы Топа',
                  value:
                    page.expectedTopics === 0
                      ? null
                      : `раскрыто ${page.coveredTopics} из ${page.expectedTopics}`,
                },
                {
                  label: 'Не раскрыто',
                  value: listValue(
                    page.missingTopics.map(
                      (topic) =>
                        `${topic.topic} — есть у ${topic.presentOn} из ${topic.of} прочитанных доменов`,
                    ),
                  ),
                },
              ]}
            />
            {page.plan === null ? null : (
              <>
                <h4 className="subhead">План страницы</h4>
                <PlanDetails plan={page.plan} labels={planLabels} />
              </>
            )}
          </Disclosure>
        ))}
      </div>

      {findings.length === 0 ? null : (
        <>
          <h4 className="subhead">Находки по контенту</h4>
          <FindingList findings={findings} />
        </>
      )}
      <p className="note">{view.disclaimer}</p>
    </>
  );
}

/**
 * R8 on screen: per page, the questions and where their answers stand, the entities the markup
 * declares, the facts the page states and — where the Top was measured — its counts with their
 * denominators. An unmeasured section says "not checked", never zero.
 */
export function GeoPanel({
  view,
  findings,
}: {
  view: GeoView;
  findings: FindingView[];
}): React.JSX.Element {
  if (!view.available) return <p className="note">{view.unavailableLabel}</p>;
  return (
    <>
      <div className="inline-metrics">
        {view.metrics.map((metric) => (
          <span key={metric.key}>
            <b>{metric.value}</b> {metric.label}
            {metric.hint === null ? null : <span className="note"> · {metric.hint}</span>}
          </span>
        ))}
      </div>
      {view.benchmarkNote === null ? null : <p className="note">{view.benchmarkNote}</p>}

      <h4 className="subhead">Страницы</h4>
      <div className="disclosure-list">
        {view.pages.map((page) => (
          <Disclosure
            key={page.url}
            title={page.clusterLabel ?? page.path}
            meta={`${page.pageTypeLabel} · ${page.questionsLabel}`}
          >
            <DetailRows
              rows={[
                { label: 'Эталон', value: page.scopeLabel },
                { label: 'Основа сравнения', value: page.basisLabel },
                {
                  label: 'Вопросы',
                  value: listValue(
                    page.questions.map((question) => `${question.text} — ${question.answerLabel}`),
                  ),
                },
                {
                  label: 'Вопросы из спроса',
                  value: listValue(
                    page.clusterQuestions.map(
                      (question) => `«${question.query}» — ${question.statusLabel}`,
                    ),
                  ),
                },
                {
                  label: 'Разметка',
                  value: listValue(
                    page.entities.map((entity) =>
                      entity.issues.length === 0
                        ? entity.label
                        : `${entity.label}: ${entity.issues.join('; ')}`,
                    ),
                  ),
                },
                {
                  label: 'Есть на странице',
                  value: page.signals.length === 0 ? null : page.signals.join(', '),
                },
                { label: 'Ожидания', value: page.expectationNote },
                {
                  label: 'Топ',
                  value: listValue(page.benchmark.map((row) => `${row.label} — ${row.value}`)),
                },
              ]}
            />
          </Disclosure>
        ))}
      </div>
      <DetailRows rows={view.site} />

      {findings.length === 0 ? null : (
        <>
          <h4 className="subhead">Находки GEO / AEO</h4>
          <FindingList findings={findings} />
        </>
      )}
      <p className="note">{view.disclaimer}</p>
    </>
  );
}

const metricsLine = (metrics: MetricCellView[]): string =>
  metrics
    .map(
      (metric) =>
        `${metric.label}: ${metric.value}${metric.ratingLabel === null ? '' : ` (${metric.ratingLabel})`}`,
    )
    .join(' · ');

/**
 * R9 on screen: which source measured what, how the pages were chosen, and each run's numbers
 * in its own row — lab and field never share one.
 */
export function PerformancePanel({
  view,
  findings,
}: {
  view: PerformanceView;
  findings: FindingView[];
}): React.JSX.Element {
  if (!view.available) return <p className="note">{view.unavailableLabel}</p>;
  return (
    <>
      <DetailRows
        rows={[
          { label: 'Лабораторный замер', value: view.labStatusLabel },
          { label: 'Полевые данные (CrUX)', value: view.fieldStatusLabel },
          { label: 'Выборка', value: view.samplingLabel },
          {
            label: 'Почему эти страницы',
            value: view.samplingReasons.length === 0 ? null : view.samplingReasons.join(', '),
          },
          { label: 'Условия', value: view.conditionsLabel },
        ]}
      />
      <div className="disclosure-list">
        {view.labRuns.map((run) => (
          <Disclosure key={run.url} title={run.path} meta={`Лаборатория · ${run.reasonLabel}`}>
            <DetailRows
              rows={[
                { label: 'Статус', value: run.statusLabel },
                {
                  label: 'Метрики',
                  value: run.metrics.length === 0 ? null : metricsLine(run.metrics),
                },
                { label: 'Вес', value: run.weightLabel },
                {
                  label: 'По типам',
                  value: run.resources.length === 0 ? null : run.resources.join(', '),
                },
                { label: 'Блокируют отрисовку', value: listValue(run.renderBlocking) },
                { label: 'Самые тяжёлые', value: listValue(run.largest) },
              ]}
            />
          </Disclosure>
        ))}
        {view.fieldRecords.map((record) => (
          <Disclosure
            key={record.key}
            title={record.key}
            meta={`Полевые данные · ${record.scopeLabel}`}
          >
            <DetailRows
              rows={[
                { label: 'Период', value: record.periodLabel },
                { label: 'p75', value: metricsLine(record.metrics) },
              ]}
            />
          </Disclosure>
        ))}
      </div>
      {findings.length === 0 ? null : (
        <>
          <h4 className="subhead">Находки по скорости</h4>
          <FindingList findings={findings} />
        </>
      )}
      <p className="note">{view.thresholdsLabel}</p>
      <p className="note">{view.disclaimer}</p>
    </>
  );
}

/**
 * R4 on screen. Три состояния, которые читатель по умолчанию сливает в «дубли», показаны
 * отдельно и с объяснением разницы: риск пересечения — про наши страницы, каннибализация —
 * про наши URL в выдаче, один интент — про сам спрос. Технические числа (Jaccard, глубина
 * сравнения) есть, но в раскрытии: понимать их, чтобы прочитать вывод, не требуется.
 */
export function SearchIntentPanel({
  view,
  findings,
}: {
  view: SearchIntentView;
  findings: FindingView[];
}): React.JSX.Element {
  if (!view.measured) return <p className="note">{view.totalsLabel}</p>;
  return (
    <>
      <p className="note">{view.explanation}</p>
      {view.pairs.length === 0 ? null : (
        <div className="disclosure-list">
          {view.pairs.map((pair) => (
            <Disclosure
              key={pair.key}
              title={`${pair.clusterA} · ${pair.clusterB}`}
              meta={
                <StatusBadge
                  tone={
                    pair.status === 'shared_intent'
                      ? 'warning'
                      : pair.status === 'separate_intent'
                        ? 'ok'
                        : 'neutral'
                  }
                >
                  {pair.statusLabel}
                </StatusBadge>
              }
            >
              <DetailRows
                rows={[
                  { label: 'Что показала выдача', value: pair.statusExplanation },
                  {
                    label: 'Уверенность',
                    value:
                      pair.status === 'insufficient_serp_evidence' ? '—' : pair.confidenceLabel,
                  },
                  { label: 'Пересечение', value: pair.overlapLabel },
                  { label: 'Почему вывод не сделан', value: listValue(pair.blockers) },
                  { label: 'Что делать', value: pair.actionLabel },
                  { label: 'Основание', value: listValue(pair.actionReasons) },
                  { label: 'Текущие страницы', value: listValue(pair.landingPaths) },
                  { label: 'Общие URL выдачи', value: listValue(pair.sharedUrls) },
                  {
                    label: 'Запросы',
                    value: listValue([...pair.queries.a, ...pair.queries.b]),
                  },
                  {
                    label: 'Технические показатели',
                    value: listValue(pair.technical.map((row) => `${row.label}: ${row.value}`)),
                  },
                  { label: 'Выдача снята', value: pair.collectedAtLabel },
                ]}
              />
            </Disclosure>
          ))}
        </div>
      )}
      <p className="note">{view.totalsLabel}</p>
      {findings.length === 0 ? null : (
        <>
          <h4 className="subhead">Находки по структуре посадочных</h4>
          <FindingList findings={findings} />
        </>
      )}
    </>
  );
}

/**
 * R13 on screen. A task opens into what it closes and why it sits where it does; a dependency
 * is printed only where the plan carries one, never inferred from the order.
 */
export function ActionPlanPanel({
  view,
  findingsById,
}: {
  view: ActionPlanView;
  findingsById: Map<string, FindingView>;
}): React.JSX.Element {
  return (
    <>
      {view.horizons
        .filter((horizon) => horizon.groups.length > 0)
        .map((horizon) => (
          <div key={horizon.key}>
            <h4 className="subhead">{horizon.label}</h4>
            <div className="disclosure-list">
              {horizon.groups.map((group) => (
                <Disclosure
                  key={group.id}
                  title={`${group.order}. ${group.title}`}
                  meta={`${group.ownerLabel}${group.statusLabel === null ? '' : ` · ${group.statusLabel}`}`}
                >
                  <DetailRows
                    rows={[
                      { label: 'Объём', value: group.scopeLabel },
                      { label: 'Что делать', value: group.whatText },
                      { label: 'Как проверить', value: group.checkText },
                      { label: 'Зависимость', value: group.dependsOnLabel },
                      {
                        label: 'Страницы',
                        value: group.paths.length === 0 ? null : group.paths.join(', '),
                      },
                      {
                        label: 'Что входит',
                        value:
                          group.items.length === 0
                            ? null
                            : group.items
                                .map((item) => `${item.title} — ${item.whereLabel}`)
                                .join('\n'),
                      },
                    ]}
                  />
                  <FindingList
                    findings={group.findingIds
                      .map((id) => findingsById.get(id))
                      .filter((finding): finding is FindingView => finding !== undefined)}
                  />
                </Disclosure>
              ))}
            </div>
          </div>
        ))}
      {view.decisions.length === 0 ? null : (
        <div>
          <h4 className="subhead">{view.decisionsTitle}</h4>
          <p className="note">{view.decisionsNote}</p>
          <div className="disclosure-list">
            {view.decisions.map((group) => (
              <Disclosure
                key={group.id}
                title={`${group.order}. ${group.title}`}
                meta={group.ownerLabel}
              >
                <DetailRows
                  rows={[
                    { label: 'Почему решает специалист', value: group.statusLabel },
                    {
                      label: 'Страницы',
                      value: group.paths.length === 0 ? null : group.paths.join(', '),
                    },
                  ]}
                />
                <FindingList
                  findings={group.findingIds
                    .map((id) => findingsById.get(id))
                    .filter((finding): finding is FindingView => finding !== undefined)}
                />
              </Disclosure>
            ))}
          </div>
        </div>
      )}
      <p className="note">{view.disclaimer}</p>
    </>
  );
}
