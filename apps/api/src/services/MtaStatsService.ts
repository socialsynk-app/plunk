import {Prisma} from '@plunk/db';
import type {
  DeliverabilityCounts,
  DeliverabilityDimension,
  DeliverabilityQuery,
  DeliverabilityRow,
  DeliverabilitySeriesPoint,
  DeliverabilityStats,
} from '@plunk/types';
import signale from 'signale';

import {MTA_EVENT_RETENTION_DAYS} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {addCounts, emptyCounts, toStats} from './admin/rates.js';

/**
 * Deliverability rollup and reads.
 *
 * `mta_events` has one row per MTA log record. `mta_daily_stats` folds it into one row per
 * (day, dimension, key, recipient provider). A day is recomputed from scratch and replaced in
 * one transaction, so a refresh can run any number of times and a backfill is the same call
 * for an older day. Opens, clicks, unsubscribes and injected counts come from `events` and
 * `emails`, because the MTA never sees them.
 *
 * QUOTA events (mailbox full, expired) fold into softBounces: the contract has no separate
 * column and both mean "not delivered, not the recipient's fault".
 */

export type StatDimension = Exclude<DeliverabilityDimension, 'provider'> | 'global';
const DIMENSIONS: StatDimension[] = ['global', 'ip', 'pool', 'domain', 'project'];

export interface FineRow {
  day: string; // YYYY-MM-DD
  ip: string | null;
  pool: string | null;
  domain: string | null;
  project: string | null;
  /** Recipient provider domain; '' when unknown. */
  rd: string;
  counts: Partial<DeliverabilityCounts>;
}

export interface FoldedRow {
  day: string;
  dimension: StatDimension;
  key: string;
  recipientDomain: string;
  counts: DeliverabilityCounts;
}

export interface Filters {
  projectId?: string;
  domain?: string;
  ip?: string;
  pool?: string;
  provider?: string;
}

const utcDay = (d: Date) => d.toISOString().slice(0, 10);
export const startOfUtcDay = (d: Date) => new Date(`${utcDay(d)}T00:00:00.000Z`);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** Pure: spread fine-grained rows into per-dimension rows, with an all-providers row and one per provider. */
export function foldRows(rows: FineRow[]): FoldedRow[] {
  const out = new Map<string, FoldedRow>();
  const add = (day: string, dimension: StatDimension, key: string, rd: string, counts: Partial<DeliverabilityCounts>) => {
    const id = `${day}\u0000${dimension}\u0000${key}\u0000${rd}`;
    const existing = out.get(id);
    if (existing) {
      existing.counts = addCounts(existing.counts, counts);
    } else {
      out.set(id, {day, dimension, key, recipientDomain: rd, counts: addCounts(emptyCounts(), counts)});
    }
  };

  for (const r of rows) {
    const keys: [StatDimension, string | null][] = [
      ['global', 'all'],
      ['ip', r.ip],
      ['pool', r.pool],
      ['domain', r.domain],
      ['project', r.project],
    ];
    for (const [dimension, key] of keys) {
      if (!key) continue;
      add(r.day, dimension, key, '', r.counts);
      if (r.rd) add(r.day, dimension, key, r.rd, r.counts);
    }
  }
  return [...out.values()];
}

type Sql = Prisma.Sql;

/** WHERE fragments for a query over mta_events (columns) or emails (computed expressions). */
function conditions(f: Filters, cols: {project: Sql; domain: Sql; ip: Sql; pool: Sql; provider: Sql}): Sql {
  const parts: Sql[] = [];
  if (f.projectId) parts.push(Prisma.sql`AND ${cols.project} = ${f.projectId}`);
  if (f.domain) parts.push(Prisma.sql`AND ${cols.domain} = ${f.domain}`);
  if (f.ip) parts.push(Prisma.sql`AND ${cols.ip} = ${f.ip}`);
  if (f.pool) parts.push(Prisma.sql`AND ${cols.pool} = ${f.pool}`);
  if (f.provider) parts.push(Prisma.sql`AND ${cols.provider} = ${f.provider}`);
  return parts.length ? Prisma.join(parts, ' ') : Prisma.empty;
}

