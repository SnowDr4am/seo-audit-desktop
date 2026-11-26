/**
 * The subset of `@scanner/shared` that a browser bundle may reach. Nothing exported from here
 * — transitively — is allowed to import a Node built-in: the desktop UI is bundled for a
 * WebView, and `@scanner/report-schema` depends on this entry point so it can stay bundleable
 * (ARCHITECTURE.md § 3). The Node-only surface (paths, ulid, net, logging) lives in `.`.
 */
export * from './errors.js';
export * from './ids/pattern.js';
export * from './time.js';
export * from './retry.js';
export * from './contracts/index.js';
