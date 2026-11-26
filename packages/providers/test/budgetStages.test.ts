import { describe, expect, it } from 'vitest';
import { BudgetGuard } from '../src/budget.js';

describe('BudgetGuard stage clocks', () => {
  it('counts the SERP deadline from the SERP stage start, not from the session start', () => {
    let now = 0;
    const guard = new BudgetGuard(
      { calls: { 'search.web.sync': 10 }, maxCostUsd: 10, wallClockMs: 1_000_000 },
      0,
      () => now,
    );
    guard.startStage('demand', 180_000);
    now = 400_000; // the demand and adjudication stages ran long
    expect(guard.allows('wordstat.topRequests')).toBe(false);
    expect(guard.refusalOf('wordstat.topRequests')).toBe('stage_deadline_exhausted');

    guard.startStage('serp', 180_000);
    expect(guard.allows('search.web.sync')).toBe(true);
    expect(guard.refusalOf('search.web.sync')).toBeNull();

    now = 400_000 + 180_000;
    expect(guard.allows('search.web.sync')).toBe(false);
    expect(guard.refusalOf('search.web.sync')).toBe('stage_deadline_exhausted');
    expect(guard.state().stoppedBy).toContain('serp_stage_deadline');
  });

  it('tells a spent query budget apart from a spent clock and from the global stop', () => {
    let now = 0;
    const guard = new BudgetGuard(
      { calls: { 'search.web.sync': 1 }, maxCostUsd: 10, wallClockMs: 1_000 },
      0,
      () => now,
    );
    guard.startStage('serp', 10_000);
    expect(guard.allows('search.web.sync')).toBe(true);
    guard.consume('search.web.sync');
    expect(guard.allows('search.web.sync')).toBe(false);
    expect(guard.refusalOf('search.web.sync')).toBe('query_budget_exhausted');

    now = 1_000;
    expect(guard.allows('search.web.sync')).toBe(false);
    expect(guard.refusalOf('search.web.sync')).toBe('global_deadline');
  });
});
