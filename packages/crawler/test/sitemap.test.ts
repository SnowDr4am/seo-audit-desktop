import { describe, expect, it } from 'vitest';
import { parseSitemap } from '../src/sitemap.js';

describe('sitemap parsing', () => {
  it('reads a urlset with lastmod and decodes entities', () => {
    const parsed = parseSitemap(
      `<?xml version="1.0"?><urlset><url><loc>https://example.com/a?x=1&amp;y=2</loc><lastmod>2026-01-01</lastmod></url></urlset>`,
      100,
    );
    expect(parsed.kind).toBe('urlset');
    expect(parsed.entries).toEqual([
      { loc: 'https://example.com/a?x=1&y=2', lastmod: '2026-01-01' },
    ]);
  });

  it('reads a sitemap index', () => {
    const parsed = parseSitemap(
      '<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>',
      100,
    );
    expect(parsed.kind).toBe('sitemapindex');
    expect(parsed.entries[0]?.loc).toBe('https://example.com/s1.xml');
  });

  it('unwraps CDATA', () => {
    const parsed = parseSitemap(
      '<urlset><url><loc><![CDATA[https://example.com/c]]></loc></url></urlset>',
      100,
    );
    expect(parsed.entries[0]?.loc).toBe('https://example.com/c');
  });

  it('reports non-XML instead of inventing URLs', () => {
    expect(parseSitemap('<html><body>oops</body></html>', 100)).toEqual({
      kind: 'unknown',
      entries: [],
      parseNotes: ['not_xml'],
    });
  });

  it('keeps the entries it can read from a malformed document', () => {
    const parsed = parseSitemap(
      '<urlset><url><loc>https://example.com/a</loc></url><url><lastmod>2026</lastmod></url>',
      100,
    );
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.parseNotes).toContain('entry_without_loc');
  });

  it('stops at the limit and says so', () => {
    const xml = `<urlset>${'<url><loc>https://example.com/a</loc></url>'.repeat(10)}</urlset>`;
    const parsed = parseSitemap(xml, 3);
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.parseNotes).toContain('truncated_at:3');
  });
});
