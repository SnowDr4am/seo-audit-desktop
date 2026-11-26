import { describe, expect, it } from 'vitest';
import { keyPageKindOf, planKeyPageLane, selectKeyPages } from '../src/site/keyPages.js';

const origin = 'https://lumee.example';
const url = (path: string): string => `${origin}${path}`;

/** The key part of the 2026-09-14 Lumee sitemap, with its catalogue and blog noise. */
const sitemap = [
  '/',
  '/en',
  '/studio',
  '/en/studio',
  '/pricing',
  '/en/pricing',
  '/about',
  '/en/about',
  '/privacy',
  '/terms',
  '/offer',
  '/examples',
  '/en/examples',
  '/presets',
  '/blog',
  '/blog/some-post',
  '/preset/havaet-arbuz',
  '/preset/a-ya-ne-speshu',
  '/ru/ai-fotosessiya',
  '/ru/ozhivit-foto',
  '/ru/sozdat-ai-foto',
  '/ru/ai-foto-po-foto',
  '/ru/ai-foto-po-opisaniyu',
  '/ru/video-iz-foto',
  '/ru/foto-dlya-znakomstv',
  '/ru/delovoe-ai-foto',
  '/ru/ai-avatar',
  '/ru/nejroset-dlya-foto',
  '/ru/restavraciya-foto',
  '/ru/uluchshit-kachestvo-foto',
  '/ru/obrabotka-foto-nejrosetyu',
  '/en/ai-photoshoot',
  '/en/animate-photo',
  '/en/ai-photo-generator',
  '/en/photo-restoration',
  '/en/blog/some-post',
].map(url);

describe('key pages', () => {
  it('reads landings, pricing and legal pages off the URL, and nothing else', () => {
    expect(keyPageKindOf(url('/ru/ozhivit-foto'))?.kind).toBe('seo_landing');
    expect(keyPageKindOf(url('/pricing'))?.kind).toBe('pricing');
    expect(keyPageKindOf(url('/en/pricing'))?.kind).toBe('pricing');
    expect(keyPageKindOf(url('/offer'))?.kind).toBe('legal');
    expect(keyPageKindOf(url('/en'))?.kind).toBe('language_root');
    for (const path of ['/', '/studio', '/examples', '/presets', '/blog', '/preset/havaet-arbuz']) {
      expect(keyPageKindOf(url(path))).toBeNull();
    }
    expect(keyPageKindOf(url('/ozhivit-foto'))?.kind).toBe('seo_landing');
  });

  it('puts every own-language landing and one of each key kind into a quick-crawl lane', () => {
    const lane = planKeyPageLane(selectKeyPages(sitemap, url('/')), {
      budget: 24,
      preferredLanguage: 'ru',
    });
    const paths = lane.map((candidate) => new URL(candidate.url).pathname);
    expect(lane.length).toBeLessThanOrEqual(24);
    for (const path of sitemap.filter((entry) => entry.includes('/ru/'))) {
      expect(lane.map((candidate) => candidate.url)).toContain(path);
    }
    expect(paths).toContain('/pricing');
    expect(paths).toContain('/offer');
    expect(paths).toContain('/privacy');
    expect(paths).not.toContain('/');
    expect(paths.some((path) => path.startsWith('/preset/'))).toBe(false);
  });

  it('still keeps one slot per key kind when the budget is tiny', () => {
    const lane = planKeyPageLane(selectKeyPages(sitemap, url('/')), {
      budget: 6,
      preferredLanguage: 'ru',
    });
    expect(lane).toHaveLength(6);
    expect(lane.some((candidate) => candidate.kind !== 'seo_landing')).toBe(true);
    expect(lane.some((candidate) => candidate.kind === 'seo_landing')).toBe(true);
  });
});
