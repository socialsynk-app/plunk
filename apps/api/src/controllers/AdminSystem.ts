import {Controller, Delete, Get, Middleware, Post} from '@overnightjs/core';
import {AdminSchemas} from '@plunk/shared';
import type {AdminAdminUser, AdminAuditEntry, AdminOverview, AdminPage, AdminQueueStat, AdminSystemHealth} from '@plunk/types';
import type {Prisma} from '@plunk/db';
import type {Request, Response} from 'express';

import {BILLING_MODE, KUMO_ADMIN_URL, MAIL_TRANSPORT} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {redis} from '../database/redis.js';
import {BadRequest, ConflictError, NotFound} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {
  campaignQueue,
  cardVerificationQueue,
  domainVerificationQueue,
  emailQueues,
  importQueue,
  meterQueue,
  scheduledQueue,
  workflowQueue,
} from '../services/QueueService.js';
import {
  cursorWhere,
  encodeCursor,
  flaggedProjectIds,
  projectRows,
  rollupCounts,
  statsOf,
} from '../services/admin/AdminProjectService.js';
import {CatchAsync} from '../utils/asyncHandler.js';
import {toAuditEntry} from './AdminCustomers.js';

const ok = (res: Response, data: unknown) => res.json({success: true, data});

/** Is the MTA's admin API answering? Any HTTP answer counts; only a network failure or 5xx does not. */
async function probeMta(): Promise<{reachable: boolean; error: string | null}> {
  if (!KUMO_ADMIN_URL) return {reachable: false, error: 'KUMO_ADMIN_URL is not set'};
  try {
    const r = await fetch(`${KUMO_ADMIN_URL.replace(/\/$/, '')}/api/admin/build_info`, {
      signal: AbortSignal.timeout(3000),
    });
    return r.status < 500 ? {reachable: true, error: null} : {reachable: false, error: `HTTP ${r.status}`};
  } catch (error) {
    return {reachable: false, error: error instanceof Error ? error.message : 'unreachable'};
  }
}

async function timed(fn: () => Promise<unknown>) {
  const start = Date.now();
  try {
    await fn();
    return {ok: true, latencyMs: Date.now() - start};
  } catch {
    return {ok: false, latencyMs: null};
  }
}

@Controller('admin')
export class AdminSystem {
  @Get('overview')
  @Middleware([requireAdmin])
  @CatchAsync
  public async overview(_req: Request, res: Response) {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 86_400_000);

