import {Controller, Get, Middleware, Post} from '@overnightjs/core';
import {AdminMonitoringSchemas} from '@plunk/shared';
import type {AdminExplainResult} from '@plunk/types';
import type {Request, Response} from 'express';

import {redis} from '../database/redis.js';
import {RateLimitError} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {BlocklistService} from '../services/BlocklistService.js';
import {explain} from '../services/BounceExplainerService.js';
import {ReputationService} from '../services/ReputationService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

/** Reputation, provider matrix and bounce explanations. Every route uses requireAdmin. */
@Controller('admin')
export class AdminReputation {
  @Get('reputation')
  @Middleware([requireAdmin])
  @CatchAsync
  public async reputation(req: Request, res: Response) {
    const {type} = AdminMonitoringSchemas.reputationQuery.parse(req.query);
    return res.json({success: true, data: await ReputationService.table(type)});
  }

  @Get('deliverability/matrix')
  @Middleware([requireAdmin])
  @CatchAsync
  public async matrix(req: Request, res: Response) {
    const q = AdminMonitoringSchemas.matrixQuery.parse(req.query);
    return res.json({success: true, data: await ReputationService.matrix(q.rowDimension, q)});
  }

  @Get('deliverability/explain')
  @Middleware([requireAdmin])
  @CatchAsync
  public async explain(req: Request, res: Response) {
    const q = AdminMonitoringSchemas.explainQuery.parse(req.query);
    const data: AdminExplainResult = {matched: explain(q.code, q.response, q.provider)};
    return res.json({success: true, data});
  }

  /** Re-check every blocklist now. Once a minute at most, because it fires a few hundred DNS lookups. */
  @Post('reputation/check')
  @Middleware([requireAdmin])
  @CatchAsync
  public async check(req: Request, res: Response) {
    const admin = adminLocals(res);
    const ok = await redis.set('admin:reputation-check:cooldown', '1', 'EX', 60, 'NX');
    if (!ok) {
      const ttl = await redis.ttl('admin:reputation-check:cooldown');
      throw new RateLimitError('Blocklists were checked less than a minute ago.', ttl > 0 ? ttl : 60);
    }
    const result = await BlocklistService.runAll();
    await AdminAuditService.record(
      {id: admin.id, email: admin.email},
      {action: 'reputation.check', targetType: 'setting', after: result},
      req,
    );
    return res.json({success: true, data: result});
  }
}
