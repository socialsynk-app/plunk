import {Controller, Middleware, Post} from '@overnightjs/core';
import {AdminMonitoringSchemas} from '@plunk/shared';
import type {Request, Response} from 'express';

import {HttpException} from '../exceptions/index.js';
import {adminLocals, requireAdmin} from '../middleware/admin.js';
import {AskService, AskUnavailableError} from '../services/AskService.js';
import {CatchAsync} from '../utils/asyncHandler.js';
import {allowHit} from '../utils/fixedWindowLimit.js';

/** Ask assistant over read-only admin aggregates. */
@Controller('admin/ask')
export class AdminAsk {
  @Post('')
  @Middleware([requireAdmin])
  @CatchAsync
  public async ask(req: Request, res: Response) {
    const {question} = AdminMonitoringSchemas.ask.parse(req.body);
    if (!AskService.configured()) {
      throw new HttpException(503, 'The Ask assistant is not configured. Set ANTHROPIC_API_KEY on the API.');
    }
    if (!(await allowHit(`ask:${adminLocals(res).id}`, 10))) {
      throw new HttpException(429, 'Too many questions. Try again in a minute.');
    }
    try {
      return res.json({success: true, data: await AskService.ask(question)});
    } catch (e) {
      if (e instanceof AskUnavailableError) throw new HttpException(503, e.message);
      throw new HttpException(502, 'The assistant could not answer right now.');
    }
  }
}
