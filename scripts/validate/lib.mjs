import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Shared machinery for the live validation commands.
 *
 * These are the only commands in the repository that may talk to a real provider account, and
 * they exist because a parser contract built on fixtures can only prove that we read what we
 * *believe* the API answers. They are deliberately not tests: `pnpm test` must stay free, and
 * a validation run costs quota, touches somebody's account, and cannot be deterministic.
 *
 * Three rules hold in every command here:
 *
 * 1. Nothing goes out without `--live`. A bare invocation is a dry run that prints the exact
 *    endpoints it *would* call and stops.
 * 2. One provider per command, and nothing else is constructed. A Search Console check does
 *    not build a SERP session; a CrUX check does not run an audit. The point is to isolate
 *    one API, and a command that quietly warmed up a paid stage would defeat it.
 * 3. No secret reaches the output. Credentials are reported as present or absent; responses
 *    are sanitized before they are written.
 */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const say = (message) => process.stdout.write(`${message}\n`);

/**
 * The contract the operator sees before anything happens: which endpoints, whether they cost
 * money, and what the run will change. Printed in dry run and in live run alike — a live run
 * that did not say what it was about to do would be the thing this harness exists to prevent.
 */
export function announce({ name, endpoints, cost, credentials, writes }) {
  say('');
  say(`=== Live validation: ${name} ===`);
  say('');
  say('Внешние вызовы:');
  for (const endpoint of endpoints) say(`  - ${endpoint}`);
  say(`Стоимость: ${cost}`);
  say(`Изменения на стороне провайдера: ${writes}`);
  say('');
  say('Требуемые креденшелы:');
  for (const entry of credentials) {
    say(`  - ${entry.name}: ${entry.present ? 'задан' : 'НЕ ЗАДАН'}`);
  }
  say('');
}

const valueOf = (argv, flag) => {
  const index = argv.indexOf(flag);
  return index === -1 ? null : (argv[index + 1] ?? null);
};

export const parseArgs = (argv) => ({
  live: argv.includes('--live'),
  url: valueOf(argv, '--url'),
  formFactor: valueOf(argv, '--form-factor'),
});

/**
 * A dry run ends here. It is the default because the alternative — live by default with an
 * opt-out — puts one forgotten flag between a developer and somebody's quota.
 */
export function stopUnlessLive({ live, missing }) {
  if (missing.length > 0) {
    say(`Не хватает креденшелов: ${missing.join(', ')}`);
    say('Добавьте их во вкладке «Настройки» или экспортируйте переменные окружения и повторите.');
    return true;
  }
  if (!live) {
    say('Сухой прогон: ни один запрос не отправлен. Добавьте --live, чтобы выполнить.');
    return true;
  }
  return false;
}

export const present = (name) => {
  const value = process.env[name];
  return { name, present: typeof value === 'string' && value.trim() !== '' };
};
