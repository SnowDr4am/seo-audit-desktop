import fs from 'node:fs';
import path from 'node:path';
import { AppError, createAppPaths, type AppPaths } from '@scanner/shared';
import type { AuditResult } from '@scanner/report-schema';
import { parseStoredAuditResult } from '@scanner/report-schema';

/**
 * Characters a Windows filesystem refuses, minus the separator, which the caller supplies on
 * purpose. `encodeURIComponent` — how every artifact name is built — leaves `*` alone, so an
 * audited URL carrying one produced a name that writes fine on Linux and fails on Windows.
 */
// eslint-disable-next-line no-control-regex -- a control character in a filename is the point
const WINDOWS_RESERVED_CHARS = /[<>:"\\|?*\u0000-\u001f]/g;

/** Device names Windows reserves whatever the extension: `nul.html` is one of them. */
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/**
 * One artifact name that writes on every platform the app ships to. Trailing dots and spaces
 * are stripped for the same reason: Windows silently drops them, so two references that differ
 * only by one would resolve to the same file.
 */
const portableSegment = (segment: string): string => {
  const cleaned = segment.replace(WINDOWS_RESERVED_CHARS, '_').replace(/[. ]+$/, '');
  if (cleaned === '') return '_';
  return WINDOWS_RESERVED_NAMES.test(cleaned) ? `_${cleaned}` : cleaned;
};

/**
 * Blobs live on disk, the database keeps references (ADR-0005). That also makes an
 * audit directory self-contained, which is what the snapshot/demo mode relies on.
 */
export class ArtifactStore {
  readonly paths: AppPaths;

  constructor(
    dataDir: string,
    private readonly resultDir: string = path.join(dataDir, 'result'),
  ) {
    this.paths = createAppPaths(dataDir);
  }

  /** The one place an artifact reference becomes a path, so every writer gets the same rules. */
  static safeRelativePath(relativePath: string): string {
    return relativePath
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .split('/')
      .filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
      .map(portableSegment)
      .join('/');
  }

  ensureAuditDir(auditId: string): string {
    const dir = this.paths.auditDir(auditId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  writeAuditResult(result: AuditResult): string {
    this.ensureAuditDir(result.audit_id);
    const file = this.paths.auditResultFile(result.audit_id);
    const temporary = `${file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(result, null, 2), 'utf8');
    fs.renameSync(temporary, file);
    return file;
  }

  readAuditResult(auditId: string): AuditResult {
    const file = this.paths.auditResultFile(auditId);
    // The history row outlives a folder the user deleted by hand: that is «not found», not a crash.
    if (!fs.existsSync(file)) {
      throw new AppError('AUDIT_NOT_FOUND', `The files of audit ${auditId} are missing`, { file });
    }
    // Migrations run on read, so an audit written by an earlier checkpoint still opens.
    return parseStoredAuditResult(JSON.parse(fs.readFileSync(file, 'utf8')));
  }

  /**
   * Stage outputs and render dumps live on disk next to the audit; `AuditResult` keeps only
   * the reference (DATA_MODEL.md § 4), so the JSON never grows an HTML blob.
   */
  writeArtifact(auditId: string, relativePath: string, content: string): string {
    const safe = ArtifactStore.safeRelativePath(relativePath);
    const file = path.join(this.paths.auditDir(auditId), 'artifacts', safe);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
    return path.posix.join('artifacts', safe);
  }

  /**
   * Binary artifacts (screenshots) live next to the audit and are referenced from
   * `AuditResult.artifacts`; the JSON never carries image bytes (DATA_MODEL.md § 4).
   */
  writeBinaryArtifact(auditId: string, relativePath: string, content: Uint8Array): string {
    const safe = ArtifactStore.safeRelativePath(relativePath);
    const file = path.join(this.paths.auditDir(auditId), safe);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return safe;
  }

  /** Reads an artifact back for the UI. The reference is confined to the audit directory. */
  readArtifact(auditId: string, ref: string): Buffer {
    const root = path.resolve(this.paths.auditDir(auditId));
    const file = path.resolve(root, ref);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
      throw new AppError('PERSISTENCE_ERROR', 'Artifact reference escapes the audit directory', {
        auditId,
        ref,
      });
    }
    return fs.readFileSync(file);
  }

  writeStageOutput(auditId: string, stage: string, output: unknown): string {
    return this.writeArtifact(auditId, `stages/${stage}.json`, JSON.stringify(output, null, 2));
  }

  artifactPath(auditId: string, ref: string): string {
    return path.join(this.paths.auditDir(auditId), ref);
  }

  pdfPath(auditId: string): string {
    fs.mkdirSync(this.resultDir, { recursive: true });
    return path.join(this.resultDir, `${auditId}.pdf`);
  }

  hasPdf(auditId: string): boolean {
    return fs.existsSync(this.pdfPath(auditId));
  }

  copyPdfTo(auditId: string, destination: string): string {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(this.pdfPath(auditId), destination);
    return destination;
  }

  /** Removes transient JSON, screenshots and stage dumps; the PDF in result/ is retained. */
  cleanupAudit(auditId: string): void {
    fs.rmSync(this.paths.auditDir(auditId), { recursive: true, force: true });
  }
}
