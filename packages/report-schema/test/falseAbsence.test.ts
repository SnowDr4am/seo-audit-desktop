import { describe, expect, it } from 'vitest';
import {
  contradictedSentencesOf,
  falseAbsenceViolationsOf,
  measurementContradictionsOf,
  ownSiteStateOf,
  redactContradictedClaims,
  runReportQualityGates,
  siteSignalsData,
  withholdContradictedClaims,
  type AuditResult,
  type CompetitiveGap,
  type SiteSignalsData,
} from '../src/index.js';
import { cp5AuditResult } from './cp5Fixture.js';
import { findingOf } from './finalClientFixture.js';

/** What the audit of lumee.example on 16 September should have stored about the site itself. */
const lumeeSignals = (overrides: {
  analytics?: Partial<SiteSignalsData['analytics']>;
  contacts?: Partial<SiteSignalsData['trust']['contacts']>;
  freeAccess?: SiteSignalsData['commercial']['free_access'];
}): SiteSignalsData =>
  siteSignalsData.parse({
    version: 'site_signals@2',
    scope: { static_pages_checked: 607, rendered_pages_checked: 3, page_types_checked: [] },
    site_profile: { kind: 'commercial', ru_jurisdiction: true, reasons: ['pricing_page_known'] },
    analytics: {
      state: 'detected',
      providers: [
        { provider: 'google_analytics', ids: [], pages: 1, sources: ['bundle'] },
        { provider: 'yandex_metrika', ids: [], pages: 1, sources: ['bundle'] },
      ],
      pages_with_tag: 1,
      sample_urls_without_tag: [],
      verdict: 'detected',
      ...overrides.analytics,
    },
    commercial: {
      price_state: 'detected',
      pricing_pages_known: 1,
      pricing_pages_checked: 1,
      pages: [],
      free_access:
        overrides.freeAccess === undefined
          ? {
              state: 'free_credits_after_signup',
              absence_confirmed: false,
              evidence: [
                {
                  kind: 'free_credits_after_signup',
                  source: 'bundle',
                  url: 'https://lumee.example/assets/index-hS6SDfKJ.js',
                  snippet: '{{tokens}} токенов в подарок за регистрацию',
                },
              ],
            }
          : overrides.freeAccess,
    },
    trust: {
      contacts: {
        state: 'detected',
        kinds: ['support_link', 'support_section'],
        channels: [
          { kind: 'support_section', source: 'static', url: 'https://lumee.example/' },
          { kind: 'support_link', source: 'static', url: 'https://lumee.example/' },
        ],
        direct: false,
        ...overrides.contacts,
      },
      contact_page: { presence: 'checked', urls: ['https://lumee.example/'] },
      registration_ids: { state: 'not_detected_in_checked_html', markers: [] },
      legal_details: { state: 'not_detected_in_checked_html', markers: [] },
      terms_page: { presence: 'checked', urls: [] },
      privacy_page: { presence: 'checked', urls: [] },
      social_proof: { state: 'detected', markers: ['reviews_text'] },
    },
  });

const withSignals = (result: AuditResult, data: SiteSignalsData): AuditResult => ({
  ...result,
  commercial_factors: { ...result.commercial_factors, status: 'ok', data },
});

const demoGap = (): CompetitiveGap => {
  const template = cp5AuditResult().competitor_intelligence.data!.gaps[0]!;
  return {
    ...template,
    id: 'c1:commercial:demo_or_trial',
    code: 'COMPETITIVE_GAP_COMMERCIAL_DEMO_OR_TRIAL',
    dimension: 'commercial',
    factor: 'demo_or_trial',
    target_state: 'absent',
    target_url: null,
    recommendation_code: 'gap.recommendation.demo_or_trial',
    provenance: { ...template.provenance, scope: 'domain' },
  };
};

const withGap = (result: AuditResult, gap: CompetitiveGap): AuditResult => ({
  ...result,
  competitor_intelligence: {
    ...result.competitor_intelligence,
    data: { ...result.competitor_intelligence.data!, gaps: [gap] },
  },
});

const withPriority = (result: AuditResult, action: string): AuditResult => {
  const analysis = result.strategic_analysis.data!;
  return {
    ...result,
    strategic_analysis: {
      ...result.strategic_analysis,
      data: {
        ...analysis,
        priorities: [{ ...analysis.priorities[0]!, action, why_now: 'Чтобы снизить барьер.' }],
      },
    },
  };
};

const gate = (result: AuditResult) =>
  runReportQualityGates(result).checks.find(
    (check) => check.code === 'false_absence_contradictions',
  );

