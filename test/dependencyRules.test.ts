import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const violation = path.join(root, 'packages/analyzers/src/__dependency_rule_probe__.ts');

const schemaSrc = path.join(root, 'packages/report-schema/src');
const schemaBarrel = path.join(schemaSrc, 'index.ts');
const schemaProbe = path.join(schemaSrc, '__browser_safety_probe__.ts');

const cruise = (): { status: number; output: string } => {
  try {
    const output = execFileSync(
      process.execPath,
      [path.join(root, 'node_modules/dependency-cruiser/bin/dependency-cruise.mjs'), 'packages', 'apps', '--config', '.dependency-cruiser.cjs'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { status: 0, output };
  } catch (error) {
    const failure = error as { status: number; stdout: string; stderr: string };
    return { status: failure.status, output: `${failure.stdout}${failure.stderr}` };
  }
};

afterEach(() => fs.rmSync(violation, { force: true }));

/**
 * Puts a Node built-in behind the `@scanner/report-schema` barrel, two packages away from the
 * frontend entry point: the leak this guards against is always transitive, so a probe that
 * apps/desktop imports directly would prove nothing.
 */
const withNodeImportBehindReportSchema = (assert: (result: ReturnType<typeof cruise>) => void) => {
  const barrel = fs.readFileSync(schemaBarrel, 'utf8');
  fs.writeFileSync(
    schemaProbe,
    "import { createHash } from 'node:crypto';\nexport const probe = createHash;\n",
  );
  fs.writeFileSync(schemaBarrel, `${barrel}export * from './__browser_safety_probe__.js';\n`);
  try {
    assert(cruise());
  } finally {
    fs.writeFileSync(schemaBarrel, barrel);
    fs.rmSync(schemaProbe, { force: true });
  }
};

describe('dependency direction rules', () => {
  it('passes on the current graph', () => {
    expect(cruise().status).toBe(0);
  });

  it('fails when an analyzer reaches for the network', () => {
    fs.writeFileSync(violation, "import http from 'node:http';\nexport const probe = http;\n");

    const result = cruise();
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('analyzers-are-pure');
  });

  it('fails when a Node built-in becomes reachable from the desktop bundle', () => {
    withNodeImportBehindReportSchema((result) => {
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('frontend-must-stay-browser-safe');
      expect(result.output).toContain('packages/report-schema/src/index.ts');
    });
  });

  it('fails on an import that crosses a package boundary without declaring it', () => {
    fs.writeFileSync(
      violation,
      "import { buildReportViewModel } from '@scanner/report-renderer';\nexport const probe = buildReportViewModel;\n",
    );

    const result = cruise();
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('no-unresolvable');
  });
});
