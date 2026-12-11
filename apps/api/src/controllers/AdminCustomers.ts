import {Controller, Get, Middleware, Post} from '@overnightjs/core';
import {EmailSourceType, EmailStatus, type Prisma} from '@plunk/db';
import {AdminSchemas} from '@plunk/shared';
import type {
  AdminAbuseItem,
  AdminAbuseQueue,
  AdminAuditEntry,
  AdminPage,
  AdminProjectDetail,
  AdminProjectRow,
} from '@plunk/types';
import type {Request, Response} from 'express';

import {prisma} from '../database/prisma.js';
import {BadRequest, ConflictError, NotFound} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {DomainService} from '../services/DomainService.js';
import {purgeTenantFromMta} from '../services/MailTransport.js';
import {QueueService} from '../services/QueueService.js';
import {
  cursorWhere,
  domainRows,
  emailsThisMonth,
  encodeCursor,
  flaggedProjectIds,
  invalidateDomain,
  invalidateProject,
  monthStart,
  projectRows,
  rollupCounts,
  statsOf,
  utcDay,
} from '../services/admin/AdminProjectService.js';
import {BillingLimitService} from '../services/BillingLimitService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

const FREE_LIMIT = BillingLimitService.FREE_TIER_TOTAL_LIMIT;

export const toAuditEntry = (r: {
  id: string;
  createdAt: Date;
  actorType: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  projectId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  ip: string | null;
}): AdminAuditEntry => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  actorType: r.actorType === 'SYSTEM' ? 'SYSTEM' : 'USER',
  actorId: r.actorId,
  actorEmail: r.actorEmail,
  action: r.action,
  targetType: r.targetType,
  targetId: r.targetId,
  projectId: r.projectId,
  before: r.before,
  after: r.after,
  reason: r.reason,
  ip: r.ip,
});

const ok = (res: Response, data: unknown) => res.json({success: true, data});

async function projectOr404(id: string) {
  const project = await prisma.project.findUnique({where: {id}});
  if (!project) throw new NotFound('Project not found');
  return project;
}

/** Disable a project the way the platform's own paths do: flag, cancel queued work, drop MTA mail. */
async function disableProject(
  projectId: string,
  reason: 'PAYMENT_FAILED' | 'EMAIL_REPUTATION' | 'PHISHING_DETECTED' | 'MANUAL',
) {
  const project = await prisma.project.update({where: {id: projectId}, data: {disabled: true, disabledReason: reason}});
  await invalidateProject(project);
  // Also purges what the MTA already holds (purgeTenantFromMta).
  await QueueService.cancelAllProjectJobs(projectId);
  return project;
}

async function enableProject(projectId: string) {
  const project = await prisma.project.update({where: {id: projectId}, data: {disabled: false, disabledReason: null}});
  await invalidateProject(project);
  return project;
}

@Controller('admin')
export class AdminCustomers {
  @Get('customers')
  @Middleware([requireAdmin])
  @CatchAsync
  public async list(req: Request, res: Response) {
    const q = AdminSchemas.customersQuery.parse(req.query);
    const and: Prisma.ProjectWhereInput[] = [cursorWhere(q.cursor)];

    if (q.q) {
      and.push({
        OR: [
          {id: q.q},
          {name: {contains: q.q, mode: 'insensitive'}},
          {members: {some: {user: {email: {contains: q.q, mode: 'insensitive'}}}}},
          {domains: {some: {domain: {contains: q.q, mode: 'insensitive'}}}},
        ],
      });
    }
    if (q.plan) and.push({plan: q.plan});
    if (q.status) and.push({disabled: q.status === 'disabled'});
    if (q.noDomain) and.push({domains: {none: {verified: true}}});
    if (q.newDays) and.push({createdAt: {gte: new Date(Date.now() - q.newDays * 86_400_000)}});
    if (q.flagged) and.push({id: {in: await flaggedProjectIds()}});

    const found = await prisma.project.findMany({
      where: {AND: and},
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: q.limit + 1,
      select: {id: true, createdAt: true},
    });
    const page = found.slice(0, q.limit);
    const data: AdminPage<AdminProjectRow> = {
      items: await projectRows(page.map(p => p.id)),
      nextCursor: found.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
    };
    return ok(res, data);
  }

