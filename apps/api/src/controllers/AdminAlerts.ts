import {Controller, Delete, Get, Middleware, Patch, Post} from '@overnightjs/core';
import type {AlertChannel, AlertEvent, AlertRule} from '@plunk/db';
import {AdminMonitoringSchemas, UtilitySchemas} from '@plunk/shared';
import type {AdminAlertChannel, AdminAlertEvent, AdminAlertRule, AdminAlertSummary} from '@plunk/types';
import type {Request, Response} from 'express';

import {prisma} from '../database/prisma.js';
import {BadRequest, NotFound} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {type AlertNotification, deliverSafe, maskTarget, validateTarget} from '../services/AlertChannelService.js';
import {AlertService, ensureBuiltInRules} from '../services/AlertService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

const S = AdminMonitoringSchemas;

const channelDto = (c: AlertChannel): AdminAlertChannel => ({
  id: c.id,
  type: c.type,
  name: c.name,
  targetMasked: maskTarget(c.type, c.target),
  enabled: c.enabled,
});

const ruleDto = (r: AlertRule, firing = 0): AdminAlertRule => ({
  id: r.id,
  key: r.key,
  name: r.name,
  enabled: r.enabled,
  builtIn: r.builtIn,
  scope: r.scope as AdminAlertRule['scope'],
  metric: r.metric as AdminAlertRule['metric'],
  providerGroup: r.providerGroup as AdminAlertRule['providerGroup'],
  operator: r.operator === 'lt' ? 'lt' : 'gt',
  threshold: r.threshold,
  windowMinutes: r.windowMinutes,
  minSample: r.minSample,
  severity: r.severity,
  cooldownMinutes: r.cooldownMinutes,
  channelIds: r.channelIds,
  firing,
});

type EventRow = AlertEvent & {rule: {name: string; metric: string}};

async function eventDtos(rows: EventRow[]): Promise<AdminAlertEvent[]> {
  const ids = [...new Set(rows.map(r => r.projectId).filter((x): x is string => !!x))];
  const projects = ids.length
    ? new Map((await prisma.project.findMany({where: {id: {in: ids}}, select: {id: true, name: true}})).map(p => [p.id, p.name]))
    : new Map<string, string>();
  return rows.map(e => ({
    id: e.id,
    ruleId: e.ruleId,
    ruleName: e.rule.name,
    status: e.status,
    severity: e.severity,
    subjectType: e.subjectType as AdminAlertEvent['subjectType'],
    subjectKey: e.subjectKey,
    subjectLabel: e.subjectLabel,
    projectId: e.projectId,
    projectName: e.projectId ? (projects.get(e.projectId) ?? null) : null,
    metric: e.rule.metric as AdminAlertEvent['metric'],
    metricValue: e.metricValue,
    threshold: e.threshold,
    message: e.message,
    details: (e.details as AdminAlertEvent['details']) ?? null,
    firedAt: e.firedAt.toISOString(),
    resolvedAt: e.resolvedAt?.toISOString() ?? null,
    mutedUntil: e.mutedUntil?.toISOString() ?? null,
    acknowledgedAt: e.acknowledgedAt?.toISOString() ?? null,
  }));
}

const encodeCursor = (e: {firedAt: Date; id: string}) =>
  Buffer.from(JSON.stringify([e.firedAt.toISOString(), e.id])).toString('base64url');

function decodeCursor(raw: string): {firedAt: Date; id: string} {
  try {
    const [at, id] = JSON.parse(Buffer.from(raw, 'base64url').toString()) as [string, string];
    const firedAt = new Date(at);
    if (Number.isNaN(firedAt.getTime()) || typeof id !== 'string') throw new Error();
    return {firedAt, id};
  } catch {
    throw new BadRequest('Invalid cursor');
  }
}

function checkRuleShape(r: {scope: string; metric: string; providerGroup?: string | null}) {
  if (r.metric === 'blocklisted' && r.scope !== 'ip' && r.scope !== 'domain') {
    throw new BadRequest('Blocklist rules apply to ip or domain scope only');
  }
  if (r.providerGroup && r.scope === 'provider') {
    throw new BadRequest('A provider-scope rule already targets every provider; drop providerGroup');
  }
}

const getRule = async (id: string) => {
  const rule = await prisma.alertRule.findUnique({where: {id}});
  if (!rule) throw new NotFound('Alert rule', id);
  return rule;
};

const getChannel = async (id: string) => {
  const c = await prisma.alertChannel.findUnique({where: {id}});
  if (!c) throw new NotFound('Alert channel', id);
  return c;
};