const EVENT_COLS = {
  project: Prisma.raw('"projectId"'),
  domain: Prisma.raw('"fromDomain"'),
  ip: Prisma.raw('"egressSource"'),
  pool: Prisma.raw('"egressPool"'),
  provider: Prisma.raw('"recipientDomain"'),
};
const MAIL_DOMAIN = Prisma.raw(`lower(split_part(m."from", '@', 2))`);
const RCPT_DOMAIN = Prisma.raw(`lower(split_part(c."email", '@', 2))`);
const EMAIL_COLS = {
  project: Prisma.raw('m."projectId"'),
  domain: MAIL_DOMAIN,
  ip: Prisma.raw('m."egressSource"'),
  pool: Prisma.raw('m."egressPool"'),
  provider: RCPT_DOMAIN,
};

type RawRow = {
  day: string;
  ip: string | null;
  pool: string | null;
  domain: string | null;
  project: string | null;
  rd: string | null;
  [k: string]: unknown;
};

const num = (v: unknown) => Number(v ?? 0);

/** All counts for [start, end), at the finest grain, optionally narrowed by filters. */
export async function fineRows(start: Date, end: Date, filters: Filters = {}): Promise<FineRow[]> {
  const evWhere = conditions(filters, EVENT_COLS);
  const emWhere = conditions(filters, EMAIL_COLS);

  const [events, engagement, unsubs, injected] = await Promise.all([
    prisma.$queryRaw<RawRow[]>(Prisma.sql`
      SELECT to_char("occurredAt", 'YYYY-MM-DD') AS day,
             "egressSource" AS ip, "egressPool" AS pool, "fromDomain" AS domain, "projectId" AS project,
             COALESCE("recipientDomain", '') AS rd,
             (count(*) FILTER (WHERE kind = 'DELIVERED'))::int AS delivered,
             (count(*) FILTER (WHERE kind = 'HARD'))::int AS hard,
             (count(*) FILTER (WHERE kind IN ('SOFT', 'QUOTA')))::int AS soft,
             (count(*) FILTER (WHERE kind = 'POLICY'))::int AS policy,
             (count(*) FILTER (WHERE kind = 'COMPLAINT'))::int AS complaints
      FROM mta_events
      WHERE "occurredAt" >= ${start} AND "occurredAt" < ${end} AND simulated = false ${evWhere}
      GROUP BY 1, 2, 3, 4, 5, 6`),
    prisma.$queryRaw<RawRow[]>(Prisma.sql`
      SELECT to_char(ev."createdAt", 'YYYY-MM-DD') AS day,
             m."egressSource" AS ip, m."egressPool" AS pool, ${MAIL_DOMAIN} AS domain, m."projectId" AS project,
             COALESCE(${RCPT_DOMAIN}, '') AS rd,
             (count(DISTINCT ev."emailId") FILTER (WHERE ev.name = 'email.open'))::int AS opens,
             (count(DISTINCT ev."emailId") FILTER (WHERE ev.name = 'email.click'))::int AS clicks
      FROM events ev
      JOIN emails m ON m.id = ev."emailId"
      JOIN contacts c ON c.id = m."contactId"
      WHERE ev."createdAt" >= ${start} AND ev."createdAt" < ${end}
        AND ev.name IN ('email.open', 'email.click') AND m.simulated = false ${emWhere}
      GROUP BY 1, 2, 3, 4, 5, 6`),
    prisma.$queryRaw<RawRow[]>(Prisma.sql`
      SELECT to_char(m."unsubscribedAt", 'YYYY-MM-DD') AS day,
             m."egressSource" AS ip, m."egressPool" AS pool, ${MAIL_DOMAIN} AS domain, m."projectId" AS project,
             COALESCE(${RCPT_DOMAIN}, '') AS rd,
             count(*)::int AS unsubs
      FROM emails m
      JOIN contacts c ON c.id = m."contactId"
      WHERE m."unsubscribedAt" >= ${start} AND m."unsubscribedAt" < ${end} AND m.simulated = false ${emWhere}
      GROUP BY 1, 2, 3, 4, 5, 6`),
    // Injected has no IP: the egress is only known once the MTA logs an outcome.
    prisma.$queryRaw<RawRow[]>(Prisma.sql`
      SELECT to_char(m."sentAt", 'YYYY-MM-DD') AS day,
             NULL::text AS ip, NULL::text AS pool, ${MAIL_DOMAIN} AS domain, m."projectId" AS project,
             COALESCE(${RCPT_DOMAIN}, '') AS rd,
             count(*)::int AS injected
      FROM emails m
      JOIN contacts c ON c.id = m."contactId"
      WHERE m."sentAt" >= ${start} AND m."sentAt" < ${end} AND m.simulated = false
        ${filters.ip || filters.pool ? Prisma.sql`AND false` : Prisma.empty} ${emWhere}
      GROUP BY 1, 2, 3, 4, 5, 6`),
  ]);

  const base = (r: RawRow) => ({
    day: r.day,
    ip: r.ip || null,
    pool: r.pool || null,
    domain: r.domain || null,
    project: r.project || null,
    rd: r.rd ?? '',
  });
  return [
    ...events.map(r => ({
      ...base(r),
      counts: {
        delivered: num(r.delivered),
        hardBounces: num(r.hard),
        softBounces: num(r.soft),
        policyBlocks: num(r.policy),
        complaints: num(r.complaints),
      },
    })),
    ...engagement.map(r => ({...base(r), counts: {opens: num(r.opens), clicks: num(r.clicks)}})),
    ...unsubs.map(r => ({...base(r), counts: {unsubscribes: num(r.unsubs)}})),
    ...injected.map(r => ({...base(r), counts: {injected: num(r.injected)}})),
  ];
}

