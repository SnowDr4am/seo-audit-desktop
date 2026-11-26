import { useMemo, useState } from 'react';
import type { AuditResult } from '@scanner/report-schema';
import { buildReportViewModel, type FindingView } from '@scanner/report-renderer';
import { Button } from '../components/Button.js';
import { DetailRows, Disclosure } from '../components/Disclosure.js';
import { Icon } from '../components/Icon.js';
import {
  ActionPlanPanel,
  ContentPanel,
  GeoPanel,
  PerformancePanel,
  PlanDetails,
  SearchIntentPanel,
} from '../components/ReportDetails.js';
import { Metric } from '../components/Metric.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { SectionHeader, Surface } from '../components/Surface.js';
import { auditStatusLabel } from '../lib/messages.js';
import { copyText, formatDateTime } from '../lib/format.js';

export type ResultViewProps = {
  result: AuditResult;
  exporting: boolean;
  opening: boolean;
  onBack: () => void;
  onRerun: () => void;
  onExportPdf: () => void;
  onOpenPdf: () => void;
  onToast: (message: string) => void;
};

const statusTone = (status: string): 'ok' | 'danger' | 'warning' =>
  status === 'COMPLETED' ? 'ok' : status === 'PARTIAL' ? 'warning' : 'danger';

/**
 * Экран результата — рабочая основа, а не копия отчёта. Сверху — то, что понятно за минуту;
 * ниже — разделы, по которым работают руками (план работ, задание, контент), свёрнутыми
 * строками с фактами под каждой рекомендацией. PDF остаётся для чтения подряд, печати и
 * полного приложения с доказательствами; оба строятся одним builder'ом и в числах не расходятся.
 */
