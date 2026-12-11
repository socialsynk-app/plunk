import type {DeliverabilityCounts, DeliverabilityRates, DeliverabilityStats, HealthLevel} from '@plunk/types';

export const emptyCounts = (): DeliverabilityCounts => ({
  injected: 0,
  delivered: 0,
  hardBounces: 0,
  softBounces: 0,
  policyBlocks: 0,
  complaints: 0,
  unsubscribes: 0,
  opens: 0,
  clicks: 0,
});

export function addCounts(a: DeliverabilityCounts, b: Partial<DeliverabilityCounts>): DeliverabilityCounts {
  const out = {...a};
  for (const k of Object.keys(out) as (keyof DeliverabilityCounts)[]) {
    out[k] += b[k] ?? 0;
  }
  return out;
}

const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 10000) / 100 : null);

export function computeRates(c: DeliverabilityCounts): DeliverabilityRates {
  const final = c.delivered + c.hardBounces + c.policyBlocks;
  return {
    final,
    deliveryRate: pct(c.delivered, final),
    hardBounceRate: pct(c.hardBounces, final),
    softBounceRate: pct(c.softBounces, final + c.softBounces),
    policyBlockRate: pct(c.policyBlocks, final),
    complaintRate: pct(c.complaints, c.delivered),
    openRate: pct(c.opens, c.delivered),
    clickRate: pct(c.clicks, c.delivered),
  };
}

/** Minimum final outcomes before a rate means anything. */
export const MIN_SAMPLE = 100;
export const BOUNCE_LIMIT = 2; // percent, hard bounces + policy blocks
export const COMPLAINT_LIMIT = 0.1; // percent

export function healthFor(c: DeliverabilityCounts): HealthLevel {
  const final = c.delivered + c.hardBounces + c.policyBlocks;
  if (final < MIN_SAMPLE) return 'unknown';
  const bounce = ((c.hardBounces + c.policyBlocks) / final) * 100;
  const complaint = c.delivered > 0 ? (c.complaints / c.delivered) * 100 : 0;
  if (bounce > BOUNCE_LIMIT || complaint > COMPLAINT_LIMIT) return 'critical';
  if (bounce > BOUNCE_LIMIT / 2 || complaint > COMPLAINT_LIMIT / 2) return 'warn';
  return 'ok';
}

export function toStats(counts: DeliverabilityCounts): DeliverabilityStats {
  return {counts, rates: computeRates(counts), health: healthFor(counts)};
}
