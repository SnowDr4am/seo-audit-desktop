import { crawlerIdentity, crawlPolicy, probeBudgets } from '@scanner/config';
import {
  AppError,
  nowIso,
  type PageRendererPort,
  type RenderedPageResult,
  type ScreenshotResult,
} from '@scanner/shared';
import { createHostGuard, guardContext, launchChromium, type Browser } from './browser.js';

export type PlaywrightRendererOptions = {
  browsersDir?: string;
  executablePath?: string;
  allowPrivateTargets?: boolean;
  timeoutMs?: number;
  settleMs?: number;
  userAgent?: string;
};

/** One desktop viewport, JPEG: a representative preview, not a pixel-accurate archive. */
const SCREENSHOT_VIEWPORT = { width: 1280, height: 900 };
const SCREENSHOT_QUALITY = 70;

/**
 * Rendered-DOM source for `RENDER_SAMPLE`. Every subresource goes through the same address
 * blocklist as `safeFetch` (SECURITY.md § 4): a page cannot use the browser to reach an
 * address the HTTP layer would have refused.
 */
export function createPlaywrightRenderer(
  options: PlaywrightRendererOptions = {},
): PageRendererPort {
  const timeoutMs = options.timeoutMs ?? crawlPolicy.render.timeoutMs;
  const settleMs = options.settleMs ?? crawlPolicy.render.settleMs;
  const hostAllowed = createHostGuard(options.allowPrivateTargets === true);
  let browser: Browser | null = null;

  async function render(url: string): Promise<RenderedPageResult> {
    browser ??= await launchChromium(options, 'page rendering');

    const startedAt = nowIso();
    const began = Date.now();
    const context = await browser.newContext({
      userAgent: options.userAgent ?? crawlerIdentity.userAgent,
      locale: 'ru-RU',
      acceptDownloads: false,
      javaScriptEnabled: true,
    });

    try {
      const guard = await guardContext(context, hostAllowed, crawlPolicy.render.maxSubresources);

      const page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);

      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
      // `networkidle` alone hangs on sites with long-polling; a bounded settle is enough to
      // let a client-side framework paint, and the timeout is never fatal.
      await page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => undefined);

      const html = await page.content();
      const finalUrl = page.url();

      return {
        url,
        finalUrl,
        status: response?.status() ?? null,
        html,
        durationMs: Date.now() - began,
        startedAt,
        completedAt: nowIso(),
        blockedRequests: guard.blocked(),
      };
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new AppError(
        /timeout/i.test(message) ? 'RENDER_TIMEOUT' : 'RENDER_FAILED',
        'Page rendering failed',
        { url, cause: message },
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /**
   * Screenshot of a representative page (CP2 § 18). Same route filter as `render`, so a
   * screenshot cannot reach an address the HTTP layer would refuse, and the same bounded
   * settle: a page that never goes idle is captured as it stands rather than hanging.
   */
  async function capture(url: string): Promise<ScreenshotResult> {
    browser ??= await launchChromium(options, 'page rendering');

    const began = Date.now();
    const context = await browser.newContext({
      userAgent: options.userAgent ?? crawlerIdentity.userAgent,
      locale: 'ru-RU',
      acceptDownloads: false,
      viewport: SCREENSHOT_VIEWPORT,
    });

    try {
      await guardContext(context, hostAllowed);

      const page = await context.newPage();
      page.setDefaultTimeout(probeBudgets.screenshots.timeoutMs);
      await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: probeBudgets.screenshots.timeoutMs,
      });
      await page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => undefined);

      const data = await page.screenshot({ type: 'jpeg', quality: SCREENSHOT_QUALITY });
      return {
        url,
        finalUrl: page.url(),
        data: new Uint8Array(data),
        format: 'jpeg',
        viewport: SCREENSHOT_VIEWPORT,
        capturedAt: nowIso(),
        durationMs: Date.now() - began,
      };
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new AppError(
        /timeout/i.test(message) ? 'RENDER_TIMEOUT' : 'RENDER_FAILED',
        'Page screenshot failed',
        { url, cause: message },
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  async function close(): Promise<void> {
    const current = browser;
    browser = null;
    // A leaked Chromium keeps running after the audit; closing is not optional.
    if (current !== null) await current.close().catch(() => undefined);
  }

  return { render, capture, close };
}
