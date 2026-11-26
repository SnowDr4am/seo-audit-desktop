import { crawlerIdentity, labProfile as defaultProfile, type LabProfile } from '@scanner/config';
import {
  AppError,
  nowIso,
  type LabPageBudget,
  type LabPerformanceMeasurement,
  type LabPerformancePort,
  type LabResourceType,
} from '@scanner/shared';
import { createHostGuard, guardContext, launchChromium, type Browser } from './browser.js';

export const LAB_PROVIDER_VERSION = 'lab_playwright@1';

export type LabProviderOptions = {
  browsersDir?: string;
  executablePath?: string;
  allowPrivateTargets?: boolean;
  profile?: LabProfile;
  navigationTimeoutMs: number;
  settleMs: number;
  maxSubresources: number;
};

/**
 * Collected in the page from the first byte: LCP and CLS need observers registered before the
 * entries happen (`buffered` covers what came earlier), long tasks feed TBT. CLS is the largest
 * session window (gaps under 1 s, windows under 5 s), as the metric is defined — not the sum
 * of every shift.
 *
 * `hadRecentInput` is not consulted. The run performs no input at all, and under mobile/touch
 * emulation Chromium flags shifts as input-driven anyway; trusting the flag here reported a
 * page that visibly jumps as CLS 0.
 */
const OBSERVERS = `(() => {
  const state = { lcp: null, lcpTag: null, lcpUrl: null, cls: 0, longTasks: [] };
  window.__scannerPerf = state;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.lcp = entry.startTime;
        state.lcpTag = entry.element ? entry.element.tagName.toLowerCase() : null;
        state.lcpUrl = entry.url || null;
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (error) {}
  try {
    let windowValue = 0;
    let windowEntries = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const first = windowEntries[0];
        const last = windowEntries[windowEntries.length - 1];
        if (
          windowValue > 0 &&
          entry.startTime - last.startTime < 1000 &&
          entry.startTime - first.startTime < 5000
        ) {
          windowValue += entry.value;
          windowEntries.push(entry);
        } else {
          windowValue = entry.value;
          windowEntries = [entry];
        }
        if (windowValue > state.cls) state.cls = windowValue;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (error) {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.longTasks.push({ start: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch (error) {}
})();`;

type PageReadout = {
  lcp: number | null;
  lcpTag: string | null;
  lcpUrl: string | null;
  cls: number | null;
  fcp: number | null;
  ttfb: number | null;
  domContentLoaded: number | null;
  load: number | null;
  tbt: number | null;
  renderBlocking: { url: string; initiator: string }[];
  dom: { elements: number; words: number };
};

const RESOURCE_TYPE: Record<string, LabResourceType> = {
  Document: 'document',
  Script: 'script',
  Stylesheet: 'stylesheet',
  Image: 'image',
  Font: 'font',
  Media: 'media',
};

const INITIATOR_TYPE: Record<string, LabResourceType> = {
  script: 'script',
  link: 'stylesheet',
  css: 'stylesheet',
  img: 'image',
};

const TOP_ITEMS = 5;
const positive = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

/**
 * The free lab source (R9): one cold, throttled page load in the Chromium the audit already
 * ships, read through the browser's own performance APIs and the DevTools protocol. It
 * measures what a page load can show — LCP, CLS, FCP, TTFB, main-thread blocking, bytes by
 * resource type, what the browser flagged render-blocking — and nothing it cannot: there is
 * no interaction, so there is no INP.
 *
 * Every request still passes the SSRF route filter, which adds a small, constant delay per
 * request; the conditions are recorded on every measurement so no number travels without them.
 */
