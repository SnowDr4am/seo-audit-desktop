import { describe, expect, it } from 'vitest';
import type { CompetitorPageProfile, PageRecord } from '@scanner/report-schema';
import { extractFromHtml } from '../src/html/extract.js';
import { analyzeContent, type ContentCluster } from '../src/content/analyze.js';
import { competitor, page, template, withRaw } from './contentFixtures.js';

const HTML_THIN = `<html><head><title>Аренда велосипеда</title></head><body>
  <header><nav><ul><li><a href="/">Главная</a></li></ul></nav></header>
  <main><h1>Аренда велосипеда</h1><p>${'слово '.repeat(60)}</p></main>
  <footer><ul><li>подвал</li></ul></footer></body></html>`;

const run = (options: {
  html: string;
  competitors: CompetitorPageProfile[];
  clusters?: ContentCluster[];
  neighbours?: PageRecord[];
}) => {
  const target = withRaw(page('https://target.example/card'), 'Аренда велосипеда');
  const extractions = new Map([[target.normalized_url, extractFromHtml(options.html)]]);
  let counter = 0;
  return analyzeContent({
    pages: [target, ...(options.neighbours ?? [])],
    extractions,
    templates: [{ ...template, urls: [target.normalized_url] }],
    seedUrl: 'https://target.example/',
    clusters: options.clusters ?? [],
    competitorProfiles: options.competitors,
    links: [],
    evidenceForPage: () => ['ev1'],
    nextFindingId: () => `f${(counter += 1)}`,
    generatedAt: '2026-09-10T00:00:00.000Z',
    rulesetVersion: 'ruleset@1',
  });
};

// «Доставка и оплата» is on every domain and says nothing about renting a bicycle: it is kept in
// the Top to prove an unrelated consensus is not a gap in this page.
const TOP = [
  competitor('a.example', [
    'Как выбрать велосипед для прогулки',
    'Доставка и оплата',
    'Характеристики',
  ]),
  competitor('b.example', ['Как выбрать велосипед для прогулки', 'Доставка и оплата', 'Гарантия']),
  competitor('c.example', ['Как выбрать велосипед для прогулки', 'Доставка и оплата', 'Гарантия']),
];

describe('content@1 — measurement', () => {
  it('counts the page body and not the navigation that repeats on every page', () => {
    const outcome = run({ html: HTML_THIN, competitors: [] });
    const analysed = outcome.data.pages[0]!;

    expect(analysed.measured.body_from_main).toBe(true);
    expect(analysed.measured.content_word_count).toBeLessThan(
      analysed.measured.document_word_count,
    );
    expect(analysed.measured.lists).toBe(0);
  });

  it('says it has nothing to compare against when no Top of the type was read', () => {
    const outcome = run({ html: HTML_THIN, competitors: [] });

    expect(outcome.data.pages[0]?.scope).toBe('page_only');
    expect(outcome.data.pages[0]?.benchmark).toBeNull();
    expect(outcome.data.benchmark_reason_code).toBe('competitor_pages_not_read');
    // No Top means no gap: an unmeasured expectation is not a finding.
    expect(outcome.findings.map((finding) => finding.code)).not.toContain(
      'CONTENT.TOPICS.UNCOVERED_SUBTOPICS',
    );
    expect(outcome.findings.map((finding) => finding.code)).not.toContain(
      'CONTENT.VOLUME.BELOW_TOP',
    );
  });
});

