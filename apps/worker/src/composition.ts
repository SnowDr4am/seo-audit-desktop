import {
  AuditRepository,
  ArtifactStore,
  ProviderCacheRepository,
  SettingsRepository,
  StageRepository,
  loadOrCreateSecretKey,
  openDatabase,
  type AppSettings,
} from '@scanner/persistence';
import { createPdfReportRenderer } from '@scanner/report-renderer/pdf';
import { createAuditCore } from '@scanner/audit-core';
import { createPlaywrightLabProvider, createPlaywrightRenderer } from '@scanner/crawler';
import { createCruxFieldProvider } from '@scanner/providers';
import {
  createLogger,
  createAppPaths,
  resolveAppDataDir,
  type Logger,
  type PerformanceProviders,
} from '@scanner/shared';
import {
  createLlmProviderFactory,
  createSearchSessionFactory,
  readSearchCredentials,
  type SearchCredentialOverrides,
} from './searchSession.js';
import { createLlmHealth } from './llmHealth.js';

/** Saved credentials become the override object `readSearchCredentials` already understands. */
const credentialOverridesOf = (settings: AppSettings): SearchCredentialOverrides => {
  const overrides: SearchCredentialOverrides = {};
  if (settings.openrouterApiKey !== null) overrides.OPENROUTER_API_KEY = settings.openrouterApiKey;
  if (settings.yandexApiKey !== null) overrides.YANDEX_SEARCH_API_KEY = settings.yandexApiKey;
  if (settings.yandexFolderId !== null) overrides.YANDEX_FOLDER_ID = settings.yandexFolderId;
  if (settings.cruxApiKey !== null) overrides.CRUX_API_KEY = settings.cruxApiKey;
  return overrides;
};

declare const __APP_VERSION__: string | undefined;

/** Replaced at bundle time from `apps/worker/package.json`; the fallback is for `vitest`. */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-dev';

export type WorkerRuntime = ReturnType<typeof createRuntime>;

export type RuntimeOptions = {
  dataDir?: string;
  resultDir?: string;
  logger?: Logger;
  /**
   * SECURITY.md § 2.5 — scanning a private/loopback target is a deliberate opt-in and stays
   * off by default. CP0 exposes it only through the worker CLI; the settings UI lands later.
   */
  allowPrivateTargets?: boolean;
};

/**
 * The single composition root (ARCHITECTURE.md § 4): interfaces meet implementations here
 * and nowhere else. `audit-core` receives the renderer as a port, never as an import.
 */
