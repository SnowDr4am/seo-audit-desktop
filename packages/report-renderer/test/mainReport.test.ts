import { describe, expect, it } from 'vitest';
import type { AuditResult, Finding } from '@scanner/report-schema';
import { cp5AuditResult } from '../../report-schema/test/cp5Fixture.js';
import { finalAuditResult, findingOf } from '../../report-schema/test/finalClientFixture.js';
import {
  coverViolationsOf,
  inspectClientModel,
  mainFindingsViolationsOf,
  speedPlacementViolationsOf,
  tierOrderViolationsOf,
} from '../src/clientInspection.js';
import { renderReportHtml } from '../src/html.js';
import { buildReportViewModel, type ReportViewModel } from '../src/viewModel.js';

const PAGE = 'https://example.com/ru/nejroset-dlya-foto';

const finding = (code: string, id: string, extra: Partial<Finding> = {}): Finding =>
  findingOf(code, {
    id,
    scope: { type: 'url', affected: { count: 3, total: 10, sample_urls: [PAGE] } },
    ...extra,
  });

const notIndexed = (result: AuditResult): AuditResult => {
  result.search_intelligence.data!.index = {
    status: 'checked',
    reason_code: null,
    checked_urls: 6,
    in_index_urls: 0,
    site_found_total: 0,
    host_found_total: 0,
    control_ok: true,
    collected_at: '2026-09-16T09:00:00.000Z',
    sample: [],
  };
  return result;
};

const vmOf = (findings: Finding[], mutate: (result: AuditResult) => AuditResult = (r) => r) =>
  buildReportViewModel(mutate(finalAuditResult({ findings })));

const HYGIENE = [
  'TECH.META.TITLE_TOO_LONG',
  'TECH.IMAGES.ALT_MISSING',
  'TECH.SOCIAL.SHARED_OG_IMAGE',
  'TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE',
];

describe('main part · cover', () => {
  it('opens with one diagnosis and two scores, and no word about confidence', () => {
    const vm = buildReportViewModel(cp5AuditResult());
    const html = renderReportHtml(vm);

    expect(vm.main.cover.diagnosis).not.toBe('');
    expect(vm.main.cover.scores.map((score) => score.label)).toEqual([
      'Оформление страниц',
      'Содержание и видимость',
    ]);
    const cover = html.slice(html.indexOf('<header class="cover'), html.indexOf('</header>'));
    expect(cover).toContain(vm.main.cover.diagnosis);
    expect(cover.toLowerCase()).not.toContain('уверенност');
    expect(coverViolationsOf(vm, html)).toEqual([]);
  });

  it('contrasts a well-built site with its absence from search', () => {
    const vm = buildReportViewModel(cp5AuditResult());
    const [build, visibility] = vm.main.cover.scores;
    expect(Number(build!.value)).toBeGreaterThanOrEqual(80);
    expect(Number(visibility!.value)).toBeLessThanOrEqual(30);
    expect(vm.main.cover.diagnosis).toMatch(/^Сайт собран аккуратно, но поиску почти не виден: /);
  });

  it('names the empty index as the obstacle when the index check found nothing', () => {
    const vm = vmOf([finding('SEARCH.INDEX.NOT_INDEXED', 'f-index')], notIndexed);

    expect(vm.main.cover.diagnosis).toContain('страниц нет в индексе Яндекса');
    expect(vm.facts.scores.visibility.value).not.toBeNull();
    expect(vm.facts.scores.visibility.value!).toBeLessThanOrEqual(15);
    expect(vm.main.index.lines[0]).toContain('нет ни одной страницы');
  });

  it('keeps speed out of the build score', () => {
    const vm = buildReportViewModel(cp5AuditResult());
    const penalty = vm.facts.technical_health.penalty;
    expect(vm.facts.scores.build).toBe(Math.round(100 - penalty.from_other));
  });

  it('explains the checked, relevant and classified query populations together', () => {
    const result = cp5AuditResult();
    const search = result.search_intelligence.data!;
    const serpTemplate = search.serp[0]!;
    search.serp = Array.from({ length: 36 }, (_, index) => ({
      ...serpTemplate,
      query: `запрос ${index + 1}`,
      normalized: `запрос ${index + 1}`,
    }));
    search.summary.keywords_relevant = 32;

    const competitor = result.competitor_intelligence.data!;
    const row = competitor.classifications[0]!;
    competitor.classifications = Array.from({ length: 21 }, (_, index) => ({
      ...row,
      query: `запрос ${index + 1}`,
      url: `https://competitor-${index + 1}.example/`,
      domain: `competitor-${index + 1}.example`,
      rank: 1,
    }));

    const note = buildReportViewModel(result).main.demand.top?.note ?? '';
    expect(note).toContain('по 36 запросам');
    expect(note).toContain('подтверждены 32');
    expect(note).toContain('подвыборка из 21');
    expect(note).toContain('классифицировано 21 фактически полученных');
    expect(note).not.toContain('21 проверенных');
  });

  it('normalizes AI in a direction label without rewriting the raw query row', () => {
    const result = cp5AuditResult();
    const search = result.search_intelligence.data!;
    search.clusters[0]!.primary_keyword = 'ai photo to video online';
    search.serp[0]!.query = 'ai photo to video online';
    search.serp[0]!.normalized = 'ai photo to video online';

    const demand = buildReportViewModel(result).main.demand;
    expect(demand.directions?.rows[0]?.[0]).toBe('AI photo to video online');
    expect(demand.positions?.rows[0]?.[0]).toBe('ai photo to video online');
  });
});

