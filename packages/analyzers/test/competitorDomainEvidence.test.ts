import { describe, expect, it } from 'vitest';
import {
  domainSubjectCompatibility,
  resolveDomainVerdict,
  type DomainSubjectEvidence,
  type DomainVerdictInput,
  type ResultFormSupport,
} from '../src/index.js';
import type { CompetitiveCeiling, SerpResultKind } from '@scanner/config';

/**
 * The audited site is a listing product with one core task: "работа вакансии резюме". Every
 * candidate below is described by the evidence the audit collects about it, never by its
 * name — the rules under test must separate a peer from a directory that hosts one without
 * knowing either domain.
 */
const CORE = [
  'работа',
  'вакансии',
  'резюме',
  'работодатель',
  'соискатель',
  'поиск',
  'персонал',
  'компании',
  'зарплата',
  'трудоустройство',
];

const subject = (rootText: string | null, pageTexts: string[] = []): DomainSubjectEvidence =>
  domainSubjectCompatibility({ coreTokens: CORE, rootText, pageTexts });

type Overrides = Partial<DomainVerdictInput>;

const verdict = (overrides: Overrides = {}): ReturnType<typeof resolveDomainVerdict> =>
  resolveDomainVerdict({
    targetArchetype: 'product_business' as SerpResultKind,
    serpCeiling: 'direct' as CompetitiveCeiling,
    rootKind: 'product_business',
    rootReadable: true,
    subject: subject('Работа и вакансии — поиск работы и резюме'),
    presence: { appearances: 8, clusters: 3, bestRank: 2 },
    serpSubjectOverlap: true,
    formSupport: 'serp_dominant' as ResultFormSupport,
    rankingPageConfirmed: true,
    ...overrides,
  });

describe('domain subject compatibility', () => {
  it('confirms a front page that names the audited site’s own task', () => {
    const evidence = subject('Работа в Москве, поиск персонала и публикация вакансий');
    expect(evidence.state).toBe('confirmed');
    expect(evidence.root).toBeGreaterThan(0.15);
  });

  it('calls a front page about another market a mismatch', () => {
    expect(subject('Практическая помощь бухгалтеру — налоги и отчётность').state).toBe('mismatch');
    expect(subject('Today for iPhone — App Store').state).toBe('mismatch');
  });

  it('calls a front page that only brushes the subject weak', () => {
    expect(subject('Законодательство РФ: кодексы, законы и резюме изменений').state).toBe('weak');
  });

  it('falls back to the domain’s other pages when the front page was not read', () => {
    expect(subject(null, ['Вакансии и резюме в Москве']).state).toBe('unread');
    expect(
      subject(null, ['Вакансии и резюме в Москве', 'Резюме соискателей и поиск работы']).state,
    ).toBe('confirmed');
  });

  it('measures nothing when the audited site’s own vocabulary was never read', () => {
    const evidence = domainSubjectCompatibility({
      coreTokens: [],
      rootText: 'Работа и вакансии',
      pageTexts: [],
    });
    expect(evidence.state).toBe('unread');
  });
});

