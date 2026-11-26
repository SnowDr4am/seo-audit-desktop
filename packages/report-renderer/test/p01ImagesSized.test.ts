import { describe, expect, it } from 'vitest';
import { findingDefinition, type AuditResult, type Finding } from '@scanner/report-schema';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { ru } from '../src/i18n/ru.js';

const clsFinding = (): Finding => {
  const definition = findingDefinition('PERFORMANCE.CLS.HIGH');
  return {
    id: 'perf-cls',
    code: 'PERFORMANCE.CLS.HIGH',
    section: definition.section,
    severity: 'critical',
    confidence: 'high',
    systemic: true,
    scope: {
      type: 'template',
      template_id: 'tpl-landing',
      affected: {
        count: 2,
        total: 2,
        sample_urls: ['https://demo.example/p0', 'https://demo.example/p1'],
      },
    },
    template_breakdown: [],
    facts: [],
    inferences: [],
    recommendation: { code: 'performance.fix_cls' },
    // A finding with no observation under it is not a task anybody may be handed (ADR-0006).
    evidence_ids: ['ev-cls'],
    impact: { axis: definition.axis, estimate: definition.impact, rationale_code: 'impact.cls' },
    effort: definition.effort,
    priority: {
      rank: 0,
      score: 9,
      inputs: { severity: 1, confidence: 1, affected_ratio: 1, effort: 1 },
    },
    provenance: {
      produced_by: definition.producedBy,
      ruleset_version: 'ruleset@1',
      generated_at: '2026-09-15T00:00:00.000Z',
    },
  } as Finding;
};

const withImages = (withoutDimensions: number): AuditResult => {
  const result = cp1AuditResult();
  const technical = result.technical.data!;
  technical.images = {
    ...technical.images,
    pages_checked: 10,
    without_dimensions: withoutDimensions,
  };
  result.findings = [clsFinding(), ...result.findings];
  return result;
};

// The brief is built from the normalized client-action layer, so a task is found by the
// finding behind it rather than by an id the layer no longer uses.
const clsTask = (result: AuditResult) => {
  const vm = buildReportViewModel(result);
  const action = vm.clientActions.actions.find((entry) => entry.findingIds.includes('perf-cls'));
  return vm.devBrief.tasks.find((task) => task.id === action?.id);
};

describe('P0.1 · layout shift advice against the measured images', () => {
  it('does not tell a site whose images are all sized to size its images', () => {
    const task = clsTask(withImages(0));
    expect(task).toBeDefined();
    expect(task?.action).not.toMatch(/размеры изображениям/i);
    expect(task?.action).toMatch(/профиль/i);
  });

  it('keeps the dimensions advice where the crawl found images without them', () => {
    expect(clsTask(withImages(7))?.action).toMatch(/размеры изображениям/i);
  });

  it('names no unmeasured cause of a layout shift in any CLS text', () => {
    const texts = Object.entries(ru)
      .filter(
        ([key]) => key === 'performance.fix_cls' || key.startsWith('dev.PERFORMANCE.CLS.HIGH'),
      )
      .map(([, value]) => String(value));
    expect(texts.length).toBeGreaterThanOrEqual(4);
    for (const text of texts) expect(text).not.toMatch(/баннер|шрифт|реклам|видео/i);
    expect(ru['performance.fix_cls']).not.toMatch(/изображени/i);
  });
});
