import { describe, expect, it } from 'vitest';
import { getProfile } from '@scanner/config';
import { internalIdentifiersIn } from '@scanner/report-schema';
import { nullLogger, type LlmProviderPort, type LlmResponse } from '@scanner/shared';
import { cp4AuditResult } from '../../report-schema/test/cp4Fixture.js';
import { runStrategicAnalysis } from '../src/stages/analyst/run.js';

const GAP = 'c_aaaaaaaaaaaa:commercial:public_pricing';
const ref = [{ kind: 'gap', ref: GAP }];

const answer = (explanation: string, uncertainty: string) =>
  JSON.stringify({
    executive_assessment: {
      short_summary: 'Страницы раскрывают меньше, чем страницы из топа.',
      readiness: 'early',
      main_constraint: 'Нет цены на целевой странице',
    },
    root_causes: [
      {
        id: 'rc_1',
        title: 'Коммерческая информация раскрыта слабее',
        explanation,
        confidence: 'medium',
        inference_type: 'comparative_observation',
        evidence_refs: ref,
        affected_areas: ['commercial'],
      },
    ],
    priorities: [
      {
        rank: 1,
        title: 'Раскрыть цену',
        action: 'Показать стоимость на целевой странице.',
        why_now: 'Отличие измерено на прочитанных страницах конкурентов.',
        expected_direction: 'improves_comparability',
        effort: 'low',
        confidence: 'medium',
        evidence_refs: ref,
      },
    ],
    uncertainties: [{ text: uncertainty, code: 'not_checked' }],
  });

class FakeLlm implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId = 'openrouter-routing@test/strong=fake';
  constructor(private readonly reply: string) {}
  async complete(): Promise<LlmResponse> {
    return {
      text: this.reply,
      usage: {
        modelId: 'gemini-3-8-flash-openai',
        inputTokens: 1,
        outputTokens: 1,
        cachedInputTokens: null,
        creditsReported: null,
        costUsd: 0,
        costBasis: 'estimated',
        pricingSnapshotVersion: 'openrouter-pricing@none',
      },
    };
  }
}

const analyse = (reply: string) =>
  runStrategicAnalysis(cp4AuditResult(), {
    llm: new FakeLlm(reply),
    logger: nullLogger,
    profile: getProfile('quick'),
  });

describe('P1 · no internal identifiers in the analyst prose', () => {
  it('removes identifiers the model put in parentheses and keeps the sentence', async () => {
    const outcome = await analyse(
      answer(
        'На странице сайта нет цены (код TRUST.CONTACTS.NOT_FOUND), у топа она есть (landing_overlap_risks, c_e551ae52df3e).',
        'Анализ конкурентов выполнен частично (state: partial).',
      ),
    );
    const cause = outcome.data.root_causes[0]!;

    expect(cause.explanation).toBe('На странице сайта нет цены, у топа она есть.');
    expect(outcome.data.uncertainties[0]?.text).toBe('Анализ конкурентов выполнен частично.');
    expect(
      internalIdentifiersIn(JSON.stringify(outcome.data.root_causes.map((c) => c.explanation))),
    ).toEqual([]);
    expect(outcome.data.validation.dropped.map((entry) => entry.code)).toContain(
      'internal_identifier',
    );
  });

  it('drops a sentence that cannot lose its identifier, and the "Это…" left with no antecedent', async () => {
    const outcome = await analyse(
      answer(
        'Показатель landing_overlap_risks высокий. Это снижает сравнимость. На странице сайта нет цены.',
        'Часть выдачи не проверялась.',
      ),
    );

    expect(outcome.data.root_causes[0]!.explanation).toBe('На странице сайта нет цены.');
    expect(outcome.data.validation.dropped.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(['internal_identifier', 'dangling_reference']),
    );
  });

  it('does not name an unmeasured cause of layout shifts as the fix', async () => {
    const outcome = await analyse(
      answer(
        'На странице сайта нет цены. Зафиксировать размеры динамических элементов макета, чтобы убрать сдвиги вёрстки.',
        'Часть выдачи не проверялась.',
      ),
    );
    expect(outcome.data.root_causes[0]!.explanation).toBe('На странице сайта нет цены.');
    expect(outcome.data.validation.dropped).toContainEqual(
      expect.objectContaining({ detail: 'performance_cause_not_measured:dynamic_inserts' }),
    );
  });

  it('keeps abbreviations and domains in parentheses', async () => {
    const outcome = await analyse(
      answer(
        'У конкурентов (alpha.example, beta.example) цена открыта, на сайте её нет (CLS не при чём).',
        'Часть выдачи не проверялась.',
      ),
    );
    expect(outcome.data.root_causes[0]!.explanation).toContain('(alpha.example, beta.example)');
    expect(outcome.data.root_causes[0]!.explanation).toContain('(CLS не при чём)');
  });
});
