import type { AuditProfile, StageId } from '@scanner/config';
import type { AppErrorRecord, Warning } from '@scanner/report-schema';
import type { Logger } from '@scanner/shared';

export type StageProgress = { current: number; total: number; labelCode: string };

export type StageContext = {
  auditId: string;
  profile: AuditProfile;
  logger: Logger;
  reportProgress(progress: StageProgress): void;
};

export type StageOutcome<O> =
  | { status: 'completed'; data: O; warnings?: Warning[] }
  | { status: 'skipped'; reasonCode: string; warnings?: Warning[] }
  | { status: 'failed'; errors: AppErrorRecord[]; warnings?: Warning[] };

export interface Stage<I, O> {
  id: StageId;
  required: boolean;
  labelCode: string;
  run(ctx: StageContext, input: I): Promise<StageOutcome<O>>;
}
