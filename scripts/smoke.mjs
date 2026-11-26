import { execSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

/**
 * Checkpoint smoke test (TESTING.md § 5): the whole audit slice through the real worker
 * process — discovery, bounded crawl, selective render, template intelligence, bounded site
 * probes, findings, score, PDF and deletion of every transient audit artifact.
 *
 * Default target is a deterministic local fixture. Pass a URL to run it against a real
 * public site as part of closing a checkpoint.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerBundle = path.join(root, 'apps/worker/dist/worker.cjs');
const target = process.argv[2];

const checks = [];
const check = (name, condition, detail = '') => {
  checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : ` — ${detail}`}`);
};

if (!fs.existsSync(workerBundle)) {
  console.error('build the worker first: pnpm --filter @scanner/worker run build');
  process.exit(1);
}

const chromiumPids = () => {
  try {
    // The Playwright temp profile distinguishes a browser this run started from whatever
    // else on the machine is Chromium. The bracket keeps `pgrep` from matching the shell
    // that carries the pattern on its own command line.
    return execSync('pgrep -f "playwright_chromiumdev[_]profile" || true', { encoding: 'utf8' })
      .split('\n')
      .filter((line) => line.trim() !== '');
  } catch {
    return [];
  }
};

const canCheckChromiumPids = process.platform !== 'win32';
const chromiumBefore = canCheckChromiumPids ? chromiumPids() : [];

let fixtureServer = null;
let url = target;

if (url === undefined) {
  const html = (head, body) =>
    `<!doctype html><html lang="ru"><head><title>CP1</title>${head}</head><body>${body}</body></html>`;

  fixtureServer = http.createServer((req, res) => {
    const requestPath = (req.url ?? '/').split('?')[0];
    const origin = `http://127.0.0.1:${fixtureServer.address().port}`;

    if (requestPath === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`User-agent: *\nDisallow: /private\nSitemap: ${origin}/sitemap.xml\n`);
      return;
    }
    if (requestPath === '/sitemap.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(
        `<?xml version="1.0"?><urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/from-sitemap</loc></url></urlset>`,
      );
      return;
    }
    if (requestPath === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        html(
          `<link rel="canonical" href="${origin}/">`,
          '<h1>Главная</h1><p>Текст главной страницы для подсчёта символов.</p>' +
            '<a href="/a">Раздел</a><a href="/b">Ещё раздел</a><a href="/private">Закрыто</a><a href="/missing">Битая</a>' +
            '<a href="/post-a">Первая</a><a href="/post-b">Вторая</a><a href="/post-c">Третья</a>',
        ),
      );
      return;
    }
    // Three structurally identical article pages: enough for CLASSIFY to form a template
    // whose URL pattern is derived rather than guessed.
    if (/^\/(post-[abc])$/.test(requestPath)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        html(
          `<script type="application/ld+json">{"@type":"BlogPosting","headline":"${requestPath}"}</script>`,
          `<header><nav><ul><li><a href="/">Дом</a></li></ul></nav></header>` +
            `<main><article><h1>Статья ${requestPath}</h1>` +
            `<section><h2>Раздел</h2><p>Текст статьи.</p></section>` +
            `<section><h2>Ещё</h2><p>Ещё текст.</p></section>` +
            `<img src="/hero.png" alt="Иллюстрация"></article></main>` +
            `<footer><ul><li><a href="/a">Раздел</a></li></ul></footer>`,
        ),
      );
      return;
    }
    if (requestPath === '/a' || requestPath === '/b' || requestPath === '/from-sitemap') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html('', '<p>Одинаковый текст на нескольких страницах.</p>'));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end(html('', '<p>Нет такой страницы</p>'));
  });

  await new Promise((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${fixtureServer.address().port}/`;
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-smoke-'));
const resultDir = path.join(dataDir, 'result');
const args = [workerBundle, '--data-dir', dataDir, '--result-dir', resultDir];
if (fixtureServer !== null) args.push('--allow-private-targets');

const startWorker = () => {
  const env = { ...process.env };
  if (fixtureServer !== null) {
    env.SCANNER_NO_DOTENV = '1';
    delete env.OPENROUTER_API_KEY;
    delete env.YANDEX_SEARCH_API_KEY;
    delete env.YANDEX_FOLDER_ID;
    delete env.CRUX_API_KEY;
  }
  const child = spawn(process.execPath, args, { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = new Map();
  const events = [];
  let nextId = 1;

  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    if (typeof message.id === 'string') {
      const resolver = pending.get(message.id);
      pending.delete(message.id);
      resolver?.(message);
      return;
    }
    events.push(message);
  });

  const call = (method, params = {}) => {
    const id = String(nextId++);
    return new Promise((resolve, reject) => {
      pending.set(id, (message) => (message.ok ? resolve(message.result) : reject(message.error)));
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  };

  return { child, call, events };
};

const first = startWorker();
await new Promise((resolve) => setTimeout(resolve, 500));

const startedAt = Date.now();
const outcome = await first.call('audit.run', { url });
const durationMs = Date.now() - startedAt;
const result = outcome.result;
const technical = result.technical.data;
const progressEvents = first.events.filter((event) => event.event === 'audit:progress');

console.log(
  `\ntarget: ${url}\nstatus: ${result.metadata.status}\nduration: ${Math.round(durationMs / 1000)}s\n`,
);

check(
  'audit finished with a usable status',
  result.metadata.status === 'COMPLETED' || result.metadata.status === 'PARTIAL',
  result.metadata.status,
);
check('progress reported', progressEvents.length > 4, `${progressEvents.length} events`);
check('progress reached 100%', progressEvents.at(-1)?.payload.percent === 100);
check(
  'crawled more than the entry URL',
  result.page_inventory.pages.length > 1,
  `${result.page_inventory.pages.length} pages`,
);
check('technical section analyzed', technical !== null, result.technical.status);
check('robots.txt inspected', technical?.robots.url !== undefined, technical?.robots.url ?? '-');
check(
  'sitemap discovery ran',
  (technical?.sitemaps.documents.length ?? 0) > 0,
  `${technical?.sitemaps.total_urls ?? 0} URL`,
);
check(
  'internal link graph built',
  (technical?.link_graph.internal_links_total ?? 0) > 0,
  `${technical?.link_graph.internal_links_total ?? 0} links`,
);
check(
  'crawl depth computed',
  Object.keys(technical?.link_graph.depth_histogram ?? {}).length > 0,
  JSON.stringify(technical?.link_graph.depth_histogram ?? {}),
);
check(
  'indexability computed',
  (technical?.indexability.indexable ?? 0) + (technical?.indexability.noindex ?? 0) > 0,
  `${technical?.indexability.indexable ?? 0} indexable`,
);
check('findings produced', result.findings.length > 0, `${result.findings.length} findings`);

const evidenceIds = new Set(result.evidence.map((item) => item.id));
check(
  'every finding resolves to evidence',
  result.findings.every(
    (finding) =>
      finding.evidence_ids.every((id) => evidenceIds.has(id)) &&
      finding.facts.every((fact) => fact.evidence_ids.length > 0),
  ),
);
check(
  'evidence covers robots, sitemap and page fields',
  ['robots', 'sitemap', 'http_observation', 'extracted_field'].every((type) =>
    result.evidence.some((item) => item.type === type),
  ),
);
check(
  'render sample attempted',
  technical?.render.selected !== undefined,
  `selected ${technical?.render.selected ?? 0}, rendered ${technical?.render.rendered ?? 0}`,
);
// CURRENT_STAGE_IDS in packages/config/src/stages.ts. Kept as a literal because this script
// runs against the built worker bundle and does not load the workspace's TypeScript.
check(
  'all current stage records returned with the run',
  outcome.stages.length === 24,
  outcome.stages.map((stage) => `${stage.stage}:${stage.status}`).join(' '),
);

// ── CP2 ─────────────────────────────────────────────────────────────────────
const site = result.site_intelligence.data;

check('site intelligence produced', site !== null, result.site_intelligence.status);
check(
  'pages grouped into templates',
  (site?.templates.length ?? 0) > 0,
  `${site?.templates.length ?? 0} templates`,
);
check(
  'template URL patterns derived from the cluster',
  site?.templates.some((template) =>
    template.url_patterns.some((pattern) => pattern.includes('*')),
  ) ?? false,
  site?.templates.map((template) => template.url_patterns.join(',')).join(' | ') ?? '-',
);
check(
  'every crawled HTML page has a template and a page type',
  result.page_inventory.pages
    .filter((page) => page.raw !== null)
    .every((page) => page.template_id !== null && page.page_type !== undefined),
);
check(
  'home page classified deterministically',
  result.page_inventory.pages.find((page) => page.normalized_url === result.target.normalized_url)
    ?.page_type === 'home',
);
check(
  'observed and discovered coverage are separate numbers',
  site !== null && site.coverage.discovered >= site.coverage.observed,
  `observed ${site?.coverage.observed ?? 0} of discovered ${site?.coverage.discovered ?? 0}`,
);
check(
  'findings carry a template breakdown',
  result.findings.some((finding) => finding.template_breakdown.length > 0),
);
check(
  'algorithm versions recorded',
  site?.fingerprint_version === 'fingerprint@1' && site?.classification_version === 'classify@2',
  `${site?.fingerprint_version ?? '-'} / ${site?.classification_version ?? '-'}`,
);
check(
  'host variants checked under budget',
  technical?.host.checked === true,
  `${technical?.host.variants.length ?? 0} variants, canonical ${technical?.host.canonical_host ?? '-'}`,
);
check(
  'TLS observed or honestly unknown',
  technical?.tls.checked === true,
  technical?.tls.error_code ?? `valid=${technical?.tls.valid}`,
);
check(
  'external links stayed within budget',
  (technical?.external_links.checked ?? 0) <= (technical?.external_links.budget ?? 0),
  `${technical?.external_links.checked ?? 0} / ${technical?.external_links.budget ?? 0}`,
);
check(
  'domain age reported as unknown rather than guessed',
  technical?.domain.checked === false && technical?.domain.age_days === null,
  technical?.domain.reason_code ?? '-',
);
check(
  'technical health score is versioned',
  result.scores.version === 'technical-health@3' &&
    typeof result.scores.axes.technical?.value === 'number',
  `${result.scores.axes.technical?.value ?? '-'} (${result.scores.version})`,
);
check(
  'score explains itself',
  (result.scores.axes.technical?.contributions.length ?? 0) > 0 ||
    result.scores.axes.technical?.value === 100,
  `${result.scores.axes.technical?.contributions.length ?? 0} contributions`,
);

check(
  'no audit JSON, screenshots or stage outputs retained',
  !fs.existsSync(path.join(dataDir, 'audits')),
);
check(
  'PDF produced',
  outcome.pdfPath !== null && fs.existsSync(outcome.pdfPath),
  outcome.pdfPath ?? '-',
);
check('PDF is in result/', path.dirname(outcome.pdfPath ?? '') === resultDir);

if (outcome.pdfPath !== null && fs.existsSync(outcome.pdfPath)) {
  const bytes = fs.readFileSync(outcome.pdfPath);
  const text = bytes.toString('latin1');
  check('PDF header is valid', bytes.subarray(0, 5).toString('latin1') === '%PDF-');
  check('PDF is terminated', bytes.subarray(-2048).toString('latin1').includes('%%EOF'));
  check(
    'PDF has several pages',
    (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length > 1,
    `${(text.match(/\/Type\s*\/Page[^s]/g) ?? []).length} pages`,
  );
}

first.child.kill();
await new Promise((resolve) => setTimeout(resolve, 500));

if (fixtureServer !== null) {
  await new Promise((resolve) => fixtureServer.close(resolve));
  fixtureServer = null;
}

// The target is now unreachable on purpose: only the generated PDF remains available.
const second = startWorker();
await new Promise((resolve) => setTimeout(resolve, 500));

const reexportPath = path.join(dataDir, 'reexport.pdf');
const reexported = await second.call('report.export', {
  auditId: outcome.auditId,
  destinationPath: reexportPath,
});
check(
  'PDF copies with the target offline and no audit history',
  fs.existsSync(reexported.pdfPath),
  reexported.pdfPath,
);
await second.call('audit.list').then(
  () => check('history API removed', false),
  () => check('history API removed', true),
);

second.child.kill();

// Chromium exits asynchronously after the worker dies, so this polls instead of sampling
// once: a single sample would report a browser that is already on its way out.
let leaked = [];
for (let attempt = 0; canCheckChromiumPids && attempt < 60; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  leaked = chromiumPids().filter((pid) => !chromiumBefore.includes(pid));
  if (leaked.length === 0) break;
}
const describe = (pids) => {
  if (pids.length === 0) return '';
  try {
    return execSync(`ps -o pid=,cmd= -p ${pids.join(',')} | cut -c1-120`, { encoding: 'utf8' })
      .trim()
      .replace(/\n/g, ' | ');
  } catch {
    return pids.join(' ');
  }
};
if (canCheckChromiumPids) {
  check('no orphan Chromium process left behind', leaked.length === 0, describe(leaked));
} else {
  console.log('SKIP  orphan Chromium process check requires pgrep');
}

const failed = checks.filter((entry) => !entry.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
console.log(`artifacts: ${dataDir}`);
console.log(`pdf: ${outcome.pdfPath ?? '-'}`);

if (failed.length > 0) process.exit(1);
