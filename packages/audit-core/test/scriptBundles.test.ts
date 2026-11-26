import { describe, expect, it } from 'vitest';
import { extractFromHtml, type HtmlExtraction } from '@scanner/analyzers';
import { probeScriptBundles, type ScriptFetcher } from '../src/stages/scriptBundles.js';

const SITE = 'https://lumee.example';
const SEED = `${SITE}/`;

const shell = (scripts: string): HtmlExtraction =>
  extractFromHtml(`<html><head>${scripts}</head><body><div id="root"></div></body></html>`);

const fetcherOf =
  (
    files: Record<string, string | { status: number } | Error>,
    requested: string[] = [],
  ): ScriptFetcher =>
  async (url) => {
    requested.push(url);
    const file = files[url];
    if (file instanceof Error) throw file;
    if (file === undefined) return { status: 404, finalUrl: url, body: '', truncated: false };
    if (typeof file !== 'string')
      return { status: file.status, finalUrl: url, body: '', truncated: false };
    return { status: 200, finalUrl: url, body: file, truncated: false };
  };

const LUMEE_ENTRY =
  'import("./ru-Bx1.js");s.src=`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(e)}`;' +
  '(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");';
const LUMEE_LOCALE =
  'export default{signUpBonusHint:"{{tokens}} токенов в подарок за регистрацию"}';

describe('probeScriptBundles', () => {
  it('reads the entry bundle and the chunk it imports, and never a third-party script', async () => {
    const requested: string[] = [];
    const evidence = await probeScriptBundles(
      {
        seedUrl: SEED,
        extractions: new Map([
          [
            SEED,
            shell(
              '<script type="module" crossorigin src="/assets/index-hS6SDfKJ.js"></script>' +
                '<script src="https://mc.yandex.ru/metrika/tag.js"></script>',
            ),
          ],
        ]),
        pageUrls: [SEED],
      },
      fetcherOf(
        {
          [`${SITE}/assets/index-hS6SDfKJ.js`]: LUMEE_ENTRY,
          [`${SITE}/assets/ru-Bx1.js`]: LUMEE_LOCALE,
        },
        requested,
      ),
    );
    expect(requested).toEqual([`${SITE}/assets/index-hS6SDfKJ.js`, `${SITE}/assets/ru-Bx1.js`]);
    expect(evidence.state).toBe('complete');
    expect(
      evidence.records
        .flatMap((record) => record.scan?.analyticsTags ?? [])
        .map((tag) => tag.provider)
        .sort(),
    ).toEqual(['google_analytics', 'yandex_metrika']);
    expect(evidence.records[1]?.scan?.freeAccess[0]?.kind).toBe('free_credits_after_signup');
  });

  it('is partial when an entry script could not be read, and says why', async () => {
    const evidence = await probeScriptBundles(
      {
        seedUrl: SEED,
        extractions: new Map([[SEED, shell('<script src="/assets/index.js"></script>')]]),
        pageUrls: [SEED],
      },
      fetcherOf({ [`${SITE}/assets/index.js`]: new Error('timeout') }),
    );
    expect(evidence.state).toBe('partial');
    expect(evidence.records[0]).toMatchObject({ status: 'failed', scan: null });
  });

  it('does not let a chunk name that is not a file make the scan partial', async () => {
    const evidence = await probeScriptBundles(
      {
        seedUrl: SEED,
        extractions: new Map([[SEED, shell('<script src="/assets/index.js"></script>')]]),
        pageUrls: [SEED],
      },
      fetcherOf({ [`${SITE}/assets/index.js`]: 'const lib="chart.js";' }),
    );
    expect(evidence.state).toBe('complete');
    expect(evidence.records).toHaveLength(1);
  });

  it('is complete with nothing to read when the entry page loads no own script', async () => {
    const evidence = await probeScriptBundles(
      { seedUrl: SEED, extractions: new Map([[SEED, shell('')]]), pageUrls: [SEED] },
      fetcherOf({}),
    );
    expect(evidence).toEqual({ state: 'complete', scriptsReferenced: 0, records: [] });
  });
});
