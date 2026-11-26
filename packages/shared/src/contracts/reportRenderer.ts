/**
 * Port implemented in `packages/report-renderer` and bound in `apps/worker`.
 * `audit-core` depends on this interface only, so the dependency arrow keeps
 * pointing down (ARCHITECTURE.md § 3) while the REPORT stage can still emit a PDF.
 */
export interface ReportRendererPort {
  /**
   * R12: `previous` is the baseline audit, already migrated, when the report is to carry the
   * comparison. It is passed rather than looked up, because the renderer reads no storage.
   */
  renderPdf(input: {
    result: unknown;
    destinationPath: string;
    previous?: unknown;
  }): Promise<string>;
  /**
   * The client-facing checks only the rendered model can answer, run before the result is
   * stored so the quality gates record them. Optional: a renderer without it adds no checks.
   */
  inspectClientReport?(input: {
    result: unknown;
    previous?: unknown;
  }): { code: string; violations: string[] }[];
}
