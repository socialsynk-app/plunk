import {Controller, Get, Middleware, Post} from '@overnightjs/core';
import {AdminSchemas} from '@plunk/shared';
import type {AdminMe, AdminTotpSetup} from '@plunk/types';
import dayjs from 'dayjs';
import type {Request, Response} from 'express';

import {ADMIN_REQUIRE_2FA, ADMIN_SESSION_HOURS} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {BadRequest, NotAuthenticated, NotAllowed} from '../exceptions/index.js';
import {ADMIN_2FA_COOKIE, adminLocals, requireAdminBase, signAdmin2fa} from '../middleware/admin.js';
import {isAuthenticated} from '../middleware/auth.js';
import {AdminAuditService} from '../services/AdminAuditService.js';
import {UserService} from '../services/UserService.js';
import {
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  otpauthUrl,
  verifyTotp,
} from '../services/admin/totp.js';
import {CatchAsync} from '../utils/asyncHandler.js';

const setSessionCookie = (res: Response, userId: string) =>
  res.cookie(ADMIN_2FA_COOKIE, signAdmin2fa(userId), UserService.cookieOptions(dayjs().add(ADMIN_SESSION_HOURS, 'hours').toDate()));

@Controller('admin')
export class AdminAuth {
  /** Who am I, for the admin app's login gate. Any signed-in user may call it; only `isAdmin` unlocks the rest. */
  @Get('me')
  @Middleware([isAuthenticated])
  @CatchAsync
  public async me(req: Request, res: Response) {
    const user = await prisma.user.findUnique({where: {id: res.locals.auth.userId}});
    if (!user) throw new NotAuthenticated();

    const token: string | undefined = req.cookies?.[ADMIN_2FA_COOKIE];
    let verified = !ADMIN_REQUIRE_2FA;
    if (token && user.isAdmin) {
      try {
        const jsonwebtoken = (await import('jsonwebtoken')).default;
        const {JWT_SECRET} = await import('../app/constants.js');
        const v = jsonwebtoken.verify(token, JWT_SECRET) as {id?: string; purpose?: string};
        verified = verified || (v.purpose === 'admin-2fa' && v.id === user.id);
      } catch {
        /* expired or forged: not verified */
      }
    }

    const data: AdminMe = {
      id: user.id,
      email: user.email,
      isAdmin: user.isAdmin,
      totpEnabled: !!user.totpEnabledAt,
      twoFactorRequired: ADMIN_REQUIRE_2FA,
      sessionVerified: user.isAdmin && verified,
    };
    return res.json({success: true, data});
  }

  /** Start enrolment: a fresh secret, stored but inactive until a code proves the authenticator has it. */
  @Post('2fa/setup')
  @Middleware([requireAdminBase])
  @CatchAsync
  public async setup(_req: Request, res: Response) {
    const admin = adminLocals(res);
    if (admin.totpEnabled) throw new BadRequest('Two-factor is already enabled');

    const secret = generateTotpSecret();
    await prisma.user.update({where: {id: admin.id}, data: {totpSecret: encryptSecret(secret)}});

    const data: AdminTotpSetup = {secret, otpauthUrl: otpauthUrl(admin.email, secret)};
    return res.json({success: true, data});
  }

  @Post('2fa/enable')
  @Middleware([requireAdminBase])
  @CatchAsync
  public async enable(req: Request, res: Response) {
    const {code} = AdminSchemas.totpCode.parse(req.body);
    const admin = adminLocals(res);
    const user = await prisma.user.findUnique({where: {id: admin.id}});
    if (!user?.totpSecret) throw new BadRequest('Start setup first');
    if (user.totpEnabledAt) throw new BadRequest('Two-factor is already enabled');
    if (!verifyTotp(decryptSecret(user.totpSecret), code)) throw new BadRequest('Invalid code');

    await prisma.user.update({where: {id: admin.id}, data: {totpEnabledAt: new Date()}});
    await AdminAuditService.record(admin, {action: 'admin.2fa.enable', targetType: 'user', targetId: admin.id}, req);
    setSessionCookie(res, admin.id);
    return res.json({success: true, data: {enabled: true}});
  }

  /** Exchange a code for the session proof cookie. */
  @Post('2fa/verify')
  @Middleware([requireAdminBase])
  @CatchAsync
  public async verify(req: Request, res: Response) {
    const {code} = AdminSchemas.totpCode.parse(req.body);
    const admin = adminLocals(res);
    const user = await prisma.user.findUnique({where: {id: admin.id}});
    if (!user?.totpSecret || !user.totpEnabledAt) throw new NotAllowed('Two-factor is not set up');
    if (!verifyTotp(decryptSecret(user.totpSecret), code)) {
      await AdminAuditService.record(admin, {action: 'admin.2fa.failed', targetType: 'user', targetId: admin.id}, req);
      throw new BadRequest('Invalid code');
    }
    setSessionCookie(res, admin.id);
    return res.json({success: true, data: {verified: true}});
  }

  @Post('session/end')
  @Middleware([isAuthenticated])
  public end(_req: Request, res: Response) {
    res.cookie(ADMIN_2FA_COOKIE, '', UserService.cookieOptions(new Date(0)));
    return res.json({success: true, data: {}});
  }
}