  @Get('customers/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async detail(req: Request, res: Response) {
    const id = req.params.id!;
    const project = await projectOr404(id);
    const [[row], members, domains, usageRows, c1, c7, c30] = await Promise.all([
      projectRows([id]),
      prisma.membership.findMany({where: {projectId: id}, include: {user: true}, orderBy: {createdAt: 'asc'}}),
      prisma.domain.findMany({where: {projectId: id}, include: {project: {select: {name: true}}}, orderBy: {createdAt: 'asc'}}),
      prisma.email.groupBy({
        by: ['sourceType'],
        where: {
          projectId: id,
          status: {notIn: [EmailStatus.FAILED, EmailStatus.CANCELLED]},
          createdAt: {gte: monthStart()},
        },
        _count: {_all: true},
      }),
      rollupCounts('project', [id], 1),
      rollupCounts('project', [id], 7),
      rollupCounts('project', [id], 30),
    ]);

    const by = (t: EmailSourceType) => usageRows.find(r => r.sourceType === t)?._count._all ?? 0;
    const usage = {
      transactional: by('TRANSACTIONAL'),
      campaign: by('CAMPAIGN'),
      workflow: by('WORKFLOW'),
      inbound: by('INBOUND'),
    };

    const data: AdminProjectDetail = {
      project: row!,
      members: members.map(m => ({
        userId: m.userId,
        email: m.user.email,
        role: m.role,
        emailVerified: m.user.emailVerified,
        isAdmin: m.user.isAdmin,
      })),
      usage: {
        thisMonth: {total: usage.transactional + usage.campaign + usage.workflow + usage.inbound, ...usage},
        freeLimit: project.plan === 'FREE' && !project.subscription ? FREE_LIMIT : null,
        limits: {
          workflows: project.billingLimitWorkflows,
          campaigns: project.billingLimitCampaigns,
          transactional: project.billingLimitTransactional,
          inbound: project.billingLimitInbound,
        },
      },
      domains: await domainRows(domains),
      rates: {last24h: statsOf(c1.get(id)), last7d: statsOf(c7.get(id)), last30d: statsOf(c30.get(id))},
      hasSubscription: !!project.subscription,
    };
    return ok(res, data);
  }