    const [
      customers,
      projects,
      projectsDisabled,
      paidProjects,
      domainsUnverified,
      domainsDisabled,
      invoicesDraft,
      invoicesOverdue,
      autoDisabled,
      g1,
      g7,
      flaggedIds,
      mta,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.project.count(),
      prisma.project.count({where: {disabled: true}}),
      prisma.project.count({where: {plan: 'PAID'}}),
      prisma.domain.count({where: {verified: false}}),
      prisma.domain.count({where: {disabled: true}}),
      prisma.invoice.count({where: {status: 'DRAFT'}}),
      prisma.invoice.count({where: {status: 'SENT', dueAt: {lt: now}}}),
      prisma.adminAuditLog.findMany({
        where: {actorType: 'SYSTEM', action: 'project.disable', createdAt: {gte: dayAgo}},
        orderBy: {createdAt: 'desc'},
        take: 20,
      }),
      rollupCounts('global', ['global'], 1),
      rollupCounts('global', ['global'], 7),
      flaggedProjectIds(),
      KUMO_ADMIN_URL ? probeMta() : Promise.resolve(null),
    ]);

    const data: AdminOverview = {
      generatedAt: now.toISOString(),
      last24h: statsOf(g1.get('global')),
      last7d: statsOf(g7.get('global')),
      counts: {
        customers,
        projects,
        projectsDisabled,
        paidProjects,
        domainsUnverified,
        domainsDisabled,
        invoicesDraft,
        invoicesOverdue,
      },
      autoDisabled24h: autoDisabled.map(toAuditEntry),
      flagged: await projectRows(flaggedIds.slice(0, 5)),
      mta: mta ? {reachable: mta.reachable, suspensions: null} : null,
    };
    return ok(res, data);
  }

  @Get('audit')
  @Middleware([requireAdmin])
  @CatchAsync
  public async audit(req: Request, res: Response) {
    const q = AdminSchemas.auditQuery.parse(req.query);
    const and: Prisma.AdminAuditLogWhereInput[] = [cursorWhere(q.cursor)];
    if (q.actor) {
      and.push(
        q.actor.toUpperCase() === 'SYSTEM'
          ? {actorType: 'SYSTEM'}
          : {OR: [{actorId: q.actor}, {actorEmail: {contains: q.actor, mode: 'insensitive'}}]},
      );
    }
    if (q.action) and.push({action: {startsWith: q.action}});
    if (q.targetType) and.push({targetType: q.targetType});
    if (q.projectId) and.push({projectId: q.projectId});

    const found = await prisma.adminAuditLog.findMany({
      where: {AND: and},
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: q.limit + 1,
    });
    const page = found.slice(0, q.limit);
    const data: AdminPage<AdminAuditEntry> = {
      items: page.map(toAuditEntry),
      nextCursor: found.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
    };
    return ok(res, data);
  }

  // ------------------------------------------------------------ admins

  @Get('admins')
  @Middleware([requireAdmin])
  @CatchAsync
  public async admins(_req: Request, res: Response) {
    const users = await prisma.user.findMany({where: {isAdmin: true}, orderBy: {createdAt: 'asc'}});
    const data: AdminAdminUser[] = users.map(u => ({
      id: u.id,
      email: u.email,
      totpEnabled: !!u.totpEnabledAt,
      createdAt: u.createdAt.toISOString(),
    }));
    return ok(res, data);
  }

  @Post('admins')
  @Middleware([requireAdmin])
  @CatchAsync
  public async addAdmin(req: Request, res: Response) {
    const {email} = AdminSchemas.addAdmin.parse(req.body);
    const user = await prisma.user.findFirst({where: {email: {equals: email, mode: 'insensitive'}}});
    if (!user) throw new NotFound('No user with that email. They must sign up first.');
    if (user.isAdmin) throw new ConflictError('Already an admin');

    await prisma.user.update({where: {id: user.id}, data: {isAdmin: true}});
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'admin.add',
        targetType: 'user',
        targetId: user.id,
        before: {isAdmin: false},
        after: {isAdmin: true, email: user.email},
      },
      req,
    );
    return ok(res, {id: user.id, email: user.email});
  }

  @Delete('admins/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async removeAdmin(req: Request, res: Response) {
    const me = adminLocals(res);
    const user = await prisma.user.findUnique({where: {id: req.params.id!}});
    if (!user?.isAdmin) throw new NotFound('Admin not found');
    if (user.id === me.id) throw new BadRequest('You cannot remove yourself');
    if ((await prisma.user.count({where: {isAdmin: true}})) <= 1) throw new BadRequest('Cannot remove the last admin');

    // Also drop their 2FA enrolment, so a later re-add starts clean.
    await prisma.user.update({where: {id: user.id}, data: {isAdmin: false, totpSecret: null, totpEnabledAt: null}});
    await AdminAuditService.record(
      me,
      {
        action: 'admin.remove',
        targetType: 'user',
        targetId: user.id,
        before: {isAdmin: true, email: user.email},
        after: {isAdmin: false},
      },
      req,
    );
    return ok(res, {id: user.id});
  }

  // ------------------------------------------------------------ health

  @Get('system/health')
  @Middleware([requireAdmin])
  @CatchAsync
  public async health(_req: Request, res: Response) {
    const named = [
      ...emailQueues,
      campaignQueue,
      workflowQueue,
      scheduledQueue,
      importQueue,
      domainVerificationQueue,
      meterQueue,
      cardVerificationQueue,
    ];
    const [database, redisHealth, queues, mta] = await Promise.all([
      timed(() => prisma.$queryRaw`SELECT 1`),
      timed(() => redis.ping()),
      Promise.all(
        named.map(async (q): Promise<AdminQueueStat> => {
          const c = await q.getJobCounts('waiting', 'active', 'delayed', 'failed').catch(() => ({}) as Record<string, number>);
          return {
            name: q.name,
            waiting: c.waiting ?? 0,
            active: c.active ?? 0,
            delayed: c.delayed ?? 0,
            failed: c.failed ?? 0,
          };
        }),
      ),
      probeMta(),
    ]);

    const data: AdminSystemHealth = {
      generatedAt: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      database,
      redis: redisHealth,
      queues,
      mta,
      env: {billingMode: BILLING_MODE, mailTransport: MAIL_TRANSPORT},
    };
    return ok(res, data);
  }
}
