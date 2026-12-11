import type {DeliverabilityCounts, DeliverabilityRow, DeliverabilityStats, HealthLevel, ProviderGroupKey} from '@plunk/types';
import {providerGroup} from '@plunk/shared/provider-groups';

export const PROVIDER_LABEL: Record<ProviderGroupKey, string> = {
  gmail: 'Gmail',
  yahoo: 'Yahoo',
  microsoft: 'Microsoft',
  apple: 'Apple',
  aol: 'AOL',
  other: 'Other',
};
export const PROVIDER_ORDER: ProviderGroupKey[] = ['gmail', 'yahoo', 'microsoft', 'apple', 'aol', 'other'];

export const METRIC_LABEL: Record<string, string> = {
  hard_bounce_rate: 'Hard bounce rate (%)',
  policy_block_rate: 'Policy block rate (%)',
  bounce_rate: 'Bounce rate, hard + policy (%)',
  deferral_rate: 'Deferral rate (%)',
  complaint_rate: 'Complaint rate (%)',
  delivery_rate: 'Delivery rate (%)',
  deferral_spike: 'Deferral spike (× previous window)',
  volume_drop: 'Volume (% of previous window)',
  blocklisted: 'Blocklisted (1 = listed)',
};

/** Accepts a bare array or a `{rows}` / `{items}` page, so the UI works with any list shape. Never returns undefined. */
export function asList<T>(d: T[] | {rows?: T[]; items?: T[]} | undefined | null): T[] {
  if (!d) return [];
  if (Array.isArray(d)) return d;
  return d.rows ?? d.items ?? [];
}

const EMPTY: DeliverabilityCounts = {injected: 0, delivered: 0, hardBounces: 0, softBounces: 0, policyBlocks: 0, complaints: 0, unsubscribes: 0, opens: 0, clicks: 0};

/** Same definitions as the API: final = delivered + hard + policy. */
export function statsOf(counts: DeliverabilityCounts): DeliverabilityStats {
  const c = counts;
  const final = c.delivered + c.hardBounces + c.policyBlocks;
  const r = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);
  const rates = {
    final,
    deliveryRate: r(c.delivered, final),
    hardBounceRate: r(c.hardBounces, final),
    softBounceRate: r(c.softBounces, final + c.softBounces),
    policyBlockRate: r(c.policyBlocks, final),
    complaintRate: r(c.complaints, c.delivered),
    openRate: r(c.opens, c.delivered),
    clickRate: r(c.clicks, c.delivered),
  };
  const bounce = final > 0 ? ((c.hardBounces + c.policyBlocks) / final) * 100 : 0;
  const compl = rates.complaintRate ?? 0;
  let health: HealthLevel = 'ok';
  if (final < 100) health = 'unknown';
  else if (bounce > 2 || compl > 0.1) health = 'critical';
  else if (bounce > 1 || compl > 0.05) health = 'warn';
  return {counts, rates, health};
}

/** Roll per-recipient-domain provider rows up into Gmail / Yahoo / Microsoft / Apple / AOL / Other. */
export function groupProviders(rows: DeliverabilityRow[]): Partial<Record<ProviderGroupKey, DeliverabilityStats>> {
  const sums: Partial<Record<ProviderGroupKey, DeliverabilityCounts>> = {};
  for (const row of rows) {
    const g = providerGroup(row.key) as ProviderGroupKey;
    const s = (sums[g] ??= {...EMPTY});
    for (const k of Object.keys(EMPTY) as (keyof DeliverabilityCounts)[]) s[k] += row.counts[k] ?? 0;
  }
  const out: Partial<Record<ProviderGroupKey, DeliverabilityStats>> = {};
  for (const g of PROVIDER_ORDER) if (sums[g]) out[g] = statsOf(sums[g]!);
  return out;
}

export const HEALTH_RANK: Record<HealthLevel, number> = {critical: 0, warn: 1, ok: 2, unknown: 3};