/** Alert rules, channels and events. Every route uses requireAdmin. */
@Controller('admin/alerts')
export class AdminAlerts {
  @Get('summary')
  @Middleware([requireAdmin])
  @CatchAsync
  public async summary(_req: Request, res: Response) {
    const since = new Date(Date.now() - 24 * 3600_000);
    const [critical, warning, resolved24h, recent] = await Promise.all([
      prisma.alertEvent.count({where: {status: 'FIRING', severity: 'CRITICAL'}}),
      prisma.alertEvent.count({where: {status: 'FIRING', severity: 'WARNING'}}),
      prisma.alertEvent.count({where: {status: 'RESOLVED', resolvedAt: {gte: since}}}),
      prisma.alertEvent.findMany({
        where: {status: 'FIRING'},
        orderBy: [{severity: 'desc'}, {firedAt: 'desc'}],
        take: 8,
        include: {rule: {select: {name: true, metric: true}}},
      }),
    ]);
    const data: AdminAlertSummary = {
      firing: critical + warning,
      critical,
      warning,
      resolved24h,
      recent: await eventDtos(recent),
    };
    return res.json({success: true, data});
  }

  @Get('events')
  @Middleware([requireAdmin])
  @CatchAsync
  public async events(req: Request, res: Response) {
    const q = S.alertEventsQuery.parse(req.query);
    const cur = q.cursor ? decodeCursor(q.cursor) : null;
    const rows = await prisma.alertEvent.findMany({
      where: {
        ...(q.status ? {status: q.status} : {}),
        ...(q.severity ? {severity: q.severity} : {}),
        ...(q.projectId ? {projectId: q.projectId} : {}),
        ...(q.ruleId ? {ruleId: q.ruleId} : {}),
        ...(cur
          ? {OR: [{firedAt: {lt: cur.firedAt}}, {firedAt: cur.firedAt, id: {lt: cur.id}}]}
          : {}),
      },
      orderBy: [{firedAt: 'desc'}, {id: 'desc'}],
      take: q.limit + 1,
      include: {rule: {select: {name: true, metric: true}}},
    });
    const hasMore = rows.length > q.limit;
    const page = hasMore ? rows.slice(0, q.limit) : rows;
    return res.json({
      success: true,
      data: {
        items: await eventDtos(page),
        nextCursor: hasMore ? encodeCursor(page[page.length - 1]!) : null,
      },
    });
  }

  @Post('events/:id/ack')
  @Middleware([requireAdmin])
  @CatchAsync
  public async ack(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const admin = adminLocals(res);
    const existing = await prisma.alertEvent.findUnique({where: {id}});
    if (!existing) throw new NotFound('Alert event', id);
    await prisma.alertEvent.update({where: {id}, data: {acknowledgedAt: new Date(), acknowledgedById: admin.id}});
    await AdminAuditService.record(admin, {action: 'alert.ack', targetType: 'alert_event', targetId: id, projectId: existing.projectId}, req);
    return res.json({success: true, data: {id}});
  }

  @Post('events/:id/mute')
  @Middleware([requireAdmin])
  @CatchAsync
  public async mute(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const {minutes} = S.alertMute.parse(req.body);
    const existing = await prisma.alertEvent.findUnique({where: {id}});
    if (!existing) throw new NotFound('Alert event', id);
    const mutedUntil = new Date(Date.now() + minutes * 60_000);
    await prisma.alertEvent.update({where: {id}, data: {mutedUntil}});
    await AdminAuditService.record(
      adminLocals(res),
      {action: 'alert.mute', targetType: 'alert_event', targetId: id, projectId: existing.projectId, after: {minutes}},
      req,
    );
    return res.json({success: true, data: {id, mutedUntil: mutedUntil.toISOString()}});
  }

  @Post('events/:id/unmute')
  @Middleware([requireAdmin])
  @CatchAsync
  public async unmute(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const existing = await prisma.alertEvent.findUnique({where: {id}});
    if (!existing) throw new NotFound('Alert event', id);
    await prisma.alertEvent.update({where: {id}, data: {mutedUntil: null}});
    await AdminAuditService.record(adminLocals(res), {action: 'alert.unmute', targetType: 'alert_event', targetId: id, projectId: existing.projectId}, req);
    return res.json({success: true, data: {id}});
  }

  @Get('rules')
  @Middleware([requireAdmin])
  @CatchAsync
  public async rules(_req: Request, res: Response) {
    await ensureBuiltInRules();
    const [rules, firing] = await Promise.all([
      prisma.alertRule.findMany({orderBy: [{builtIn: 'desc'}, {createdAt: 'asc'}]}),
      prisma.alertEvent.groupBy({by: ['ruleId'], where: {status: 'FIRING'}, _count: {_all: true}}),
    ]);
    const counts = new Map(firing.map(f => [f.ruleId, f._count._all]));
    return res.json({success: true, data: rules.map(r => ruleDto(r, counts.get(r.id) ?? 0))});
  }

  @Post('rules')
  @Middleware([requireAdmin])
  @CatchAsync
  public async createRule(req: Request, res: Response) {
    const body = S.alertRule.parse(req.body);
    checkRuleShape(body);
    const rule = await prisma.alertRule.create({
      data: {...body, providerGroup: body.providerGroup ?? null, builtIn: false, key: null},
    });
    await AdminAuditService.record(adminLocals(res), {action: 'alert_rule.create', targetType: 'alert_rule', targetId: rule.id, after: body}, req);
    return res.status(201).json({success: true, data: ruleDto(rule)});
  }

