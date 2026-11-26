import { describe, expect, it } from 'vitest';
import {
  buildSiteVocabulary,
  classifyIntent,
  classifyRelevance,
  clusterKeywords,
  contentTokens,
  dedupeByNormalized,
  isAmbiguousIntent,
  normalizeQuery,
  refineBySerpOverlap,
  type ClusterableKeyword,
} from '../src/search/index.js';
import type { SiteTopic } from '@scanner/report-schema';

const topic = (label: string, terms: string[]): SiteTopic => ({
  id: label,
  label,
  normalized: normalizeQuery(label),
  sources: ['homepage_title'],
  source_pages: [],
  source_templates: [],
  terms,
  support: 1,
  confidence: 1,
});

const vocabulary = buildSiteVocabulary([
  topic('ии фотосессия', ['ии', 'фотосессия']),
  topic('нейросеть для фото', ['нейросеть', 'для', 'фото']),
  topic('оживить фото', ['оживить', 'фото']),
  topic('генерация видео', ['генерация', 'видео']),
]);

describe('normalizeQuery', () => {
  it('lowercases, collapses whitespace and strips Wordstat operators', () => {
    expect(normalizeQuery('  "ИИ   Фотосессия"  ')).toBe('ии фотосессия');
    expect(normalizeQuery('!оживить +фото')).toBe('оживить фото');
    expect(normalizeQuery('[ии фотосессия]')).toBe('ии фотосессия');
  });

  it('folds ё to е, because Yandex and Wordstat treat them as one letter', () => {
    expect(normalizeQuery('нейросёть')).toBe(normalizeQuery('нейросеть'));
  });

  it('folds a Latin lookalike inside a Cyrillic word', () => {
    // "фoто" with a Latin `o` is a typo, not a second language.
    expect(normalizeQuery('фoто')).toBe('фото');
  });

  it('leaves a genuinely Latin word alone', () => {
    expect(normalizeQuery('AI photo')).toBe('ai photo');
  });

  it('keeps a hyphen inside a word but not between words', () => {
    expect(normalizeQuery('онлайн-сервис')).toBe('онлайн-сервис');
    expect(normalizeQuery('фото — видео')).toBe('фото видео');
  });

  it('keeps meaningful modifiers that a stop-word list would eat', () => {
    // "без регистрации" is the whole intent of the query; dropping "без" destroys it.
    expect(contentTokens(normalizeQuery('генератор фото без регистрации'))).toContain('без');
    expect(contentTokens(normalizeQuery('купить фотосессию'))).toContain('купить');
    expect(contentTokens(normalizeQuery('фотосессия бесплатно'))).toContain('бесплатно');
  });

  it('drops function words that carry no topic', () => {
    expect(contentTokens(normalizeQuery('что такое нейросеть'))).not.toContain('что');
  });

  it('collapses duplicates by normalized form', () => {
    const { kept, duplicates } = dedupeByNormalized(
      ['ИИ фотосессия', 'ии  фотосессия', 'оживить фото'],
      (value) => value,
    );
    expect(kept).toEqual(['ИИ фотосессия', 'оживить фото']);
    expect(duplicates).toBe(1);
  });
});

describe('classifyRelevance', () => {
  it('accepts a query built from the site vocabulary', () => {
    expect(classifyRelevance('ии фотосессия онлайн', vocabulary, 'ru').verdict).toBe('relevant');
  });

  it('rejects a query about an unrelated subject', () => {
    expect(classifyRelevance('купить холодильник', vocabulary, 'ru').verdict).toBe('irrelevant');
  });

  it('rejects a negative pattern outright', () => {
    const result = classifyRelevance('скачать фото торрент', vocabulary, 'ru');
    expect(result.verdict).toBe('irrelevant');
    expect(result.reasons).toContain('negative_pattern');
  });

  it('keeps a partial match as ambiguous instead of deleting demand', () => {
    const result = classifyRelevance('фото на документы москва', vocabulary, 'ru');
    expect(result.verdict).toBe('ambiguous');
    expect(result.reasons).toContain('partial_overlap');
  });

  it('does not accept a query on the strength of one generic shared word', () => {
    // Observed on the live lumee.example run: "очки фото" and "фото красивых девушек" reached
    // RELEVANT because they share "фото" with a photo product, and then spent paid SERP
    // calls. One shared generic word is not a shared subject.
    expect(classifyRelevance('очки фото', vocabulary, 'ru').verdict).toBe('ambiguous');
    expect(classifyRelevance('фото красивых девушек', vocabulary, 'ru').verdict).toBe('ambiguous');
  });

  it('still accepts a query whose words are genuinely the site vocabulary', () => {
    expect(classifyRelevance('ии фотосессия', vocabulary, 'ru').verdict).toBe('relevant');
    expect(classifyRelevance('оживить фото', vocabulary, 'ru').verdict).toBe('relevant');
  });

  it('holds a negated core product property for review without rejecting ordinary "без" benefits', () => {
    const opposite = classifyRelevance(
      normalizeQuery('оживить фото бесплатно без нейросети'),
      vocabulary,
      'ru',
    );
    expect(opposite.verdict).toBe('ambiguous');
    expect(opposite.reasons).toContain('negates_site_property:нейросети');

    const benefit = classifyRelevance(
      normalizeQuery('оживить фото без фотошопа'),
      vocabulary,
      'ru',
    );
    expect(benefit.verdict).not.toBe('irrelevant');
    expect(benefit.reasons.some((reason) => reason.startsWith('negates_site_property:'))).toBe(
      false,
    );
  });

  it('treats an inflection of a site word as that word', () => {
    // Normalization does not stem, so "нейросетью" in the site vocabulary and "нейросеть" in
    // the query are different strings. On the live run that alone pushed obviously on-topic
    // clusters into "unconfirmed".
    const site = buildSiteVocabulary([topic('нейросетью фото', ['нейросетью', 'фото'])]);
    expect(classifyRelevance('нейросеть фото', site, 'ru').verdict).toBe('relevant');
    expect(classifyRelevance('нейросети для фото', site, 'ru').verdict).toBe('relevant');
  });

  it('does not fold two genuinely different words that share a short prefix', () => {
    const site = buildSiteVocabulary([topic('онлайн фото', ['онлайн', 'фото'])]);
    // "очки" is not an inflection of anything the site says.
    expect(classifyRelevance('очки', site, 'ru').verdict).toBe('irrelevant');
  });

  it('flags a language mismatch when nothing in the query is known vocabulary', () => {
    const result = classifyRelevance('cheap flights london', vocabulary, 'ru');
    expect(result.verdict).toBe('irrelevant');
    expect(result.reasons).toContain('language_mismatch');
  });
});