describe('main part · findings', () => {
  it('prints every card in four parts, urgent first and then level by level', () => {
    const vm = vmOf(
      [
        finding('TRUST.SOCIAL_PROOF.NOT_FOUND', 'f-reviews'),
        finding('TECH.ARCHITECTURE.DEEP_PAGES', 'f-deep'),
        finding('TECH.ANALYTICS.NOT_DETECTED', 'f-analytics'),
        finding('TECH.CANONICAL.POINTS_TO_OTHER', 'f-canonical'),
      ],
      notIndexed,
    );
    const items = vm.main.findings.items;

    expect(items[0]!.findingCodes).toContain('TECH.ANALYTICS.NOT_DETECTED');
    expect(items[0]!.urgencyLead).not.toBeNull();
    expect(items.map((item) => item.tier)).toEqual(
      [...items.map((item) => item.tier)].sort((a, b) => a - b),
    );
    for (const item of items) {
      expect(item.why).not.toBe('');
      expect(item.risk).not.toBe('');
      expect(item.facts.length).toBeGreaterThan(0);
      expect(item.todo).not.toBe('');
    }
    expect(tierOrderViolationsOf(vm)).toEqual([]);
    expect(mainFindingsViolationsOf(vm)).toEqual([]);
  });

  it('leads the canonical-collapse card with the measured template fact', () => {
    const collapse = finding('TECH.CANONICAL.TEMPLATE_COLLAPSED', 'f-collapse', {
      scope: { type: 'url', affected: { count: 6, total: 153, sample_urls: [PAGE] } },
      facts: [
        {
          kind: 'VERIFIED_FACT',
          code: 'canonical.template_collapsed',
          value: {
            pages: 6,
            template_pages: 153,
            target: 'https://example.com/',
            target_is_home: true,
            only_after_render: 6,
          },
          measured_by: 'analyzer',
          evidence_ids: ['ev-1'],
        },
      ],
    });
    const item = vmOf([collapse]).main.findings.items.find((entry) =>
      entry.findingCodes.includes('TECH.CANONICAL.TEMPLATE_COLLAPSED'),
    );
    expect(item).toBeDefined();
    const facts = item!.facts.join(' ');
    expect(facts).toContain('153');
    expect(facts).toContain('главную страницу');
    expect(facts).toContain('после выполнения JavaScript');
  });

  it('builds a per-landing-page table with structural notes', () => {
    const withLandings = (result: AuditResult): AuditResult => {
      const base = result.page_inventory.pages[0]!;
      const page = (path: string, raw: Record<string, number>) =>
        ({
          ...base,
          url: `https://example.com${path}`,
          final_url: `https://example.com${path}`,
          normalized_url: `https://example.com${path}`,
          http_status: 200,
          depth: 1,
          page_type: 'landing',
          raw: { ...(base.raw ?? {}), ...raw },
        }) as (typeof result.page_inventory.pages)[number];
      result.page_inventory.pages = [
        page('/ru/a', { title_length: 55, description_length: 130, h1_count: 1, word_count: 2000 }),
        page('/ru/b', { title_length: 0, description_length: 0, h1_count: 0, word_count: 300 }),
      ];
      return result;
    };

    const pages = vmOf([finding('TRUST.SOCIAL_PROOF.NOT_FOUND', 'f-reviews')], withLandings).main
      .pages;
    expect(pages).not.toBeNull();
    expect(pages!.table.rows).toHaveLength(2);
    // First page is clean; second is missing Title, Description and H1.
    expect(pages!.table.rows[0]![5]).toBe('—');
    expect(pages!.table.rows[1]![5]).toContain('нет Title');
    expect(pages!.table.rows[1]![5]).toContain('нет H1');
  });

  it('folds every hygiene task into one card and leaves lab-only speed out', () => {
    const vm = vmOf([
      ...HYGIENE.map((code, index) => finding(code, `f-h${index}`)),
      finding('PERFORMANCE.CLS.HIGH', 'f-cls'),
      finding('TECH.SITEMAP.PAGE_NOT_LISTED', 'f-sitemap'),
    ]);
    const items = vm.main.findings.items;

    expect(items.filter((item) => item.tier === 9)).toHaveLength(1);
    expect(items.at(-1)!.title).toBe('Мелкие недочёты шаблонов');
    expect(items.some((item) => item.tier === 10)).toBe(false);
    expect(speedPlacementViolationsOf(vm)).toEqual([]);
  });

  it('calls non-zero low demand a threshold decision and prints that threshold', () => {
    const lowDemand = finding('SEARCH.LANDING.NO_DEMAND', 'f-low-demand', {
      facts: [
        {
          kind: 'VERIFIED_FACT',
          code: 'search.landing_without_demand',
          value: {
            url: PAGE,
            reason: 'low_demand',
            clusters: [{ query: 'оживить фото', frequency: 200 }],
            min_demand: 300,
          },
          measured_by: 'analyzer',
          evidence_ids: ['ev-1'],
        },
      ],
    });
    const item = vmOf([lowDemand]).main.findings.items.find((entry) =>
      entry.findingCodes.includes('SEARCH.LANDING.NO_DEMAND'),
    )!;

    expect(item.title).toContain('ниже рабочего порога');
    expect(item.why).toContain('300 показов в месяц');
    expect(item.why).toContain('не утверждение, что запросов нет совсем');
    expect(item.title).not.toContain('никто не ищет');
  });

  it('prints at most fifteen cards and sends the rest to the appendix', () => {
    const codes = [
      'TECH.HTTP.SERVER_ERROR',
      'TECH.INDEXABILITY.NOINDEX',
      'TECH.TLS.INVALID_CERTIFICATE',
      'TECH.RENDER.CONTENT_ONLY_IN_DOM',
      'TECH.CANONICAL.POINTS_TO_OTHER',
      'TECH.HEADINGS.H1_MISSING',
      'TECH.SITEMAP.MISSING',
      'TECH.ROBOTS.UNAVAILABLE',
      'TECH.ARCHITECTURE.DEEP_PAGES',
      'TECH.HREFLANG.MISSING_RECIPROCAL',
      'TECH.META.TITLE_DUPLICATE',
      'CONTENT.VOLUME.BELOW_TOP',
      'CONTENT.QUESTIONS.NOT_ANSWERED',
      'TRUST.SOCIAL_PROOF.NOT_FOUND',
      'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED',
      'GEO.LLMS_TXT.MISSING',
      'SEARCH.BRAND.NOT_IN_TOP',
    ];
    const vm = vmOf(codes.map((code, index) => finding(code, `f-${index}`)));

    expect(vm.main.findings.items).toHaveLength(15);
    expect(vm.main.findings.moreNote).toContain('в приложении');
    expect(mainFindingsViolationsOf(vm)).toEqual([]);
  });
});

