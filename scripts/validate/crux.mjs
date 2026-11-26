import { announce, parseArgs, present, say, stopUnlessLive } from './lib.mjs';
import { loadCredentials } from './credentials.mjs';

/**
 * R9 field half, in isolation: one URL, one form factor, one call to the Chrome UX Report.
 *
 * What this validates that a fixture cannot: whether the key we hold is accepted, whether the
 * URL we ask about has enough traffic to have a record at all, and whether the four states the
 * code distinguishes are really four different HTTP answers. That last one is the point —
 * "CrUX has no data for this URL" and "the key is refused" are the same absence of numbers,
 * and only a live response proves the app tells them apart.
 *
 * No audit is constructed here, and no lab measurement runs. This command talks to one
 * endpoint and does nothing else.
 */
const ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';

const options = parseArgs(process.argv.slice(2));
if (options.live) loadCredentials();

const credentials = [present('CRUX_API_KEY')];
const target = options.url ?? 'https://www.wikipedia.org/';
const formFactor = options.formFactor ?? 'PHONE';

announce({
  name: `R9 CrUX field (${target}, ${formFactor})`,
  endpoints: [`POST ${ENDPOINT}`],
  cost: 'бесплатно, но квота на ключ (по умолчанию 150 запросов в минуту)',
  writes: 'нет — только чтение',
  credentials,
});

say('Проверяемые различия:');
say('  - 200 с записью -> поле измерено');
say('  - 404 -> данных нет (мало трафика). Это НЕ отказ провайдера');
say('  - 401/403 -> ключ отклонён или не включён API. Это отказ, а не отсутствие данных');
say('  - 429 -> исчерпана квота. Отдельное состояние, не путать с двумя предыдущими');
say('');

const missing = credentials.filter((entry) => !entry.present).map((entry) => entry.name);
if (stopUnlessLive({ live: options.live, missing })) process.exit(0);

const response = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': process.env.CRUX_API_KEY },
  body: JSON.stringify({ url: target, formFactor }),
});
const body = await response.json().catch(() => null);

/** The verdict the app would reach, stated next to the status that produced it. */
const verdict =
  response.status === 200
    ? 'measured'
    : response.status === 404
      ? 'no_data'
      : response.status === 429
        ? 'quota_exceeded'
        : response.status === 401 || response.status === 403
          ? 'key_rejected'
          : 'provider_error';

say(`HTTP ${response.status} -> ${verdict}`);

const record = body?.record ?? null;
if (record !== null) {
  say(`form factor: ${record.key?.formFactor ?? 'ALL'}`);
  say(`period: ${JSON.stringify(record.collectionPeriod ?? null)}`);
  say(`metrics: ${Object.keys(record.metrics ?? {}).join(', ')}`);
}
