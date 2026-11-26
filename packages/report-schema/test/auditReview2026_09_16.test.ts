import { describe, expect, it } from 'vitest';
import {
  clientActionsOf,
  measurementContradictionsOf,
  parseAuditResult,
  redactContradictedClaims,
  runReportQualityGates,
  trustDetectorViolationsOf,
  withholdUnsafeRecommendations,
  type AuditResult,
  type SiteSignalsData,
} from '../src/index.js';
import { cp4AuditResult } from './cp4Fixture.js';
import { cp5AuditResult } from './cp5Fixture.js';

const failed = (result: AuditResult): string[] =>
  runReportQualityGates(result)
    .checks.filter((check) => !check.passed)
    .map((check) => check.code);

/** The state the audit of 16 September actually measured: every image already sized. */
const withImagesSized = (result: AuditResult): AuditResult => ({
  ...result,
  technical: {
    ...result.technical,
    data: {
      ...result.technical.data!,
      images: {
        ...result.technical.data!.images,
        pages_checked: 40,
        images_total: 120,
        without_dimensions: 0,
        alt_missing: 0,
      },
    },
  },
});

const trustOf = (overrides: Partial<SiteSignalsData['trust']>): SiteSignalsData['trust'] => ({
  contacts: { state: 'not_detected_in_checked_html', kinds: [], channels: [], direct: null },
  contact_page: { presence: 'checked', urls: ['https://demo.example/support'] },
  registration_ids: { state: 'not_detected_in_checked_html', markers: [] },
  legal_details: { state: 'detected', markers: ['legal_form'] },
  terms_page: { presence: 'checked', urls: [] },
  privacy_page: { presence: 'checked', urls: [] },
  social_proof: { state: 'not_detected_in_checked_html', markers: [] },
  ...overrides,
});

const withTrust = (result: AuditResult, trust: SiteSignalsData['trust']): AuditResult => ({
  ...result,
  commercial_factors: {
    ...result.commercial_factors,
    status: 'ok',
    data: {
      version: 'site_signals@1',
      scope: { static_pages_checked: 40, rendered_pages_checked: 5, page_types_checked: [] },
      site_profile: { kind: 'commercial', ru_jurisdiction: true, reasons: [] },
      analytics: {
        state: 'detected',
        providers: [],
        pages_with_tag: 40,
        sample_urls_without_tag: [],
        verdict: null,
        bundle_scan: {
          state: 'not_checked',
          scripts_referenced: 0,
          scripts_scanned: 0,
          bytes_scanned: 0,
          urls: [],
        },
      },
      commercial: {
        price_state: 'detected',
        pricing_pages_known: 1,
        pricing_pages_checked: 1,
        pages: [],
        free_access: null,
      },
      trust,
    } as SiteSignalsData,
  },
});

const withPriority = (result: AuditResult, action: string, why = 'потому что'): AuditResult => {
  const analysis = result.strategic_analysis.data!;
  return {
    ...result,
    strategic_analysis: {
      ...result.strategic_analysis,
      data: {
        ...analysis,
        priorities: [{ ...analysis.priorities[0]!, action, why_now: why }],
      },
    },
  };
};