const CHUNK = 1000;

export class MtaStatsService {
  /** Replace one UTC day's rollup with a fresh computation. Safe to repeat. */
  public static async recomputeDay(day: Date): Promise<number> {
    const start = startOfUtcDay(day);
    const end = addDays(start, 1);
    const folded = foldRows(await fineRows(start, end));

    const data = folded.map(r => ({
      day: start,
      dimension: r.dimension,
      key: r.key,
      recipientDomain: r.recipientDomain,
      ...r.counts,
    }));

    await prisma.$transaction(async tx => {
      await tx.mtaDailyStat.deleteMany({where: {day: start}});
      for (let i = 0; i < data.length; i += CHUNK) {
        await tx.mtaDailyStat.createMany({data: data.slice(i, i + CHUNK)});
      }
    });
    return data.length;
  }

  /** Today's rows, refreshed every few minutes. */
  public static refreshToday(now = new Date()) {
    return this.recomputeDay(now);
  }

  /** Yesterday's final numbers, after late records have arrived. */
  public static finalizeYesterday(now = new Date()) {
    return this.recomputeDay(addDays(now, -1));
  }

  /** Rebuild a date range (inclusive) from the raw tables. Only as old as the retention window allows for events. */
  public static async backfill(from: Date, to: Date): Promise<{days: number; rows: number}> {
    let days = 0;
    let rows = 0;
    for (let d = startOfUtcDay(from); d <= startOfUtcDay(to); d = addDays(d, 1)) {
      rows += await this.recomputeDay(d);
      days += 1;
    }
    return {days, rows};
  }

  /** Delete raw events past the retention window, in batches so the table is never locked for long. */
  public static async purgeOldEvents(now = new Date(), retentionDays = MTA_EVENT_RETENTION_DAYS): Promise<number> {
    const cutoff = addDays(now, -retentionDays);
    let total = 0;
    for (;;) {
      const deleted = await prisma.$executeRaw`
        DELETE FROM mta_events WHERE id IN (SELECT id FROM mta_events WHERE "occurredAt" < ${cutoff} LIMIT 10000)`;
      total += deleted;
      if (deleted < 10000) break;
    }
    if (total > 0) signale.info(`[MTA-STATS] Purged ${total} mta_events older than ${retentionDays} days`);
    return total;
  }

  // ------------------------------------------------------------------ reads

  /** The range, defaulting to the last 7 days ending today. */
  public static range(q: DeliverabilityQuery, now = new Date()): {from: Date; to: Date} {
    const to = startOfUtcDay(q.to ? new Date(`${q.to}T00:00:00Z`) : now);
    const from = startOfUtcDay(q.from ? new Date(`${q.from}T00:00:00Z`) : addDays(to, -6));
    return {from, to};
  }

  private static filtersOf(q: DeliverabilityQuery): Filters {
    return {projectId: q.projectId, domain: q.domain, ip: q.ip, pool: q.pool, provider: q.provider};
  }

  /**
   * One filter or none maps onto a rollup row. Two or more filters are not in the rollup
   * and are computed from the raw events, which the (projectId|fromDomain|egress..., occurredAt) indexes bound.
   */
  private static singleScope(f: Filters): {dimension: StatDimension; key: string; provider?: string} | 'live' {
    const set = (Object.entries(f) as [keyof Filters, string | undefined][]).filter(([, v]) => !!v);
    if (set.length === 0) return {dimension: 'global', key: 'all'};
    if (set.length > 1) return 'live';
    const [name, value] = set[0]!;
    if (name === 'provider') return {dimension: 'global', key: 'all', provider: value};
    const dimension = ({projectId: 'project', domain: 'domain', ip: 'ip', pool: 'pool'} as const)[name];
    return {dimension, key: value!};
  }