describe('own-site absence states', () => {
  it('reads unconfirmed analytics and free access as unknown, and old audits by their state', () => {
    const unconfirmed = withSignals(
      cp5AuditResult(),
      lumeeSignals({
        analytics: { state: 'not_checked', providers: [], verdict: 'not_confirmed' },
        freeAccess: { state: 'not_found_on_checked_pages', absence_confirmed: false, evidence: [] },
      }),
    );
    expect(ownSiteStateOf(unconfirmed, 'analytics')).toBe('unknown');
    expect(ownSiteStateOf(unconfirmed, 'free_access')).toBe('unknown');

    const legacy = withSignals(
      cp5AuditResult(),
      lumeeSignals({
        analytics: { state: 'not_detected_in_checked_html', providers: [], verdict: null },
        freeAccess: null,
      }),
    );
    expect(ownSiteStateOf(legacy, 'analytics')).toBe('absent');
    expect(ownSiteStateOf(legacy, 'free_access')).toBe('unknown');
    expect(ownSiteStateOf(legacy, 'contacts')).toBe('present');
  });
});

describe('false_absence_contradictions', () => {
  it('is green on a correct audit', () => {
    const result = withSignals(cp5AuditResult(), lumeeSignals({}));
    expect(falseAbsenceViolationsOf(result)).toEqual([]);
    expect(gate(result)?.passed).toBe(true);
  });

  it('is green on a confirmed absence stated as one', () => {
    const result = withSignals(
      {
        ...cp5AuditResult(),
        findings: [findingOf('TECH.ANALYTICS.NOT_DETECTED', { id: 'f-an' })],
      },
      lumeeSignals({
        analytics: {
          state: 'not_detected_in_checked_html',
          providers: [],
          verdict: 'confirmed_absent',
        },
      }),
    );
    expect(falseAbsenceViolationsOf(result)).toEqual([]);
  });

  it('fails «счётчики не обнаружены» while the bundle carries them, or was never read', () => {
    const base = {
      ...cp5AuditResult(),
      findings: [findingOf('TECH.ANALYTICS.NOT_DETECTED', { id: 'f-an' })],
    };
    expect(falseAbsenceViolationsOf(withSignals(base, lumeeSignals({})))).toContain(
      'finding:TECH.ANALYTICS.NOT_DETECTED:signal_present',
    );
    const unconfirmed = withSignals(
      base,
      lumeeSignals({
        analytics: { state: 'not_checked', providers: [], verdict: 'not_confirmed' },
      }),
    );
    expect(falseAbsenceViolationsOf(unconfirmed)).toContain(
      'finding:TECH.ANALYTICS.NOT_DETECTED:absence_not_confirmed',
    );
    expect(gate(unconfirmed)?.passed).toBe(false);
    expect(runReportQualityGates(unconfirmed).status).toBe('inconsistent');
  });

  it('fails «контакты не найдены» next to a support section', () => {
    const result = withSignals(
      { ...cp5AuditResult(), findings: [findingOf('TRUST.CONTACTS.NOT_FOUND', { id: 'f-ct' })] },
      lumeeSignals({}),
    );
    expect(falseAbsenceViolationsOf(result)).toContain(
      'finding:TRUST.CONTACTS.NOT_FOUND:signal_present',
    );
  });

  it('fails a demo-or-trial gap on a site with signup credits, or with the absence unconfirmed', () => {
    const credits = withGap(withSignals(cp5AuditResult(), lumeeSignals({})), demoGap());
    expect(falseAbsenceViolationsOf(credits)).toContain('gap:demo_or_trial:signal_present');

    const unconfirmed = withGap(
      withSignals(
        cp5AuditResult(),
        lumeeSignals({
          freeAccess: {
            state: 'not_found_on_checked_pages',
            absence_confirmed: false,
            evidence: [],
          },
        }),
      ),
      demoGap(),
    );
    expect(falseAbsenceViolationsOf(unconfirmed)).toContain(
      'gap:demo_or_trial:absence_not_confirmed',
    );

    const confirmed = withGap(
      withSignals(
        cp5AuditResult(),
        lumeeSignals({
          freeAccess: {
            state: 'not_found_on_checked_pages',
            absence_confirmed: true,
            evidence: [],
          },
        }),
      ),
      demoGap(),
    );
    expect(falseAbsenceViolationsOf(confirmed)).toEqual([]);
  });

  it('fails a printed analyst sentence the guard would have withheld, and passes once withheld', () => {
    const result = withPriority(
      withSignals(cp5AuditResult(), lumeeSignals({})),
      'Дать возможность попробовать до оплаты: запустить бесплатный пробный период.',
    );
    expect(falseAbsenceViolationsOf(result)).toContain('analyst:demo_or_trial');
    expect(gate(withholdContradictedClaims(result))?.passed).toBe(true);
  });
});

