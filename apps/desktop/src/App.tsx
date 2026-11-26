import { useEffect, useRef, useState } from 'react';
import type { AuditResult, StageRecord } from '@scanner/report-schema';
import { ErrorBanner, Toast, type Failure } from './components/Feedback.js';
import { LlmCheckDialog } from './components/LlmCheckDialog.js';
import { Sidebar, type NavKey, type Runtime } from './components/Sidebar.js';
import { ResultView } from './views/ResultView.js';
import { RunningView } from './views/RunningView.js';
import { StartView } from './views/StartView.js';
import { SettingsView } from './views/SettingsView.js';
import { describeFailure } from './lib/messages.js';
import { useLlmModels } from './lib/useLlmModels.js';
import {
  onAuditProgress,
  reportApi,
  workerApi,
  type SearchRegionOption,
  type SearchSettingsInfo,
} from './lib/worker.js';

type PendingScan = {
  url: string;
  target: SearchRegionOption | null;
  preflight: 'waiting' | 'started';
};
type Screen =
  | { name: 'overview' }
  | { name: 'settings' }
  | { name: 'running'; url: string; percent: number; labelCode: string; stages: StageRecord[] }
  | { name: 'result'; result: AuditResult };
type ToastState = { message: string; action?: { label: string; onClick: () => void } } | null;

const sectionTitle = (screen: Screen): string =>
  ({
    overview: '',
    settings: 'Настройки',
    running: 'Сканирование',
    result: 'Результат аудита',
  })[screen.name];