  private static async rollup(
    dimension: StatDimension,
    from: Date,
    to: Date,
    opts: {key?: string; recipientDomain?: string; providers?: boolean} = {},
  ) {
    return prisma.mtaDailyStat.findMany({
      where: {
        dimension,
        day: {gte: from, lte: to},
        ...(opts.key !== undefined && {key: opts.key}),
        ...(opts.providers ? {recipientDomain: {not: ''}} : {recipientDomain: opts.recipientDomain ?? ''}),
      },
    });
  }

  private static sum(rows: Partial<DeliverabilityCounts>[]): DeliverabilityCounts {
    return rows.reduce<DeliverabilityCounts>((acc, r) => addCounts(acc, r), emptyCounts());
  }

  private static series(rows: {day: Date | string; counts: DeliverabilityCounts}[]): DeliverabilitySeriesPoint[] {
    const byDay = new Map<string, DeliverabilityCounts>();
    for (const r of rows) {
      const day = typeof r.day === 'string' ? r.day : utcDay(r.day);
      byDay.set(day, addCounts(byDay.get(day) ?? emptyCounts(), r.counts));
    }
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, counts]) => ({day, counts}));
  }

  private static async liveFolded(q: DeliverabilityQuery) {
    const {from, to} = this.range(q);
    return foldRows(await fineRows(from, addDays(to, 1), this.filtersOf(q)));
  }

  /** Totals, daily series and per-provider rows for the query scope. */
  public static async summary(q: DeliverabilityQuery) {
    const {from, to} = this.range(q);
    const scope = this.singleScope(this.filtersOf(q));

    let totalsRows: {day: Date | string; counts: DeliverabilityCounts}[];
    let providerRows: {key: string; counts: DeliverabilityCounts}[];

    if (scope === 'live') {
      const folded = await this.liveFolded(q);
      // Combined filters narrow the all-providers rows of the global dimension.
      totalsRows = folded.filter(r => r.dimension === 'global' && r.recipientDomain === '');
      providerRows = folded.filter(r => r.dimension === 'global' && r.recipientDomain !== '').map(r => ({key: r.recipientDomain, counts: r.counts}));
    } else {
      const rd = scope.provider;
      const rows = await this.rollup(scope.dimension, from, to, {key: scope.key, recipientDomain: rd ?? ''});
      totalsRows = rows.map(r => ({day: r.day, counts: this.countsOf(r)}));
      providerRows = rd
        ? []
        : (await this.rollup(scope.dimension, from, to, {key: scope.key, providers: true})).map(r => ({
            key: r.recipientDomain,
            counts: this.countsOf(r),
          }));
    }

    const byProvider = new Map<string, DeliverabilityCounts>();
    for (const r of providerRows) byProvider.set(r.key, addCounts(byProvider.get(r.key) ?? emptyCounts(), r.counts));

    const providers: DeliverabilityRow[] = [...byProvider.entries()]
      .map(([key, counts]) => ({key, label: key, ...toStats(counts)}))
      .sort((a, b) => b.rates.final + b.counts.softBounces - (a.rates.final + a.counts.softBounces));

    const series = this.series(totalsRows);
    const refreshed = await prisma.mtaDailyStat.aggregate({_max: {updatedAt: true}, where: {dimension: 'global'}});
    return {
      totals: toStats(this.sum(series.map(p => p.counts))),
      series,
      providers,
      refreshedAt: refreshed._max.updatedAt?.toISOString() ?? null,
    };
  }

  /** One row per key of a dimension over the range. Sorted by volume. */
  public static async groups(dimension: DeliverabilityDimension, q: DeliverabilityQuery): Promise<DeliverabilityRow[]> {
    const {from, to} = this.range(q);
    const filters = this.filtersOf(q);
    const hasFilter = Object.values(filters).some(Boolean);

    const totals = new Map<string, DeliverabilityCounts>();
    const put = (key: string, counts: DeliverabilityCounts) =>
      totals.set(key, addCounts(totals.get(key) ?? emptyCounts(), counts));

    if (!hasFilter) {
      if (dimension === 'provider') {
        for (const r of await this.rollup('global', from, to, {providers: true})) put(r.recipientDomain, this.countsOf(r));
      } else {
        for (const r of await this.rollup(dimension as StatDimension, from, to)) put(r.key, this.countsOf(r));
      }
    } else {
      for (const r of await this.liveFolded(q)) {
        if (dimension === 'provider') {
          if (r.dimension === 'global' && r.recipientDomain !== '') put(r.recipientDomain, r.counts);
        } else if (r.dimension === dimension && r.recipientDomain === '') {
          put(r.key, r.counts);
        }
      }
    }

    const rows: DeliverabilityRow[] = [...totals.entries()].map(([key, counts]) => ({
      key,
      label: key,
      ...toStats(counts),
    }));
    await this.decorate(dimension, rows);
    return rows.sort(
      (a, b) =>
        b.counts.delivered + b.counts.hardBounces + b.counts.policyBlocks + b.counts.softBounces -
        (a.counts.delivered + a.counts.hardBounces + a.counts.policyBlocks + a.counts.softBounces),
    );
  }

  /** Daily series for one key of a dimension (or the whole platform for `global`). */
  public static async seriesFor(dimension: DeliverabilityDimension, key: string | undefined, q: DeliverabilityQuery) {
    const {from, to} = this.range(q);
    const filters = this.filtersOf(q);
    const hasFilter = Object.values(filters).some(Boolean);
    const dim = dimension === 'provider' ? 'global' : (dimension as StatDimension);

    if (!hasFilter && (dimension === 'global' || key)) {
      const rows =
        dimension === 'provider'
          ? await this.rollup('global', from, to, {key: 'all', recipientDomain: key})
          : await this.rollup(dim, from, to, {key: dimension === 'global' ? 'all' : key});
      return this.series(rows.map(r => ({day: r.day, counts: this.countsOf(r)})));
    }

    // Filtered or keyed-with-filters: scope the raw query by the key too.
    const scoped: DeliverabilityQuery = {...q};
    if (key) {
      if (dimension === 'ip') scoped.ip = key;
      if (dimension === 'pool') scoped.pool = key;
      if (dimension === 'domain') scoped.domain = key;
      if (dimension === 'project') scoped.projectId = key;
      if (dimension === 'provider') scoped.provider = key;
    }
    const scope = this.singleScope(this.filtersOf(scoped));
    if (scope !== 'live') {
      const rows = await this.rollup(scope.dimension, from, to, {key: scope.key, recipientDomain: scope.provider ?? ''});
      return this.series(rows.map(r => ({day: r.day, counts: this.countsOf(r)})));
    }
    const folded = await this.liveFolded(scoped);
    return this.series(folded.filter(r => r.dimension === 'global' && r.recipientDomain === ''));
  }

  private static countsOf(r: DeliverabilityCounts): DeliverabilityCounts {
    return {
      injected: r.injected,
      delivered: r.delivered,
      hardBounces: r.hardBounces,
      softBounces: r.softBounces,
      policyBlocks: r.policyBlocks,
      complaints: r.complaints,
      unsubscribes: r.unsubscribes,
      opens: r.opens,
      clicks: r.clicks,
    };
  }

  /** Human labels and context. Projects get their name, domains get their owner. */
  private static async decorate(dimension: DeliverabilityDimension, rows: DeliverabilityRow[]) {
    if (rows.length === 0) return;
    if (dimension === 'project') {
      const projects = await prisma.project.findMany({
        where: {id: {in: rows.map(r => r.key)}},
        select: {id: true, name: true, plan: true, disabled: true},
      });
      const byId = new Map(projects.map(p => [p.id, p]));
      for (const r of rows) {
        const p = byId.get(r.key);
        r.label = p?.name ?? r.key;
        r.meta = {projectName: p?.name ?? null, plan: p?.plan ?? null, disabled: p?.disabled ?? null};
      }
    } else if (dimension === 'domain') {
      const domains = await prisma.domain.findMany({
        where: {domain: {in: rows.map(r => r.key)}},
        select: {domain: true, verified: true, disabled: true, projectId: true, project: {select: {name: true}}},
      });
      const byDomain = new Map(domains.map(d => [d.domain, d]));
      for (const r of rows) {
        const d = byDomain.get(r.key);
        r.meta = {
          projectId: d?.projectId ?? null,
          projectName: d?.project.name ?? null,
          verified: d?.verified ?? null,
          disabled: d?.disabled ?? null,
        };
      }
    }
  }

  public static zeroStats(): DeliverabilityStats {
    return toStats(emptyCounts());
  }
}
