import fs from 'node:fs';
import path from 'node:path';
import { reportConfig } from '@scanner/config';
import type { AuditResult } from '@scanner/report-schema';
import { AppError, type ReportRendererPort } from '@scanner/shared';
import { renderFooterTemplate, renderHeaderTemplate, renderReportHtml } from './html.js';
import { buildReportViewModel } from './viewModel.js';
import { inspectClientReport } from './clientInspection.js';
import type { ReportLocale } from './i18n/index.js';

export type PdfRendererOptions = {
  /**
   * Browsers live in the app data dir so a packaged app never writes into the OS cache.
   * playwright-core reads this once per process, so the value cannot change between calls.
   */
  browsersDir?: string;
  locale?: ReportLocale;
  executablePath?: string;
};

export type RenderPdfInput = {
  result: AuditResult;
  destinationPath: string;
  /** Directory holding the audit's artifacts; screenshots are inlined from here. */
  auditDir?: string;
  /** R12. The baseline audit, already migrated. Absent, the report carries no comparison. */
  previous?: AuditResult | null;
};

const SCREENSHOT_MIME: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png' };

/**
 * The print page is loaded with the network blocked (REPORTING.md § 2), so a screenshot can
 * only reach the PDF as a `data:` URI. A file that is missing simply does not appear —
 * a lost artifact must not fail the report (CP2 § 32).
 */
function inlineScreenshots(
  result: AuditResult,
  auditDir: string | undefined,
): Record<string, string> {
  if (auditDir === undefined) return {};
  const out: Record<string, string> = {};
  for (const shot of result.artifacts.screenshots) {
    const root = path.resolve(auditDir);
    const file = path.resolve(root, shot.ref);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) continue;
    try {
      const bytes = fs.readFileSync(file);
      const mime = SCREENSHOT_MIME[shot.format] ?? 'image/jpeg';
      out[shot.ref] = `data:${mime};base64,${bytes.toString('base64')}`;
    } catch {
      continue;
    }
  }
  return out;
}

async function launchChromium(options: PdfRendererOptions) {
  if (options.browsersDir !== undefined) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = options.browsersDir;
  }
  // Imported after the env var is set: playwright-core resolves its browser registry on load.
  const { chromium } = await import('playwright-core');

  try {
    return await chromium.launch({
      headless: true,
      ...(options.executablePath === undefined ? {} : { executablePath: options.executablePath }),
    });
  } catch (cause) {
    throw new AppError('BROWSER_UNAVAILABLE', 'Chromium for PDF rendering is not available', {
      browsersDir: options.browsersDir ?? null,
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }
}

export function createPdfReportRenderer(options: PdfRendererOptions = {}): ReportRendererPort & {
  renderPdfFor(input: RenderPdfInput): Promise<string>;
} {
  async function renderPdfFor({
    result,
    destinationPath,
    auditDir,
    previous,
  }: RenderPdfInput): Promise<string> {
    const vm = buildReportViewModel(result, {
      locale: options.locale ?? reportConfig.defaultLocale,
      screenshots: inlineScreenshots(result, auditDir ?? path.dirname(destinationPath)),
      previous: previous ?? null,
    });
    const html = renderReportHtml(vm);

    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });

    const browser = await launchChromium(options);
    try {
      const context = await browser.newContext();
      const page = await context.newPage();

      // REPORTING.md § 2: the report must not depend on, or reach, the network while printing.
      await page.route('**/*', (route) => {
        const url = route.request().url();
        return url.startsWith('data:') || url === 'about:blank' ? route.continue() : route.abort();
      });

      await page.setContent(html, { waitUntil: 'load' });
      await page.pdf({
        path: destinationPath,
        format: reportConfig.page.format,
        printBackground: reportConfig.page.printBackground,
        displayHeaderFooter: reportConfig.page.displayHeaderFooter,
        margin: reportConfig.page.margin,
        headerTemplate: renderHeaderTemplate(vm),
        footerTemplate: renderFooterTemplate(vm),
      });

      await context.close();
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      throw new AppError('RENDER_FAILED', 'PDF rendering failed', {
        cause: cause instanceof Error ? cause.message : String(cause),
      });
    } finally {
      await browser.close();
    }

    if (!fs.existsSync(destinationPath)) {
      throw new AppError('RENDER_FAILED', 'PDF file was not produced', { destinationPath });
    }
    return destinationPath;
  }

  return {
    renderPdfFor,
    renderPdf: (input) =>
      renderPdfFor({
        result: input.result as AuditResult,
        destinationPath: input.destinationPath,
        previous: (input.previous ?? null) as AuditResult | null,
      }),
    inspectClientReport: (input) =>
      inspectClientReport(
        input.result as AuditResult,
        (input.previous ?? null) as AuditResult | null,
      ),
  };
}

export { renderReportHtml, buildReportViewModel, inspectClientReport };