  @Patch('rules/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async patchRule(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const patch = S.alertRulePatch.parse(req.body);
    const rule = await getRule(id);
    if (rule.builtIn && patch.name !== undefined) throw new BadRequest('Built-in rules cannot be renamed');
    const updated = await prisma.alertRule.update({where: {id}, data: patch});
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'alert_rule.update',
        targetType: 'alert_rule',
        targetId: id,
        before: {enabled: rule.enabled, threshold: rule.threshold, windowMinutes: rule.windowMinutes, minSample: rule.minSample, severity: rule.severity},
        after: patch,
      },
      req,
    );
    return res.json({success: true, data: ruleDto(updated)});
  }

  @Delete('rules/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async deleteRule(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const rule = await getRule(id);
    if (rule.builtIn) throw new BadRequest('Built-in rules cannot be deleted; disable them instead');
    await prisma.alertEvent.deleteMany({where: {ruleId: id}});
    await prisma.alertRule.delete({where: {id}});
    await AdminAuditService.record(adminLocals(res), {action: 'alert_rule.delete', targetType: 'alert_rule', targetId: id, before: {name: rule.name}}, req);
    return res.json({success: true, data: {id}});
  }

  @Get('channels')
  @Middleware([requireAdmin])
  @CatchAsync
  public async channels(_req: Request, res: Response) {
    const rows = await prisma.alertChannel.findMany({orderBy: {createdAt: 'asc'}});
    return res.json({success: true, data: rows.map(channelDto)});
  }

  @Post('channels')
  @Middleware([requireAdmin])
  @CatchAsync
  public async createChannel(req: Request, res: Response) {
    const body = S.alertChannel.parse(req.body);
    try {
      validateTarget(body.type, body.target);
    } catch (error) {
      throw new BadRequest(error instanceof Error ? error.message : 'Invalid target');
    }
    const c = await prisma.alertChannel.create({data: body});
    await AdminAuditService.record(adminLocals(res), {action: 'alert_channel.create', targetType: 'alert_channel', targetId: c.id, after: {type: c.type, name: c.name, target: maskTarget(c.type, c.target)}}, req);
    return res.status(201).json({success: true, data: channelDto(c)});
  }

  @Patch('channels/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async patchChannel(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const patch = S.alertChannel.partial().omit({type: true}).parse(req.body);
    const c = await getChannel(id);
    if (patch.target !== undefined) {
      try {
        validateTarget(c.type, patch.target);
      } catch (error) {
        throw new BadRequest(error instanceof Error ? error.message : 'Invalid target');
      }
    }
    const updated = await prisma.alertChannel.update({where: {id}, data: patch});
    await AdminAuditService.record(
      adminLocals(res),
      {action: 'alert_channel.update', targetType: 'alert_channel', targetId: id, after: {...patch, target: patch.target ? maskTarget(c.type, patch.target) : undefined}},
      req,
    );
    return res.json({success: true, data: channelDto(updated)});
  }

  @Delete('channels/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async deleteChannel(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const c = await getChannel(id);
    await prisma.alertChannel.delete({where: {id}});
    // Rules no longer point at a channel that is gone.
    const rules = await prisma.alertRule.findMany({where: {channelIds: {has: id}}, select: {id: true, channelIds: true}});
    for (const r of rules) {
      await prisma.alertRule.update({where: {id: r.id}, data: {channelIds: r.channelIds.filter(x => x !== id)}});
    }
    await AdminAuditService.record(adminLocals(res), {action: 'alert_channel.delete', targetType: 'alert_channel', targetId: id, before: {name: c.name, type: c.type}}, req);
    return res.json({success: true, data: {id}});
  }

  @Post('channels/:id/test')
  @Middleware([requireAdmin])
  @CatchAsync
  public async testChannel(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const c = await getChannel(id);
    const n: AlertNotification = {
      kind: 'test',
      severity: 'WARNING',
      ruleName: 'Test alert',
      subjectLabel: 'Test',
      subjectType: 'global',
      metric: 'bounce_rate',
      metricValue: 0,
      threshold: 0,
      operator: 'gt',
      windowMinutes: 60,
      message: 'This is a test notification from the admin portal.',
      topReasons: [],
      likelyCause: null,
      nextStep: null,
      link: null,
    };
    const result = await deliverSafe(c, n);
    await AdminAuditService.record(adminLocals(res), {action: 'alert_channel.test', targetType: 'alert_channel', targetId: id, after: {ok: result.ok}}, req);
    return res.json({success: true, data: result});
  }

  @Post('evaluate')
  @Middleware([requireAdmin])
  @CatchAsync
  public async evaluate(req: Request, res: Response) {
    const result = await AlertService.evaluateAll();
    await AdminAuditService.record(adminLocals(res), {action: 'alert.evaluate', targetType: 'alert_rule', after: result}, req);
    return res.json({success: true, data: result});
  }
}
