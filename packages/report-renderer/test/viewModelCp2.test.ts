import { describe, expect, it } from 'vitest';
import { cp2AuditResult } from '../../report-schema/test/cp2Fixture.js';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { buildReportViewModel } from '../src/viewModel.js';

describe('CP2 report view model', () => {
  it('exposes templates with their type, coverage and representatives', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.templates).toHaveLength(2);

    const preset = vm.templates[0]!;
    expect(preset.label).toBe('/preset/*');
    expect(preset.pageTypeLabel).toBe('Карточка');
    expect(preset.coverageLabel).toContain('153');
    expect(preset.representatives[0]!.reasonLabel).toBe('самый короткий URL');
    expect(preset.systemic.map((row) => row.code)).toEqual(['TECH.META.DESCRIPTION_MISSING']);
    expect(preset.exceptions.map((row) => row.code)).toEqual(['TECH.HEADINGS.H1_MISSING']);
    expect(preset.outliers[0]!.reasons).toEqual(['другое количество H1']);
  });

  it('states coverage against checked pages, never against the whole site', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.templates[0]!.systemic[0]!.observedLabel).toBe('5 из 6');
  });

  it('labels the scope of every finding and marks the systemic ones', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    const all = vm.findingGroups.flatMap((group) => group.items);

    const systemic = all.find((finding) => finding.systemic)!;
    expect(systemic.scopeLabel).toBe('ШАБЛОН');
    expect(systemic.templateRows[0]!.templateLabel).toBe('/preset/*');
    expect(systemic.templateRows[0]!.kindLabel).toBe('Системная проблема шаблона');

    const exception = all.find((finding) => finding.templateRows[0]?.kind === 'exception')!;
    expect(exception.systemic).toBe(false);
    expect(exception.templateRows[0]!.kindLabel).toBe('Единичное исключение');

    expect(all.some((finding) => finding.scopeLabel === 'САЙТ')).toBe(true);
  });

  it('shows the score with a breakdown a reader can follow', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.score?.value).toBe(84);
    expect(vm.score?.version).toBe('technical-health@1');
    expect(vm.score?.experimental).toBe(true);
    expect(vm.score?.breakdown[0]!.delta).toBe('-6.8');
  });

  it('says when a shared cap cut a contribution below its own penalty', () => {
    const result = cp2AuditResult();
    const axis = result.scores.axes.technical!;
    axis.contributions = [
      {
        signal_code: 'PERFORMANCE.LCP.SLOW',
        raw: {
          severity: 'high',
          affected: 3,
          total: 3,
          capped: { by: ['performance'], uncapped_delta: -18 },
        },
        normalized: 1,
        weight: 1,
        delta: -7.2,
        evidence_ids: [],
      },
    ];
    const vm = buildReportViewModel(result);
    expect(vm.score?.breakdown[0]!.delta).toBe('-7.2');
    expect(vm.score?.breakdown[0]!.detail).toContain('урезано общим лимитом для скорости');
  });

  it('carries page types and crawl coverage into the structure view', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.pageTypes.map((row) => row.label)).toContain('Карточка');
    expect(vm.pageTypes[0]!.discoveredLabel).toBe('6 из найденных 153');
    expect(vm.siteCoverage.find((row) => row.key === 'coverage_ratio')?.value).toBe('7.0%');
    expect(vm.siteCoverage.find((row) => row.key === 'coverage_sampled')?.value).toBe('да');
  });

  it('gives each page its type and template', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.pages.every((page) => page.pageTypeLabel !== '')).toBe(true);
  });

  it('lists screenshots and leaves the image data to the caller', () => {
    const withoutData = buildReportViewModel(cp2AuditResult());
    expect(withoutData.screenshots[0]!.dataUri).toBeNull();

    const withData = buildReportViewModel(cp2AuditResult(), {
      screenshots: { 'screenshots/tpl-preset/p0.jpg': 'data:image/jpeg;base64,AAAA' },
    });
    expect(withData.screenshots[0]!.dataUri).toBe('data:image/jpeg;base64,AAAA');
    expect(withData.templates[0]!.screenshots[0]!.dataUri).toBe('data:image/jpeg;base64,AAAA');
  });

  it('folds small unnamed templates without findings into per-type rows that add up', () => {
    const base = cp2AuditResult();
    const [preset, article] = base.site_intelligence.data!.templates;
    const small = (index: number, pageType: 'article' | 'product', pages: number) => ({
      ...article!,
      template_id: `tpl-small-${index}`,
      fingerprint: `tpl-small-${index}`,
      label: '/en/*',
      page_type: pageType,
      coverage: { ...article!.coverage, observed: pages, discovered: pages },
      indexable: pages,
      urls: Array.from({ length: pages }, (_, n) => `https://example.com/s${index}/p${n}`),
      representatives: [],
    });
    const unnamedWithFinding = {
      ...preset!,
      template_id: 'tpl-unnamed-finding',
      label: '/en/*',
      urls: ['https://example.com/x/1', 'https://example.com/x/2'],
    };
    const clusters = [
      preset!,
      small(1, 'article', 2),
      small(2, 'product', 3),
      unnamedWithFinding,
      small(3, 'article', 2),
      small(4, 'article', 3),
      article!,
    ];
    const vm = buildReportViewModel({
      ...base,
      site_intelligence: {
        ...base.site_intelligence,
        data: { ...base.site_intelligence.data!, templates: clusters },
      },
    });
    const split = vm.templateSplit;

    const grouped = split.groups.reduce((sum, group) => sum + group.templates, 0);
    expect(split.detailed.length + split.listed.length + grouped).toBe(clusters.length);
    expect(split.listed.length + grouped).toBe(split.remaining.length);
    expect(split.groups.map((group) => [group.pageType, group.templates, group.observed])).toEqual([
      ['article', 4, 10],
      ['product', 1, 3],
    ]);
    expect(split.groupsSummary).toBe(
      'Ещё 5 мелких шаблонов (2–3 стр.) без отклонений внутри шаблона сведены по типу страниц: статей — 4, карточек — 1. Их находки перечислены в разделе находок со страницами.',
    );

    const byId = new Map(vm.templates.map((template) => [template.id, template.label]));
    expect(byId.get('tpl-unnamed-finding')).toBe('общий шаблон 1');
    expect(
      ['tpl-small-1', 'tpl-small-2', 'tpl-small-3', 'tpl-small-4'].map((id) => byId.get(id)),
    ).toEqual(['общий шаблон 2', 'общий шаблон 3', 'общий шаблон 4', 'общий шаблон 5']);
    const printed = [...split.detailed, ...split.listed].map((template) => template.label);
    expect(printed).toContain('общий шаблон 1');
    expect(printed.some((label) => /общий шаблон [2-5]/.test(label))).toBe(false);
  });

  it('keeps a couple of small templates as ordinary rows', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    expect(vm.templateSplit.groups).toEqual([]);
    expect(vm.templateSplit.groupsSummary).toBeNull();
    expect(vm.templateSplit.listed).toEqual(vm.templateSplit.remaining);
  });

  it('renders a CP1 audit that never had templates', () => {
    const vm = buildReportViewModel(cp1AuditResult());
    expect(vm.templates).toEqual([]);
    expect(vm.pageTypes).toEqual([]);
    expect(vm.siteCoverage).toEqual([]);
    expect(vm.score).toBeNull();
    expect(vm.findingGroups.length).toBeGreaterThan(0);
  });

  it('renders a CP0-era audit with no technical data at all', () => {
    const vm = buildReportViewModel(minimalAuditResult());
    expect(vm.templates).toEqual([]);
    expect(vm.hostTls).toEqual([]);
    expect(vm.analyzed).toBe(false);
  });
});

describe('host canonicalization presentation', () => {
  it('shows the real redirect status instead of implying HTTP answered 200', () => {
    const vm = buildReportViewModel(cp2AuditResult());
    const variants = vm.hostTls.find((row) => row.key === 'host_variants');

    // The 200 belongs to the HTTPS address the chain ends on; the HTTP address answered 301.
    // "http://… → 200 → https://…" read as though HTTP itself had answered (polish § 11).
    expect(variants?.value).toContain('http://example.com/ → 301');
    expect(variants?.value).toContain('https://example.com/ → 200');
    expect(variants?.value).not.toContain('http://example.com/ → 200');
  });
});
