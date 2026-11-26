import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractFromHtml } from '../src/html/extract.js';

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../fixtures/sites/cp0-basic',
);

describe('extractFromHtml', () => {
  it('matches the golden fixture', () => {
    const html = readFileSync(path.join(fixturesDir, 'index.html'), 'utf8');
    const expected = JSON.parse(readFileSync(path.join(fixturesDir, 'expected.json'), 'utf8')) as {
      title: string;
      h1: string;
      h1_count: number;
      visible_text: string;
      text_chars: number;
    };

    const result = extractFromHtml(html);

    expect(result.title).toBe(expected.title);
    expect(result.h1).toBe(expected.h1);
    expect(result.h1Count).toBe(expected.h1_count);
    expect(result.visibleText).toBe(expected.visible_text);
    expect(result.textChars).toBe(expected.text_chars);
  });

  it('collapses whitespace inside the title', () => {
    expect(extractFromHtml('<title>  a\n   b  </title>').title).toBe('a b');
  });

  it('reports a missing title and h1 as null instead of an empty string', () => {
    const result = extractFromHtml('<html><body><p>x</p></body></html>');
    expect(result.title).toBeNull();
    expect(result.h1).toBeNull();
    expect(result.h1Count).toBe(0);
  });

  it('skips the first empty h1 and takes the first one carrying text', () => {
    const result = extractFromHtml('<h1>  </h1><h1>Настоящий</h1><h1>Второй</h1>');
    expect(result.h1).toBe('Настоящий');
    expect(result.h1Count).toBe(3);
  });

  it('does not count script, style, noscript or template content as visible text', () => {
    const result = extractFromHtml(
      '<style>a{}</style><script>var x=1</script><noscript>no</noscript><template>t</template><p>ok</p>',
    );
    expect(result.visibleText).toBe('ok');
  });
});
