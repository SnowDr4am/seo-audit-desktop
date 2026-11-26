import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib.mjs';
import { loadCredentials } from './credentials.mjs';

const require = createRequire(new URL('../../apps/worker/package.json', import.meta.url));
const { build } = require('esbuild');
const cache = path.join(ROOT, '.scanner/cache');
fs.mkdirSync(cache, { recursive: true });
const runner = path.join(cache, 'llm-health.cjs');
await build({
  entryPoints: [path.join(ROOT, 'apps/worker/src/llmHealth.ts')],
  outfile: runner,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  logLevel: 'silent',
});
const { createLlmHealth, llmCatalogue } = require(runner);
if (!process.argv.includes('--live')) {
  console.log('Models:', llmCatalogue.models.map((m) => m.modelId).join(', '));
  console.log(
    'Add --live for one small paid OpenRouter request per model, using the saved app key.',
  );
} else {
  loadCredentials();
  if (!process.env.OPENROUTER_API_KEY?.trim())
    throw new Error('Save the OpenRouter key in Settings first.');
  const logger = {
    debug() {},
    info() {},
    warn() {},
    error() {},
    child() {
      return this;
    },
  };
  const diagnostics = new Map();
  const service = createLlmHealth({
    apiKey: process.env.OPENROUTER_API_KEY,
    logger,
    fetchImpl: async (url, init) => {
      const modelId = JSON.parse(init.body).model;
      let response;
      try {
        response = await fetch(url, init);
      } catch (error) {
        diagnostics.set(modelId, { networkCode: error.cause?.code ?? error.name });
        throw error;
      }
      const body = await response
        .clone()
        .json()
        .catch(() => null);
      // Diagnostic metadata only: never log headers, prompts or generated content.
      diagnostics.set(modelId, {
        httpStatus: response.status,
        providerCode: body?.code ?? null,
        providerMessage: typeof body?.msg === 'string' ? body.msg : (body?.error?.message ?? null),
      });
      return response;
    },
  });
  const results = [];
  for (const { modelId } of llmCatalogue.models) {
    const started = Date.now();
    const result = await service.check(modelId);
    console.log(
      JSON.stringify({ ...result, ...diagnostics.get(modelId), durationMs: Date.now() - started })
        .split(process.env.OPENROUTER_API_KEY)
        .join('[redacted]'),
    );
    results.push(result);
  }
  if (results.some((r) => !r.available)) process.exitCode = 1;
}