export function createPlaywrightLabProvider(options: LabProviderOptions): LabPerformancePort {
  const profile = options.profile ?? defaultProfile;
  const hostAllowed = createHostGuard(options.allowPrivateTargets === true);
  let browser: Browser | null = null;

  async function measure(url: string, budget?: LabPageBudget): Promise<LabPerformanceMeasurement> {
    const began = Date.now();
    // One page may not outlive its slice of the stage deadline: navigation, the wait for
    // `load` and the observation window share it instead of each holding its own timeout.
    const deadline =
      began + (budget?.budgetMs ?? options.navigationTimeoutMs * 2 + options.settleMs);
    const left = (): number => Math.max(0, deadline - Date.now());
    const capped = (timeout: number): number => Math.min(timeout, Math.max(1, left()));

    browser ??= await launchChromium(options, 'performance measurement');
    if (left() === 0) {
      throw new AppError('RENDER_TIMEOUT', 'Performance measurement budget exhausted', { url });
    }
    const context = await browser.newContext({
      userAgent: crawlerIdentity.userAgent,
      locale: 'ru-RU',
      viewport: profile.viewport,
      deviceScaleFactor: profile.deviceScaleFactor,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
    });

    try {
      const guard = await guardContext(context, hostAllowed, options.maxSubresources);
      const page = await context.newPage();
      await page.addInitScript(OBSERVERS);

      const cdp = await context.newCDPSession(page);
      const requests = new Map<string, { url: string; type: LabResourceType; bytes: number }>();
      cdp.on('Network.requestWillBeSent', (event) => {
        requests.set(event.requestId, {
          url: event.request.url,
          type: RESOURCE_TYPE[event.type ?? ''] ?? 'other',
          bytes: 0,
        });
      });
      cdp.on('Network.loadingFinished', (event) => {
        const entry = requests.get(event.requestId);
        if (entry !== undefined) entry.bytes = Math.max(0, Math.round(event.encodedDataLength));
      });
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: profile.latencyMs,
        downloadThroughput: (profile.downloadKbps * 1024) / 8,
        uploadThroughput: (profile.uploadKbps * 1024) / 8,
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuSlowdown });

      // The observation window is reserved up front: a slow `load` shortens the wait for it,
      // never the window the metrics are read from.
      const settleMs = Math.min(options.settleMs, left());
      const response = await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: capped(options.navigationTimeoutMs),
      });
      const loadTimeout = Math.max(0, Math.min(options.navigationTimeoutMs, left() - settleMs));
      if (loadTimeout > 0) {
        await page.waitForLoadState('load', { timeout: loadTimeout }).catch(() => undefined);
      }
      await page.waitForTimeout(settleMs);

      const readout = (await page.evaluate(() => {
        const state = (window as unknown as { __scannerPerf?: Record<string, unknown> })
          .__scannerPerf;
        const navigation = performance.getEntriesByType('navigation')[0] as
          PerformanceNavigationTiming | undefined;
        const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
        const longTasks = (state?.['longTasks'] as { start: number; duration: number }[]) ?? [];
        const tbt =
          fcp === null
            ? null
            : longTasks
                .filter((task) => task.start >= fcp)
                .reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0);
        const renderBlocking = (
          performance.getEntriesByType('resource') as (PerformanceResourceTiming & {
            renderBlockingStatus?: string;
          })[]
        )
          .filter((entry) => entry.renderBlockingStatus === 'blocking')
          .map((entry) => ({ url: entry.name, initiator: entry.initiatorType }));
        return {
          lcp: (state?.['lcp'] as number | null) ?? null,
          lcpTag: (state?.['lcpTag'] as string | null) ?? null,
          lcpUrl: (state?.['lcpUrl'] as string | null) ?? null,
          cls: typeof state?.['cls'] === 'number' ? state['cls'] : null,
          fcp,
          ttfb: navigation?.responseStart ?? null,
          domContentLoaded: navigation?.domContentLoadedEventEnd ?? null,
          load: navigation?.loadEventEnd ?? null,
          tbt,
          renderBlocking,
          dom: {
            elements: document.getElementsByTagName('*').length,
            words: (document.body?.innerText ?? '').split(/\s+/).filter(Boolean).length,
          },
        };
      })) as PageReadout;

      const all = [...requests.values()];
      const byType = new Map<LabResourceType, { requests: number; bytes: number }>();
      for (const entry of all) {
        const row = byType.get(entry.type) ?? { requests: 0, bytes: 0 };
        row.requests += 1;
        row.bytes += entry.bytes;
        byType.set(entry.type, row);
      }
      const largest = (type: LabResourceType): { url: string; bytes: number }[] =>
        all
          .filter((entry) => entry.type === type && entry.bytes > 0)
          .sort((a, b) => b.bytes - a.bytes || (a.url < b.url ? -1 : 1))
          .slice(0, TOP_ITEMS)
          .map((entry) => ({ url: entry.url, bytes: entry.bytes }));

      return {
        url,
        finalUrl: page.url(),
        status: response?.status() ?? null,
        measuredAt: nowIso(),
        conditions: {
          profile: profile.name,
          viewport: profile.viewport,
          deviceScaleFactor: profile.deviceScaleFactor,
          cpuSlowdown: profile.cpuSlowdown,
          downloadKbps: profile.downloadKbps,
          uploadKbps: profile.uploadKbps,
          latencyMs: profile.latencyMs,
          cache: 'cold',
          observedAfterLoadMs: settleMs,
        },
        metrics: {
          lcpMs: positive(readout.lcp),
          // A page that never shifted scores 0 — a measurement, not an absence.
          cls: readout.cls === null ? null : Number(readout.cls.toFixed(4)),
          fcpMs: positive(readout.fcp),
          ttfbMs: positive(readout.ttfb),
          tbtMs: readout.tbt === null ? null : Math.round(readout.tbt),
          domContentLoadedMs: positive(readout.domContentLoaded),
          loadMs: positive(readout.load),
        },
        lcpElement: readout.lcpTag === null ? null : { tag: readout.lcpTag, url: readout.lcpUrl },
        resources: [...byType.entries()]
          .map(([type, row]) => ({ type, ...row }))
          .sort((a, b) => b.bytes - a.bytes || (a.type < b.type ? -1 : 1)),
        totalBytes: all.reduce((sum, entry) => sum + entry.bytes, 0),
        requests: all.length,
        largestImages: largest('image'),
        largestScripts: largest('script'),
        renderBlocking: readout.renderBlocking.slice(0, TOP_ITEMS).map((entry) => ({
          url: entry.url,
          type: INITIATOR_TYPE[entry.initiator] ?? 'other',
        })),
        blockedRequests: guard.blocked(),
        durationMs: Date.now() - began,
        dom: readout.dom,
      };
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new AppError(
        /timeout/i.test(message) ? 'RENDER_TIMEOUT' : 'RENDER_FAILED',
        'Performance measurement failed',
        { url, cause: message },
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  async function close(): Promise<void> {
    const current = browser;
    browser = null;
    if (current !== null) await current.close().catch(() => undefined);
  }

  return { meta: { id: 'lab:chromium', version: LAB_PROVIDER_VERSION }, measure, close };
}
