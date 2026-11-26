/**
 * Search market configuration. The pipeline is written against these values, never against
 * "Russia" as a constant: a second engine or market is a new entry here plus a provider,
 * not a rewrite of the analysis (CP3 § 4).
 */
export const SEARCH_SETTINGS_VERSION = 'search_settings@1';

export const SEARCH_ENGINES = ['yandex'] as const;
export type SearchEngineId = (typeof SEARCH_ENGINES)[number];

export const SEARCH_MARKETS = ['RU'] as const;
export type SearchMarketId = (typeof SEARCH_MARKETS)[number];

export const SEARCH_LANGUAGES = ['ru'] as const;
export type SearchLanguageId = (typeof SEARCH_LANGUAGES)[number];

export type SearchRegionKind = 'country' | 'district' | 'region' | 'city';

/**
 * A region is a typed value, not a bare string. `id` is the provider's geo identifier; the
 * mapping between our value and what a provider puts on the wire lives in the provider
 * layer, so the analysis never learns a Yandex-specific number.
 */
export type SearchRegion = {
  id: string;
  label: string;
  kind: SearchRegionKind;
  market: SearchMarketId;
};

/**
 * Popular regions offered without a provider round trip. The full tree comes from the
 * provider (`GetRegionsTree`) and is merged in by the worker when it is available, so this
 * list is a starting point rather than the catalogue.
 */
export const POPULAR_REGIONS: SearchRegion[] = [
  { id: '225', label: 'Россия', kind: 'country', market: 'RU' },
  { id: '213', label: 'Москва', kind: 'city', market: 'RU' },
  { id: '2', label: 'Санкт-Петербург', kind: 'city', market: 'RU' },
  { id: '65', label: 'Новосибирск', kind: 'city', market: 'RU' },
  { id: '54', label: 'Екатеринбург', kind: 'city', market: 'RU' },
  { id: '43', label: 'Казань', kind: 'city', market: 'RU' },
  { id: '47', label: 'Нижний Новгород', kind: 'city', market: 'RU' },
  { id: '39', label: 'Ростов-на-Дону', kind: 'city', market: 'RU' },
  { id: '35', label: 'Краснодар', kind: 'city', market: 'RU' },
  { id: '11162', label: 'Сочи', kind: 'city', market: 'RU' },
];

export type SearchSettings = {
  version: string;
  engine: SearchEngineId;
  market: SearchMarketId;
  language: SearchLanguageId;
  region: SearchRegion;
};

export const defaultSearchRegion: SearchRegion = POPULAR_REGIONS[0]!;

export const defaultSearchSettings: SearchSettings = {
  version: SEARCH_SETTINGS_VERSION,
  engine: 'yandex',
  market: 'RU',
  language: 'ru',
  region: defaultSearchRegion,
};

export const findPopularRegion = (id: string): SearchRegion | null =>
  POPULAR_REGIONS.find((region) => region.id === id) ?? null;
