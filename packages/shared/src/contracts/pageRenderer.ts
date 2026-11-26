/**
 * Browser rendering as a port, implemented in `packages/crawler` and bound in `apps/worker`.
 * Keeping it an interface is what lets `RENDER_SAMPLE` degrade to `skipped` when Chromium is
 * unavailable instead of taking the audit down with it (AUDIT_PIPELINE.md § 6).
 */
export type RenderedPageResult = {
  url: string;
  finalUrl: string;
  status: number | null;
  html: string;
  durationMs: number;
  startedAt: string;
  completedAt: string;
  /** Subresource requests refused by the SSRF route filter — SECURITY.md § 4. */
  blockedRequests: number;
};

export type ScreenshotResult = {
  url: string;
  finalUrl: string;
  /** Raw image bytes. `AuditResult` never carries these — only the artifact reference. */
  data: Uint8Array;
  format: 'jpeg' | 'png';
  viewport: { width: number; height: number };
  capturedAt: string;
  durationMs: number;
};

export interface PageRendererPort {
  render(url: string): Promise<RenderedPageResult>;
  /** Optional: a renderer without screenshot support degrades the artifact, not the audit. */
  capture?(url: string): Promise<ScreenshotResult>;
  close(): Promise<void>;
}
