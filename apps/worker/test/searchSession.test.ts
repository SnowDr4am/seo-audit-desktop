import { describe, expect, it } from 'vitest';
import { nullProviderCache } from '@scanner/shared';
import {
  createLlmProviderFactory,
  createSearchSessionFactory,
  popularRegionCatalogue,
  readSearchCredentials,
  resolveSearchSettings,
} from '../src/searchSession.js';

const logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => logger,
};

describe('search credentials', () => {
  it('treats a missing or blank key as absent rather than as an empty key', () => {
    expect(readSearchCredentials({ YANDEX_SEARCH_API_KEY: '   ' }).yandexApiKey).toBeNull();
  });

  it('trims a configured value', () => {
    expect(readSearchCredentials({ YANDEX_SEARCH_API_KEY: ' AQVNx ' }).yandexApiKey).toBe('AQVNx');
  });

  it('keeps the folder optional, since the key resolves it', () => {
    const credentials = readSearchCredentials({ YANDEX_SEARCH_API_KEY: 'AQVNx' });
    expect(credentials.yandexFolderId).toBeNull();
  });

  it('leaves field performance data off unless a CrUX key is set', () => {
    expect(readSearchCredentials({}).cruxApiKey).toBeNull();
    expect(readSearchCredentials({ CRUX_API_KEY: ' k ' }).cruxApiKey).toBe('k');
  });
});

describe('search session factory', () => {
  it('returns a provider-free session when no key is configured', () => {
    const session = createSearchSessionFactory({
      credentials: {
        yandexApiKey: null,
        yandexFolderId: null,
        openrouterApiKey: null,
        cruxApiKey: null,
      },
      cache: nullProviderCache,
      logger,
    })({ profileId: 'quick', settings: resolveSearchSettings({}) });

    expect(session?.demand).toBeNull();
    expect(session?.serp).toBeNull();
    // A stated reason, so the report can say why the section is empty (CP3 § 34).
    expect(session?.unavailableReason).toBe('provider_not_configured');
  });

  it('binds both providers when a key is configured', () => {
    const session = createSearchSessionFactory({
      credentials: {
        yandexApiKey: 'AQVNx',
        yandexFolderId: 'b1g',
        openrouterApiKey: null,
        cruxApiKey: null,
      },
      cache: nullProviderCache,
      logger,
    })({ profileId: 'quick', settings: resolveSearchSettings({}) });

    expect(session?.demand?.meta.id).toBe('yandex.wordstat');
    expect(session?.serp?.meta.id).toBe('yandex.search');
    // OpenRouter is optional: without it, ambiguous keywords simply stay ambiguous.
    expect(session?.llm).toBeNull();
    expect(session?.unavailableReason).toBeNull();
  });

  it('applies the quick profile ceilings to the budget it hands out', () => {
    const session = createSearchSessionFactory({
      credentials: {
        yandexApiKey: 'AQVNx',
        yandexFolderId: null,
        openrouterApiKey: null,
        cruxApiKey: null,
      },
      cache: nullProviderCache,
      logger,
    })({ profileId: 'quick', settings: resolveSearchSettings({}) });

    expect(session?.budget.remaining('search.web.sync')).toBe(36);
    expect(session?.budget.remaining('wordstat.topRequests')).toBe(20);
    // Region breakdown costs money and an online product rarely needs it (CP3 § 16).
    expect(session?.budget.remaining('wordstat.regions')).toBe(0);
  });

  it('gives the deep profile a larger ceiling', () => {
    const session = createSearchSessionFactory({
      credentials: {
        yandexApiKey: 'AQVNx',
        yandexFolderId: null,
        openrouterApiKey: null,
        cruxApiKey: null,
      },
      cache: nullProviderCache,
      logger,
    })({ profileId: 'deep', settings: resolveSearchSettings({}) });

    expect(session?.budget.remaining('search.web.sync')).toBe(140);
  });
});

describe('LLM binding', () => {
  const credentials = {
    yandexApiKey: 'AQVNx',
    yandexFolderId: null,
    openrouterApiKey: 'openrouter-test',
    cruxApiKey: null,
  };

  it('binds the pinned model, and refuses an unrouted override rather than replacing it', async () => {
    const previous = process.env.OPENROUTER_LLM_MODEL;
    try {
      delete process.env.OPENROUTER_LLM_MODEL;
      const pinned = createLlmProviderFactory({ credentials, logger })();
      expect(pinned?.model?.modelId).toBe('anthropic/claude-sonnet-5.5');

      process.env.OPENROUTER_LLM_MODEL = 'claude-sonnet-5';
      expect(() => createLlmProviderFactory({ credentials, logger })()).toThrowError('not routed');
      expect(() =>
        createSearchSessionFactory({ credentials, cache: nullProviderCache, logger })({
          profileId: 'quick',
          settings: resolveSearchSettings({}),
        }),
      ).toThrowError('not routed');
    } finally {
      if (previous === undefined) delete process.env.OPENROUTER_LLM_MODEL;
      else process.env.OPENROUTER_LLM_MODEL = previous;
    }
  });
});

describe('search settings', () => {
  it('defaults to Yandex, Russia, Russian', () => {
    const settings = resolveSearchSettings({});
    expect(settings.engine).toBe('yandex');
    expect(settings.market).toBe('RU');
    expect(settings.language).toBe('ru');
    expect(settings.region).toMatchObject({ id: '225', label: 'Россия' });
  });

  it('resolves a known region by id', () => {
    expect(resolveSearchSettings({ regionId: '213' }).region.label).toBe('Москва');
  });

  it('accepts a provider-supplied region that is not in the popular list', () => {
    const settings = resolveSearchSettings({ regionId: '11162', regionLabel: 'Сочи' });
    expect(settings.region.id).toBe('11162');
    expect(settings.region.label).toBe('Сочи');
  });

  it('offers popular regions without needing a provider call', () => {
    const catalogue = popularRegionCatalogue();
    expect(catalogue.source).toBe('popular');
    expect(catalogue.regions[0]).toMatchObject({ id: '225', label: 'Россия' });
    expect(catalogue.regions.length).toBeGreaterThan(3);
  });
});
