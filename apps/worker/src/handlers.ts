import fs from 'node:fs';
import type { AuditProgressEvent } from '@scanner/audit-core';
import { WORKER_EVENTS } from '@scanner/report-schema';
import { AppError, isUlid } from '@scanner/shared';
import { APP_VERSION, type WorkerRuntime } from './composition.js';
import { PROTOCOL_VERSION } from './protocol.js';
import { llmCatalogue, resolveAuditModel } from './llmHealth.js';
import { popularRegionCatalogue, resolveSearchSettings } from './searchSession.js';
import { normalizeSettingsInput } from '@scanner/persistence';

export type Emit = (event: string, payload: unknown) => void;

type Params = Record<string, unknown>;

const requireString = (params: Params, key: string): string => {
  const value = params[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('INTERNAL_ERROR', `Parameter "${key}" is required`);
  }
  return value;
};

/** A report name is derived only from a validated ULID inside the configured result directory. */
const requireAuditId = (params: Params): string => {
  const value = requireString(params, 'auditId');
  if (!isUlid(value)) throw new AppError('AUDIT_NOT_FOUND', 'Unknown audit id');
  return value;
};

export function createHandlers(runtime: WorkerRuntime, emit: Emit) {
  async function exportPdf(auditId: string, destinationPath?: string): Promise<string> {
    const pdfPath = runtime.artifacts.pdfPath(auditId);
    if (!fs.existsSync(pdfPath)) throw new AppError('AUDIT_NOT_FOUND', 'Report not found');

    return destinationPath === undefined
      ? pdfPath
      : runtime.artifacts.copyPdfTo(auditId, destinationPath);
  }

  const handlers: Record<string, (params: Params) => Promise<unknown>> = {
    'worker.ping': async () => ({
      protocol: PROTOCOL_VERSION,
      appVersion: APP_VERSION,
      dataDir: runtime.dataDir,
    }),

    'audit.run': async (params) => {
      const url = requireString(params, 'url');
      const model = resolveAuditModel(params['modelId']);
      try {
        const outcome = await runtime.coreForModel(model).runAudit({
          inputUrl: url,
          searchSettings: resolveSearchSettings(params),
          onProgress: (event: AuditProgressEvent) => emit(WORKER_EVENTS.auditProgress, event),
        });
        return {
          auditId: outcome.auditId,
          result: outcome.result,
          pdfPath: outcome.pdfPath,
          stages: runtime.stages.listFor(outcome.auditId),
        };
      } finally {
        // Audit rows/cache live in memory only, and raw artifacts are needed only until PDF
        // rendering finishes. Keep no history after this request, successful or otherwise.
        runtime.auditDb.exec('DELETE FROM provider_cache; DELETE FROM audits;');
        fs.rmSync(runtime.transientDir, { recursive: true, force: true });
        fs.mkdirSync(runtime.transientDir, { recursive: true });
      }
    },

    /**
     * What the start screen needs to offer a market and a region. The popular list is
     * static, so opening the app never depends on a provider being reachable (CP3 § 4).
     */
    'search.settings': async () => ({
      available: runtime.searchAvailable,
      ...popularRegionCatalogue(),
    }),

    /**
     * The provider credentials the Settings tab manages. Stored values are returned so the form
     * can prefill; `effective` reflects what the running worker actually has (settings over env),
     * so the UI can show whether Search and the analyst are configured.
     */
    'settings.get': async () => ({
      settings: runtime.settings.getCredentials(),
      effective: { search: runtime.searchAvailable, analyst: runtime.analystAvailable },
    }),

    /**
     * Writes the credentials and rebuilds the credential-dependent runtime so they take effect
     * on the next audit without an app restart. Values are never logged or echoed to any stream
     * but this response.
     */
    'settings.save': async (params) => {
      const settings = normalizeSettingsInput(params['settings']);
      runtime.settings.setCredentials(settings);
      runtime.reloadCredentials();
      return {
        settings,
        effective: { search: runtime.searchAvailable, analyst: runtime.analystAvailable },
      };
    },

    /**
     * Pre-audit probe of the analyst model: one tiny live call so the window can warn, before a
     * paid audit, that the LLM will not take part — and let the user continue without it.
     */
    'llm.models': async () => llmCatalogue,

    'llm.check': async (params) => {
      const model = resolveAuditModel(params['modelId']);
      if (model === null)
        throw new AppError('PROVIDER_MODEL_UNAVAILABLE', 'Choose a model to check');
      return runtime.llmHealth.check(model);
    },

    'report.export': async (params) => {
      const auditId = requireAuditId(params);
      const destination = params['destinationPath'];
      const pdfPath = await exportPdf(
        auditId,
        typeof destination === 'string' && destination !== '' ? destination : undefined,
      );
      return { pdfPath };
    },
  };

  return handlers;
}