describe('competitor_qualification@4 · direct requires independent evidence', () => {
  it('lets a peer platform be direct when every group is satisfied', () => {
    const result = verdict();
    expect(result.kind).toBe('direct_product_competitor');
    expect(result.finalCeiling).toBe('direct');
    expect(result.businessEvidence).toBe('confirmed');
    expect(result.blockers).toEqual([]);
  });

  it('keeps a publisher writing about the same topic out of direct', () => {
    // Its front page is a magazine: the ceiling for a publisher next to a product is content.
    const result = verdict({
      rootKind: 'content',
      subject: subject('Новости и статьи о рынке труда'),
      serpCeiling: 'content',
    });
    expect(result.kind).toBe('competing_tool_or_section');
    expect(result.peer).toBe(false);
    expect(result.blockers).toContain('business_root_is_not_product');
  });

  it('keeps a publisher whose front page reads as a business out of direct too', () => {
    // The shape says "business", the subject says "another market". One matching article is
    // not evidence that the business competes.
    const result = verdict({
      rootKind: 'product_business',
      subject: subject('Практическая помощь бухгалтеру — налоги и отчётность'),
      serpCeiling: 'content',
      rankingPageConfirmed: false,
    });
    expect(result.kind).toBe('content_competitor');
    expect(result.blockers).toContain('domain_subject_mismatch');
  });

  it('keeps a directory host with one matching product page out of direct', () => {
    const result = verdict({
      rootKind: 'platform_tool',
      subject: subject('Магазин приложений — миллионы программ для телефона'),
    });
    expect(result.kind).toBe('competing_tool_or_section');
    expect(result.businessEvidence).toBe('section_only');
    expect(result.blockers).toContain('domain_subject_mismatch');
  });

  it('caps a form read off a single probed page at adjacent', () => {
    const result = verdict({ formSupport: 'single_page' });
    expect(result.kind).toBe('adjacent_product_competitor');
    expect(result.blockers).toContain('form_from_single_page');
  });

  it('promotes a domain whose mixed result forms were settled by its front page', () => {
    const result = verdict({ formSupport: 'root_resolved' });
    expect(result.kind).toBe('direct_product_competitor');
  });

  it('caps a domain that never ranked prominently or repeatedly at adjacent', () => {
    expect(verdict({ presence: { appearances: 8, clusters: 3, bestRank: 19 } }).blockers).toContain(
      'direct_presence_insufficient',
    );
    expect(verdict({ presence: { appearances: 2, clusters: 3, bestRank: 2 } }).kind).toBe(
      'adjacent_product_competitor',
    );
    expect(verdict({ presence: { appearances: 8, clusters: 1, bestRank: 2 } }).kind).toBe(
      'adjacent_product_competitor',
    );
  });

  it('caps a domain whose result text was not about this site at adjacent', () => {
    const result = verdict({ serpSubjectOverlap: false });
    expect(result.kind).toBe('adjacent_product_competitor');
    expect(result.blockers).toContain('serp_subject_below_direct');
  });

  it('caps a domain whose front page only brushes the subject at adjacent', () => {
    const result = verdict({ subject: subject('Законодательство РФ и резюме изменений') });
    expect(result.kind).toBe('adjacent_product_competitor');
    expect(result.blockers).toContain('domain_subject_weak');
  });

  it('makes no claim about a business whose front page was never read', () => {
    const result = verdict({ rootKind: null, rootReadable: false, subject: subject(null) });
    expect(result.kind).toBe('competing_tool_or_section');
    expect(result.businessEvidence).toBe('unread');
    expect(result.blockers).toContain('business_root_not_read');
  });

  it('falls back to the pre-archetype rules when the audited site’s form is unknown', () => {
    // `serpCeiling` and `rootCeiling` are both computed against a null archetype, which is
    // the behaviour that shipped before the archetype existed: a product form is a peer.
    const result = verdict({ targetArchetype: null });
    expect(result.kind).toBe('direct_product_competitor');
    expect(
      verdict({ targetArchetype: null, rootKind: 'content', serpCeiling: 'content' }).kind,
    ).toBe('competing_tool_or_section');
  });

  it('is a ceiling and not a verdict: a compatible pair of forms alone is not enough', () => {
    // Same coarse family on both sides — everything else missing.
    const result = verdict({
      subject: subject('Каталог организаций и справочник телефонов'),
      serpSubjectOverlap: false,
      presence: { appearances: 2, clusters: 1, bestRank: 30 },
    });
    expect(result.kind).not.toBe('direct_product_competitor');
  });
});

describe('competitor_qualification@4 · other market shapes', () => {
  const shopCore = ['косметика', 'парфюмерия', 'купить', 'интернет-магазин'];
  const shopSubject = (rootText: string | null): DomainSubjectEvidence =>
    domainSubjectCompatibility({ coreTokens: shopCore, rootText, pageTexts: [] });

  it('keeps a marketplace at SERP presence next to a shop', () => {
    const result = resolveDomainVerdict({
      targetArchetype: 'product_business',
      serpCeiling: 'presence',
      rootKind: 'aggregator_marketplace',
      rootReadable: true,
      subject: shopSubject('Маркетплейс: миллионы товаров с доставкой'),
      presence: { appearances: 30, clusters: 8, bestRank: 1 },
      serpSubjectOverlap: true,
      formSupport: 'serp_dominant',
      rankingPageConfirmed: false,
    });
    expect(result.kind).toBe('non_product_serp_presence');
    expect(result.peer).toBe(false);
  });

  it('lets a marketplace be a peer of a marketplace', () => {
    const result = resolveDomainVerdict({
      targetArchetype: 'aggregator_marketplace',
      serpCeiling: 'direct',
      rootKind: 'aggregator_marketplace',
      rootReadable: true,
      subject: shopSubject('Интернет-магазин косметики и парфюмерии — купить онлайн'),
      presence: { appearances: 30, clusters: 8, bestRank: 1 },
      serpSubjectOverlap: true,
      formSupport: 'serp_dominant',
      rankingPageConfirmed: true,
    });
    expect(result.kind).toBe('direct_product_competitor');
  });

  it('keeps a SaaS peer direct and a content site about the same tools out of it', () => {
    const saasCore = ['нейросеть', 'генератор', 'изображений', 'онлайн'];
    const saas = (rootText: string): DomainSubjectEvidence =>
      domainSubjectCompatibility({ coreTokens: saasCore, rootText, pageTexts: [] });

    const peer = resolveDomainVerdict({
      targetArchetype: 'product_business',
      serpCeiling: 'direct',
      rootKind: 'platform_tool',
      rootReadable: true,
      subject: saas('Нейросеть для фото и видео онлайн — генератор изображений'),
      presence: { appearances: 3, clusters: 3, bestRank: 7 },
      serpSubjectOverlap: true,
      formSupport: 'serp_dominant',
      rankingPageConfirmed: true,
    });
    expect(peer.kind).toBe('direct_product_competitor');

    const magazine = resolveDomainVerdict({
      targetArchetype: 'product_business',
      serpCeiling: 'content',
      rootKind: 'media',
      rootReadable: true,
      subject: saas('Статьи и обзоры о технологиях'),
      presence: { appearances: 48, clusters: 6, bestRank: 1 },
      serpSubjectOverlap: true,
      formSupport: 'serp_dominant',
      rankingPageConfirmed: false,
    });
    expect(magazine.kind).toBe('content_competitor');
  });
});