export function App(): React.JSX.Element {
  const [screen, setScreen] = useState<Screen>({ name: 'overview' });
  const [runtime, setRuntime] = useState<Runtime>(null);
  const [search, setSearch] = useState<SearchSettingsInfo | null>(null);
  const [lastRegion, setLastRegion] = useState<SearchRegionOption | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [pendingScan, setPendingScan] = useState<PendingScan | null>(null);
  const [exporting, setExporting] = useState(false);
  const [opening, setOpening] = useState(false);
  const [startKey, setStartKey] = useState(0);
  const [initialUrl, setInitialUrl] = useState('');
  const preflightStarted = useRef(false);
  const models = useLlmModels();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        unlisten = await onAuditProgress((event) => {
          setScreen((current) =>
            current.name === 'running'
              ? {
                  ...current,
                  percent: event.percent,
                  labelCode: event.labelCode,
                  stages: event.stages,
                }
              : current,
          );
        });
      } catch (cause) {
        setFailure(describeFailure(cause, { title: 'Ход аудита не будет обновляться' }));
      }
      try {
        const ping = await workerApi.ping();
        setRuntime({ appVersion: ping.appVersion, ready: true });
      } catch {
        setRuntime({ appVersion: '—', ready: false });
      }
      try {
        setSearch(await workerApi.searchSettings());
      } catch {
        setSearch(null);
      }
    })();
    return () => unlisten?.();
  }, []);

  useEffect(() => {
    if (
      pendingScan === null ||
      pendingScan.preflight === 'started' ||
      models.catalogue === null ||
      preflightStarted.current
    ) {
      return;
    }
    preflightStarted.current = true;
    setPendingScan((current) => (current === null ? null : { ...current, preflight: 'started' }));
    void models.checkAll();
  }, [pendingScan, models.catalogue, models.checkAll]);

  const goTo = (next: Screen): void => {
    setFailure(null);
    setScreen(next);
  };
  const newAudit = (): void => {
    setInitialUrl('');
    setStartKey((key) => key + 1);
    goTo({ name: 'overview' });
  };

  const runAudit = async (scan: PendingScan, modelId: string | null): Promise<void> => {
    if (scan.target !== null) setLastRegion(scan.target);
    setScreen({
      name: 'running',
      url: scan.url,
      percent: 0,
      labelCode: 'audit.started',
      stages: [],
    });
    try {
      const outcome = await workerApi.runAudit(
        scan.url,
        modelId,
        scan.target === null
          ? undefined
          : { regionId: scan.target.id, regionLabel: scan.target.label },
      );
      setScreen({ name: 'result', result: outcome.result });
    } catch (cause) {
      setFailure(describeFailure(cause, { title: 'Не удалось выполнить аудит' }));
      setScreen({ name: 'overview' });
    }
  };

  const startAudit = (url: string, region?: SearchRegionOption): void => {
    if (pendingScan !== null) return;
    setFailure(null);
    setToast(null);
    preflightStarted.current = false;
    setPendingScan({ url, target: region ?? lastRegion ?? null, preflight: 'waiting' });
  };

  const openPdf = async (path: string): Promise<void> => {
    try {
      await reportApi.open(path);
    } catch (cause) {
      setFailure(describeFailure(cause, { title: 'Не удалось открыть PDF' }));
    }
  };

  const openAuditPdf = async (result: AuditResult): Promise<void> => {
    setOpening(true);
    try {
      await openPdf(await reportApi.pdfPath(result.audit_id));
    } catch (cause) {
      setFailure(describeFailure(cause, { title: 'Не удалось открыть PDF' }));
    } finally {
      setOpening(false);
    }
  };

  const exportPdf = async (result: AuditResult): Promise<void> => {
    setExporting(true);
    try {
      const saved = await reportApi.export(result.audit_id, `seo-audit-${result.target.host}.pdf`);
      if (saved !== null)
        setToast({
          message: 'PDF экспортирован',
          action: { label: 'Открыть', onClick: () => void openPdf(saved) },
        });
    } catch (cause) {
      setFailure(describeFailure(cause, { title: 'Не удалось экспортировать PDF' }));
    } finally {
      setExporting(false);
    }
  };

  const active: NavKey | null =
    screen.name === 'overview' || screen.name === 'settings' ? screen.name : null;
  return (
    <div className="shell">
      <Sidebar active={active} runtime={runtime} onNavigate={(key) => goTo({ name: key })} />
      <div className="content">
        <header className="topbar">
          <span className="topbar__title">{sectionTitle(screen)}</span>
        </header>
        <main className="workspace">
          {failure === null ? null : (
            <ErrorBanner failure={failure} onDismiss={() => setFailure(null)} />
          )}
          {screen.name === 'overview' ? (
            <StartView
              key={startKey}
              onScan={startAudit}
              busy={pendingScan !== null}
              search={search}
              initialUrl={initialUrl}
            />
          ) : null}
          {screen.name === 'settings' ? (
            <SettingsView onSaved={() => void workerApi.searchSettings().then(setSearch)} />
          ) : null}
          {screen.name === 'running' ? (
            <RunningView
              targetUrl={screen.url}
              percent={screen.percent}
              labelCode={screen.labelCode}
              stages={screen.stages}
            />
          ) : null}
          {screen.name === 'result' ? (
            <ResultView
              result={screen.result}
              exporting={exporting}
              opening={opening}
              onBack={newAudit}
              onRerun={() => {
                setInitialUrl(screen.result.target.input_url);
                setStartKey((key) => key + 1);
                goTo({ name: 'overview' });
              }}
              onExportPdf={() => void exportPdf(screen.result)}
              onOpenPdf={() => void openAuditPdf(screen.result)}
              onToast={(message) => setToast({ message })}
            />
          ) : null}
        </main>
      </div>
      {toast === null ? null : (
        <Toast message={toast.message} action={toast.action} onDismiss={() => setToast(null)} />
      )}
      {pendingScan === null ? null : (
        <LlmCheckDialog
          models={models}
          onCancel={() => setPendingScan(null)}
          onContinue={(modelId) => {
            const scan = pendingScan;
            setPendingScan(null);
            void runAudit(scan, modelId);
          }}
        />
      )}
    </div>
  );
}
