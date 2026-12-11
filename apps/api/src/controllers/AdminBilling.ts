import {Controller, Get, Middleware, Patch, Post} from '@overnightjs/core';
import {AdminSchemas, UtilitySchemas} from '@plunk/shared';
import type {Request, Response} from 'express';

import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {InvoiceService, renderInvoiceHtml, toDto} from '../services/InvoiceService.js';
import {CatchAsync} from '../utils/asyncHandler.js';

const snapshot = (i: {number: string; status: string; totalCents: number; dueAt: Date | null; paidAt: Date | null}) => ({
  number: i.number,
  status: i.status,
  totalCents: i.totalCents,
  dueAt: i.dueAt,
  paidAt: i.paidAt,
});

@Controller('admin')
export class AdminBilling {
  @Get('invoices')
  @Middleware([requireAdmin])
  @CatchAsync
  public async list(req: Request, res: Response) {
    const q = AdminSchemas.invoicesQuery.parse(req.query);
    return res.json({success: true, data: await InvoiceService.list(q)});
  }

  @Get('billing/summary')
  @Middleware([requireAdmin])
  @CatchAsync
  public async summary(req: Request, res: Response) {
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    return res.json({success: true, data: await InvoiceService.summary(month)});
  }

  @Post('invoices/generate')
  @Middleware([requireAdmin])
  @CatchAsync
  public async generate(req: Request, res: Response) {
    const {month, projectIds} = AdminSchemas.generateInvoices.parse(req.body);
    const result = await InvoiceService.generate(month, projectIds);
    for (const inv of result.created) {
      await AdminAuditService.record(
        adminLocals(res),
        {
          action: 'invoice.generate',
          targetType: 'invoice',
          targetId: inv.id,
          projectId: inv.projectId,
          after: {number: inv.number, month, totalCents: inv.totalCents},
        },
        req,
      );
    }
    return res.json({success: true, data: result});
  }

  @Get('invoices/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async get(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    return res.json({success: true, data: toDto(await InvoiceService.get(id))});
  }

  /** Printable invoice page. Sent invoices never change, so this is also the print-to-PDF source. */
  @Get('invoices/:id/html')
  @Middleware([requireAdmin])
  @CatchAsync
  public async html(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const html = renderInvoiceHtml(toDto(await InvoiceService.get(id)));
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    return res.type('html').send(html);
  }

  @Patch('invoices/:id')
  @Middleware([requireAdmin])
  @CatchAsync
  public async update(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const patch = AdminSchemas.updateInvoice.parse(req.body);
    const {before, after} = await InvoiceService.update(id, patch);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'invoice.update',
        targetType: 'invoice',
        targetId: id,
        projectId: after.projectId,
        before: {...snapshot(before), lines: before.lines},
        after: {...snapshot(after), lines: after.lines},
      },
      req,
    );
    return res.json({success: true, data: toDto(after)});
  }

  @Post('invoices/:id/send')
  @Middleware([requireAdmin])
  @CatchAsync
  public async send(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const {before, after, emailed} = await InvoiceService.send(id, {email: req.query.email !== 'false'});
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: before.status === 'SENT' ? 'invoice.resend' : 'invoice.send',
        targetType: 'invoice',
        targetId: id,
        projectId: after.projectId,
        before: snapshot(before),
        after: {...snapshot(after), emailed},
      },
      req,
    );
    return res.json({success: true, data: toDto(after)});
  }

  @Post('invoices/:id/pay')
  @Middleware([requireAdmin])
  @CatchAsync
  public async pay(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const input = AdminSchemas.markPaid.parse(req.body ?? {});
    const {before, after} = await InvoiceService.markPaid(id, input);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'invoice.pay',
        targetType: 'invoice',
        targetId: id,
        projectId: after.projectId,
        before: snapshot(before),
        after: {...snapshot(after), paymentRef: after.paymentRef},
      },
      req,
    );
    return res.json({success: true, data: toDto(after)});
  }

  @Post('invoices/:id/void')
  @Middleware([requireAdmin])
  @CatchAsync
  public async void(req: Request, res: Response) {
    const {id} = UtilitySchemas.id.parse(req.params);
    const {reason} = AdminSchemas.voidInvoice.parse(req.body);
    const {before, after} = await InvoiceService.void(id, reason);
    await AdminAuditService.record(
      adminLocals(res),
      {
        action: 'invoice.void',
        targetType: 'invoice',
        targetId: id,
        projectId: after.projectId,
        before: snapshot(before),
        after: snapshot(after),
        reason,
      },
      req,
    );
    return res.json({success: true, data: toDto(after)});
  }
}
