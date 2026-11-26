import fs from 'node:fs';
import { createLogger } from '@scanner/shared';
import { createRuntime } from './composition.js';
import { resolveSearchSettings } from './searchSession.js';

async function main(): Promise<void> {
  const url = process.argv[2];
  if (url === undefined || url.startsWith('-')) {
    process.stderr.write('usage: pnpm worker:audit <url> [--region <id>]\n');
    process.exit(2);
  }

  const runtime = createRuntime({
    logger: createLogger({ base: { component: 'cli' } }),
    allowPrivateTargets: process.argv.includes('--allow-private-targets'),
  });
  try {
    const regionIndex = process.argv.indexOf('--region');
    const regionId = regionIndex === -1 ? undefined : process.argv[regionIndex + 1];
    const outcome = await runtime.core.runAudit({
      inputUrl: url,
      ...(regionId === undefined ? {} : { searchSettings: resolveSearchSettings({ regionId }) }),
      onProgress: (event) => {
        process.stderr.write(
          `[${String(event.percent).padStart(3)}%] ${event.stage ?? '-'} ${event.labelCode}\n`,
        );
      },
    });
    process.stdout.write(`${outcome.pdfPath ?? '-'}\n`);
  } finally {
    runtime.auditDb.exec('DELETE FROM provider_cache; DELETE FROM audits;');
    fs.rmSync(runtime.transientDir, { recursive: true, force: true });
    runtime.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
