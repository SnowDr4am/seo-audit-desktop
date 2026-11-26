import {
  getAnalystBudget,
  getSearchBudget,
  POPULAR_REGIONS,
  defaultSearchSettings,
  findPopularRegion,
  type SearchRegion,
  type SearchSettings,
} from '@scanner/config';
import type { LlmProviderPort, ProviderCachePort, SearchProviderSession } from '@scanner/shared';
import type { Logger } from '@scanner/shared';
import {
  BudgetGuard,
  createOpenRouterLlmProvider,
  UsageRecorder,
  YandexClient,
  YandexSearchProvider,
  YandexWordstatProvider,
} from '@scanner/providers';

/**
 * The composition root for search providers. This is the only file in the repository that
 * reads a provider credential; it hands `audit-core` an object typed by `@scanner/shared`,
 * so nothing above it learns that Yandex or OpenRouter exist (ARCHITECTURE.md § 4, CP3 § 48).
 *
 * Environment validation checks presence only — a missing key means the search section is
 * unavailable, never that a value ends up in a log line.
 */
export type SearchCredentials = {
  yandexApiKey: string | null;
  yandexFolderId: string | null;
  openrouterApiKey: string | null;
  cruxApiKey: string | null;
};

export type SearchCredentialOverrides = Partial<
  Record<
    'YANDEX_SEARCH_API_KEY' | 'YANDEX_FOLDER_ID' | 'OPENROUTER_API_KEY' | 'CRUX_API_KEY',
    string
  >
>;

/**
 * Presence check only. A value is never logged, never echoed back and never compared against
 * anything that could leak its length or prefix (SECURITY.md, CP3 § 48). Credentials come from
 * the Settings tab (encrypted database, passed as `overrides`); `process.env` stays as a fallback
 * for CI and shell runs. There is no `.env` file support any more — the app manages keys in the UI.
 */
export function readSearchCredentials(
  overrides: SearchCredentialOverrides = {},
): SearchCredentials {
  const clean = (value: string | undefined): string | null =>
    value === undefined || value.trim() === '' ? null : value.trim();

  return {
    yandexApiKey: clean(overrides.YANDEX_SEARCH_API_KEY ?? process.env.YANDEX_SEARCH_API_KEY),
    // Optional: the service resolves the folder from the service-account key when absent.
    yandexFolderId: clean(overrides.YANDEX_FOLDER_ID ?? process.env.YANDEX_FOLDER_ID),
    openrouterApiKey: clean(overrides.OPENROUTER_API_KEY ?? process.env.OPENROUTER_API_KEY),
    // Optional: Chrome UX Report field data (R9). Blank means lab-only performance.
    cruxApiKey: clean(overrides.CRUX_API_KEY ?? process.env.CRUX_API_KEY),
  };
}

/**
 * `OPENROUTER_LLM_MODEL`. Blank means the pinned production model. A value outside the routing
 * config is not silently replaced: the bound provider refuses every call with
 * `model_not_supported` rather than silently substituting another model.
 */
export function readLlmModelOverride(): string | null {
  const value = process.env.OPENROUTER_LLM_MODEL;
  return value === undefined || value.trim() === '' ? null : value.trim();
}

export type SearchSessionFactoryOptions = {
  credentials: SearchCredentials;
  cache: ProviderCachePort;
  logger: Logger;
  /** undefined uses the CLI default; null explicitly disables AI for this audit. */
  model?: string | null;
};

export function createSearchSessionFactory(options: SearchSessionFactoryOptions) {
  const model = options.model === undefined ? readLlmModelOverride() : options.model;
  return (input: {
    profileId: 'quick' | 'deep';
    settings: SearchSettings;
  }): SearchProviderSession | null => {
    const budgetConfig = getSearchBudget(input.profileId);
    const usage = new UsageRecorder();
    const budget = new BudgetGuard({
      calls: {
        'wordstat.topRequests': budgetConfig.maxExpansionCalls,
        'wordstat.dynamics': budgetConfig.maxDynamicsCalls,
        'wordstat.regions': budgetConfig.maxRegionDistributionCalls,
        'search.web.sync': budgetConfig.maxSerpQueries,
        'search.web.deferred': budgetConfig.maxSerpQueries,
        'search.index': budgetConfig.maxIndexQueries,
      },
      maxCostUsd: budgetConfig.maxExternalCostUsd,
      wallClockMs: budgetConfig.wallClockMs,
    });

    const logger = options.logger.child({ component: 'providers' });

    if (options.credentials.yandexApiKey === null) {
      return {
        demand: null,
        serp: null,
        llm: null,
        usage,
        budget,
        unavailableReason: 'provider_not_configured',
      };
    }

    const client = new YandexClient({
      credentials: {
        apiKey: options.credentials.yandexApiKey,
        ...(options.credentials.yandexFolderId === null
          ? {}
          : { folderId: options.credentials.yandexFolderId }),
      },
      logger,
      timeoutMs: budgetConfig.requestTimeoutMs,
    });

    // OpenRouter is optional and only ever resolves ambiguity; without it the ambiguous keywords
    // stay ambiguous, which is a true statement about them (CP3 § 34).
    const llm =
      options.credentials.openrouterApiKey === null || options.model === null
        ? null
        : createOpenRouterLlmProvider({
            apiKey: options.credentials.openrouterApiKey,
            logger,
            model,
          });

    return {
      demand: new YandexWordstatProvider({ client, cache: options.cache, usage }),
      serp: new YandexSearchProvider({
        client,
        cache: options.cache,
        usage,
        logger,
        concurrency: budgetConfig.concurrency,
      }),
      llm,
      usage,
      budget,
      unavailableReason: null,
    };
  };
}

/**
 * The analyst's model, bound here for the same reason the search providers are: this file is
 * the only one that reads a credential. `null` — a machine with no key — is a normal state
 * and means the audit finishes without an AI analysis, never that it fails (CP5 § 7, § 8).
 */
export function createLlmProviderFactory(options: {
  credentials: SearchCredentials;
  logger: Logger;
  model?: string | null;
}): () => LlmProviderPort | null {
  const model = options.model === undefined ? readLlmModelOverride() : options.model;
  return () => {
    if (options.credentials.openrouterApiKey === null || options.model === null) return null;
    return createOpenRouterLlmProvider({
      apiKey: options.credentials.openrouterApiKey,
      logger: options.logger.child({ component: 'providers' }),
      timeoutMs: getAnalystBudget('deep').requestTimeoutMs,
      model,
    });
  };
}

/**
 * Regions offered by the start screen. The popular list needs no provider call; the full
 * tree is fetched on demand and merged in, so a first run works offline (CP3 § 4).
 */
export type RegionCatalogue = { regions: SearchRegion[]; source: 'popular' | 'provider' };

export const popularRegionCatalogue = (): RegionCatalogue => ({
  regions: POPULAR_REGIONS,
  source: 'popular',
});

export function resolveSearchSettings(params: Record<string, unknown>): SearchSettings {
  const regionId = params['regionId'];
  const regionLabel = params['regionLabel'];
  if (typeof regionId !== 'string' || regionId.trim() === '') return defaultSearchSettings;

  const known = findPopularRegion(regionId);
  if (known !== null) return { ...defaultSearchSettings, region: known };

  return {
    ...defaultSearchSettings,
    region: {
      id: regionId,
      label: typeof regionLabel === 'string' && regionLabel !== '' ? regionLabel : regionId,
      kind: 'region',
      market: defaultSearchSettings.market,
    },
  };
}
