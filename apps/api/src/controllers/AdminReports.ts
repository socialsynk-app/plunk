import {Controller, Delete, Get, Middleware, Post} from '@overnightjs/core';
import {AdminMonitoringSchemas} from '@plunk/shared';
import type {Request, Response} from 'express';

import {NotFound} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {SharedReportService} from '../services/SharedReportService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

/** Shared, read-only report links for customers. Every route uses requireAdmin. The token is never audited or logged. */
@Controller('admin/reports')
export class AdminReports {
  @Get('')
  @Middleware([requireAdmin])
  @CatchAsync
  public async list(req: Request, res: Response) {
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined;
    return res.json({success: true, data: {rows: await SharedReportService.list(projectId)}});
  }

  @Post('')
  @Middleware([requireAdmin])
  @CatchAsync
  public async create(req: Request, res: Response) {
    const body = AdminMonitoringSchemas.sharedReport.parse(req.body);
    const admin = adminLocals(res);
    const report = await SharedReportService.create(body, admin.id);
    if (!report) throw new NotFound('Project not found');
    await AdminAuditService.record(
      admin,
      {
        action: 'report.create',
        targetType: 'shared_report',
        targetId: report.id,
        projectId: report.projectId,
        after: {name: report.name, days: report.days, expiresAt: report.expiresAt},
      },
      req,
    );
    return res.status(201).json({success: true, data: report});
  }

  @Post(':id/revoke')
  @Middleware([requireAdmin])
  @CatchAsync
  public async revoke(req: Request, res: Response) {
    const report = await SharedReportService.revoke(String(req.params.id));
    if (!report) throw new NotFound('Report not found');
    await AdminAuditService.record(
      adminLocals(res),
      {action: 'report.revoke', targetType: 'shared_report', targetId: report.id, projectId: report.projectId},
      req,
    );
    return res.json({success: true, data: report});
  }

  @Delete(':id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async remove(req: Request, res: Response) {
    const id = String(req.params.id);
    const gone = await SharedReportService.remove(id);
    if (!gone) throw new NotFound('Report not found');
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'report.delete',
        targetType: 'shared_report',
        targetId: id,
        projectId: gone.projectId,
        before: {name: gone.name},
      },
      req,
    );
    return res.json({success: true, data: {id}});
  }
}