describe('content@1 — comparison against the read Top', () => {
  it('names the subtopics the Top shares and this page does not, with the count', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP });
    const analysed = outcome.data.pages[0]!;

    expect(analysed.scope).toBe('benchmarked');
    expect(analysed.benchmark?.domains).toBe(3);
    const topics = analysed.benchmark?.expectations.map((entry) => entry.topic) ?? [];
    expect(topics.some((topic) => /выбрать велосипед/i.test(topic))).toBe(true);
    expect(topics.some((topic) => /доставка/i.test(topic))).toBe(false);
    for (const expectation of analysed.benchmark?.expectations ?? []) {
      expect(expectation.of).toBe(3);
      expect(expectation.present_on).toBeGreaterThanOrEqual(2);
    }

    const finding = outcome.findings.find(
      (entry) => entry.code === 'CONTENT.TOPICS.UNCOVERED_SUBTOPICS',
    );
    expect(finding).toBeDefined();
    expect(finding?.facts.length).toBeGreaterThan(0);
    expect(finding?.inferences[0]?.based_on_fact_codes).toEqual([
      'content.subtopics_missing_against_top',
    ]);
  });

  it('reports a thin page against the Top range, and marks the reading contested', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP });
    const finding = outcome.findings.find((entry) => entry.code === 'CONTENT.VOLUME.BELOW_TOP');

    expect(finding).toBeDefined();
    expect(finding?.inferences[0]?.contested).toBe(true);
    const value = finding?.facts[0]?.value as { top_p25: number }[];
    expect(value[0]?.top_p25).toBeGreaterThan(0);
  });

  it('counts one template problem once, not once per page of the template', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP });
    const codes = outcome.findings.map((finding) => finding.code);

    expect(new Set(codes).size).toBe(codes.length);
  });

  it('never states an inference without a fact under it', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP });

    for (const finding of outcome.findings) {
      const codes = new Set(finding.facts.map((entry) => entry.code));
      for (const inference of finding.inferences) {
        for (const code of inference.based_on_fact_codes) expect(codes.has(code)).toBe(true);
      }
    }
  });

  it('leaves a Top of one domain out of the reference entirely', () => {
    const oneDomain = [
      competitor('a.example', ['Доставка', 'Гарантия'], { url: 'https://a.example/c1' }),
      competitor('a.example', ['Доставка', 'Отзывы'], { url: 'https://a.example/c2' }),
      competitor('a.example', ['Доставка', 'Характеристики'], { url: 'https://a.example/c3' }),
    ];
    const outcome = run({ html: HTML_THIN, competitors: oneDomain });

    expect(outcome.data.pages[0]?.benchmark).toBeNull();
    expect(outcome.data.benchmark_reason_code).toBe('top_sample_too_small');
  });
});

const withTitleAndH1 = (title: string, h1: string): string =>
  HTML_THIN.replace('<title>Аренда велосипеда</title>', `<title>${title}</title>`).replace(
    '<h1>Аренда велосипеда</h1>',
    `<h1>${h1}</h1>`,
  );

