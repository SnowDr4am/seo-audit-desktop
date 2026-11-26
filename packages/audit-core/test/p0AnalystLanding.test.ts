import { describe, expect, it } from 'vitest';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { buildAnalystInput, buildRefIndex } from '../src/stages/analyst/input.js';
import { validateAnalystAnswer } from '../src/stages/analyst/validate.js';

const audit = cp4AuditResult();
const base = buildRefIndex(audit, buildAnalystInput(audit));
// The audit-wide policy allows a new page here; the cluster itself must still refuse one.
const index = {
  ...base,
  claims: { ...base.claims, policy: { ...base.claims.policy, allow_create_landing: true } },
};

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';
const CLUSTER = 'c_aaaaaaaaaaaa';

const priority = (rank: number, title: string, action: string) => ({
  rank,
  title,
  action,
  why_now: 'Это отличие измерено на прочитанных страницах конкурентов.',
  expected_direction: 'improves_comparability',
  effort: 'low',
  confidence: 'medium',
  evidence_refs: [{ kind: 'gap', ref: GAP }],
  affected_clusters: [CLUSTER],
});

const answer = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  executive_assessment: {
    short_summary: 'Сайт находят хуже, чем страницы из топа.',
    readiness: 'early',
    main_constraint: 'Страницы раскрывают меньше информации',
  },
  root_causes: [
    {
      id: 'rc_1',
      title: 'Коммерческая информация раскрыта слабее',
      explanation: 'На прочитанных страницах топа есть цена, на странице сайта её нет.',
      confidence: 'medium',
      inference_type: 'comparative_observation',
      evidence_refs: [{ kind: 'gap', ref: GAP }],
      affected_areas: ['commercial'],
    },
  ],
  priorities: [
    priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.'),
    priority(2, 'Отдельная посадочная', 'Создать новую посадочную страницу под этот спрос.'),
  ],
  ...overrides,
});

describe('P0 · analyst create_new_landing', () => {
  it('keeps the new-page proposal in general when the policy allows it', () => {
    expect(index.claims.newLandingBlocked?.clusterIds.has(CLUSTER)).toBe(true);
  });

  it('drops a new-page priority for a cluster that already has a candidate landing', () => {
    const result = validateAnalystAnswer(answer(), index);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.priorities.map((entry) => entry.title)).toEqual(['Раскрыть цену']);
    expect(result.dropped).toContainEqual(
      expect.objectContaining({
        code: 'recommendation_not_allowed',
        detail: 'create_new_landing_contradicts_audit',
      }),
    );
  });

  it('drops a sentence proposing a new page for a demand the audit already maps', () => {
    const result = validateAnalystAnswer(
      answer({
        executive_assessment: {
          short_summary: 'Нужно создать новую страницу под ии фотосессия. Цена не раскрыта.',
          readiness: 'early',
          main_constraint: 'Страницы раскрывают меньше информации',
        },
        priorities: [priority(1, 'Раскрыть цену', 'Показать стоимость на целевой странице.')],
      }),
      index,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dropped.map((entry) => entry.detail)).toContain(
      'create_new_landing_contradicts_audit',
    );
  });
});
