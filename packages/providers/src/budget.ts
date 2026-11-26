import {
  AppError,
  type ProviderBudgetPort,
  type ProviderBudgetRefusal,
  type ProviderBudgetStage,
  type ProviderBudgetState,
} from '@scanner/shared';

export type BudgetLimits = {
  /** Per-operation ceilings, keyed by the same `provider.operation` string usage uses. */
  calls: Record<string, number>;
  maxCostUsd: number;
  /** Ceiling on the whole search block, the audit-level stop. Stages keep their own clocks. */
  wallClockMs: number;
};

export type BudgetState = ProviderBudgetState;

const stageOf = (operation: string): ProviderBudgetStage | null =>
  operation.startsWith('search.web.')
    ? 'serp'
    : operation.startsWith('wordstat.')
      ? 'demand'
      : null;

/**
 * The hard ceiling. When it is reached the audit does not fail — it stops the secondary
 * enrichment and says so, because a technical audit with partial search coverage is still a
 * valid audit, while a failed one helps nobody (CP3 § 32).
 *
 * Each stage's deadline is counted from the moment that stage starts. One shared clock let a
 * slow keyword pass spend the SERP stage's time, so the result pages were refused before the
 * first request and the report read as though the provider had returned nothing.
 */
export class BudgetGuard implements ProviderBudgetPort {
  private readonly used = new Map<string, number>();
  private readonly stopped = new Set<string>();
  private readonly stageDeadlines = new Map<ProviderBudgetStage, number>();
  private readonly refusals = new Map<string, ProviderBudgetRefusal>();
  private cost = 0;

  constructor(
    private readonly limits: BudgetLimits,
    private readonly startedAt: number = Date.now(),
    private readonly now: () => number = Date.now,
  ) {}

  private elapsed(): number {
    return this.now() - this.startedAt;
  }

  private refuse(operation: string, refusal: ProviderBudgetRefusal, code: string): false {
    this.refusals.set(operation, refusal);
    this.stopped.add(code);
    return false;
  }

  startStage(stage: ProviderBudgetStage, deadlineMs: number): void {
    this.stageDeadlines.set(stage, this.now() + deadlineMs);
  }

  /** Whether one more call of this kind is allowed. Never throws: the caller degrades. */
  allows(operation: string, estimatedCostUsd = 0): boolean {
    if (this.elapsed() >= this.limits.wallClockMs) {
      return this.refuse(operation, 'global_deadline', 'wall_clock');
    }
    const stage = stageOf(operation);
    const stageDeadline = stage === null ? undefined : this.stageDeadlines.get(stage);
    if (stageDeadline !== undefined && this.now() >= stageDeadline) {
      return this.refuse(operation, 'stage_deadline_exhausted', `${stage}_stage_deadline`);
    }
    if (this.cost + estimatedCostUsd > this.limits.maxCostUsd) {
      return this.refuse(operation, 'cost_ceiling', 'cost_ceiling');
    }
    const limit = this.limits.calls[operation];
    if (limit !== undefined && (this.used.get(operation) ?? 0) >= limit) {
      return this.refuse(operation, 'query_budget_exhausted', `${operation}_budget`);
    }
    this.refusals.delete(operation);
    return true;
  }

  refusalOf(operation: string): ProviderBudgetRefusal | null {
    return this.refusals.get(operation) ?? null;
  }

  /** Records a call that actually happened. Cache hits are recorded with zero cost. */
  consume(operation: string, costUsd = 0): void {
    this.used.set(operation, (this.used.get(operation) ?? 0) + 1);
    this.cost += costUsd;
  }

  remaining(operation: string): number {
    const limit = this.limits.calls[operation];
    if (limit === undefined) return Number.MAX_SAFE_INTEGER;
    return Math.max(0, limit - (this.used.get(operation) ?? 0));
  }

  note(code: string): void {
    this.stopped.add(code);
  }

  state(): BudgetState {
    return {
      callsUsed: Object.fromEntries(this.used),
      costUsd: this.cost,
      elapsedMs: this.elapsed(),
      limitReached: this.stopped.size > 0,
      stoppedBy: [...this.stopped].sort(),
    };
  }

  /** Used where exceeding the ceiling really is an error rather than a degradation. */
  require(operation: string): void {
    if (this.allows(operation)) return;
    throw new AppError('PROVIDER_BUDGET_EXHAUSTED', 'Search budget is exhausted', { operation });
  }
}
