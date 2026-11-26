import {
  keyPageKindOf,
  scanScriptText,
  selectBundleScripts,
  type HtmlExtraction,
  type ScriptBundleEvidence,
  type ScriptBundleRecord,
} from '@scanner/analyzers';
import { crawlerLimits, scriptBundlePolicy } from '@scanner/config';
import { fetchRawPage, type FetchPageOptions } from '@scanner/crawler';
import { AppError } from '@scanner/shared';

type ScriptFetchResult = {
  status: number;
  finalUrl: string;
  body: string;
  truncated: boolean;
};

export type ScriptFetcher = (url: string) => Promise<ScriptFetchResult>;

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
};

export const defaultScriptFetcher =
  (options: FetchPageOptions = {}): ScriptFetcher =>
  async (url) => {
    const response = await fetchRawPage(url, {
      ...options,
      accept: 'application/javascript, text/javascript, */*;q=0.1',
      limits: {
        ...(options.limits ?? crawlerLimits),
        maxResponseBytes: scriptBundlePolicy.maxBytesPerScript,
        maxDecompressedBytes: scriptBundlePolicy.maxBytesPerScript * 4,
        requestTimeoutMs: scriptBundlePolicy.requestTimeoutMs,
      },
      retry: null,
    });
    return {
      status: response.status,
      finalUrl: response.finalUrl,
      body: response.body,
      truncated: response.truncated,
    };
  };

export type ScriptBundleProbeInput = {
  seedUrl: string;
  extractions: Map<string, HtmlExtraction>;
  /** Normalized URLs the crawl read, in crawl order; key pages are picked from them. */
  pageUrls: string[];
};

/**
 * Reads the site's own script files an SPA builds its page from, because that is where the
 * counters and the product's own wording live when the HTML is an empty shell. Bounded by
 * `scriptBundlePolicy`, same host only, one request per file, no retries: a file that could not
 * be read leaves the scan `partial`, which every reader treats as «not confirmed».
 */
export async function probeScriptBundles(
  input: ScriptBundleProbeInput,
  fetchScript: ScriptFetcher,
): Promise<ScriptBundleEvidence> {
  const seed = input.extractions.get(input.seedUrl);
  if (seed === undefined) return { state: 'not_checked', scriptsReferenced: 0, records: [] };

  const keyPages = input.pageUrls
    .filter((url) => url !== input.seedUrl && keyPageKindOf(url) !== null)
    .slice(0, scriptBundlePolicy.maxExtraPages)
    .map((url) => ({ url, extraction: input.extractions.get(url) }))
    .filter(
      (page): page is { url: string; extraction: HtmlExtraction } => page.extraction !== undefined,
    );

  const selection = selectBundleScripts({
    seedUrl: input.seedUrl,
    pages: [{ url: input.seedUrl, extraction: seed }, ...keyPages],
  });

  type Target = { url: string; pageUrl: string; discovered: boolean };
  const queue: Target[] = selection.targets.map((target) => ({ ...target, discovered: false }));
  const seen = new Set(queue.map((target) => target.url));
  const records: ScriptBundleRecord[] = [];
  let entryTreeUnread = selection.entryReferenced - selection.entrySelected;
  let entryTreeFailed = 0;
  let requests = 0;

  const enqueueChunks = (record: ScriptBundleRecord): void => {
    for (const ref of record.scan?.chunkRefs ?? []) {
      let resolved: URL;
      try {
        // `./x.js` is an ES import, relative to the importing file; a bare `assets/x.js` is a
        // bundler's preload list, relative to the site root.
        resolved = /^(?:https?:\/\/|\/|\.{1,2}\/)/.test(ref)
          ? new URL(ref, record.url)
          : new URL(`/${ref}`, record.url);
      } catch {
        continue;
      }
      if (hostOf(resolved.toString()) !== hostOf(input.seedUrl)) continue;
      resolved.hash = '';
      const url = resolved.toString();
      if (seen.has(url)) continue;
      seen.add(url);
      queue.push({ url, pageUrl: record.pageUrl, discovered: true });
    }
  };

  while (queue.length > 0) {
    const target = queue.shift()!;
    const inEntryTree = target.pageUrl === input.seedUrl;
    if (
      records.length >= scriptBundlePolicy.maxScripts ||
      requests >= scriptBundlePolicy.maxRequests
    ) {
      if (inEntryTree) entryTreeUnread += 1;
      continue;
    }
    const base = { url: target.url, pageUrl: target.pageUrl };
    requests += 1;
    try {
      const response = await fetchScript(target.url);
      if (response.status < 200 || response.status >= 300) {
        // A `.js` name inside a file may be a library's own string rather than a file this site
        // serves; a client error for it says nothing about code the page runs.
        if (target.discovered && response.status >= 400 && response.status < 500) continue;
        records.push({
          ...base,
          status: 'failed',
          bytes: 0,
          errorCode: `http_${response.status}`,
          scan: null,
        });
        if (inEntryTree) entryTreeFailed += 1;
        continue;
      }
      if (hostOf(response.finalUrl) !== hostOf(input.seedUrl)) {
        records.push({
          ...base,
          status: 'failed',
          bytes: 0,
          errorCode: 'cross_origin_redirect',
          scan: null,
        });
        if (inEntryTree) entryTreeFailed += 1;
        continue;
      }
      const record: ScriptBundleRecord = {
        ...base,
        status: response.truncated ? 'truncated' : 'scanned',
        bytes: Buffer.byteLength(response.body, 'utf8'),
        errorCode: null,
        // A cut file may still name a counter; it only cannot confirm there is none.
        scan: scanScriptText(response.body),
      };
      records.push(record);
      if (inEntryTree && record.status !== 'scanned') entryTreeFailed += 1;
      enqueueChunks(record);
    } catch (error) {
      records.push({
        ...base,
        status: 'failed',
        bytes: 0,
        errorCode: AppError.from(error).code,
        scan: null,
      });
      if (inEntryTree) entryTreeFailed += 1;
    }
  }

  const complete = entryTreeUnread === 0 && entryTreeFailed === 0;
  return {
    state: complete ? 'complete' : 'partial',
    scriptsReferenced: selection.entryReferenced,
    records,
  };
}