export function createRuntime(options: RuntimeOptions = {}) {
  const dataDir = options.dataDir ?? resolveAppDataDir();
  const resultDir =
    options.resultDir ??
    (process.env.SCANNER_RESULT_DIR
      ? path.resolve(process.env.SCANNER_RESULT_DIR)
      : path.resolve(process.env.INIT_CWD ?? process.cwd(), 'result'));
  const paths = createAppPaths(dataDir);
  const logger = options.logger ?? createLogger({ base: { component: 'worker' } });

  const db = openDatabase(paths.databaseFile);
  // 0.1.1 deliberately has no audit history. Remove data left by earlier versions and compact
  // the database so deleted audit payloads do not remain in SQLite free pages or WAL files.
  db.exec('DELETE FROM audits; DELETE FROM provider_cache;');
  db.prepare("DELETE FROM settings WHERE key = 'kie_api_key'").run();
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.exec('VACUUM');
  fs.rmSync(paths.auditsDir, { recursive: true, force: true });

  // The pipeline needs repositories while it runs, but they are process-memory only. Raw pages,
  // screenshots and stage dumps use a disposable OS temp directory and are removed after a run.
  const auditDb = openDatabase(':memory:');
  const transientDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ceo-scanner-audit-'));
  const audits = new AuditRepository(auditDb);
  const stages = new StageRepository(auditDb);
  const artifacts = new ArtifactStore(transientDir, resultDir);
  const providerCache = new ProviderCacheRepository(auditDb);
  // Provider credentials: encrypted in the database, keyed by a file outside it (secretBox.ts).
  const settings = new SettingsRepository(db, loadOrCreateSecretKey(paths.secretKeyFile));

  // Browsers belong to the installation, not to a data set: pointing the app at another
  // data directory must not mean re-downloading several hundred megabytes of Chromium.
  const browsersDir =
    process.env.PLAYWRIGHT_BROWSERS_PATH ?? createAppPaths(resolveAppDataDir()).browsersDir;

  const reportRenderer = createPdfReportRenderer({ browsersDir });

  const allowPrivateTargets = options.allowPrivateTargets === true;

  /**
   * Everything that depends on a provider credential. Kept separate so the Settings tab can
   * rebuild it in place after the user saves new keys, without touching the open database, the
   * repositories or a running audit's captured references (`reloadCredentials` below).
   *
   * Saved credentials are read as overrides that win over the environment: a key entered in the
   * Settings tab takes precedence over any exported env var. A missing key is not an error — the
   * audit runs without that provider and says so (CP3 § 34, § 48).
   */
  const buildCredentialParts = () => {
    const overrides = credentialOverridesOf(settings.getCredentials());
    const credentials = readSearchCredentials(overrides);
    const performance: PerformanceProviders = {
      createLab: (limits) =>
        createPlaywrightLabProvider({
          browsersDir,
          ...(allowPrivateTargets ? { allowPrivateTargets: true } : {}),
          ...limits,
        }),
      field:
        credentials.cruxApiKey === null
          ? null
          : createCruxFieldProvider({ apiKey: credentials.cruxApiKey, logger }),
    };
    const coreForModel = (model?: string | null) =>
      createAuditCore({
        audits,
        stages,
        artifacts,
        reportRenderer,
        // Chromium lives behind a factory so a machine without it degrades RENDER_SAMPLE
        // instead of failing the audit (AUDIT_PIPELINE.md § 6).
        createPageRenderer: () =>
          createPlaywrightRenderer({
            browsersDir,
            ...(allowPrivateTargets ? { allowPrivateTargets: true } : {}),
          }),
        logger,
        appVersion: APP_VERSION,
        guard: { allowPrivateTargets },
        fetchOptions: { allowPrivateTargets },
        // CP5's analyst is bound separately from the search session: an audit with no Yandex key
        // still has findings worth reasoning about, and one with no OpenRouter key still has an audit.
        createSearchSession: createSearchSessionFactory({
          credentials,
          cache: providerCache,
          logger,
          ...(model === undefined ? {} : { model }),
        }),
        createLlmProvider: createLlmProviderFactory({
          credentials,
          logger,
          ...(model === undefined ? {} : { model }),
        }),
        analystCache: providerCache,
        performance,
      });
    return {
      core: coreForModel(),
      coreForModel,
      searchAvailable: credentials.yandexApiKey !== null,
      analystAvailable: credentials.openrouterApiKey !== null,
      llmHealth: createLlmHealth({ apiKey: credentials.openrouterApiKey, logger }),
    };
  };

  const runtime = {
    dataDir,
    resultDir,
    transientDir,
    paths,
    browsersDir,
    db,
    auditDb,
    audits,
    stages,
    artifacts,
    providerCache,
    settings,
    reportRenderer,
    logger,
    ...buildCredentialParts(),
    /**
     * Rebuilds the credential-dependent parts from the stored settings. Called after a
     * settings.save so new keys take effect on the next audit without an app restart. An audit
     * already running keeps the `core` it captured; only later requests see the new one.
     */
    reloadCredentials(): void {
      Object.assign(runtime, buildCredentialParts());
    },
    close(): void {
      auditDb.close();
      db.close();
      fs.rmSync(transientDir, { recursive: true, force: true });
    },
  };

  return runtime;
}
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