describe('main part · check yourself, readiness, first steps', () => {
  it('asks only the questions whose findings the audit made', () => {
    const vm = vmOf([finding('TRUST.SOCIAL_PROOF.NOT_FOUND', 'f-reviews')]);
    expect(vm.main.checkYourself?.questions).toEqual([
      'Есть ли хоть одно доказательство, что результат бывает хорошим, кроме ваших собственных примеров, — например, отзыв живого человека?',
    ]);
    expect(vmOf([finding('TECH.ARCHITECTURE.DEEP_PAGES', 'f-deep')]).main.checkYourself).toBeNull();
  });

  it('reads the verdict off the lowest level with work due now', () => {
    expect(
      vmOf([finding('TECH.INDEXABILITY.NOINDEX', 'f-noindex')]).main.readiness.verdict,
    ).toContain('сначала нужно закрыть индексацию');
    expect(vmOf([finding('TECH.ARCHITECTURE.DEEP_PAGES', 'f-deep')]).main.readiness.verdict).toBe(
      'Почти готов — сначала структура сайта и посадочные страницы',
    );
    expect(
      vmOf([finding('TRUST.SOCIAL_PROOF.NOT_FOUND', 'f-reviews')]).main.readiness.verdict,
    ).toBe('Готов — дальше работа над содержанием, ценами и доверием');
  });

  it('takes at most seven first steps, all from «Сейчас», in the SEO order', () => {
    const vm = vmOf(
      [
        finding('TECH.ARCHITECTURE.DEEP_PAGES', 'f-deep'),
        finding('TECH.HTTP.SERVER_ERROR', 'f-5xx'),
        finding('TRUST.SOCIAL_PROOF.NOT_FOUND', 'f-reviews'),
      ],
      notIndexed,
    );
    const steps = vm.main.nextSteps.steps;
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.length).toBeLessThanOrEqual(7);
    expect(steps.map((step) => step.tier)).toEqual(
      [...steps.map((s) => s.tier)].sort((a, b) => a - b),
    );
    expect(steps.some((step) => step.tier === 6)).toBe(false);
  });
});