describe('pricing terms', () => {
  it('removes «не представлены условия оплаты» when the price was read on the site', () => {
    // Live wording of the lumee.example analyst, 2026-09-17, on a site with a pricing page.
    const result = withSignals(cp5AuditResult(), lumeeSignals({}));
    const detected = {
      ...result,
      commercial_factors: {
        ...result.commercial_factors,
        data: {
          ...result.commercial_factors.data!,
          commercial: {
            ...result.commercial_factors.data!.commercial,
            price_state: 'detected' as const,
          },
        },
      },
    };
    const redacted = redactContradictedClaims(
      'На целевых страницах отсутствуют отзывы, а на посадочных страницах не представлены условия оплаты.',
      detected,
    );
    expect(redacted.removed).toContain('pricing_terms');
  });
});

describe('a priority whose title the guard empties', () => {
  it('is named after what remains of its action, so the printed label no longer states the absence', () => {
    // Live case, 2026-09-17: «Разместить юридические реквизиты оператора и расширить блок контактов»
    // on a site with a support form — the title kept its words and failed the gate.
    const base = withPriority(
      withSignals(cp5AuditResult(), lumeeSignals({})),
      'Добавить официальные реквизиты юридического лица в подвал сайта. Добавить контакты и канал поддержки.',
    );
    const analysis = base.strategic_analysis.data!;
    const result: AuditResult = {
      ...base,
      strategic_analysis: {
        ...base.strategic_analysis,
        data: {
          ...analysis,
          priorities: [
            { ...analysis.priorities[0]!, title: 'Добавить контакты и канал поддержки' },
          ],
        },
      },
    };
    const withheld = withholdContradictedClaims(result);
    const priority = withheld.strategic_analysis.data!.priorities[0]!;
    expect(priority.title).toBe('Добавить официальные реквизиты юридического лица в подвал сайта');
    expect(gate(withheld)?.passed).toBe(true);
  });
});

describe('measurement claims withhold unconfirmed absences', () => {
  const unconfirmed = (): AuditResult =>
    withSignals(
      cp5AuditResult(),
      lumeeSignals({
        analytics: { state: 'not_checked', providers: [], verdict: 'not_confirmed' },
        contacts: { state: 'not_checked', kinds: [], channels: [], direct: null },
        freeAccess: { state: 'not_found_on_checked_pages', absence_confirmed: false, evidence: [] },
      }),
    );

  it('removes «установите счётчик» when the absence of counters was not confirmed', () => {
    const redacted = redactContradictedClaims(
      'Установить счётчик Яндекс Метрики на все страницы.',
      unconfirmed(),
    );
    expect(redacted.text).toBe('');
    expect(redacted.removed).toEqual(['analytics_tags_unconfirmed']);
  });

  it('removes «добавьте контакты» and «дайте попробовать» for unknown states', () => {
    expect(
      contradictedSentencesOf('Добавить контакты и канал поддержки.', unconfirmed()).map(
        (entry) => [entry.claim.code, entry.reason],
      ),
    ).toEqual([['contact_methods', 'unconfirmed']]);
    expect(
      contradictedSentencesOf(
        'Дать возможность попробовать до оплаты: бесплатный пробный период.',
        unconfirmed(),
      ).map((entry) => entry.claim.code),
    ).toEqual(['demo_or_trial']);
  });

  it('removes the trial sentence as refuted when signup credits were found', () => {
    const result = withSignals(cp5AuditResult(), lumeeSignals({}));
    const verdicts = contradictedSentencesOf('Нет бесплатного пробного периода.', result);
    expect(verdicts.map((entry) => [entry.claim.code, entry.reason])).toEqual([
      ['demo_or_trial', 'refuted'],
    ]);
  });

  it('keeps the sentence when the absence is confirmed', () => {
    const result = withSignals(
      cp5AuditResult(),
      lumeeSignals({
        analytics: {
          state: 'not_detected_in_checked_html',
          providers: [],
          verdict: 'confirmed_absent',
        },
      }),
    );
    const text = 'Установить счётчик Яндекс Метрики на все страницы.';
    expect(redactContradictedClaims(text, result).text).toBe(text);
    expect(measurementContradictionsOf(withPriority(result, text))).toEqual([]);
  });
});
