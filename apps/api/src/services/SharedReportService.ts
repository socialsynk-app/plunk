import {randomBytes} from 'node:crypto';

import type {Prisma} from '@plunk/db';
import {providerGroup} from '@plunk/shared';
import type {AdminSharedReport, DeliverabilityCounts, DeliverabilityRow, PublicSharedReport} from '@plunk/types';

import {DASHBOARD_URI} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {addCounts, emptyCounts, toStats} from './admin/rates.js';
import {MtaStatsService} from './MtaStatsService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReasonRow {
  code: string;
  count: number;
  /** Remote server text of the latest example. Server side only: never put it in a public payload. */
  sample: string | null;
}

/** Failure reasons grouped by enhanced code, else SMTP code, else classification. Counts only. */
export async function topFailureReasons(from: Date, to: Date, projectId?: string, take = 10): Promise<ReasonRow[]> {
  const end = new Date(to.getTime() + DAY_MS);
  const where: Prisma.MtaEventWhereInput = {
    simulated: false,
    kind: {in: ['HARD', 'SOFT', 'POLICY', 'QUOTA']},
    occurredAt: {gte: from, lt: end},
    ...(projectId ? {projectId} : {}),
  };
  const groups = await prisma.mtaEvent.groupBy({
    by: ['enhancedCode', 'smtpCode', 'classification'],
    where,
    _count: {_all: true},
    orderBy: {_count: {id: 'desc'}},
    take: take * 3,
  });
  const byCode = new Map<string, ReasonRow>();
  for (const g of groups) {
    const code = g.enhancedCode ?? (g.smtpCode !== null ? String(g.smtpCode) : (g.classification ?? 'Unknown'));
    const row = byCode.get(code) ?? {code, count: 0, sample: null};
    row.count += g._count._all;
    byCode.set(code, row);
  }
  return [...byCode.values()].sort((a, b) => b.count - a.count).slice(0, take);
}

type Explained = {explanation: string | null; fix: string | null};

/**
 * Plain-language explanation for a code, from BounceExplainerService when it exists. Loaded
 * dynamically so this file works before that service lands, and never throws.
 */
export async function explainCode(code: string, sample?: string | null): Promise<Explained> {
  const none: Explained = {explanation: null, fix: null};
  try {
    const specifier = './BounceExplainerService.js';
    const mod = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>;
    const svc = (mod.BounceExplainerService ?? mod) as Record<string, unknown>;
    const fn = (svc.explain ?? svc.explainCode) as ((...a: unknown[]) => unknown) | undefined;
    if (typeof fn !== 'function') return none;
    const out = (await fn.call(svc, code, sample ?? undefined)) as Record<string, unknown> | null | undefined;
    if (!out || typeof out !== 'object') return none;
    const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
    return {
      explanation: text(out.explanation) ?? text(out.summary) ?? text(out.meaning) ?? text(out.title),
      fix: text(out.fix) ?? text(out.nextStep) ?? text(out.action),
    };
  } catch {
    return none;
  }
}

const NOT_FOUND = Symbol('report-not-found');

const urlOf = (token: string) => `${DASHBOARD_URI.replace(/\/+$/, '')}/report/${token}`;

type ReportRow = {
  id: string;
  token: string;
  projectId: string;
  name: string;
  days: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  lastViewedAt: Date | null;
  views: number;
};

const toAdmin = (r: ReportRow, projectName: string): AdminSharedReport => ({
  id: r.id,
  projectId: r.projectId,
  projectName,
  name: r.name,
  days: r.days,
  url: urlOf(r.token),
  expiresAt: r.expiresAt?.toISOString() ?? null,
  revokedAt: r.revokedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
  lastViewedAt: r.lastViewedAt?.toISOString() ?? null,
  views: r.views,
});

export class SharedReportService {
  public static readonly NOT_FOUND = NOT_FOUND;

  /** 32 random bytes, base64url: 256 bits, unguessable. */
  public static newToken(): string {
    return randomBytes(32).toString('base64url');
  }

