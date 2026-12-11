import {providerGroup} from '@plunk/shared';
import type {
  AdminBlocklistResult,
  AdminProviderMatrix,
  AdminReputationNote,
  AdminReputationRow,
  AdminReputationTable,
  DeliverabilityCounts,
  ProviderGroupKey,
} from '@plunk/types';

import {prisma} from '../database/prisma.js';
import {addCounts, computeRates, emptyCounts, toStats} from './admin/rates.js';
import {BlocklistService} from './BlocklistService.js';
import {MtaService} from './MtaService.js';

export const PROVIDER_COLUMNS: ProviderGroupKey[] = ['gmail', 'yahoo', 'microsoft', 'apple', 'aol', 'other'];

export interface StatRow {
  day: string; // YYYY-MM-DD
  key: string;
  recipientDomain: string; // '' = all providers
  counts: DeliverabilityCounts;
}

export interface Aggregated {
  overall: DeliverabilityCounts;
  providers: Partial<Record<ProviderGroupKey, DeliverabilityCounts>>;
  /** Delivery rate (percent) per day, in the order of `days`; null where nothing final. */
  trend: (number | null)[];
}

/**
 * Pure. Fold daily stat rows into per-key aggregates. `overall` is the sum of the '' rows
 * (never the per-provider rows, which would double count). Per-provider rows are mapped through
 * providerGroup and summed. When a key only has provider rows (no '' row), overall falls back
 * to their sum.
 */
export function aggregate(rows: StatRow[], days: string[]): Map<string, Aggregated> {
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  const byKey = new Map<
    string,
    {all: DeliverabilityCounts; hasAll: boolean; sumProv: DeliverabilityCounts; providers: Aggregated['providers']; perDay: DeliverabilityCounts[]; perDayProv: DeliverabilityCounts[]}
  >();
  for (const r of rows) {
    if (!dayIndex.has(r.day)) continue;
    let e = byKey.get(r.key);
    if (!e) {
      e = {
        all: emptyCounts(),
        hasAll: false,
        sumProv: emptyCounts(),
        providers: {},
        perDay: days.map(emptyCounts),
        perDayProv: days.map(emptyCounts),
      };
      byKey.set(r.key, e);
    }
    const i = dayIndex.get(r.day)!;
    if (r.recipientDomain === '') {
      e.hasAll = true;
      e.all = addCounts(e.all, r.counts);
      e.perDay[i] = addCounts(e.perDay[i]!, r.counts);
    } else {
      const g = providerGroup(r.recipientDomain);
      e.providers[g] = addCounts(e.providers[g] ?? emptyCounts(), r.counts);
      e.sumProv = addCounts(e.sumProv, r.counts);
      e.perDayProv[i] = addCounts(e.perDayProv[i]!, r.counts);
    }
  }
  const out = new Map<string, Aggregated>();
  for (const [key, e] of byKey) {
    const dayCounts = e.hasAll ? e.perDay : e.perDayProv;
    out.set(key, {
      overall: e.hasAll ? e.all : e.sumProv,
      providers: e.providers,
      trend: dayCounts.map(c => computeRates(c).deliveryRate),
    });
  }
  return out;
}

const dayStr = (d: Date) => d.toISOString().slice(0, 10);

/** The last `n` UTC days ending today, oldest first. */
export function lastDays(n: number, now = new Date()): string[] {
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({length: n}, (_, i) => dayStr(new Date(base - (n - 1 - i) * 86_400_000)));
}

/** Build the matrix from aggregated rows. */
export function buildMatrix(
  rowDimension: 'project' | 'domain',
  agg: Map<string, Aggregated>,
  labels: Map<string, string>,
): AdminProviderMatrix {
  const rows = [...agg.entries()].map(([key, a]) => {
    const cells: AdminProviderMatrix['rows'][number]['cells'] = {};
    for (const g of PROVIDER_COLUMNS) {
      const c = a.providers[g];
      if (c) cells[g] = toStats(c);
    }
    return {key, label: labels.get(key) ?? key, overall: toStats(a.overall), cells};
  });
  rows.sort((a, b) => b.overall.rates.final - a.overall.rates.final || a.label.localeCompare(b.label));
  return {rowDimension, columns: PROVIDER_COLUMNS, rows};
}

const noteOf = (n: {
  id: string;
  subjectType: string;
  subject: string;
  source: string;
  rating: string | null;
  spamRate: number | null;
  note: string | null;
  observedOn: Date;
  createdAt: Date;
}): AdminReputationNote => ({
  id: n.id,
  subjectType: n.subjectType as AdminReputationNote['subjectType'],
  subject: n.subject,
  source: n.source as AdminReputationNote['source'],
  rating: n.rating,
  spamRate: n.spamRate,
  note: n.note,
  observedOn: n.observedOn.toISOString().slice(0, 10),
  createdAt: n.createdAt.toISOString(),
});

async function statRows(dimension: string, days: string[]): Promise<StatRow[]> {
  const rows = await prisma.mtaDailyStat.findMany({
    where: {dimension, day: {gte: new Date(`${days[0]}T00:00:00Z`), lte: new Date(`${days[days.length - 1]}T00:00:00Z`)}},
  });
  return rows.map(r => ({
    day: dayStr(r.day),
    key: r.key,
    recipientDomain: r.recipientDomain,
    counts: {
      injected: r.injected,
      delivered: r.delivered,
      hardBounces: r.hardBounces,
      softBounces: r.softBounces,
      policyBlocks: r.policyBlocks,
      complaints: r.complaints,
      unsubscribes: r.unsubscribes,
      opens: r.opens,
      clicks: r.clicks,
    },
  }));
}

