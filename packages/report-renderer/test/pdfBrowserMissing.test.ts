import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { createPdfReportRenderer } from '../src/pdf.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-pdf-missing-'));

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

// A separate file on purpose: `PLAYWRIGHT_BROWSERS_PATH` is read once per process when
// playwright-core loads, so a missing-browser case cannot share a process with a working one.
describe('PDF rendering without an installed browser', () => {
  it('fails with an actionable error instead of a raw launch stack', async () => {
    const renderer = createPdfReportRenderer({ browsersDir: path.join(outDir, 'no-browsers') });

    await expect(
      renderer.renderPdfFor({
        result: minimalAuditResult(),
        destinationPath: path.join(outDir, 'unused.pdf'),
      }),
    ).rejects.toMatchObject({ code: 'BROWSER_UNAVAILABLE' });
  });
});