export function ResultView({
  result,
  exporting,
  opening,
  onBack,
  onRerun,
  onExportPdf,
  onOpenPdf,
  onToast,
}: ResultViewProps): React.JSX.Element {
  // Тот же builder, что и у PDF (ADR-0006): экран и файл не могут разойтись в числах.
  const vm = useMemo(() => buildReportViewModel(result), [result]);
  const findings = useMemo(() => vm.findingGroups.flatMap((group) => group.items), [vm]);
  const findingsById = useMemo(
    () => new Map(findings.map((finding) => [finding.id, finding] as const)),
    [findings],
  );
  const sectionFindings = (section: string): FindingView[] =>
    findings.filter((finding) => finding.section === section);
  const [copying, setCopying] = useState(false);

  const copyBrief = (): void => {
    setCopying(true);
    void copyText(vm.devBrief.markdown)
      .then((ok) => {
        onToast(ok ? 'Задание скопировано' : 'Не удалось скопировать');
      })
      .finally(() => setCopying(false));
  };

  return (
    <div className="result">
      <button className="crumb" onClick={onBack}>
        <Icon name="arrowLeft" size={15} />
        Новый аудит
      </button>

      <div className="result__head">
        <div>
          <div className="result__title">
            <h1 className="result__host">{vm.header.host}</h1>
            <StatusBadge tone={statusTone(result.metadata.status)}>
              {auditStatusLabel(result.metadata.status)}
            </StatusBadge>
          </div>
          <p className="result__date">
            {formatDateTime(result.metadata.finished_at ?? result.metadata.created_at)}
          </p>
        </div>

        <div className="result__actions">
          <Button variant="secondary" icon="refresh" onClick={onRerun}>
            Повторить аудит
          </Button>
          <Button variant="secondary" icon="download" loading={exporting} onClick={onExportPdf}>
            Экспортировать
          </Button>
          <Button icon="fileText" loading={opening} onClick={onOpenPdf}>
            Открыть PDF
          </Button>
        </div>
      </div>

      <Surface>
        <SectionHeader
          title="Главное"
          description="Диагноз, две оценки и первые шаги — те же, что на первых страницах PDF."
        />
        <p className="analyst-assessment__text">{vm.main.cover.diagnosis}</p>
        <div className="metrics metrics--five">
          {vm.main.cover.scores.map((score) => (
            <Metric
              key={score.key}
              label={score.label}
              icon={score.key === 'build' ? 'activity' : 'scan'}
              value={score.value}
              hint={score.caption}
            />
          ))}
          {vm.main.cover.numbers.map((metric) => (
            <Metric
              key={metric.key}
              label={metric.label}
              icon={metric.key === 'shows' ? 'compass' : 'grid'}
              value={metric.value}
            />
          ))}
        </div>
        <p className="note">{vm.main.cover.scoresNote}</p>

        <h4 className="subhead">{vm.main.findings.title}</h4>
        {vm.main.findings.items.length === 0 ? (
          <p className="note">{vm.executive.findingsEmptyLabel}</p>
        ) : (
          <ol className="cluster-detail__list">
            {vm.main.findings.items.map((item) => (
              <li key={item.actionIds[0]}>
                <b>{item.title}</b>
                {item.urgencyLead === null ? null : <> — {item.urgencyLead}</>}
              </li>
            ))}
          </ol>
        )}

        <h4 className="subhead">{vm.main.nextSteps.title}</h4>
        {vm.main.nextSteps.steps.length === 0 ? (
          <p className="note">{vm.main.nextSteps.emptyLabel}</p>
        ) : (
          <ol className="cluster-detail__list">
            {vm.main.nextSteps.steps.map((step) => (
              <li key={step.text}>{step.text}</li>
            ))}
          </ol>
        )}
      </Surface>

      {/* Вывод аналитика — одним абзацем и помеченный как трактовка. Разбор причин и план
          с доказательствами остаются в PDF, где их читают целиком. */}
      {vm.analyst.available && vm.analyst.summary !== null ? (
        <Surface>
          <SectionHeader
            title="Вывод"
            action={<span className="analyst-badge">{vm.analyst.disclaimer}</span>}
          />
          <div className="analyst-assessment">
            <p className="analyst-assessment__text">{vm.analyst.summary}</p>
            {vm.analyst.constraint === null ? null : (
              <p className="note">
                {vm.analyst.readinessLabel === null ? null : (
                  <>
                    <b>{vm.analyst.readinessLabel}</b> —{' '}
                  </>
                )}
                {vm.analyst.constraint}
              </p>
            )}
          </div>
        </Surface>
      ) : null}

      {vm.actionPlan.available ? (
        <Surface>
          <SectionHeader
            title={vm.actionPlan.title}
            description="Задачи в том же порядке, что в PDF: «Сейчас», «Далее», «Позже»; решения специалиста — отдельным списком."
          />
          <ActionPlanPanel view={vm.actionPlan} findingsById={findingsById} />
        </Surface>
      ) : null}

      <Surface>
        <SectionHeader
          title={vm.devBrief.title}
          description="Задачи исполнителю: что сделать и как проверить. Копируется как текст — можно отдать разработчику или языковой модели без остального отчёта."
          action={
            <Button
              variant="secondary"
              icon="copy"
              loading={copying}
              onClick={copyBrief}
              disabled={vm.devBrief.tasks.length === 0}
            >
              Скопировать задание
            </Button>
          }
        />
        {vm.devBrief.tasks.length === 0 ? (
          <p className="note">{vm.devBrief.emptyLabel}</p>
        ) : (
          <div className="disclosure-list">
            {vm.devBrief.tasks.map((task) => (
              <Disclosure
                key={task.id}
                title={`${task.rank}. ${task.title}`}
                meta={task.where.join(', ')}
              >
                <DetailRows
                  rows={[
                    { label: vm.devBrief.labels.problem, value: task.problem },
                    { label: vm.devBrief.labels.action, value: task.action },
                  ]}
                />
                {task.plan === null ? null : (
                  <PlanDetails plan={task.plan} labels={vm.devBrief.planLabels} />
                )}
                <DetailRows
                  rows={[
                    { label: vm.devBrief.labels.check, value: task.check },
                    { label: vm.devBrief.labels.why, value: task.why },
                    { label: vm.devBrief.labels.source, value: task.source },
                  ]}
                />
              </Disclosure>
            ))}
          </div>
        )}
      </Surface>

      <Surface>
        <SectionHeader
          title={vm.titles.content}
          description="Что на странице есть, с чем её сравнивали и чего не хватает относительно прочитанного Топа."
        />
        <ContentPanel
          view={vm.content}
          findings={sectionFindings('content')}
          planLabels={vm.devBrief.planLabels}
        />
      </Surface>

      <Surface>
        <SectionHeader
          title={vm.titles.geo}
          description="Признаки, помогающие машине понять страницу и извлечь ответ. Это не прогноз показа в AI-поиске."
        />
        <GeoPanel view={vm.geo} findings={sectionFindings('geo_aeo')} />
      </Surface>

      <Surface>
        <SectionHeader
          title={vm.titles.performance}
          description="Лабораторный замер и полевые данные показаны раздельно; не измеренное названо не измеренным."
        />
        <PerformancePanel view={vm.performance} findings={sectionFindings('performance')} />
      </Surface>

      <Surface>
        <SectionHeader
          title="Интенты и пересечение посадочных"
          description="Три разных состояния: несколько наших страниц претендуют на кластер, несколько наших URL реально видны в выдаче, и — отдельно — два кластера, на которые поисковик отвечает одинаково."
        />
        <SearchIntentPanel view={vm.search.intent} findings={sectionFindings('search_demand')} />
      </Surface>

      <Surface>
        <SectionHeader
          title="Что Scanner не анализирует"
          description="Scanner анализирует публично доступные данные сайта и поисковой выдачи. Доступ к Search Console, Вебмастеру, аналитике и внутренним системам сайта не требуется."
        />
        <p className="note">
          Поэтому в отчёте нет: реальных кликов, показов и CTR из кабинетов; подтверждённого
          поисковиком статуса индексации; внешних ссылок на сайт; конверсий. Это граница метода, а
          не пропущенная проверка.
        </p>
      </Surface>

      <Surface>
        <SectionHeader
          title="Полный отчёт"
          description="Технические находки, спрос по кластерам, сравнение с конкурентами, постраничный разбор и методика — всё это в PDF."
        />
        <div className="result__actions">
          <Button icon="fileText" loading={opening} onClick={onOpenPdf}>
            Открыть PDF
          </Button>
          <Button variant="secondary" icon="download" loading={exporting} onClick={onExportPdf}>
            Сохранить файл
          </Button>
        </div>
      </Surface>

      <div className="foot-note">
        <p className="note">{vm.disclaimer}</p>
      </div>
    </div>
  );
}
