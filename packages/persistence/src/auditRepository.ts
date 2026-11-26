import { AppError, nowIso } from '@scanner/shared';
import type { AuditResult, AuditStatus, StageRecord } from '@scanner/report-schema';
import { stageRecord as stageRecordSchema } from '@scanner/report-schema';
import type { Db } from './database.js';

export type AuditSummary = {
  audit_id: string;
  status: AuditStatus;
  input_url: string;
  final_url: string | null;
  host: string;
  http_status: number | null;
  title: string | null;
  created_at: string;
  finished_at: string | null;
  has_pdf: boolean;
  pages_crawled: number;
  pages_rendered: number;
  findings_total: number;
  findings_error: number;
  findings_warning: number;
  /** `null` when the audit never ran Search Intelligence — not zero, which would read as 0%. */
  search_coverage: number | null;
  search_clusters: number;
  search_opportunities: number;
  previous_audit_id: string | null;
};

type AuditRow = {
  audit_id: string;
  status: string;
  input_url: string;
  final_url: string | null;
  host: string;
  http_status: number | null;
  title: string | null;
  created_at: string;
  finished_at: string | null;
  result_path: string | null;
  pdf_path: string | null;
  pages_crawled: number | null;
  pages_rendered: number | null;
  findings_total: number | null;
  findings_error: number | null;
  findings_warning: number | null;
  search_coverage: number | null;
  search_clusters: number | null;
  search_opportunities: number | null;
  previous_audit_id: string | null;
};

const toSummary = (row: AuditRow): AuditSummary => ({
  audit_id: row.audit_id,
  status: row.status as AuditStatus,
  input_url: row.input_url,
  final_url: row.final_url,
  host: row.host,
  http_status: row.http_status,
  title: row.title,
  created_at: row.created_at,
  finished_at: row.finished_at,
  has_pdf: row.pdf_path !== null,
  pages_crawled: row.pages_crawled ?? 0,
  pages_rendered: row.pages_rendered ?? 0,
  findings_total: row.findings_total ?? 0,
  findings_error: row.findings_error ?? 0,
  findings_warning: row.findings_warning ?? 0,
  search_coverage: row.search_coverage,
  search_clusters: row.search_clusters ?? 0,
  search_opportunities: row.search_opportunities ?? 0,
  previous_audit_id: row.previous_audit_id ?? null,
});

/** R12. The key the relation is drawn on: one site, whatever `www.` the URL was typed with. */
export const hostKeyOf = (host: string): string => host.replace(/^www\./i, '').toLowerCase();

export class AuditRepository {
  constructor(private readonly db: Db) {}

  create(input: {
    auditId: string;
    inputUrl: string;
    host: string;
    profile: string;
    appVersion: string;
    schemaVersion: string;
    createdAt: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO audits
           (audit_id, status, schema_version, app_version, profile, input_url, host, host_key,
            created_at, started_at, updated_at)
         VALUES (?, 'CREATED', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.auditId,
        input.schemaVersion,
        input.appVersion,
        input.profile,
        input.inputUrl,
        input.host,
        hostKeyOf(input.host),
        input.createdAt,
        input.createdAt,
        input.createdAt,
      );
  }

  setStatus(auditId: string, status: AuditStatus): void {
    this.db
      .prepare('UPDATE audits SET status = ?, updated_at = ? WHERE audit_id = ?')
      .run(status, nowIso(), auditId);
  }

  /** Indexed columns are a projection of `AuditResult`, never a second source of truth. */
  saveResult(result: AuditResult, resultPath: string): void {
    const page =
      result.page_inventory.pages.find(
        (candidate) => candidate.normalized_url === result.target.normalized_url,
      ) ??
      result.page_inventory.pages[0] ??
      null;

    const severityCount = (severities: string[]): number =>
      result.findings.filter((finding) => severities.includes(finding.severity)).length;

    this.db
      .prepare(
        `UPDATE audits SET
           status = ?, final_url = ?, http_status = ?, title = ?, h1 = ?, text_chars = ?,
           finished_at = ?, updated_at = ?, result_path = ?,
           pages_crawled = ?, pages_rendered = ?,
           findings_total = ?, findings_error = ?, findings_warning = ?,
           search_coverage = ?, search_clusters = ?, search_opportunities = ?
         WHERE audit_id = ?`,
      )
      .run(
        result.metadata.status,
        result.target.final_url,
        result.target.http_status,
        page?.raw?.title ?? null,
        page?.raw?.h1 ?? null,
        page?.raw?.text_chars ?? null,
        result.metadata.finished_at,
        nowIso(),
        resultPath,
        result.crawl_summary.pages_fetched,
        result.crawl_summary.pages_rendered,
        result.findings.length,
        severityCount(['critical', 'high']),
        severityCount(['medium', 'low']),
        result.scores.axes.search_coverage?.value ?? null,
        result.search_intelligence.data?.clusters.length ?? 0,
        result.opportunities.length,
        result.audit_id,
      );
  }

  setPdfPath(auditId: string, pdfPath: string): void {
    this.db
      .prepare('UPDATE audits SET pdf_path = ?, updated_at = ? WHERE audit_id = ?')
      .run(pdfPath, nowIso(), auditId);
  }

  get(auditId: string): AuditSummary {
    const row = this.db.prepare('SELECT * FROM audits WHERE audit_id = ?').get(auditId) as
      AuditRow | undefined;
    if (row === undefined) throw new AppError('AUDIT_NOT_FOUND', `Audit ${auditId} is unknown`);
    return toSummary(row);
  }
}

type StageRow = {
  audit_id: string;
  stage: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  progress_current: number;
  progress_total: number;
  label_code: string;
  attempt: number;
  errors: string;
  warnings: string;
  output_ref: string | null;
};

export class StageRepository {
  constructor(private readonly db: Db) {}

  upsert(record: StageRecord, position: number): void {
    this.db
      .prepare(
        `INSERT INTO stages
           (audit_id, stage, status, started_at, completed_at, progress_current, progress_total,
            label_code, attempt, errors, warnings, output_ref, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (audit_id, stage) DO UPDATE SET
           status = excluded.status,
           started_at = excluded.started_at,
           completed_at = excluded.completed_at,
           progress_current = excluded.progress_current,
           progress_total = excluded.progress_total,
           label_code = excluded.label_code,
           attempt = excluded.attempt,
           errors = excluded.errors,
           warnings = excluded.warnings,
           output_ref = excluded.output_ref`,
      )
      .run(
        record.audit_id,
        record.stage,
        record.status,
        record.started_at,
        record.completed_at,
        record.progress.current,
        record.progress.total,
        record.progress.label_code,
        record.attempt,
        JSON.stringify(record.errors),
        JSON.stringify(record.warnings),
        record.output_ref,
        position,
      );
  }

  listFor(auditId: string): StageRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM stages WHERE audit_id = ? ORDER BY position ASC')
      .all(auditId) as StageRow[];

    return rows.map((row) =>
      stageRecordSchema.parse({
        audit_id: row.audit_id,
        stage: row.stage,
        status: row.status,
        started_at: row.started_at,
        completed_at: row.completed_at,
        progress: {
          current: row.progress_current,
          total: row.progress_total,
          label_code: row.label_code,
        },
        attempt: row.attempt,
        errors: JSON.parse(row.errors),
        warnings: JSON.parse(row.warnings),
        output_ref: row.output_ref,
      }),
    );
  }
}
