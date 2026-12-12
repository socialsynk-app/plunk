import {Controller, Get} from '@overnightjs/core';
import type {Request, Response} from 'express';
import signale from 'signale';

import {TRACKING_SECRET} from '../app/constants.js';
import {recordEngagement} from '../services/EngagementService.js';
import {isAutomatedFetch, PIXEL_GIF, verifyClick, verifyTrackingToken} from '../services/TrackingService.js';

/**
 * Emailmile's own open and click tracking: `GET /t/o/:token` and `GET /t/c/:token`.
 *
 * Public by design: a mail client cannot authenticate. The token is signed, so a fetch
 * with a guessed or edited id is ignored, and a click only redirects to the URL its
 * signature covers. The pixel answers before the database write so a slow write never
 * delays rendering. A failed write is logged and the recipient still gets their response.
 */
@Controller('t')
export class Tracking {
  @Get('o/:token')
  public open(req: Request, res: Response) {
    res.set({
      'Content-Type': 'image/gif',
      'Content-Length': String(PIXEL_GIF.length),
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
    });
    res.status(200).end(PIXEL_GIF);

    const emailId = verifyTrackingToken(TRACKING_SECRET, String(req.params.token ?? ''));
    if (!emailId) {
      return;
    }
    if (isAutomatedFetch(req.header('user-agent'))) {
      signale.info(`[TRACKING] Automatic open ignored for email ${emailId}`);
      return;
    }
    recordEngagement(emailId, 'open').catch(error => {
      signale.error(`[TRACKING] Failed to record open for ${emailId}:`, error);
    });
  }

  @Get('c/:token')
  public async click(req: Request, res: Response) {
    const emailId = verifyTrackingToken(TRACKING_SECRET, String(req.params.token ?? ''));
    const url = typeof req.query.u === 'string' ? req.query.u : '';
    const sig = typeof req.query.s === 'string' ? req.query.s : '';

    if (!emailId || !url || !sig || !/^https?:\/\//i.test(url) || !verifyClick(TRACKING_SECRET, emailId, url, sig)) {
      return res.status(400).type('text/plain').send('Invalid link');
    }

    res.redirect(302, url);

    // Link scanners follow every link on delivery. They still get the redirect, but they
    // must not mark the email clicked or resume a workflow waiting on a real click.
    if (isAutomatedFetch(req.header('user-agent'))) {
      signale.info(`[TRACKING] Automatic click ignored for email ${emailId}`);
      return;
    }
    recordEngagement(emailId, 'click', url).catch(error => {
      signale.error(`[TRACKING] Failed to record click for ${emailId}:`, error);
    });
  }
}
