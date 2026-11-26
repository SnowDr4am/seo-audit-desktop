import { describe, expect, it } from 'vitest';
import { analyzeContent, type ContentCluster } from '../src/content/analyze.js';
import { extractFromHtml } from '../src/html/extract.js';
import { competitor, page, template, withRaw } from './contentFixtures.js';

const URL = 'https://tool.example/ru/nejroset-dlya-foto';
/** The Lumee tool landing as it reads today. */
const TOOL_TITLE = 'Нейросеть для фото онлайн — обработка и создание фото ИИ | Lumee';
const TOOL_H1 = 'Нейросеть для фото: обработка и генерация онлайн';

const html = (title: string, h1: string): string =>
  `<html><head><title>${title}</title></head><body><main><h1>${h1}</h1><p>${'слово '.repeat(60)}</p></main></body></html>`;

const top = [
  competitor('a.example', ['Как улучшить качество старого фото']),
  competitor('b.example', ['Как улучшить качество старого фото']),
  competitor('c.example', ['Как улучшить качество старого фото']),
];

const cluster = (overrides: Partial<ContentCluster>): ContentCluster => ({
  clusterId: 'c_tool',
  label: 'Обработка фото нейросетью онлайн',
  headQuery: 'обработка фото нейросетью онлайн',
  queries: ['обработка фото нейросетью онлайн'],
  landingUrl: URL,
  overlapWith: [],
  sharedIntentWith: [],
  separateIntentWith: [],
  intent: 'tool_action',
  demand: 900,
  mappingConfidence: 0.9,
  subjectConflict: false,
  serpChecked: true,
  ...overrides,
});

const PROMPTS = cluster({
  clusterId: 'c_prompts',
  label: 'Промты для нейросети для обработки фото',
  headQuery: 'промты для нейросети для обработки фото',
  intent: 'informational',
  demand: 597,
  mappingConfidence: 0.57,
});
const BEST = cluster({
  clusterId: 'c_best',
  label: 'Лучшие нейросети для обработки фото',
  headQuery: 'лучшие нейросети для обработки фото',
  intent: 'commercial',
  demand: 266,
  mappingConfidence: 0.57,
});
/** Labelled tool_action by the classifier, but a comparison all the same. */
const BEST_ONLINE = cluster({
  clusterId: 'c_best_online',
  label: 'Лучшая нейросеть для обработки фото онлайн',
  headQuery: 'лучшая нейросеть для обработки фото онлайн',
  intent: 'tool_action',
  demand: 135,
  mappingConfidence: 0.63,
});

