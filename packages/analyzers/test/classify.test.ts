import { describe, expect, it } from 'vitest';
import { classifyPage, type ClassificationInput } from '../src/site/classify.js';

const input = (overrides: Partial<ClassificationInput> = {}): ClassificationInput => ({
  url: 'https://example.com/some/page',
  depth: 1,
  isSeed: false,
  schemaTypes: [],
  wordCount: 300,
  headingCount: 4,
  internalLinks: 12,
  hasRaw: true,
  ...overrides,
});

describe('deterministic page type classification', () => {
  it('recognises the home page', () => {
    const result = classifyPage(input({ url: 'https://example.com/', depth: 0, isSeed: true }));
    expect(result.pageType).toBe('home');
    expect(result.reasons).toContain('url.root');
  });

  it('recognises a language root as a home page', () => {
    expect(classifyPage(input({ url: 'https://example.com/en' })).pageType).toBe('home');
  });

  it('recognises a product page from schema.org alone', () => {
    const result = classifyPage(
      input({ url: 'https://example.com/preset/some-slug', schemaTypes: ['Product'] }),
    );
    expect(result.pageType).toBe('product');
    expect(result.reasons).toContain('schema.product');
  });

  it('recognises an article from the blog URL and schema', () => {
    const result = classifyPage(
      input({ url: 'https://example.com/blog/kak-delat', schemaTypes: ['BlogPosting'] }),
    );
    expect(result.pageType).toBe('article');
  });

  it('recognises a blog index and a category separately', () => {
    expect(
      classifyPage(
        input({ url: 'https://example.com/blog', schemaTypes: ['CollectionPage', 'ItemList'] }),
      ).pageType,
    ).toBe('blog_listing');
    expect(
      classifyPage(
        input({
          url: 'https://example.com/blog/category/prompts',
          schemaTypes: ['CollectionPage', 'ItemList'],
        }),
      ).pageType,
    ).toBe('category');
  });

  it('lets a pricing URL win over a Product schema on the same page', () => {
    const result = classifyPage(
      input({ url: 'https://example.com/pricing', schemaTypes: ['Product', 'FAQPage'] }),
    );
    expect(result.pageType).toBe('pricing');
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('recognises legal and auth pages', () => {
    expect(classifyPage(input({ url: 'https://example.com/privacy' })).pageType).toBe('legal');
    expect(classifyPage(input({ url: 'https://example.com/login', hasRaw: false })).pageType).toBe(
      'auth',
    );
  });

  it('answers unknown when the signals disagree', () => {
    const result = classifyPage(
      input({
        url: 'https://example.com/tag/x',
        schemaTypes: ['Product', 'BlogPosting'],
        internalLinks: 4,
        headingCount: 2,
      }),
    );
    expect(result.pageType).toBe('unknown');
    expect(result.reasons).toContain('classify.signals_disagree');
  });

  it('answers unknown when there is no signal at all', () => {
    const result = classifyPage(
      input({ url: 'https://example.com/xyz', wordCount: 10, internalLinks: 1, headingCount: 0 }),
    );
    expect(result.pageType).toBe('unknown');
    expect(result.confidence).toBe(0);
    expect(result.reasons).toEqual(['classify.no_signal']);
  });

  it('recognises a tool page at a flat slug from its form and its start button', () => {
    const result = classifyPage(
      input({ url: 'https://example.com/ai-photo-editor', bodyForms: 1, toolAction: true }),
    );
    expect(result.pageType).toBe('landing');
    expect(result.reasons).toEqual(['content.body_form', 'content.tool_action']);
  });

  it('does not call an article a tool because of a newsletter form alone', () => {
    const result = classifyPage(
      input({ url: 'https://example.com/blog/kak-delat', wordCount: 1200, bodyForms: 1 }),
    );
    expect(result.pageType).toBe('article');
  });

  it('does not read a listing filter form as a tool', () => {
    const result = classifyPage(
      input({
        url: 'https://example.com/category/shoes',
        wordCount: 200,
        internalLinks: 60,
        headingCount: 12,
        bodyForms: 1,
        toolAction: true,
      }),
    );
    expect(result.pageType).toBe('category');
  });

  it('is deterministic', () => {
    const args = input({ url: 'https://example.com/pricing', schemaTypes: ['Product'] });
    expect(classifyPage(args)).toEqual(classifyPage(args));
  });
});
