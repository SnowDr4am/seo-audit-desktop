import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { WORKER_EVENTS, type AuditResult, type StageRecord } from '@scanner/report-schema';
import {
  downloadReport,
  httpListen,
  httpRequest,
  openReport,
  reportLink,
} from './httpTransport.js';

/**
 * Inside the Tauri shell the bridge is its commands; anywhere else the page was served by apps/local-server
 * (LAUNCH_* launchers) and the same calls go over HTTP.
 */
const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type SearchRegionOption = {
  id: string;
  label: string;
  kind: 'country' | 'district' | 'region' | 'city';
  market: 'RU';
};

export type SearchSettingsInfo = {
  /** False when no provider credential is configured; the UI says so instead of failing. */
  available: boolean;
  regions: SearchRegionOption[];
  source: 'popular' | 'provider';
};

/** Provider credentials the Settings tab manages, replacing the .env file. */
export type AppSettings = {
  openrouterApiKey: string | null;
  yandexApiKey: string | null;
  yandexFolderId: string | null;
  cruxApiKey: string | null;
};

export type SettingsInfo = {
  settings: AppSettings;
  /** What the running worker actually has (settings over any leftover env). */
  effective: { search: boolean; analyst: boolean };
};

/** Result of the pre-audit probe of the analyst model. */
export type LlmCheckResult = {
  modelId: string;
  configured: boolean;
  available: boolean;
  model: string;
  checkedAt: string;
  reason:
    | 'ok'
    | 'not_configured'
    | 'model_unavailable'
    | 'auth_failed'
    | 'permission_denied'
    | 'rate_limited'
    | 'timeout'
    | 'invalid_response'
    | 'unreachable';
};

export type LlmModelOption = { modelId: string; model: string };
export type LlmCatalogue = {
  defaultModelId: string;
  timeoutMs: number;
  models: LlmModelOption[];
};

export type AuditProgressEvent = {
  auditId: string;
  status: AuditResult['metadata']['status'];
  stage: string | null;
  labelCode: string;
  percent: number;
  stages: StageRecord[];
};

const request = <T>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
  inTauri() ? invoke<T>('worker_request', { method, params }) : httpRequest<T>(method, params);

export const workerApi = {
  ping: () => request<{ protocol: number; appVersion: string; dataDir: string }>('worker.ping'),

  runAudit: (
    url: string,
    modelId: string | null,
    search?: { regionId: string; regionLabel: string },
  ) =>
    request<{
      auditId: string;
      result: AuditResult;
      pdfPath: string | null;
      stages: StageRecord[];
    }>('audit.run', { url, modelId, ...(search ?? {}) }),

  /** Market and region options for the start screen; no provider call is involved. */
  searchSettings: () => request<SearchSettingsInfo>('search.settings'),

  /** Provider credentials, stored in the data directory instead of a .env file. */
  getSettings: () => request<SettingsInfo>('settings.get'),

  saveSettings: (settings: AppSettings) => request<SettingsInfo>('settings.save', { settings }),

  /** One tiny live call to see whether the analyst model answers before an audit is started. */
  llmModels: () => request<LlmCatalogue>('llm.models'),

  checkLlm: (modelId: string) => request<LlmCheckResult>('llm.check', { modelId }),
};

/**
 * Report files are handled by the shell's own commands, not by the opener/dialog plugins:
 * only paths inside `result/` and destinations the user picked in this session's save dialog
 * can be opened (see `src-tauri/src/artifacts.rs`). Over HTTP a "path" is a signed link to one
 * generated PDF (apps/local-server).
 */
export const reportApi = {
  pdfPath: (auditId: string) =>
    inTauri() ? invoke<string>('audit_pdf_path', { auditId }) : reportLink(auditId, false),

  open: (path: string) => (inTauri() ? invoke<void>('open_artifact', { path }) : openReport(path)),

  /** Resolves to `null` when the user closed the save dialog. */
  export: (auditId: string, suggestedName: string) =>
    inTauri()
      ? invoke<string | null>('export_artifact', { auditId, suggestedName })
      : downloadReport(auditId, suggestedName),
};

export const onAuditProgress = (
  handler: (event: AuditProgressEvent) => void,
): Promise<UnlistenFn> =>
  inTauri()
    ? listen<AuditProgressEvent>(WORKER_EVENTS.auditProgress, (event) => handler(event.payload))
    : httpListen<AuditProgressEvent>(WORKER_EVENTS.auditProgress, handler);