const EMPTY: Aggregated = {overall: emptyCounts(), providers: {}, trend: []};

export class ReputationService {
  public static async table(type: 'ip' | 'domain', now = new Date()): Promise<AdminReputationTable> {
    const days = lastDays(7, now);
    const agg = aggregate(await statRows(type, days), days);

    // Subject list: what stats know about plus what is configured now.
    let subjects: {key: string; subject: string; pool: string | null; projectId: string | null; projectName: string | null}[] = [];
    if (type === 'ip') {
      const addr = await BlocklistService.addressByName();
      const pools = new Map<string, string>();
      try {
        for (const ip of (await MtaService.state()).ips) pools.set(ip.name, ip.pool ?? "");
      } catch {
        /* MTA unreachable */
      }
      const keys = new Set([...agg.keys(), ...pools.keys()]);
      subjects = [...keys].map(key => ({
        key,
        subject: addr.get(key) ?? key,
        pool: pools.get(key) || null,
        projectId: null,
        projectName: null,
      }));
    } else {
      const domains = await prisma.domain.findMany({
        where: {verified: true},
        select: {domain: true, project: {select: {id: true, name: true}}},
      });
      const owner = new Map(domains.map(d => [d.domain.toLowerCase(), d.project]));
      const keys = new Set([...agg.keys(), ...owner.keys()]);
      subjects = [...keys].map(key => ({
        key,
        subject: key,
        pool: null,
        projectId: owner.get(key)?.id ?? null,
        projectName: owner.get(key)?.name ?? null,
      }));
    }

    const subjectNames = [...new Set(subjects.map(s => s.subject))];
    const [checks, notes] = subjectNames.length
      ? await Promise.all([
          prisma.blocklistCheck.findMany({where: {subjectType: type, subject: {in: subjectNames}}}),
          prisma.reputationNote.findMany({
            where: {subjectType: type, subject: {in: subjectNames}},
            orderBy: [{observedOn: 'desc'}, {createdAt: 'desc'}],
          }),
        ])
      : [[], []];

    const rows: AdminReputationRow[] = subjects.map(s => {
      const a = agg.get(s.key) ?? EMPTY;
      const mine = checks.filter(c => c.subject === s.subject);
      const results: AdminBlocklistResult[] = mine.map(c => ({
        list: c.list,
        listed: c.listed,
        response: c.response,
        error: c.error,
        checkedAt: c.checkedAt.toISOString(),
      }));
      // Latest reading per source.
      const seen = new Set<string>();
      const latest = notes
        .filter(n => n.subject === s.subject)
        .filter(n => (seen.has(n.source) ? false : (seen.add(n.source), true)))
        .map(noteOf);
      const providers: AdminReputationRow['providers'] = {};
      for (const g of PROVIDER_COLUMNS) if (a.providers[g]) providers[g] = toStats(a.providers[g]!);
      const checkedAt = mine.reduce<Date | null>((m, c) => (!m || c.checkedAt > m ? c.checkedAt : m), null);
      return {
        subjectType: type,
        subject: s.subject,
        pool: s.pool,
        projectId: s.projectId,
        projectName: s.projectName,
        providers,
        overall: toStats(a.overall),
        trend: a.trend.length ? a.trend : days.map(() => null),
        blocklists: {
          listed: results.filter(r => r.listed).length,
          checked: results.filter(r => !r.error).length,
          errors: results.filter(r => r.error).length,
          results,
        },
        notes: latest,
        checkedAt: checkedAt ? checkedAt.toISOString() : null,
      };
    });

    // Listed first, then worst delivery health, then volume.
    const rank = {critical: 0, warn: 1, ok: 2, unknown: 3} as const;
    rows.sort(
      (a, b) =>
        b.blocklists.listed - a.blocklists.listed ||
        rank[a.overall.health] - rank[b.overall.health] ||
        b.overall.rates.final - a.overall.rates.final ||
        a.subject.localeCompare(b.subject),
    );

    const latestCheck = await prisma.blocklistCheck.aggregate({where: {subjectType: type}, _max: {checkedAt: true}});
    return {rows, blocklistsCheckedAt: latestCheck._max.checkedAt?.toISOString() ?? null};
  }

  public static async matrix(
    rowDimension: 'project' | 'domain',
    range?: {from?: string; to?: string},
    now = new Date(),
  ): Promise<AdminProviderMatrix> {
    let days: string[];
    if (range?.from) {
      const to = range.to ?? dayStr(now);
      const start = Date.parse(`${range.from}T00:00:00Z`);
      const end = Date.parse(`${to}T00:00:00Z`);
      const n = Math.max(1, Math.min(90, Math.round((end - start) / 86_400_000) + 1));
      days = Array.from({length: n}, (_, i) => dayStr(new Date(start + i * 86_400_000)));
    } else {
      days = lastDays(7, now);
    }
    const agg = aggregate(await statRows(rowDimension, days), days);
    const labels = new Map<string, string>();
    if (rowDimension === 'project' && agg.size) {
      const projects = await prisma.project.findMany({where: {id: {in: [...agg.keys()]}}, select: {id: true, name: true}});
      for (const p of projects) labels.set(p.id, p.name);
    }
    return buildMatrix(rowDimension, agg, labels);
  }
}
