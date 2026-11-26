import { describe, expect, it } from 'vitest';
import {
  crawlDelayMs,
  emptyRobots,
  parseRobotsTxt,
  robotsVerdict,
  type RobotsDocument,
} from '../src/robots.js';

const documentFrom = (text: string): RobotsDocument => ({
  ...emptyRobots('https://example.com/robots.txt'),
  ...parseRobotsTxt(text),
  status: 200,
  available: true,
  fetchedAt: '2026-09-07T10:00:00.000Z',
});

describe('robots.txt parsing', () => {
  it('collects groups, rules and sitemap declarations', () => {
    const parsed = parseRobotsTxt(
      [
        '# comment',
        'Sitemap: https://example.com/sitemap.xml',
        'User-agent: *',
        'Disallow: /admin',
        'Allow: /admin/public',
        'Crawl-delay: 1.5',
        '',
        'User-agent: SeoAuditBot',
        'Disallow: /private',
      ].join('\n'),
    );

    expect(parsed.sitemaps).toEqual(['https://example.com/sitemap.xml']);
    expect(parsed.groups).toHaveLength(2);
    expect(parsed.groups[0]?.crawlDelaySeconds).toBe(1.5);
    expect(parsed.groups[1]?.rules).toEqual([{ type: 'disallow', path: '/private' }]);
  });

  it('treats consecutive User-agent lines as one group', () => {
    const parsed = parseRobotsTxt('User-agent: a\nUser-agent: b\nDisallow: /x');
    expect(parsed.groups).toHaveLength(1);
    expect(parsed.groups[0]?.userAgents).toEqual(['a', 'b']);
  });
});

describe('robots verdict', () => {
  it('prefers the group named after our crawler over the wildcard group', () => {
    const document = documentFrom(
      'User-agent: *\nDisallow: /\n\nUser-agent: seoauditbot\nAllow: /',
    );
    expect(robotsVerdict(document, 'https://example.com/page', 'seoauditbot').state).toBe(
      'allowed',
    );
  });

  it('applies the longest match and lets Allow win a tie', () => {
    const document = documentFrom('User-agent: *\nDisallow: /admin\nAllow: /admin/public');
    expect(robotsVerdict(document, 'https://example.com/admin/secret', 'x').state).toBe(
      'disallowed',
    );
    expect(robotsVerdict(document, 'https://example.com/admin/public/a', 'x').state).toBe(
      'allowed',
    );
  });

  it('supports wildcards and the end-of-path anchor', () => {
    const document = documentFrom('User-agent: *\nDisallow: /*.php$');
    expect(robotsVerdict(document, 'https://example.com/a/b.php', 'x').state).toBe('disallowed');
    expect(robotsVerdict(document, 'https://example.com/a/b.php?x=1', 'x').state).toBe('allowed');
  });

  it('reads an empty Disallow as "nothing is disallowed"', () => {
    const document = documentFrom('User-agent: *\nDisallow:');
    expect(robotsVerdict(document, 'https://example.com/any', 'x').state).toBe('allowed');
  });

  it('returns unknown — not allowed — when robots.txt is unavailable', () => {
    const missing = emptyRobots('https://example.com/robots.txt');
    expect(robotsVerdict(missing, 'https://example.com/', 'x').state).toBe('unknown');
  });

  it('quotes the deciding rule so a finding can show it', () => {
    const document = documentFrom('User-agent: *\nDisallow: /private');
    expect(robotsVerdict(document, 'https://example.com/private/x', 'x').rule).toBe(
      'Disallow: /private',
    );
  });

  it('reads Crawl-delay in milliseconds', () => {
    expect(crawlDelayMs(documentFrom('User-agent: *\nCrawl-delay: 2'), 'x')).toBe(2000);
  });
});