  @Post('customers/:id/disable')
  @Middleware([requireAdmin])
  @CatchAsync
  public async disable(req: Request, res: Response) {
    const {reason, note} = AdminSchemas.disableProject.parse(req.body);
    const before = await projectOr404(req.params.id!);
    if (before.disabled) throw new ConflictError('Project is already disabled');

    await disableProject(before.id, reason);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'project.disable',
        targetType: 'project',
        targetId: before.id,
        projectId: before.id,
        before: {disabled: false, disabledReason: null},
        after: {disabled: true, disabledReason: reason},
        reason: note,
      },
      req,
    );
    return ok(res, {disabled: true, disabledReason: reason});
  }

  @Post('customers/:id/enable')
  @Middleware([requireAdmin])
  @CatchAsync
  public async enable(req: Request, res: Response) {
    const {note} = AdminSchemas.enableProject.parse(req.body);
    const before = await projectOr404(req.params.id!);
    if (!before.disabled) throw new ConflictError('Project is not disabled');

    await enableProject(before.id);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'project.enable',
        targetType: 'project',
        targetId: before.id,
        projectId: before.id,
        before: {disabled: true, disabledReason: before.disabledReason},
        after: {disabled: false, disabledReason: null},
        reason: note,
      },
      req,
    );
    return ok(res, {disabled: false, disabledReason: null});
  }

  @Post('customers/:id/plan')
  @Middleware([requireAdmin])
  @CatchAsync
  public async plan(req: Request, res: Response) {
    const {plan, note} = AdminSchemas.setPlan.parse(req.body);
    const before = await projectOr404(req.params.id!);
    if (before.plan === plan) throw new ConflictError(`Project is already on the ${plan} plan`);

    const project = await prisma.project.update({where: {id: before.id}, data: {plan}});
    await invalidateProject(project);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'project.plan',
        targetType: 'project',
        targetId: before.id,
        projectId: before.id,
        before: {plan: before.plan},
        after: {plan},
        reason: note,
      },
      req,
    );
    return ok(res, {plan});
  }

  @Post('customers/:id/limits')
  @Middleware([requireAdmin])
  @CatchAsync
  public async limits(req: Request, res: Response) {
    const {note, ...limits} = AdminSchemas.setLimits.parse(req.body);
    const before = await projectOr404(req.params.id!);

    const data: Prisma.ProjectUpdateInput = {};
    if (limits.workflows !== undefined) data.billingLimitWorkflows = limits.workflows;
    if (limits.campaigns !== undefined) data.billingLimitCampaigns = limits.campaigns;
    if (limits.transactional !== undefined) data.billingLimitTransactional = limits.transactional;
    if (limits.inbound !== undefined) data.billingLimitInbound = limits.inbound;
    if (Object.keys(data).length === 0) throw new BadRequest('No limits given');

    const project = await prisma.project.update({where: {id: before.id}, data});
    await invalidateProject(project);

    const pick = (p: typeof before) => ({
      workflows: p.billingLimitWorkflows,
      campaigns: p.billingLimitCampaigns,
      transactional: p.billingLimitTransactional,
      inbound: p.billingLimitInbound,
    });
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'project.limits',
        targetType: 'project',
        targetId: before.id,
        projectId: before.id,
        before: pick(before),
        after: pick(project),
        reason: note,
      },
      req,
    );
    return ok(res, pick(project));
  }

  /** Drop what the MTA holds for this project without disabling it. */
  @Post('customers/:id/purge-queue')
  @Middleware([requireAdmin])
  @CatchAsync
  public async purgeQueue(req: Request, res: Response) {
    const {note} = AdminSchemas.enableProject.parse(req.body);
    const project = await projectOr404(req.params.id!);

    // A one second rule drops what is queued now and lets later mail through.
    await purgeTenantFromMta(project.id, `admin purge: ${note}`, {duration: '1s'});
    await AdminAuditService.record(
      adminLocals(res),
      {action: 'project.purge_queue', targetType: 'project', targetId: project.id, projectId: project.id, reason: note},
      req,
    );
    return ok(res, {purged: true});
  }

  @Post('customers/:id/suppress')
  @Middleware([requireAdmin])
  @CatchAsync
  public async suppress(req: Request, res: Response) {
    const {email, suppress, note} = AdminSchemas.suppress.parse(req.body);
    const project = await projectOr404(req.params.id!);
    const contact = await prisma.contact.findFirst({where: {projectId: project.id, email: {equals: email, mode: 'insensitive'}}});
    if (!contact) throw new NotFound('No contact with that address in this project');

    // Suppression is `subscribed = false`; a permanent write also clears any snooze.
    await prisma.contact.update({where: {id: contact.id}, data: {subscribed: !suppress, snoozedUntil: null}});
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: suppress ? 'contact.suppress' : 'contact.unsuppress',
        targetType: 'contact',
        targetId: contact.id,
        projectId: project.id,
        before: {subscribed: contact.subscribed},
        after: {subscribed: !suppress},
        reason: note,
      },
      req,
    );
    return ok(res, {email: contact.email, subscribed: !suppress});
  }

  @Get('customers/:id/timeline')
  @Middleware([requireAdmin])
  @CatchAsync
  public async timeline(req: Request, res: Response) {
    const q = AdminSchemas.auditQuery.parse(req.query);
    const id = req.params.id!;
    await projectOr404(id);
    const found = await prisma.adminAuditLog.findMany({
      where: {AND: [{projectId: id}, cursorWhere(q.cursor)]},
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

  // ------------------------------------------------------------ domains

  @Get('domains')
  @Middleware([requireAdmin])
  @CatchAsync
  public async domains(req: Request, res: Response) {
    const q = AdminSchemas.domainsQuery.parse(req.query);
    const and: Prisma.DomainWhereInput[] = [cursorWhere(q.cursor)];
    if (q.q) {
      and.push({
        OR: [
          {domain: {contains: q.q, mode: 'insensitive'}},
          {project: {name: {contains: q.q, mode: 'insensitive'}}},
        ],
      });
    }
    if (q.verified !== undefined) and.push({verified: q.verified});
    if (q.disabled !== undefined) and.push({disabled: q.disabled});
    if (q.projectId) and.push({projectId: q.projectId});

    const found = await prisma.domain.findMany({
      where: {AND: and},
      include: {project: {select: {name: true}}},
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: q.limit + 1,
    });
    const page = found.slice(0, q.limit);
    return ok(res, {
      items: await domainRows(page),
      nextCursor: found.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
    });
  }

  @Post('domains/:id/disable')
  @Middleware([requireAdmin])
  @CatchAsync
  public async disableDomain(req: Request, res: Response) {
    const {note} = AdminSchemas.domainAction.parse(req.body);
    const before = await prisma.domain.findUnique({where: {id: req.params.id!}});
    if (!before) throw new NotFound('Domain not found');
    if (before.disabled) throw new ConflictError('Domain is already disabled');

    const domain = await prisma.domain.update({
      where: {id: before.id},
      data: {disabled: true, disabledReason: note, disabledAt: new Date()},
    });
    await invalidateDomain(domain);
    // Queued mail from this domain is stopped by the email processor, which checks the flag per send.
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'domain.disable',
        targetType: 'domain',
        targetId: domain.id,
        projectId: domain.projectId,
        before: {disabled: false},
        after: {disabled: true, domain: domain.domain},
        reason: note,
      },
      req,
    );
    return ok(res, {disabled: true});
  }

  @Post('domains/:id/enable')
  @Middleware([requireAdmin])
  @CatchAsync
  public async enableDomain(req: Request, res: Response) {
    const {note} = AdminSchemas.domainAction.parse(req.body);
    const before = await prisma.domain.findUnique({where: {id: req.params.id!}});
    if (!before) throw new NotFound('Domain not found');
    if (!before.disabled) throw new ConflictError('Domain is not disabled');

    const domain = await prisma.domain.update({
      where: {id: before.id},
      data: {disabled: false, disabledReason: null, disabledAt: null},
    });
    await invalidateDomain(domain);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'domain.enable',
        targetType: 'domain',
        targetId: domain.id,
        projectId: domain.projectId,
        before: {disabled: true, disabledReason: before.disabledReason},
        after: {disabled: false, domain: domain.domain},
        reason: note,
      },
      req,
    );
    return ok(res, {disabled: false});
  }

  @Post('domains/:id/recheck')
  @Middleware([requireAdmin])
  @CatchAsync
  public async recheck(req: Request, res: Response) {
    const domain = await prisma.domain.findUnique({where: {id: req.params.id!}});
    if (!domain) throw new NotFound('Domain not found');

    const result = await DomainService.checkVerification(domain.id);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'domain.recheck',
        targetType: 'domain',
        targetId: domain.id,
        projectId: domain.projectId,
        before: {verified: domain.verified},
        after: {verified: result.verified},
      },
      req,
    );
    return ok(res, {verified: result.verified});
  }

  // ------------------------------------------------------------ abuse

  @Get('abuse')
  @Middleware([requireAdmin])
  @CatchAsync
  public async abuse(_req: Request, res: Response) {
    const disabled = await prisma.project.findMany({
      where: {disabled: true, disabledReason: {in: ['EMAIL_REPUTATION', 'PHISHING_DETECTED']}},
      orderBy: {updatedAt: 'desc'},
      take: 100,
      select: {id: true},
    });

    // New projects that already send without a verified domain, plus anything flagged by the rollup.
    const flagged = new Set(await flaggedProjectIds());
    const recent = await prisma.project.findMany({
      where: {disabled: false, createdAt: {gte: utcDay(14)}, domains: {none: {verified: true}}},
      select: {id: true},
      take: 100,
    });
    const recentUsage = await emailsThisMonth(recent.map(p => p.id));
    const watchIds = [
      ...new Set([
        ...recent.filter(p => (recentUsage.get(p.id) ?? 0) > 0).map(p => p.id),
        ...[...flagged],
      ]),
    ].slice(0, 100);
    const disabledIds = new Set(disabled.map(d => d.id));

    const [disabledRows, watchRows] = await Promise.all([
      projectRows(disabled.map(d => d.id)),
      projectRows(watchIds.filter(id => !disabledIds.has(id))),
    ]);

    const subjects = async (projectId: string) =>
      (
        await prisma.email.findMany({
          where: {projectId},
          orderBy: {createdAt: 'desc'},
          take: 5,
          select: {subject: true},
        })
      ).map(e => e.subject);

    const item = async (project: AdminProjectRow): Promise<AdminAbuseItem> => {
      const {rates, counts} = project.last7d;
      const evidence: string[] = [
        `${counts.delivered + counts.hardBounces + counts.policyBlocks} final outcomes in 7 days`,
      ];
      if (rates.hardBounceRate !== null) evidence.push(`Hard bounce rate ${rates.hardBounceRate}%`);
      if (rates.policyBlockRate !== null) evidence.push(`Policy block rate ${rates.policyBlockRate}%`);
      if (rates.complaintRate !== null) evidence.push(`Complaint rate ${rates.complaintRate}%`);
      if (project.verifiedDomainCount === 0) evidence.push('No verified sending domain');
      if (project.disabledReason) evidence.push(`Disabled: ${project.disabledReason}`);
      return {project, reason: project.disabledReason, evidence, sampleSubjects: await subjects(project.id)};
    };

    const data: AdminAbuseQueue = {
      disabled: await Promise.all(disabledRows.map(item)),
      watchlist: await Promise.all(watchRows.map(item)),
    };
    return ok(res, data);
  }

  @Post('abuse/:id/resolve')
  @Middleware([requireAdmin])
  @CatchAsync
  public async resolve(req: Request, res: Response) {
    const {action, note} = AdminSchemas.abuseResolve.parse(req.body);
    const before = await projectOr404(req.params.id!);

    if (action === 're_enable') {
      if (!before.disabled) throw new ConflictError('Project is not disabled');
      await enableProject(before.id);
    }
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: `abuse.${action}`,
        targetType: 'project',
        targetId: before.id,
        projectId: before.id,
        before: {disabled: before.disabled, disabledReason: before.disabledReason},
        after: action === 're_enable' ? {disabled: false, disabledReason: null} : {disabled: before.disabled},
        reason: note,
      },
      req,
    );
    return ok(res, {resolved: action});
  }
}
