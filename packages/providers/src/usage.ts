import { RUB_PER_USD, yandexPricing, PRICING_SNAPSHOT_VERSION } from '@scanner/config';
import type { ProviderUsageEvent, ProviderUsageSink, ProviderUsageTotals } from '@scanner/shared';

export type UsageEvent = ProviderUsageEvent;
export type UsageTotals = ProviderUsageTotals;

/**
 * Counts what the audit actually spent. Yandex does not report the charge for an individual
 * call, so every figure here is derived from the published price list and is labelled an
 * estimate wherever it is shown — inventing a "real" cost would be a fabricated number
 * (CP3 § 31).
 */
export class UsageRecorder implements ProviderUsageSink {
  private readonly events: UsageEvent[] = [];

  record(event: UsageEvent): void {
    this.events.push(event);
  }

  list(): UsageEvent[] {
    return [...this.events];
  }

  /** Cache hits and failed calls cost nothing: Yandex does not bill either. */
  private static priceRub(event: UsageEvent): number {
    if (event.cacheHit || event.failed || event.priceKey === null) return 0;
    return yandexPricing[event.priceKey]?.rub ?? 0;
  }

  estimatedCostRub(): number {
    return this.events.reduce((sum, event) => sum + UsageRecorder.priceRub(event), 0);
  }

  estimatedCostUsd(): number {
    return this.estimatedCostRub() / RUB_PER_USD;
  }

  totals(): UsageTotals[] {
    const byKey = new Map<string, UsageTotals>();
    for (const event of this.events) {
      const key = `${event.provider}|${event.operation}`;
      const current = byKey.get(key) ?? {
        provider: event.provider,
        operation: event.operation,
        requested: 0,
        executed: 0,
        cacheHits: 0,
        failures: 0,
        estimatedCostRub: 0,
        estimatedCostUsd: 0,
        latencyMsTotal: 0,
      };
      current.requested += 1;
      if (event.cacheHit) current.cacheHits += 1;
      else if (event.failed) current.failures += 1;
      else current.executed += 1;
      current.estimatedCostRub += UsageRecorder.priceRub(event);
      current.estimatedCostUsd = current.estimatedCostRub / RUB_PER_USD;
      current.latencyMsTotal += event.latencyMs;
      byKey.set(key, current);
    }
    return [...byKey.values()].sort((a, b) =>
      a.provider === b.provider
        ? a.operation < b.operation
          ? -1
          : 1
        : a.provider < b.provider
          ? -1
          : 1,
    );
  }

  readonly pricingSnapshotVersion = PRICING_SNAPSHOT_VERSION;
}
