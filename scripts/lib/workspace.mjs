import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const relative = (target) => path.relative(root, target);

/**
 * Carries a remedy the developer can copy-paste. Everything the launcher scripts throw is a
 * SetupError, so `main()` can print an actionable message instead of a Node stack trace.
 */
export class SetupError extends Error {
  constructor(message, remedy = null) {
    super(message);
    this.name = 'SetupError';
    this.remedy = remedy;
  }
}

export const run = (command, args, { env = {}, cwd = root } = {}) => {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  });

  if (result.error !== undefined) {
    throw new SetupError(
      `${command} could not be started: ${result.error.message}`,
      `Check that ${command} is installed and on PATH.`,
    );
  }
  if (result.status !== 0) {
    throw new SetupError(`${command} ${args.join(' ')} failed (exit ${result.status ?? 'signal'})`);
  }
};

export const capture = (command, args, { cwd = root } = {}) => {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (result.error !== undefined || result.status !== 0) return null;
  return result.stdout.trim();
};

export const step = (message) => console.log(`▶ ${message}`);
export const done = (message) => console.log(`  ${message}`);

export const main = async (task) => {
  try {
    await task();
  } catch (error) {
    if (error instanceof SetupError) {
      console.error(`\n✖ ${error.message}`);
      if (error.remedy !== null) {
        console.error(`\n${error.remedy}\n`);
      }
      process.exit(1);
    }
    throw error;
  }
};
