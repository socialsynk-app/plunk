import {Controller, Get, Middleware, Post} from '@overnightjs/core';
import {AdminSchemas} from '@plunk/shared';
import type {Request, Response} from 'express';

import {requireAdmin, adminLocals} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {MtaService} from '../services/MtaService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

/** MTA state and actions. Reads and writes go through the control dashboard; every write is audited. */
@Controller('admin/mta')
export class AdminMta {
  /** GET /admin/mta/state. An unreachable MTA is a normal 200 with `reachable: false`. */
  @Get('state')
  @Middleware([requireAdmin])
  @CatchAsync
  public async state(_req: Request, res: Response) {
    return res.json({success: true, data: await MtaService.state({fresh: true})});
  }

  @Post('ips/:name/suspend')
  @Middleware([requireAdmin])
  @CatchAsync
  public async suspend(req: Request, res: Response) {
    const body = AdminSchemas.mtaSuspend.parse(req.body);
    const name = String(req.params.name);
    const result = await MtaService.suspendIp(name, body.note, body.durationMinutes ?? 60);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'mta.ip.suspend',
        targetType: 'ip',
        targetId: name,
        after: {durationMinutes: body.durationMinutes ?? 60, ...result},
        reason: body.note,
      },
      req,
    );
    return res.json({success: true, data: result});
  }

  @Post('ips/:name/resume')
  @Middleware([requireAdmin])
  @CatchAsync
  public async resume(req: Request, res: Response) {
    const body = AdminSchemas.mtaResume.parse(req.body);
    const name = String(req.params.name);
    const result = await MtaService.resumeIp(name);
    await AdminAuditService.record(
      adminLocals(res),
      {action: 'mta.ip.resume', targetType: 'ip', targetId: name, after: result, reason: body.note},
      req,
    );
    return res.json({success: true, data: result});
  }

  @Post('ips/:name/status')
  @Middleware([requireAdmin])
  @CatchAsync
  public async status(req: Request, res: Response) {
    const body = AdminSchemas.mtaSetStatus.parse(req.body);
    const name = String(req.params.name);
    const result = await MtaService.setStatus(name, body.status);
    await AdminAuditService.record(
      adminLocals(res),
      {action: 'mta.ip.status', targetType: 'ip', targetId: name, after: {status: body.status}, reason: body.note},
      req,
    );
    return res.json({success: true, data: result});
  }

  /** POST /admin/mta/tick: the warmup tick. Defaults to a dry run. */
  @Post('tick')
  @Middleware([requireAdmin])
  @CatchAsync
  public async tick(req: Request, res: Response) {
    const body = AdminSchemas.mtaTick.parse(req.body ?? {});
    const result = await MtaService.tick(body.dryRun);
    if (!body.dryRun) {
      await AdminAuditService.record(
        adminLocals(res),
        {action: 'mta.tick', targetType: 'ip', after: {dryRun: false}},
        req,
      );
    }
    return res.json({success: true, data: result});
  }
}
