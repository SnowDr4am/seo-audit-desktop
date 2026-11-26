/**
 * Node built-ins as dependency-cruiser names them: bare or `node:`-prefixed, and left unanchored
 * at the end so submodules (`node:stream/promises`) match too. A `reachable` rule cannot filter
 * on `dependencyTypes`, so the module names are matched directly; everything from npm resolves
 * to a `node_modules/…` path and can never collide with these.
 */
const NODE_BUILTIN =
  '^(node:)?(assert|async_hooks|buffer|child_process|cluster|console|constants|crypto|dgram' +
  '|diagnostics_channel|dns|domain|events|fs|http|http2|https|inspector|module|net|os|path' +
  '|perf_hooks|process|punycode|querystring|readline|repl|stream|string_decoder|sys|timers' +
  '|tls|trace_events|tty|url|util|v8|vm|wasi|worker_threads|zlib)';

/**
 * ARCHITECTURE.md § 3: arrows point down only. These rules are what makes the boundary
 * a build failure instead of a review comment (ADR-0002).
 */
const forbidden = [
  {
    name: 'no-circular',
    severity: 'error',
    comment: 'A cycle between packages means the layering has been lost.',
    from: {},
    to: { circular: true },
  },
  {
    name: 'no-unresolvable',
    severity: 'error',
    comment:
      'An import that pnpm cannot resolve means the package boundary was crossed without ' +
      'declaring the dependency — which is exactly the boundary this graph protects.',
    from: {},
    to: { couldNotResolve: true },
  },
  {
    name: 'core-must-not-know-providers',
    severity: 'error',
    comment:
      'audit-core imports provider contracts from shared; implementations are bound in apps/worker.',
    from: { path: '^packages/audit-core' },
    to: { path: '^packages/(providers|report-renderer)' },
  },
  {
    name: 'analyzers-are-pure',
    severity: 'error',
    comment: 'Analyzers are pure functions over a snapshot: no network, no crawler.',
    from: { path: '^packages/analyzers' },
    to: { path: '^(packages/(crawler|providers|persistence)|(node:)?(http|https|dns|net)$)' },
  },
  {
    name: 'ui-has-no-seo-logic',
    severity: 'error',
    comment: 'The desktop UI renders results; it does not crawl, analyze or call providers.',
    from: { path: '^apps/desktop' },
    to: { path: '^packages/(crawler|analyzers|providers|audit-core|persistence)' },
  },
  {
    name: 'renderer-works-from-audit-result',
    severity: 'error',
    comment: 'report-renderer consumes an AuditResult, never the pipeline that produced it.',
    from: { path: '^packages/report-renderer' },
    to: { path: '^packages/(audit-core|crawler|analyzers|persistence)' },
  },
  {
    name: 'frontend-must-stay-browser-safe',
    severity: 'error',
    comment:
      'apps/desktop is bundled for a WebView, so no module it can reach may pull in a Node ' +
      'built-in. Browser-safe entry points (@scanner/shared/browser) exist for exactly this; ' +
      'reaching past them turns into a Vite build failure instead of a review comment.',
    from: { path: '^apps/desktop/src/' },
    to: { path: NODE_BUILTIN, reachable: true },
  },
  {
    name: 'apps-are-leaves',
    severity: 'error',
    comment: 'No package may depend on an application.',
    from: { path: '^packages/' },
    to: { path: '^apps/' },
  },
  {
    name: 'shared-depends-on-nothing-local',
    severity: 'error',
    comment: 'shared is the bottom of the graph.',
    from: { path: '^packages/shared' },
    to: { path: '^(packages/(?!shared)|apps/)' },
  },
];

module.exports = {
  forbidden,
  options: {
    doNotFollow: { path: 'node_modules' },
    // `src-tauri/resources` is the staged worker bundle, not source: it is a Node artefact
    // that would otherwise look like frontend code sitting under apps/desktop.
    exclude: {
      path: '(^|/)(dist|node_modules|target|test)(/|$)|^apps/desktop/src-tauri/resources/',
    },
    // Deliberately no tsConfig: the workspace uses no path aliases, and picking up
    // `jsx: react-jsx` would make every module look like it imports react/jsx-runtime.
    combinedDependencies: true,
    preserveSymlinks: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'default'],
      // Workspace packages export TypeScript sources directly, and pnpm links them through
      // node_modules symlinks: without both settings every cross-package import would look
      // like an unresolvable external and the layering rules would silently never fire.
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
    },
  },
};
