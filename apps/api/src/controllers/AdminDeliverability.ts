import {Controller, Delete, Get, Middleware, Post} from '@overnightjs/core';
import type {Prisma} from '@plunk/db';
import {AdminSchemas} from '@plunk/shared';
import type {
  AdminFailureReason,
  AdminFailureRow,
  AdminReputationNote,
  DeliverabilityRow,
} from '@plunk/types';
import type {Request, Response} from 'express';

import {prisma} from '../database/prisma.js';
import {NotFound} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {MtaService} from '../services/MtaService.js';
import {MtaStatsService} from '../services/MtaStatsService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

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

/** Deliverability views and reputation notes. Every route uses requireAdmin. */
@Controller('admin/deliverability')
export class AdminDeliverability {
  @Get('summary')
  @Middleware([requireAdmin])
  @CatchAsync
  public async summary(req: Request, res: Response) {
    const q = AdminSchemas.deliverabilityQuery.parse(req.query);
    return res.json({success: true, data: await MtaStatsService.summary(q)});
  }

  @Get('groups')
  @Middleware([requireAdmin])
  @CatchAsync
  public async groups(req: Request, res: Response) {
    const q = AdminSchemas.deliverabilityQuery.parse(req.query);
    const {dimension} = AdminSchemas.deliverabilityGroups.parse(req.query);
    const rows: DeliverabilityRow[] = await MtaStatsService.groups(dimension, q);

    if (dimension === 'ip') {
      // Pool, warmup day and suspension come from the MTA when it can be reached.
      const state = await MtaService.state();
      if (state.reachable) {
        const byName = new Map(state.ips.map(ip => [ip.name, ip]));
        for (const row of rows) {
          const ip = byName.get(row.key);
          if (ip) {
            row.meta = {
              ...row.meta,
              pool: ip.pool,
              status: ip.status,
              warmupDay: ip.warmupDay,
              suspended: ip.suspended,
            };
          }
        }
      }
    }
    return res.json({success: true, data: {dimension, rows}});
  }

  @Get('series')
  @Middleware([requireAdmin])
  @CatchAsync
  public async series(req: Request, res: Response) {
    const q = AdminSchemas.deliverabilityQuery.parse(req.query);
    const {dimension, key} = AdminSchemas.deliverabilitySeries.parse(req.query);
    const points = await MtaStatsService.seriesFor(dimension, key, q);
    return res.json({success: true, data: {dimension, key: key ?? null, points}});
  }

  @Get('failures')
  @Middleware([requireAdmin])
  @CatchAsync
  public async failures(req: Request, res: Response) {
    const {kind, cursor, limit} = AdminSchemas.failuresQuery.parse(req.query);
    const failureKinds = ['HARD', 'SOFT', 'POLICY', 'QUOTA', 'COMPLAINT'] as const;

    const events = await prisma.mtaEvent.findMany({
      where: {simulated: false, kind: kind ?? {in: [...failureKinds]}},
      orderBy: [{occurredAt: 'desc'}, {id: 'desc'}],
      take: limit + 1,
      ...(cursor ? {cursor: {id: cursor}, skip: 1} : {}),
    });
    const hasMore = events.length > limit;
    const page = hasMore ? events.slice(0, limit) : events;

    const projectIds = [...new Set(page.map(e => e.projectId).filter((id): id is string => !!id))];
    const projects = projectIds.length
      ? await prisma.project.findMany({where: {id: {in: projectIds}}, select: {id: true, name: true}})
      : [];
    const names = new Map(projects.map(p => [p.id, p.name]));

    const items: AdminFailureRow[] = page.map(e => ({
      id: e.id,
      occurredAt: e.occurredAt.toISOString(),
      kind: e.kind,
      type: e.type,
      recipientDomain: e.recipientDomain,
      fromDomain: e.fromDomain,
      smtpCode: e.smtpCode,
      enhancedCode: e.enhancedCode,
      classification: e.classification,
      response: e.response,
      ip: e.egressSource,
      pool: e.egressPool,
      projectId: e.projectId,
      projectName: e.projectId ? (names.get(e.projectId) ?? null) : null,
    }));

    return res.json({
      success: true,
      data: {items, nextCursor: hasMore ? page[page.length - 1]!.id : null},
    });
  }