const planOf = (
  clusters: ContentCluster[],
  title: string,
  h1: string,
  pageType: 'landing' | 'article' = 'landing',
) => {
  const target = { ...withRaw(page(URL), title), page_type: pageType };
  let counter = 0;
  const analysed = analyzeContent({
    pages: [target],
    extractions: new Map([[URL, extractFromHtml(html(title, h1))]]),
    templates: [{ ...template, urls: [URL] }],
    seedUrl: 'https://tool.example/',
    clusters,
    competitorProfiles: top,
    links: [],
    evidenceForPage: () => ['ev1'],
    nextFindingId: () => `f${(counter += 1)}`,
    generatedAt: '2026-09-15T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  }).data.pages[0]!;
  return analysed.plan!;
};

describe('P1.1 · a working landing is never renamed after demand of another intent', () => {
  it('allows a Title/H1 change on a tool landing for a tool cluster with strong evidence', () => {
    const plan = planOf([cluster({})], 'Фоторедактор — Lumee', 'Фоторедактор');

    expect(plan.title).toMatchObject({
      action: 'replace',
      page_role: 'action',
      confidence: 0.9,
      clusters: ['Обработка фото нейросетью онлайн'],
    });
    expect(plan.title?.value).toContain('Обработка фото нейросетью онлайн');
    expect(plan.h1?.action).toBe('replace');
    expect(plan.supporting_content).toEqual([]);
  });

  it('keeps the Title and H1 of a tool landing mapped only to reading queries', () => {
    const plan = planOf([PROMPTS, BEST, BEST_ONLINE], TOOL_TITLE, TOOL_H1);

    for (const entry of [plan.title, plan.h1]) {
      expect(entry).toMatchObject({
        action: 'keep',
        value: null,
        reason_code: 'primary_intent_preserved',
        clusters: [],
        page_role: 'action',
      });
    }
  });

  it('keeps that demand as supporting content rather than dropping it', () => {
    const plan = planOf([PROMPTS, BEST, BEST_ONLINE], TOOL_TITLE, TOOL_H1);

    expect(
      plan.supporting_content?.map((entry) => [entry.cluster_label, entry.use, entry.reason_code]),
    ).toEqual([
      ['Промты для нейросети для обработки фото', 'section', 'intent_incompatible_with_page_role'],
      ['Лучшие нейросети для обработки фото', 'article', 'intent_incompatible_with_page_role'],
      [
        'Лучшая нейросеть для обработки фото онлайн',
        'article',
        'intent_incompatible_with_page_role',
      ],
    ]);

    // Next to a tool cluster, the reading query neither names the page nor blocks its name.
    const mixed = planOf(
      [PROMPTS, cluster({ demand: 100 })],
      'Фоторедактор — Lumee',
      'Фоторедактор',
    );
    expect(mixed.title?.clusters).toEqual(['Обработка фото нейросетью онлайн']);
    expect(mixed.title?.risk_codes ?? []).not.toContain('several_clusters_on_page');
    expect(mixed.supporting_content?.map((entry) => entry.cluster_label)).toEqual([
      'Промты для нейросети для обработки фото',
    ]);
  });

  it('turns a replacement without enough evidence into a refinement to review', () => {
    const uncertain = planOf(
      [cluster({ mappingConfidence: 0.6 })],
      'Фоторедактор — Lumee',
      'Фоторедактор',
    );
    expect(uncertain.title).toMatchObject({ action: 'refine', value: null });
    expect(uncertain.title?.risk_codes).toContain('retargeting_confidence_below_threshold');

    const unchecked = planOf(
      [cluster({ serpChecked: false })],
      'Фоторедактор — Lumee',
      'Фоторедактор',
    );
    expect(unchecked.title).toMatchObject({ action: 'refine', value: null });
    expect(unchecked.title?.risk_codes).toContain('retargeting_serp_unchecked');
  });

  it('does not rename a landing that already names another cluster it serves', () => {
    const stronger = cluster({
      clusterId: 'c_editor',
      label: 'Нейросеть фоторедактор онлайн',
      headQuery: 'нейросеть фоторедактор онлайн',
      demand: 3726,
    });
    const served = cluster({
      clusterId: 'c_enhance',
      label: 'Улучшить качество фото онлайн',
      headQuery: 'улучшить качество фото онлайн',
      demand: 524,
    });
    const plan = planOf(
      [stronger, served],
      'Улучшить качество фото онлайн — Lumee',
      'Улучшить качество фото онлайн',
    );

    for (const entry of [plan.title, plan.h1]) {
      expect(entry).toMatchObject({
        action: 'keep',
        value: null,
        reason_code: 'current_names_another_mapped_cluster',
        clusters: ['Улучшить качество фото онлайн'],
      });
    }
  });

  it('never renames an article after a quoted line, and never offers it a ready wording at all', () => {
    // Live case: the article about animating photos of relatives who passed away was handed
    // «Фотография на которой меня нет — Lumee» — the title of a short story.
    const title = 'Оживление фотографий близких, которых больше нет: как подойти бережно | Lumee';
    const h1 = 'Оживление фотографий близких, которых больше нет: как подойти бережно';
    const story = cluster({
      clusterId: 'c_story',
      label: 'Фотография на которой меня нет',
      headQuery: 'фотография на которой меня нет',
      queries: ['фотография на которой меня нет'],
      intent: 'informational',
      demand: 38_354,
      mappingConfidence: 0.83,
      recommendationEligible: true,
      queryClass: 'sentence_fragment',
    });
    const plan = planOf([story], title, h1, 'article');
    for (const entry of [plan.title, plan.h1]) {
      expect(entry?.action).not.toBe('replace');
      expect(entry?.value).toBeNull();
      expect(entry?.risk_codes).toEqual(
        expect.arrayContaining(['head_query_not_actionable', 'page_topic_preserved']),
      );
    }

    // Even perfectly good informational demand does not get to rename an article.
    const relevant = planOf(
      [{ ...story, queryClass: 'informational_relevant', headQuery: 'оживление фото умерших' }],
      title,
      h1,
      'article',
    );
    expect(relevant.title?.action).not.toBe('replace');
    expect(relevant.title?.risk_codes).toContain('page_topic_preserved');
  });

  it('refuses a replacement that drops the subject the page leads with', () => {
    const plan = planOf(
      [cluster({ headQuery: 'генератор картинок онлайн', label: 'Генератор картинок онлайн' })],
      TOOL_TITLE,
      TOOL_H1,
    );
    expect(plan.title?.action).not.toBe('replace');
    expect(plan.title?.risk_codes).toContain('proposed_wording_drops_page_subject');
  });
});
