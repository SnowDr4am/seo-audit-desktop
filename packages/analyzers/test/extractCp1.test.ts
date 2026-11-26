import { describe, expect, it } from 'vitest';
import { extractFromHtml } from '../src/html/extract.js';

const page = (head: string, body = '<p>Текст.</p>'): string =>
  `<!doctype html><html lang="ru"><head>${head}</head><body>${body}</body></html>`;

describe('CP1 HTML extraction', () => {
  it('reads meta robots from every robot-specific name', () => {
    const extraction = extractFromHtml(
      page(
        '<meta name="robots" content="NOINDEX, Follow"><meta name="googlebot" content="noarchive">',
      ),
    );
    expect(extraction.metaRobots).toBe('NOINDEX, Follow');
    expect(extraction.robotsDirectives).toEqual(['follow', 'noarchive', 'noindex']);
  });

  it('reads canonical and hreflang from link elements', () => {
    const extraction = extractFromHtml(
      page(
        '<link rel="canonical" href="https://example.com/a"><link rel="alternate" hreflang="en" href="https://example.com/en">',
      ),
    );
    expect(extraction.canonical).toBe('https://example.com/a');
    expect(extraction.hreflang).toEqual([{ hreflang: 'en', href: 'https://example.com/en' }]);
  });

  it('measures title and description length', () => {
    const extraction = extractFromHtml(
      page('<title>Заголовок</title><meta name="description" content="  Описание  ">'),
    );
    expect(extraction.titleLength).toBe(9);
    expect(extraction.metaDescription).toBe('Описание');
    expect(extraction.descriptionLength).toBe(8);
  });

  it('counts headings by level and keeps every h1', () => {
    const extraction = extractFromHtml(page('', '<h1>Раз</h1><h1>Два</h1><h2>a</h2><h2>b</h2>'));
    expect(extraction.headingCounts).toMatchObject({ h1: 2, h2: 2 });
    expect(extraction.h1s).toEqual(['Раз', 'Два']);
    expect(extraction.h1).toBe('Раз');
  });

  it('separates internal-looking links, rel values and anchor text', () => {
    const extraction = extractFromHtml(
      page(
        '',
        '<a href="/a" rel="nofollow noopener">Ссылка</a><a href="https://other.test/">Внешняя</a>',
      ),
    );
    expect(extraction.links).toHaveLength(2);
    expect(extraction.links[0]).toMatchObject({
      href: '/a',
      anchor: 'Ссылка',
      nofollow: true,
    });
  });

  it('collects JSON-LD types and reports malformed blocks', () => {
    const extraction = extractFromHtml(
      page(
        '<script type="application/ld+json">{"@type":"Organization"}</script>' +
          '<script type="application/ld+json">{"@graph":[{"@type":"WebPage"}]}</script>' +
          '<script type="application/ld+json">{ broken</script>',
      ),
    );
    expect(extraction.structuredData.types).toEqual(['Organization', 'WebPage']);
    expect(extraction.structuredData.malformedCount).toBe(1);
    expect(extraction.structuredData.malformedSamples).toHaveLength(1);
  });

  it('reads the offer, rating and reviews nested inside a product into its types', () => {
    const extraction = extractFromHtml(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'SoftwareApplication',
        name: 'Lumee',
        offers: { '@type': 'AggregateOffer', lowPrice: '0', priceCurrency: 'RUB' },
        aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.8' },
        review: [{ '@type': 'Review', author: 'Анна' }],
      })}</script><script type="application/ld+json">${JSON.stringify({
        '@type': 'Article',
        aggregateRating: { '@type': 'Rating' },
      })}</script></head><body></body></html>`,
    );
    expect(extraction.structuredData.types).toEqual([
      'AggregateOffer',
      'AggregateRating',
      'Article',
      'Review',
      'SoftwareApplication',
    ]);
  });

  it('reads Open Graph and Twitter cards', () => {
    const extraction = extractFromHtml(
      page(
        '<meta property="og:title" content="OG"><meta property="og:image" content="/i.png"><meta name="twitter:card" content="summary">',
      ),
    );
    expect(extraction.social.ogTitle).toBe('OG');
    expect(extraction.social.ogImage).toBe('/i.png');
    expect(extraction.social.twitterCard).toBe('summary');
  });

  it('records SPA markers and noscript content without counting them as visible text', () => {
    const extraction = extractFromHtml(
      page('', '<div id="root"></div><noscript>Включите JavaScript</noscript>'),
    );
    expect(extraction.spaMarkers).toEqual(['#root']);
    expect(extraction.noscriptChars).toBeGreaterThan(0);
    expect(extraction.textChars).toBe(0);
  });

  it('reads the document language', () => {
    expect(extractFromHtml(page('')).lang).toBe('ru');
  });

  it('survives malformed markup instead of throwing', () => {
    expect(() => extractFromHtml('<html><head><title>x</title><body><p>unclosed')).not.toThrow();
  });
});
