import { describe, expect, it } from 'vitest';
import { classifyLink, isSameSite, normalizeUrl, variantKey } from '../src/url.js';

describe('URL normalization', () => {
  it('lower-cases the host, drops the default port and the fragment', () => {
    expect(normalizeUrl('HTTPS://Example.COM:443/Path#anchor')).toBe('https://example.com/Path');
  });

  it('keeps the path case, because paths are case sensitive', () => {
    expect(normalizeUrl('https://example.com/Case')).toBe('https://example.com/Case');
  });

  it('drops tracking parameters and sorts what remains', () => {
    expect(normalizeUrl('https://example.com/a?b=2&utm_source=x&a=1&gclid=z')).toBe(
      'https://example.com/a?a=1&b=2',
    );
  });

  it('preserves the trailing slash, because /a and /a/ may be different documents', () => {
    expect(normalizeUrl('https://example.com/a')).not.toBe(normalizeUrl('https://example.com/a/'));
    expect(variantKey('https://example.com/a')).toBe(variantKey('https://example.com/a/'));
  });

  it('groups www and non-www under one variant key', () => {
    expect(variantKey('https://www.example.com/a/')).toBe(variantKey('https://example.com/a'));
  });

  it('refuses non-http schemes', () => {
    expect(normalizeUrl('ftp://example.com/x')).toBeNull();
    expect(normalizeUrl('not a url')).toBeNull();
  });
});

describe('same-site policy', () => {
  it('folds www away but treats a subdomain as another site', () => {
    expect(isSameSite('www.example.com', 'example.com')).toBe(true);
    expect(isSameSite('blog.example.com', 'example.com')).toBe(false);
  });
});

describe('link classification', () => {
  const base = 'https://example.com/section/page';

  it('resolves a relative link against the page it was found on', () => {
    expect(classifyLink('../other', base, 'example.com')).toEqual({
      kind: 'crawlable',
      url: 'https://example.com/other',
    });
  });

  it('marks another host as external instead of crawling it', () => {
    expect(classifyLink('https://cdn.other.example/x', base, 'example.com').kind).toBe('external');
  });

  it.each(['mailto:a@b.c', 'tel:+70000000000', 'javascript:void(0)', '#top'])(
    'skips %s',
    (href) => {
      expect(classifyLink(href, base, 'example.com').kind).toBe('skipped');
    },
  );

  it('skips assets a SEO crawl learns nothing from', () => {
    expect(classifyLink('/logo.png', base, 'example.com')).toMatchObject({
      kind: 'skipped',
      reason: 'non_crawlable_extension',
    });
  });
});