describe('page_plan@3 (R7 + R4)', () => {
  const clean: ContentCluster = {
    clusterId: 'c1',
    label: 'аренда велосипеда',
    headQuery: 'аренда велосипеда',
    queries: ['аренда велосипеда', 'сколько стоит аренда велосипеда'],
    landingUrl: 'https://target.example/card',
    overlapWith: [],
    sharedIntentWith: [],
    separateIntentWith: [],
    intent: 'commercial',
    demand: 1200,
    mappingConfidence: 0.8,
    subjectConflict: false,
  };
  const cluster: ContentCluster = {
    ...clean,
    overlapWith: [{ url: 'https://target.example/rent', evidenceUrls: ['https://a.example/card'] }],
    sharedIntentWith: [],
    separateIntentWith: [],
  };

  it('keeps a Title that already names the cluster in its own words', () => {
    const html = withTitleAndH1('Велосипеды в аренду на день — ВелоШоп', 'Каталог');
    const plan = run({ html, competitors: TOP, clusters: [clean] }).data.pages[0]?.plan;

    expect(plan?.title?.action).toBe('keep');
    expect(plan?.title?.value).toBeNull();
    expect(plan?.title?.reason_code).toBe('current_names_the_cluster');
  });

  it('rebuilds a Title from the page’s own H1 before reaching for the head query', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Аренда велосипедов в центре');
    const plan = run({ html, competitors: TOP, clusters: [clean] }).data.pages[0]?.plan;

    expect(plan?.title?.action).toBe('replace');
    expect(plan?.title?.value).toBe('Аренда велосипедов в центре — ВелоШоп');
    expect(plan?.title?.source_codes).toEqual(['page_h1', 'page_title_brand']);
    expect(plan?.h1?.action).toBe('keep');
  });

  it('uses the head query only when nothing on the page names the demand and nothing argues against it', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const plan = run({ html, competitors: TOP, clusters: [clean] }).data.pages[0]?.plan;

    expect(plan?.title?.value).toBe('Аренда велосипеда — ВелоШоп');
    expect(plan?.title?.source_codes).toContain('cluster_head_query');
    expect(plan?.h1?.value).toBe('Аренда велосипеда');
  });

  it('keeps a raw English query out of ready-made Title/H1 wording', () => {
    const html = withTitleAndH1('Catalog — ВелоШоп', 'Catalog');
    const english: ContentCluster = {
      ...clean,
      label: 'generator photo ai free',
      headQuery: 'generator photo ai free',
    };
    const plan = run({ html, competitors: TOP, clusters: [english] }).data.pages[0]?.plan;

    expect(plan?.title?.action).toBe('refine');
    expect(plan?.title?.value).toBeNull();
    expect(plan?.title?.risk_codes).toContain('head_query_requires_editorial_wording');
    expect(plan?.h1?.action).toBe('refine');
    expect(plan?.h1?.value).toBeNull();
  });

  it('proposes no wording where a neighbouring page claims the same demand', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const plan = run({ html, competitors: TOP, clusters: [cluster] }).data.pages[0]?.plan;

    expect(plan?.title?.action).toBe('refine');
    expect(plan?.title?.value).toBeNull();
    expect(plan?.title?.risk_codes).toContain('neighbour_claims_same_demand');
    expect(plan?.title?.clusters).toEqual(['аренда велосипеда']);
    expect(plan?.title?.intent).toBe('commercial');
    expect(plan?.h1?.action).toBe('refine');
  });

  it('proposes no wording for a page that answers several clusters', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const second: ContentCluster = {
      ...clean,
      clusterId: 'c2',
      label: 'прокат самокатов',
      headQuery: 'прокат самокатов',
      demand: 300,
    };
    const plan = run({ html, competitors: TOP, clusters: [second, clean] }).data.pages[0]?.plan;

    expect(plan?.title?.action).toBe('refine');
    expect(plan?.title?.risk_codes).toContain('several_clusters_on_page');
    // Strongest demand first, whatever order the clusters came in.
    expect(plan?.title?.clusters).toEqual(['аренда велосипеда', 'прокат самокатов']);
  });

  /**
   * R4 × R7. The failure this removes: a keyword split the audit made itself was vetoing a
   * Title the evidence supported, and a differently worded query was producing a
   * recommendation to build a second landing page.
   */
  it('names the page when the several clusters on it are one intent to the engine', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const second: ContentCluster = {
      ...clean,
      clusterId: 'c2',
      label: 'взять велосипед напрокат',
      headQuery: 'взять велосипед напрокат',
      demand: 300,
    };
    const primary: ContentCluster = {
      ...clean,
      sharedIntentWith: [
        {
          clusterId: 'c2',
          label: second.label,
          headQuery: second.headQuery,
          queries: second.queries,
          landingUrl: clean.landingUrl,
        },
      ],
    };
    const plan = run({ html, competitors: TOP, clusters: [primary, second] }).data.pages[0]?.plan;

    expect(plan?.title?.risk_codes).not.toContain('several_clusters_on_page');
    expect(plan?.title?.action).toBe('replace');
    // The second demand is content for this page, not a page of its own.
    expect(plan?.cover_on_this_page.map((entry) => entry.cluster_id)).toEqual(['c2']);
    expect(plan?.cover_on_this_page[0]?.reason_code).toBe('serp_shared_intent');
    expect(plan?.separate_from).toEqual([]);
  });

  it('still refuses a wording when a cluster on the page is a different intent', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const second: ContentCluster = {
      ...clean,
      clusterId: 'c2',
      label: 'ремонт велосипедов',
      headQuery: 'ремонт велосипедов',
      demand: 300,
    };
    const primary: ContentCluster = {
      ...clean,
      separateIntentWith: [{ clusterId: 'c2', label: second.label, headQuery: second.headQuery }],
    };
    const plan = run({ html, competitors: TOP, clusters: [primary, second] }).data.pages[0]?.plan;

    expect(plan?.title?.action).toBe('refine');
    expect(plan?.title?.risk_codes).toContain('separate_intent_on_one_page');
    expect(plan?.cover_on_this_page).toEqual([]);
  });

  it('does not ask a page to give up demand the engine says it shares', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const shared: ContentCluster = {
      ...cluster,
      sharedIntentWith: [
        {
          clusterId: 'c2',
          label: 'прокат велосипеда',
          headQuery: 'прокат велосипеда',
          queries: ['прокат велосипеда'],
          landingUrl: 'https://target.example/rent',
        },
      ],
    };
    const plan = run({ html, competitors: TOP, clusters: [shared] }).data.pages[0]?.plan;

    // The neighbour is still claimed for the same demand, but splitting them would divide a
    // page the engine treats as one answer. `separate_from` stays empty and the risk code
    // that stood on it goes with it.
    expect(plan?.separate_from).toEqual([]);
    expect(plan?.title?.risk_codes).not.toContain('neighbour_claims_same_demand');
  });

  it('proposes no wording on an uncertain mapping or an intent the page type does not serve', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const uncertain = run({
      html,
      competitors: TOP,
      clusters: [{ ...clean, mappingConfidence: 0.3 }],
    }).data.pages[0]?.plan;
    expect(uncertain?.title?.risk_codes).toEqual(['mapping_uncertain']);

    // P1.1: an informational cluster is not a name for an action page at all — the page keeps
    // its Title and the demand becomes supporting content.
    const informational = run({
      html,
      competitors: TOP,
      clusters: [{ ...clean, intent: 'informational' }],
    }).data.pages[0]?.plan;
    expect(informational?.title).toMatchObject({
      action: 'keep',
      reason_code: 'primary_intent_preserved',
    });
    expect(informational?.supporting_content?.map((entry) => entry.cluster_label)).toEqual([
      'аренда велосипеда',
    ]);
  });

  it('does not copy a demand another page of the site already names in its Title', () => {
    const html = withTitleAndH1('Каталог — ВелоШоп', 'Каталог');
    const neighbour = withRaw(page('https://target.example/rent'), 'Аренда велосипеда в Москве');
    const plan = run({ html, competitors: TOP, clusters: [clean], neighbours: [neighbour] }).data
      .pages[0]?.plan;

    expect(plan?.title?.action).toBe('refine');
    expect(plan?.title?.risk_codes).toEqual(['neighbour_title_names_query']);
  });

  it('lists blocks and questions that came from something somebody wrote', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP, clusters: [cluster] });
    const plan = outcome.data.pages[0]?.plan;

    expect(plan?.blocks_to_add.length).toBeGreaterThan(0);
    for (const block of plan?.blocks_to_add ?? []) {
      expect(block.of).toBe(3);
      expect(block.evidence_urls.length).toBeGreaterThan(0);
    }
    expect(plan?.questions_to_answer.map((entry) => entry.source_code)).toContain(
      'cluster_queries',
    );
  });

  it('asks to separate only from a page actually claimed for the same demand', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP, clusters: [cluster] });
    const plan = outcome.data.pages[0]?.plan;

    expect(plan?.separate_from).toHaveLength(1);
    expect(plan?.separate_from[0]?.url).toBe('https://target.example/rent');
    expect(plan?.separate_from[0]?.evidence_urls).toEqual(['https://a.example/card']);
  });

  it('does not report query words the page uses in another inflection', () => {
    const html = withTitleAndH1('Велосипеды в аренду — ВелоШоп', 'Аренду велосипедов');
    const codes = run({ html, competitors: TOP, clusters: [clean] }).findings.map(
      (finding) => finding.code,
    );
    expect(codes).not.toContain('CONTENT.TOPICS.QUERY_TERMS_MISSING');
  });

  it('ignores modifiers and states a missing subject word as a contested reading only', () => {
    const withModifier: ContentCluster = { ...clean, headQuery: 'аренда велосипеда онлайн дешево' };
    const html = withTitleAndH1('Прокат — ВелоШоп', 'Прокат велосипедов');
    const finding = run({ html, competitors: TOP, clusters: [withModifier] }).findings.find(
      (entry) => entry.code === 'CONTENT.TOPICS.QUERY_TERMS_MISSING',
    );

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('low');
    expect(finding?.inferences[0]?.contested).toBe(true);
    const value = finding?.facts[0]?.value as { terms: string[] }[];
    // «аренда» is the missing subject word; «онлайн» and «дешево» qualify an offer and are
    // never looked for, so a page that never says them is not reported for it.
    expect(value[0]?.terms).toEqual(['аренда']);
    expect(finding?.recommendation?.code).toBe('content.confirm_subject_in_own_words');
  });

  it('proposes no Title at all when no cluster was mapped to the page', () => {
    const outcome = run({ html: HTML_THIN, competitors: TOP });
    const plan = outcome.data.pages[0]?.plan;

    expect(plan?.title).toBeNull();
    expect(plan?.h1).toBeNull();
  });
});