describe('plan of work · hygiene and decisions', () => {
  it('puts one hygiene task at the very end of «Позже» and numbers the plan without gaps', () => {
    const vm = vmOf([
      ...HYGIENE.map((code, index) => finding(code, `f-h${index}`)),
      finding('TECH.ARCHITECTURE.DEEP_PAGES', 'f-deep'),
      finding('PERFORMANCE.CLS.HIGH', 'f-cls'),
    ]);
    const later = vm.actionPlan.horizons.find((horizon) => horizon.key === 'later')!.groups;
    const hygiene = later.at(-1)!;

    expect(hygiene.title).toBe('Гигиена шаблонов');
    expect(hygiene.items).toHaveLength(HYGIENE.length);
    const orders = vm.actionPlan.horizons.flatMap((horizon) => horizon.groups.map((g) => g.order));
    expect(orders).toEqual(orders.map((_, index) => index + 1));
  });

  it('lists a decision for a specialist apart from the numbered work', () => {
    const result = cp5AuditResult();
    const vm = buildReportViewModel(result);
    const planned = new Set(
      vm.actionPlan.horizons.flatMap((horizon) => horizon.groups.map((group) => group.id)),
    );
    for (const decision of vm.actionPlan.decisions) {
      expect(planned.has(decision.id)).toBe(false);
      expect(decision.status === 'needs_review' || decision.type === 'landing_decision').toBe(true);
    }
  });
});

describe('main part · gates catch a broken layout', () => {
  const broken = (vm: ReportViewModel): ReportViewModel => ({
    ...vm,
    main: {
      ...vm.main,
      cover: { ...vm.main.cover, diagnosis: '', scoresNote: 'низкая уверенность' },
      findings: {
        ...vm.main.findings,
        items: [
          { ...vm.main.findings.items[0]!, tier: 6, why: '' },
          { ...vm.main.findings.items[0]!, number: 2, tier: 2 },
          { ...vm.main.findings.items[0]!, number: 3, tier: 9 },
          { ...vm.main.findings.items[0]!, number: 4, tier: 9 },
        ],
      },
    },
  });

  it('fails every new check on a report that breaks them', () => {
    const vm = broken(buildReportViewModel(cp5AuditResult()));
    const failed = inspectClientModel(vm, renderReportHtml(vm))
      .filter((check) => check.violations.length > 0)
      .map((check) => check.code);

    expect(failed).toEqual(
      expect.arrayContaining(['tier_order_monotonic', 'main_findings_bounded', 'cover_two_scores']),
    );
  });

  it('passes them on the fixture reports', () => {
    const vm = buildReportViewModel(cp5AuditResult());
    const failed = inspectClientModel(vm, renderReportHtml(vm)).filter(
      (check) => check.violations.length > 0,
    );
    expect(failed).toEqual([]);
  });
});
