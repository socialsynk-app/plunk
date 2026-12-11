import {Controller, Get} from '@overnightjs/core';
import type {Request, Response} from 'express';

import {SharedReportService} from '../services/SharedReportService.js';
import {CatchAsync} from '../utils/asyncHandler.js';
import {allowHit} from '../utils/fixedWindowLimit.js';

/** No admin auth: the token in the URL is the credential. Unknown, revoked and expired tokens answer identically. */
@Controller('public/reports')
export class PublicReports {
  @Get(':token')
  @CatchAsync
  public async show(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    const token = String(req.params.token ?? '');
    const ip = req.ip ?? 'unknown';
    const ok = (await allowHit(`pubreport:ip:${ip}`, 60)) && (await allowHit(`pubreport:tok:${token.slice(0, 16)}`, 120));
    if (!ok) return res.status(429).json({success: false, error: 'Too many requests'});

    const report = await SharedReportService.publicReport(token);
    if (!report) return res.status(404).json({success: false, error: 'Report not found'});
    return res.json({success: true, data: report});
  }
}