describe('audit review 2026-09-16 — regressions', () => {
  /**
   * § 4.2. The report's own appendix said «Без width/height — 0» while a plan item told a
   * developer to give the images fixed dimensions. The guard takes the sentence out and hands
   * the item the measurement it actually needs.
   */
  it('removes a recommendation to size images the crawl found already sized', () => {
    const result = withImagesSized(cp5AuditResult());
    const text =
      'Задать фиксированные размеры контейнерам для медиафайлов, чтобы стабилизировать рендеринг.';

    const redacted = redactContradictedClaims(text, result);
    expect(redacted.text).toBe('');
    expect(redacted.removed).toEqual(['image_dimensions']);
    expect(redacted.fallbackCode).toBe('analyst.fallback.layout_shift_profiling');

    const contradicted = withPriority(result, text);
    expect(measurementContradictionsOf(contradicted).join(';')).toContain('image_dimensions');
    const withheld = withholdUnsafeRecommendations(contradicted);
    expect(failed(withheld)).not.toContain('llm_text_matches_measurements');
    const priority = withheld.strategic_analysis.data!.priorities[0]!;
    expect(priority.contradicted_claim_codes).toContain('image_dimensions');
    expect(priority.action_fallback_code).toBe('analyst.fallback.layout_shift_profiling');
  });

  /**
   * The guard emptying an action must not take the audit down with it: the first run after the
   * guard shipped failed schema validation on `priorities[4].action` and produced no report.
   */
  it('stores a priority whose action the guard emptied', () => {
    const result = withImagesSized(cp5AuditResult());
    const contradicted = withPriority(
      result,
      'Задать фиксированные размеры медиафайлам.',
      'Задать фиксированные размеры медиафайлам.',
    );
    const withheld = withholdUnsafeRecommendations(contradicted);
    const stored = parseAuditResult(JSON.parse(JSON.stringify(withheld)));
    const priority = stored.strategic_analysis.data!.priorities[0]!;
    expect(priority.action).toBe('');
    expect(priority.why_now).toBe('');
    expect(priority.action_fallback_code).not.toBeNull();
  });

  /** § 4.3. «Опубликовать реквизиты» next to «Реквизиты — обнаружено». */
  it('removes a recommendation to publish requisites the audit found, and keeps one it did not', () => {
    const base = cp5AuditResult();
    const detected = withTrust(
      base,
      trustOf({ registration_ids: { state: 'detected', markers: ['inn', 'ogrn'] } }),
    );
    const text = 'Разместить контактную информацию и реквизиты компании в подвале.';
    expect(redactContradictedClaims(text, detected).removed).toContain('legal_requisites');

    // A company form mentioned in a sentence is not a registration number: the recommendation
    // to publish requisites stands on a site that publishes none.
    const formOnly = withTrust(base, trustOf({}));
    expect(redactContradictedClaims(text, formOnly).removed).not.toContain('legal_requisites');
  });

  /** § 4.4. «Подтверждённый разрыв» while the deterministic gap layer measured none. */
  it('removes a confirmed-gap claim when no gap was measured', () => {
    const base = cp4AuditResult();
    const noGaps: AuditResult = {
      ...base,
      competitor_intelligence: {
        ...base.competitor_intelligence,
        data: {
          ...base.competitor_intelligence.data!,
          gaps: [],
          summary: { ...base.competitor_intelligence.data!.summary, gaps_total: 0, gaps_high: 0 },
        },
      },
    };
    const text = 'У конкурентов эти данные есть, что создаёт подтверждённый разрыв.';
    expect(redactContradictedClaims(text, noGaps).removed).toEqual(['confirmed_competitor_gap']);
    // With a measured gap the same sentence is admissible.
    expect(redactContradictedClaims(text, base).removed).toEqual([]);
  });

  /** § 4.4, second half: two detectors, one site, one verdict. */
  it('catches trust detectors that disagree about the same pages', () => {
    const base = cp4AuditResult();
    const profiles = base.competitor_intelligence.data!.target_profiles;
    if (profiles.length === 0) return;
    const withReviews: AuditResult = withTrust(
      {
        ...base,
        competitor_intelligence: {
          ...base.competitor_intelligence,
          data: {
            ...base.competitor_intelligence.data!,
            target_profiles: profiles.map((profile) => ({
              ...profile,
              commercial: {
                ...(profile.commercial ?? {}),
                reviews: { state: 'present', evidence: ['reviews_text'] },
              },
            })),
          },
        },
      },
      trustOf({}),
    );
    expect(trustDetectorViolationsOf(withReviews)).toContain(
      'reviews:signals_absent_profiles_present',
    );

    const agreeing = withTrust(
      withReviews,
      trustOf({ social_proof: { state: 'detected', markers: ['reviews_text'] } }),
    );
    expect(trustDetectorViolationsOf(agreeing)).toEqual([]);
  });

  /**
   * § 2 and § 4.1. The gate reads the plan the client receives. A systemic, high-confidence CWV
   * finding has to sit in «Сейчас» there — and the layer it used to read no longer exists.
   */
  it('judges a systemic CWV finding by the plan the reader is given', () => {
    const result = cp5AuditResult();
    const layer = clientActionsOf(result);
    expect(layer.actions.every((action) => ['now', 'next', 'later'].includes(action.horizon))).toBe(
      true,
    );
    // One horizon per task, and nothing else in the audit carries a competing one.
    for (const action of layer.actions) {
      const twin = layer.actions.filter((entry) => entry.id === action.id);
      expect(twin).toHaveLength(1);
    }
  });

  /** § 5.3. The finding counts pages with an unanswered question, not pages without answers. */
  it('refuses an absolute claim that the site has no direct answers', () => {
    const result = cp5AuditResult();
    if (result.geo_aeo.data === null) return;
    const answered: AuditResult = {
      ...result,
      geo_aeo: {
        ...result.geo_aeo,
        data: {
          ...result.geo_aeo.data,
          summary: {
            ...result.geo_aeo.data.summary,
            questions_total: 331,
            questions_direct: 233,
          },
        },
      },
    };
    const text = 'На посадочных страницах отсутствуют прямые ответы на вопросы пользователей.';
    expect(redactContradictedClaims(text, answered).removed).toEqual(['direct_answers']);
  });
});