describe('classifyIntent', () => {
  it('reads a buying query as transactional', () => {
    expect(classifyIntent('купить фотосессию').intent).toBe('transactional');
    expect(classifyIntent('ии фотосессия цена').intent).toBe('transactional');
  });

  it('reads a do-it-for-me query as a tool action', () => {
    expect(classifyIntent('оживить фото').intent).toBe('tool_action');
    expect(classifyIntent('сделать фото нейросетью').intent).toBe('tool_action');
  });

  it('reads a comparison query as commercial', () => {
    expect(classifyIntent('лучшие нейросети для фото').intent).toBe('commercial');
  });

  it('reads a question as informational', () => {
    expect(classifyIntent('что такое нейросеть').intent).toBe('informational');
  });

  it('answers unknown rather than guessing', () => {
    const result = classifyIntent('вибио');
    expect(result.intent).toBe('unknown');
    expect(result.confidence).toBe(0);
    expect(isAmbiguousIntent(result)).toBe(true);
  });

  it('prefers the buying intent when a query names both an action and a price', () => {
    expect(classifyIntent('сделать фотосессию цена').intent).toBe('transactional');
  });
});

const keyword = (
  normalized: string,
  frequency: number,
  intent: ClusterableKeyword['intent'] = 'unknown',
): ClusterableKeyword => ({
  normalized,
  original: normalized,
  frequency,
  intent,
  intentConfidence: 0.6,
});

describe('clusterKeywords', () => {
  it('groups spellings of one question and picks the most frequent as the head', () => {
    const groups = clusterKeywords([
      keyword('ии фотосессия', 46770),
      keyword('ии фотосессия онлайн', 8120),
      keyword('ии фотосессия бесплатно', 5310),
      keyword('генерация видео', 9000),
    ]);

    const photo = groups.find((group) => group.primary.normalized === 'ии фотосессия');
    expect(photo?.members).toHaveLength(3);
    expect(groups.map((group) => group.primary.normalized)).toContain('генерация видео');
  });

  it('is stable: the same input produces the same cluster ids twice', () => {
    const input = [
      keyword('оживить фото', 27400),
      keyword('оживить фото онлайн', 3100),
      keyword('нейросеть для фото', 31220),
    ];
    const first = clusterKeywords(input).map((group) => group.clusterId);
    const second = clusterKeywords([...input].reverse()).map((group) => group.clusterId);
    expect(new Set(first)).toEqual(new Set(second));
  });

  it('keeps a cluster id stable when a long-tail keyword is added', () => {
    const before = clusterKeywords([keyword('оживить фото', 27400)]);
    const after = clusterKeywords([
      keyword('оживить фото', 27400),
      keyword('оживить фото онлайн бесплатно', 900),
    ]);
    expect(after[0]?.clusterId).toBe(before[0]?.clusterId);
  });

  it('does not merge two stated and different intents', () => {
    const groups = clusterKeywords([
      keyword('фотосессия купить', 5000, 'transactional'),
      keyword('фотосессия что такое', 4000, 'informational'),
    ]);
    expect(groups).toHaveLength(2);
  });

  it('lets an unknown intent join a stated one', () => {
    const groups = clusterKeywords([
      keyword('оживить фото', 27400, 'tool_action'),
      keyword('оживить фото онлайн', 3000, 'unknown'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.intent).toBe('tool_action');
  });

  it('merges two lexically distinct clusters whose SERPs return the same domains', () => {
    const groups = clusterKeywords([
      keyword('оживить фото', 27400, 'tool_action'),
      keyword('анимация фотографии', 4000, 'tool_action'),
    ]);
    expect(groups).toHaveLength(2);

    const refined = refineBySerpOverlap(
      groups,
      new Map([
        ['оживить фото', ['a.example', 'b.example', 'c.example', 'd.example']],
        ['анимация фотографии', ['a.example', 'b.example', 'c.example', 'e.example']],
      ]),
    );

    expect(refined).toHaveLength(1);
    expect(refined[0]?.evidenceCodes).toContain('serp_overlap');
  });

  it('leaves clusters apart when their SERPs disagree', () => {
    const groups = clusterKeywords([
      keyword('оживить фото', 27400, 'tool_action'),
      keyword('генерация видео', 9000, 'tool_action'),
    ]);
    const refined = refineBySerpOverlap(
      groups,
      new Map([
        ['оживить фото', ['a.example', 'b.example']],
        ['генерация видео', ['x.example', 'y.example']],
      ]),
    );
    expect(refined).toHaveLength(2);
  });
});
