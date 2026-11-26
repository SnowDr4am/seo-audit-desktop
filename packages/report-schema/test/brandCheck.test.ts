import { describe, expect, it } from 'vitest';
import { cyrillicBrandIn, parseStoredAuditResult } from '../src/index.js';
import { cp3AuditResult } from './cp3Fixture.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('Cyrillic spelling of a brand', () => {
  it('finds the name the homepage Title writes in Cyrillic', () => {
    expect(cyrillicBrandIn('Люми — ИИ фотосессия онлайн', 'lumee')).toBe('люми');
    expect(cyrillicBrandIn('Фотор: редактор фото', 'fotor')).toBe('фотор');
    expect(cyrillicBrandIn('Яндекс', 'yandex')).toBe('яндекс');
  });

  it('does not take an ordinary word for the name', () => {
    expect(cyrillicBrandIn('ИИ фотосессия онлайн бесплатно', 'lumee')).toBeNull();
    expect(cyrillicBrandIn('Lumee — AI photo', 'lumee')).toBeNull();
    expect(cyrillicBrandIn(null, 'lumee')).toBeNull();
  });
});

describe('1.24.0 brand check', () => {
  it('reads an older audit as never asked about its brand', () => {
    const stored = clone(cp3AuditResult()) as Record<string, unknown>;
    stored['schema_version'] = '1.23.0';
    const search = stored['search_intelligence'] as { data: Record<string, unknown> };
    Reflect.deleteProperty(search.data, 'brand');

    const migrated = parseStoredAuditResult(stored);

    expect(migrated.schema_version).toBe('1.24.0');
    expect(migrated.search_intelligence.data?.brand).toBeNull();
  });

  it('keeps a stored brand check as it was', () => {
    const result = clone(cp3AuditResult());
    result.search_intelligence.data!.brand = {
      label: 'example',
      collected_at: '2026-09-28T10:00:00.000Z',
      queries: [
        {
          query: 'example',
          spelling: 'latin',
          own_rank: null,
          depth_checked: 10,
          results: [{ rank: 1, url: 'https://example.com/', domain: 'example.com', own: false }],
        },
      ],
    };
    const reopened = parseStoredAuditResult(clone(result));
    expect(reopened.search_intelligence.data?.brand).toEqual(
      result.search_intelligence.data!.brand,
    );
  });
});