  /** Failure reasons grouped by enhanced code, else SMTP code, else classification. */
  @Get('reasons')
  @Middleware([requireAdmin])
  @CatchAsync
  public async reasons(req: Request, res: Response) {
    const q = AdminSchemas.deliverabilityQuery.parse(req.query);
    const {from, to} = MtaStatsService.range(q);
    const end = new Date(to.getTime() + 24 * 60 * 60 * 1000);

    const where: Prisma.MtaEventWhereInput = {
      simulated: false,
      kind: {in: ['HARD', 'SOFT', 'POLICY', 'QUOTA']},
      occurredAt: {gte: from, lt: end},
      ...(q.projectId ? {projectId: q.projectId} : {}),
      ...(q.domain ? {fromDomain: q.domain} : {}),
      ...(q.ip ? {egressSource: q.ip} : {}),
      ...(q.pool ? {egressPool: q.pool} : {}),
      ...(q.provider ? {recipientDomain: q.provider} : {}),
    };

    const groups = await prisma.mtaEvent.groupBy({
      by: ['enhancedCode', 'smtpCode', 'classification'],
      where,
      _count: {_all: true},
      orderBy: {_count: {id: 'desc'}},
      take: 50,
    });

    const rows: AdminFailureReason[] = [];
    for (const g of groups) {
      const sample = await prisma.mtaEvent.findFirst({
        where: {
          ...where,
          enhancedCode: g.enhancedCode,
          smtpCode: g.smtpCode,
          classification: g.classification,
        },
        orderBy: {occurredAt: 'desc'},
        select: {response: true},
      });
      const providers = await prisma.mtaEvent.groupBy({
        by: ['recipientDomain'],
        where: {...where, enhancedCode: g.enhancedCode, smtpCode: g.smtpCode, classification: g.classification},
        _count: {_all: true},
        orderBy: {_count: {id: 'desc'}},
        take: 5,
      });
      rows.push({
        code: g.enhancedCode ?? (g.smtpCode !== null ? String(g.smtpCode) : (g.classification ?? 'Unknown')),
        sample: sample?.response ?? null,
        count: g._count._all,
        providers: providers.map(p => p.recipientDomain).filter((d): d is string => !!d),
      });
    }
    return res.json({success: true, data: {rows}});
  }

  @Get('reputation')
  @Middleware([requireAdmin])
  @CatchAsync
  public async listNotes(req: Request, res: Response) {
    const subject = typeof req.query.subject === 'string' ? req.query.subject : undefined;
    const notes = await prisma.reputationNote.findMany({
      where: subject ? {subject} : {},
      orderBy: [{observedOn: 'desc'}, {createdAt: 'desc'}],
      take: 200,
    });
    return res.json({success: true, data: notes.map(noteOf)});
  }

  @Post('reputation')
  @Middleware([requireAdmin])
  @CatchAsync
  public async createNote(req: Request, res: Response) {
    const body = AdminSchemas.reputationNote.parse(req.body);
    const actor = adminLocals(res);
    const created = await prisma.reputationNote.create({
      data: {
        subjectType: body.subjectType,
        subject: body.subject,
        source: body.source,
        rating: body.rating ?? null,
        spamRate: body.spamRate ?? null,
        note: body.note ?? null,
        observedOn: new Date(`${body.observedOn}T00:00:00.000Z`),
        createdById: actor.id,
      },
    });
    await AdminAuditService.record(
      actor,
      {
        action: 'reputation.note.create',
        targetType: body.subjectType,
        targetId: body.subject,
        after: {source: body.source, rating: body.rating ?? null, spamRate: body.spamRate ?? null},
      },
      req,
    );
    return res.status(201).json({success: true, data: noteOf(created)});
  }

  @Delete('reputation/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async deleteNote(req: Request, res: Response) {
    const id = String(req.params.id);
    const existing = await prisma.reputationNote.findUnique({where: {id}});
    if (!existing) throw new NotFound('reputation note', id);
    await prisma.reputationNote.delete({where: {id}});
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'reputation.note.delete',
        targetType: existing.subjectType,
        targetId: existing.subject,
        before: {source: existing.source, rating: existing.rating, spamRate: existing.spamRate},
      },
      req,
    );
    return res.json({success: true, data: {id}});
  }
}
