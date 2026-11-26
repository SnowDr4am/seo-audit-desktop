import type { StageRecord } from '@scanner/report-schema';
import { ProgressBar, StageRow, type StageState } from '../components/Progress.js';
import { Surface } from '../components/Surface.js';
import { FALLBACK_STAGES, stageLabel, stageName } from '../lib/messages.js';
import { humanDomain } from '../lib/format.js';

export type RunningViewProps = {
  targetUrl: string;
  percent: number;
  labelCode: string;
  stages: StageRecord[];
};

export function RunningView({
  targetUrl,
  percent,
  labelCode,
  stages,
}: RunningViewProps): React.JSX.Element {
  const stateByStage = new Map<string, StageState>(
    stages.map((record) => [record.stage, record.status]),
  );
  // The worker sends every stage of the run it is actually executing, in order. Rendering that
  // instead of a list compiled into the window is what keeps the two from drifting apart.
  const visible: readonly string[] =
    stages.length > 0 ? stages.map((record) => record.stage) : FALLBACK_STAGES;

  return (
    <div className="run">
      <Surface>
        <div className="run__host">{humanDomain(targetUrl)}</div>
        <p className="run__subtitle">Сканируем сайт</p>

        <ProgressBar percent={percent} />
        <div className="progress__label">
          <span>{stageLabel(labelCode)}</span>
          <span className="progress__percent">{percent}%</span>
        </div>

        <div className="stages">
          {visible.map((stage) => (
            <StageRow
              key={stage}
              label={stageName(stage)}
              state={stateByStage.get(stage) ?? 'pending'}
            />
          ))}
        </div>
      </Surface>
    </div>
  );
}
