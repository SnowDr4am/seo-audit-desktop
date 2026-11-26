import { describe, expect, it } from 'vitest';
import { labelForTemplate } from '../src/site/urlPattern.js';

const urls = (paths: string[]): string[] => paths.map((path) => `https://demo.example${path}`);

describe('template label', () => {
  /**
   * The audit of 16 September named a template `/en/*` whose nine of eleven URLs were `/ru/*`,
   * because the shortest pattern won. A developer handed «шаблон /en/*» opens the English pages
   * and finds nothing (review § 4.5).
   */
  it('names a template after the URL family most of it belongs to', () => {
    const patterns = ['/en/*', '/ru/*'];
    const label = labelForTemplate(
      patterns,
      urls([
        '/en/photo-editing-ai',
        '/en/ai-photoshoot',
        '/ru/obrabotka-foto',
        '/ru/restavraciya-foto',
        '/ru/uluchshit-kachestvo',
        '/ru/ozhivit-foto',
        '/ru/nejroset-dlya-foto',
        '/ru/ai-fotosessiya',
        '/ru/animate-photo',
        '/ru/foto-v-video',
        '/ru/staroe-foto',
      ]),
    );
    expect(label).toBe('/ru/*');
  });

  it('names both families when the template is genuinely split between them', () => {
    const label = labelForTemplate(['/en/*', '/ru/*'], urls(['/en/a', '/en/b', '/ru/c', '/ru/d']));
    expect(label).toBe('/en/* + /ru/*');
  });

  it('does not join two literal addresses into a template name', () => {
    // A two-page template whose patterns are both literal paths has no family to name; the
    // report numbers it instead, which is shorter than a list of its own URLs.
    expect(
      labelForTemplate(
        ['/blog/avatar-bez-lica', '/en/blog/avatars-without-a-face'],
        urls(['/blog/avatar-bez-lica', '/en/blog/avatars-without-a-face']),
      ),
    ).toBe('/blog/avatar-bez-lica');
  });

  it('falls back to the pattern when no URL of the template is known', () => {
    expect(labelForTemplate(['/preset/*'], [])).toBe('/preset/*');
    expect(labelForTemplate([], [])).toBe('/');
  });

  it('keeps a single-family template on its own name', () => {
    expect(labelForTemplate(['/preset/*'], urls(['/preset/a', '/preset/b']))).toBe('/preset/*');
  });
});
