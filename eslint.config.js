import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Direct network calls bypass the SSRF pipeline — SECURITY.md § 2. */
const noDirectFetch = {
  'no-restricted-globals': [
    'error',
    { name: 'fetch', message: 'Use safeFetch from @scanner/shared/net instead of global fetch.' },
  ],
  'no-restricted-imports': [
    'error',
    {
      paths: [
        { name: 'undici', message: 'Use safeFetch from @scanner/shared/net.' },
        { name: 'node-fetch', message: 'Use safeFetch from @scanner/shared/net.' },
        { name: 'axios', message: 'Use safeFetch from @scanner/shared/net.' },
      ],
    },
  ],
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/target/**',
      'apps/desktop/src-tauri/**',
      'fixtures/**',
      '.scanner/**',
    ],
  },
  js.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      ...noDirectFetch,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    // The only module allowed to speak HTTP directly: it *is* the guarded entry point.
    files: ['packages/shared/src/net/**'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-imports': 'off' },
  },
  {
    /*
     * The provider transport. `safeFetch` guards *targets a user chose* — it resolves and
     * pins an address, refuses private ranges and only does GET. Provider endpoints are the
     * opposite case: a fixed, code-owned allowlist (`PROVIDER_HOST_ALLOWLIST`) reached with
     * POST, a JSON body and an auth header, none of which safeFetch can express. The
     * allowlist is asserted on every call, so no user input can become a provider URL.
     */
    files: ['packages/providers/src/http.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    // Talks to the page's own origin only (apps/local-server), never to a target a user chose.
    files: ['apps/desktop/src/lib/httpTransport.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['**/test/**', 'scripts/**'],
    rules: { 'no-console': 'off', 'no-restricted-globals': 'off' },
  },
);
