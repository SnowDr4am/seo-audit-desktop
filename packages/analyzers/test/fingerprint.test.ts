import { describe, expect, it } from 'vitest';
import { extractFromHtml } from '../src/html/extract.js';
import { fingerprintPage, structuralSignature } from '../src/site/fingerprint.js';

const article = (title: string, body: string, extra = ''): string => `<!doctype html>
<html lang="ru"><head>
  <title>${title}</title>
  <meta name="description" content="${title} — описание">
  <link rel="canonical" href="https://example.com/blog/${title}">
  <meta property="og:title" content="${title}">
  <script type="application/ld+json">{"@type":"BlogPosting","headline":"${title}"}</script>
</head><body>
  <header class="site-header"><nav class="site-nav"><ul><li><a href="/">Дом</a></li></ul></nav></header>
  <main class="article-main">
    <article class="article-body">
      <h1>${title}</h1>
      <section class="article-section"><h2>Раздел</h2><p>${body}</p></section>
      <section class="article-section"><h2>Ещё раздел</h2><p>${body}</p></section>
      ${extra}
    </article>
  </main>
  <footer class="site-footer"><ul><li><a href="/terms">Условия</a></li></ul></footer>
</body></html>`;

const product = (name: string): string => `<!doctype html>
<html lang="ru"><head>
  <title>${name}</title>
  <link rel="canonical" href="https://example.com/p/${name}">
  <script type="application/ld+json">{"@type":"Product","name":"${name}"}</script>
</head><body>
  <header class="site-header"><nav class="site-nav"><ul><li><a href="/">Дом</a></li></ul></nav></header>
  <main class="product-main">
    <figure class="product-gallery"><img src="/${name}.jpg" alt="${name}" width="400" height="400"></figure>
    <h1>${name}</h1>
    <table class="product-specs"><tr><td>Цена</td></tr></table>
  </main>
  <footer class="site-footer"><ul><li><a href="/terms">Условия</a></li></ul></footer>
</body></html>`;

const fingerprintOfHtml = (html: string): string =>
  fingerprintPage(extractFromHtml(html)).fingerprint;

describe('template fingerprint', () => {
  it('is stable for the same document', () => {
    const html = article('Первая статья', 'Текст статьи.');
    expect(fingerprintOfHtml(html)).toBe(fingerprintOfHtml(html));
  });

  it('ignores the content of a page and keeps its structure', () => {
    const first = fingerprintOfHtml(article('Первая статья', 'Совершенно один текст.'));
    const second = fingerprintOfHtml(
      article('Другая статья про другое', 'Абсолютно другой текст, длиннее и о другом.'),
    );
    expect(first).toBe(second);
  });

  it('ignores how many times a repeated block occurs', () => {
    const short = article('Статья', 'Текст.');
    const long = article(
      'Статья',
      'Текст.',
      '<section class="article-section"><h2>Третий</h2><p>Ещё</p></section>'.repeat(12),
    );
    expect(fingerprintOfHtml(short)).toBe(fingerprintOfHtml(long));
  });

  it('separates genuinely different templates', () => {
    expect(fingerprintOfHtml(article('Статья', 'Текст.'))).not.toBe(
      fingerprintOfHtml(product('Товар')),
    );
  });

  it('records the algorithm version in the signature', () => {
    const signature = structuralSignature(extractFromHtml(article('Статья', 'Текст.')));
    expect(signature.version).toBe('fingerprint@1');
    expect(signature.schema).toEqual(['BlogPosting']);
    expect(signature.meta).toContain('canonical');
  });

  it('keeps no page text in the signature', () => {
    const signature = structuralSignature(
      extractFromHtml(article('Совершенно уникальный заголовок', 'Уникальное тело статьи.')),
    );
    const serialized = JSON.stringify(signature);
    expect(serialized).not.toContain('Совершенно уникальный заголовок');
    expect(serialized).not.toContain('Уникальное тело статьи');
  });
});
