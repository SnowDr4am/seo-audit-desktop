import { describe, expect, it } from 'vitest';
import type { AuditResult, SearchOpportunity } from '../../report-schema/src/index.js';
import { cp3AuditResult } from '../../report-schema/test/cp3Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';

/** An audit run on a machine where no search provider is configured. */
const withoutSearchProvider = (): AuditResult => {
  const base = cp3AuditResult();
  return {
    ...base,
    search_intelligence: {
      status: 'not_analyzed',
      reason_code: 'provider_not_configured',
      data: null,
      stage: 'WORDSTAT_EXPANSION',
      completed_at: null,
    },
    search_demand: {
      status: 'not_analyzed',
      reason_code: 'provider_not_configured',
      data: null,
      stage: 'WORDSTAT_EXPANSION',
      completed_at: null,
    },
    competitor_intelligence: {
      status: 'not_analyzed',
      reason_code: 'provider_not_configured',
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: null,
    },
    competitors: {
      status: 'not_analyzed',
      reason_code: 'provider_not_configured',
      data: null,
      stage: 'COMPETITOR_QUALIFICATION',
      completed_at: null,
    },
    opportunities: [],
    incomplete_sections: [
      ...base.incomplete_sections,
      {
        section: 'search_demand',
        status: 'not_analyzed',
        reason_code: 'provider_not_configured',
        stage: 'WORDSTAT_EXPANSION',
      },
      {
        section: 'competitors',
        status: 'not_analyzed',
        reason_code: 'provider_not_configured',
        stage: 'COMPETITOR_QUALIFICATION',
      },
    ],
  };
};

describe('degraded sections say what actually stopped them', () => {
  it('blames the unconfigured search provider for the competitor section', () => {
    const view = buildReportViewModel(withoutSearchProvider());

    expect(view.competitors.available).toBe(false);
    expect(view.competitors.unavailableLabel).toBe(
      'Поисковая выдача недоступна — поисковый провайдер не настроен',
    );
    expect(view.competitors.unavailableLabel).not.toContain('профиль аудита');
  });

  it('says the same thing in the coverage table', () => {
    const view = buildReportViewModel(withoutSearchProvider());
    const row = view.coverage.rows.find((entry) => entry.key === 'competitors');

    expect(row?.reasonLabel).toContain('поисковый провайдер не настроен');
    expect(row?.reasonLabel).not.toContain('профиль аудита');
  });

  it('states the search section is unavailable for the same reason', () => {
    const view = buildReportViewModel(withoutSearchProvider());
    expect(view.search.available).toBe(false);
    expect(view.search.unavailableLabel).toBe('Провайдер не настроен');
  });
});

/** Every component code the scorer emits, with the widest set of raw values it can carry. */
const opportunityWithEveryComponent = (): AuditResult => {
  const base = cp3AuditResult();
  const data = base.search_intelligence.data!;
  const opportunity: SearchOpportunity = {
    ...data.opportunities[0]!,
    components: [
      { code: 'relevance_confidence', value: 0.76, label: '0.76', known: true },
      { code: 'demand', value: null, label: 'very_high', known: true },
      { code: 'visibility_gap', value: 0, label: 'not_checked', known: false },
      { code: 'landing_coverage', value: 12, label: 'missing', known: true },
      { code: 'technical_readiness', value: 10, label: 'ready', known: true },
      { code: 'effort', value: null, label: 's', known: true },
      { code: 'final_priority', value: 60, label: 'high', known: true },
    ],
  };
  return {
    ...base,
    search_intelligence: {
      ...base.search_intelligence,
      data: { ...data, opportunities: [opportunity] },
    },
    opportunities: [opportunity],
  };
};

describe('opportunity components', () => {
  it('renders every stored enum value as words, never as the enum member', () => {
    const view = buildReportViewModel(opportunityWithEveryComponent());
    const components = view.search.opportunities[0]!.components;
    const value = (code: string): string => components.find((entry) => entry.code === code)!.value;

    expect(value('relevance_confidence')).toBe('0.76');
    expect(value('demand')).toBe('Очень высокий');
    expect(value('visibility_gap')).toBe('не измерено');
    expect(value('landing_coverage')).toBe('Подходящей страницы нет');
    expect(value('technical_readiness')).toBe('Готова');
    expect(value('effort')).toBe('S — небольшая правка');
    expect(value('final_priority')).toBe('Высокая');
  });
});

/**
 * Anything named `…Label` is text a person reads. A raw code shape there — `not_in_profile`,
 * `SEMANTIC_ANALYSIS` — means a catalogue entry is missing and the enum reached the screen.
 */
const RAW_CODE = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$|^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;

const labelStrings = (node: unknown, path = ''): { path: string; value: string }[] => {
  if (Array.isArray(node)) return node.flatMap((item, i) => labelStrings(item, `${path}[${i}]`));
  if (node === null || typeof node !== 'object') return [];
  const found: { path: string; value: string }[] = [];
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const next = path === '' ? key : `${path}.${key}`;
    if (key.endsWith('Label') && typeof value === 'string') found.push({ path: next, value });
    else if (key.endsWith('Labels') && Array.isArray(value)) {
      value.forEach((entry, i) => {
        if (typeof entry === 'string') found.push({ path: `${next}[${i}]`, value: entry });
      });
    } else found.push(...labelStrings(value, next));
  }
  return found;
};

describe('raw codes never reach a rendered label', () => {
  for (const [name, build] of [
    ['a complete CP3 audit', cp3AuditResult],
    ['an audit with no search provider', withoutSearchProvider],
    ['every opportunity component', opportunityWithEveryComponent],
  ] as const) {
    it(`holds for ${name}`, () => {
      const offenders = labelStrings(buildReportViewModel(build())).filter((entry) =>
        RAW_CODE.test(entry.value),
      );
      expect(offenders).toEqual([]);
    });
  }
});