  public static async list(projectId?: string): Promise<AdminSharedReport[]> {
    const rows = await prisma.sharedReport.findMany({
      where: projectId ? {projectId} : {},
      orderBy: {createdAt: 'desc'},
      take: 500,
    });
    const projects = await prisma.project.findMany({
      where: {id: {in: [...new Set(rows.map(r => r.projectId))]}},
      select: {id: true, name: true},
    });
    const names = new Map(projects.map(p => [p.id, p.name]));
    return rows.map(r => toAdmin(r, names.get(r.projectId) ?? r.projectId));
  }

  /** Returns null when the project does not exist. */
  public static async create(
    input: {projectId: string; name: string; days: number; expiresInDays?: number},
    createdById: string | null,
  ): Promise<AdminSharedReport | null> {
    const project = await prisma.project.findUnique({where: {id: input.projectId}, select: {id: true, name: true}});
    if (!project) return null;
    const row = await prisma.sharedReport.create({
      data: {
        token: this.newToken(),
        projectId: project.id,
        name: input.name,
        days: input.days,
        expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * DAY_MS) : null,
        createdById,
      },
    });
    return toAdmin(row, project.name);
  }

  public static async revoke(id: string): Promise<AdminSharedReport | null> {
    const existing = await prisma.sharedReport.findUnique({where: {id}});
    if (!existing) return null;
    const row = existing.revokedAt ? existing : await prisma.sharedReport.update({where: {id}, data: {revokedAt: new Date()}});
    const project = await prisma.project.findUnique({where: {id: row.projectId}, select: {name: true}});
    return toAdmin(row, project?.name ?? row.projectId);
  }

  public static async remove(id: string): Promise<{projectId: string; name: string} | null> {
    const existing = await prisma.sharedReport.findUnique({where: {id}, select: {projectId: true, name: true}});
    if (!existing) return null;
    await prisma.sharedReport.delete({where: {id}});
    return existing;
  }

  public static async find(id: string) {
    return prisma.sharedReport.findUnique({where: {id}});
  }

  /**
   * The public payload for a token, or null for an unknown, revoked or expired token (the caller
   * answers all three identically). Counts the view. Contains one project's aggregates and its
   * name: no addresses, subjects, bodies, IPs, pools or other tenants.
   */
  public static async publicReport(token: string, now = new Date()): Promise<PublicSharedReport | null> {
    if (!token || token.length > 128) return null;
    const report = await prisma.sharedReport.findUnique({where: {token}});
    if (!report || report.revokedAt || (report.expiresAt && report.expiresAt <= now)) return null;

    const project = await prisma.project.findUnique({where: {id: report.projectId}, select: {name: true}});
    if (!project) return null;

    await prisma.sharedReport.update({
      where: {id: report.id},
      data: {views: {increment: 1}, lastViewedAt: now},
    });

    const to = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    const from = new Date(to.getTime() - (report.days - 1) * DAY_MS);
    const q = {
      projectId: report.projectId,
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
    };

    const [summary, domainRows, reasons] = await Promise.all([
      MtaStatsService.summary(q),
      MtaStatsService.groups('domain', q),
      topFailureReasons(from, to, report.projectId, 8),
    ]);

    // Fold per-recipient-domain rows into mailbox provider groups.
    const folded = new Map<string, DeliverabilityCounts>();
    for (const p of summary.providers) {
      const g = providerGroup(p.key);
      folded.set(g, addCounts(folded.get(g) ?? emptyCounts(), p.counts));
    }
    const providers: DeliverabilityRow[] = [...folded.entries()]
      .map(([key, counts]) => ({key, label: key, ...toStats(counts)}))
      .sort((a, b) => b.counts.delivered - a.counts.delivered);

    // Domains: strip meta (it names the project, ids and flags).
    const domains: DeliverabilityRow[] = domainRows.map(({key, label, counts, rates, health}) => ({
      key,
      label,
      counts,
      rates,
      health,
    }));

    const topReasons: PublicSharedReport['topReasons'] = [];
    for (const r of reasons) {
      const ex = await explainCode(r.code, r.sample);
      topReasons.push({code: r.code, count: r.count, explanation: ex.explanation, fix: ex.fix});
    }

    return {
      name: report.name,
      projectName: project.name,
      generatedAt: now.toISOString(),
      from: q.from,
      to: q.to,
      totals: summary.totals,
      series: summary.series,
      providers,
      domains,
      topReasons,
    };
  }
}
