import type {AdminDisabledReason, AdminDomainRow, AdminProjectRow, DeliverabilityCounts, DeliverabilityStats} from '@plunk/types';
import {EmailStatus} from '@plunk/db';

import {prisma} from '../../database/prisma.js';
import {redis} from '../../database/redis.js';
import {ApiKeyService} from '../ApiKeyService.js';
import {BillingLimitService} from '../BillingLimitService.js';
import {Keys} from '../keys.js';
import {SecurityService} from '../SecurityService.js';
import {addCounts, emptyCounts, healthFor, toStats} from './rates.js';

/** Midnight UTC, `daysBack` days before today (0 = today). */
export function utcDay(daysBack = 0): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysBack);
  return d;
}

export function monthStart(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/** Sum the rollup over `days` days (today included) for each key of a dimension. */
export async function rollupCounts(
  dimension: string,
  keys: string[] | null,
  days: number,
): Promise<Map<string, DeliverabilityCounts>> {
  const rows = await prisma.mtaDailyStat.findMany({
    where: {
      dimension,
      recipientDomain: '',
      day: {gte: utcDay(days - 1)},
      ...(keys ? {key: {in: keys}} : {}),
    },
  });
  const out = new Map<string, DeliverabilityCounts>();
  for (const r of rows) {
    out.set(r.key, addCounts(out.get(r.key) ?? emptyCounts(), r));
  }
  return out;
}

export const statsOf = (counts: DeliverabilityCounts | undefined): DeliverabilityStats =>
  toStats(counts ?? emptyCounts());

/** Project ids whose 7 day health is warn or critical, worst first. */
export async function flaggedProjectIds(): Promise<string[]> {
  const counts = await rollupCounts('project', null, 7);
  const rank = {critical: 0, warn: 1} as const;
  return [...counts.entries()]
    .map(([id, c]) => ({id, c, health: healthFor(c)}))
    .filter((x): x is {id: string; c: DeliverabilityCounts; health: 'critical' | 'warn'} =>
      x.health === 'critical' || x.health === 'warn',
    )
    .sort((a, b) => {
      if (rank[a.health] !== rank[b.health]) return rank[a.health] - rank[b.health];
      const bounce = (x: DeliverabilityCounts) => (x.hardBounces + x.policyBlocks) / Math.max(1, x.delivered + x.hardBounces + x.policyBlocks);
      return bounce(b.c) - bounce(a.c);
    })
    .map(x => x.id);
}

/** Emails created this month that count as usage (never failed or cancelled), by project. */
export async function emailsThisMonth(projectIds: string[]): Promise<Map<string, number>> {
  if (projectIds.length === 0) return new Map();
  const rows = await prisma.email.groupBy({
    by: ['projectId'],
    where: {
      projectId: {in: projectIds},
      status: {notIn: [EmailStatus.FAILED, EmailStatus.CANCELLED]},
      createdAt: {gte: monthStart()},
    },
    _count: {_all: true},
  });
  return new Map(rows.map(r => [r.projectId, r._count._all]));
}

type ProjectWithRelations = Awaited<ReturnType<typeof loadProjects>>[number];

function loadProjects(ids: string[]) {
  return prisma.project.findMany({
    where: {id: {in: ids}},
    include: {
      members: {include: {user: {select: {id: true, email: true}}}, orderBy: {createdAt: 'asc'}},
      domains: {select: {verified: true}},
    },
  });
}

function toRow(
  p: ProjectWithRelations,
  usage: Map<string, number>,
  stats: Map<string, DeliverabilityCounts>,
): AdminProjectRow {
  const owner = p.members.find(m => m.role === 'OWNER') ?? p.members[0];
  return {
    id: p.id,
    name: p.name,
    plan: p.plan,
    disabled: p.disabled,
    disabledReason: (p.disabledReason as AdminDisabledReason | null) ?? null,
    owner: owner ? {id: owner.user.id, email: owner.user.email} : null,
    memberCount: p.members.length,
    domainCount: p.domains.length,
    verifiedDomainCount: p.domains.filter(d => d.verified).length,
    emailsThisMonth: usage.get(p.id) ?? 0,
    last7d: statsOf(stats.get(p.id)),
    createdAt: p.createdAt.toISOString(),
  };
}

/** Rows for a set of project ids, in the order given. Batched: three queries however many ids. */
export async function projectRows(ids: string[]): Promise<AdminProjectRow[]> {
  if (ids.length === 0) return [];
  const [projects, usage, stats] = await Promise.all([loadProjects(ids), emailsThisMonth(ids), rollupCounts('project', ids, 7)]);
  const byId = new Map(projects.map(p => [p.id, p]));
  return ids.flatMap(id => {
    const p = byId.get(id);
    return p ? [toRow(p, usage, stats)] : [];
  });
}

export async function domainRows(
  domains: {
    id: string;
    domain: string;
    projectId: string;
    verified: boolean;
    disabled: boolean;
    disabledReason: string | null;
    disabledAt: Date | null;
    createdAt: Date;
    project: {name: string};
  }[],
): Promise<AdminDomainRow[]> {
  const stats = await rollupCounts('domain', domains.map(d => d.domain), 7);
  return domains.map(d => ({
    id: d.id,
    domain: d.domain,
    projectId: d.projectId,
    projectName: d.project.name,
    verified: d.verified,
    disabled: d.disabled,
    disabledReason: d.disabledReason,
    disabledAt: d.disabledAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    last7d: statsOf(stats.get(d.domain)),
  }));
}

/** Drop every cache that could keep serving the old disabled/plan/limits state. */
export async function invalidateProject(project: {id: string; public: string}) {
  const keys = await prisma.apiKey.findMany({where: {projectId: project.id}, select: {hash: true}});
  await Promise.allSettled([
    redis.del(Keys.Project.id(project.id)),
    redis.del(Keys.Project.public(project.public)),
    ApiKeyService.invalidate(keys.map(key => key.hash)),
    SecurityService.invalidateCache(project.id),
    BillingLimitService.invalidateCache(project.id),
  ]);
}

export async function invalidateDomain(domain: {id: string; projectId: string}) {
  await Promise.allSettled([redis.del(Keys.Domain.id(domain.id)), redis.del(Keys.Domain.project(domain.projectId))]);
}

/** Opaque keyset cursor over (createdAt, id). */
export const encodeCursor = (d: {createdAt: Date; id: string}) =>
  Buffer.from(`${d.createdAt.toISOString()}|${d.id}`).toString('base64url');

export function cursorWhere(cursor: string | undefined) {
  if (!cursor) return {};
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const createdAt = new Date(iso ?? '');
  if (!id || Number.isNaN(createdAt.getTime())) return {};
  return {OR: [{createdAt: {lt: createdAt}}, {createdAt, id: {lt: id}}]};
}
