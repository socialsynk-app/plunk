import type {NextFunction, Request, Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';

import {ADMIN_REQUIRE_2FA, ADMIN_SESSION_HOURS, JWT_SECRET, EMAILMILE_ENABLED} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {ErrorCode, HttpException, NotAllowed, NotAuthenticated} from '../exceptions/index.js';
import {parseJwt} from './auth.js';

export const ADMIN_2FA_COOKIE = 'admin_2fa';

export interface AdminLocals {
  id: string;
  email: string;
  totpEnabled: boolean;
  sessionVerified: boolean;
}

export const adminLocals = (res: Response): AdminLocals => res.locals.admin as AdminLocals;

/** Proof that this browser session passed the TOTP step. Lives as long as the admin session. */
export function signAdmin2fa(userId: string): string {
  return jsonwebtoken.sign({id: userId, purpose: 'admin-2fa'}, JWT_SECRET, {expiresIn: `${ADMIN_SESSION_HOURS}h`});
}

function hasValid2fa(req: Request, userId: string): boolean {
  const token: string | undefined = req.cookies?.[ADMIN_2FA_COOKIE];
  if (!token) return false;
  try {
    const v = jsonwebtoken.verify(token, JWT_SECRET) as {id?: string; purpose?: string};
    return v.purpose === 'admin-2fa' && v.id === userId;
  } catch {
    return false;
  }
}

/** Age of the login cookie in hours; the cookie lives 7 days, an admin session far less. */
function sessionAgeHours(req: Request): number {
  try {
    const {iat} = jsonwebtoken.verify(req.cookies.next_token, JWT_SECRET) as {iat?: number};
    return iat ? (Date.now() / 1000 - iat) / 3600 : Infinity;
  } catch {
    return Infinity;
  }
}

async function load(req: Request, res: Response, {needs2fa}: {needs2fa: boolean}) {
  const userId = parseJwt(req); // also rejects cross-origin writes
  const user = await prisma.user.findUnique({where: {id: userId}});

  if (!user) throw new NotAuthenticated();

  // Anyone not an admin sees a flat 403, never which routes exist.
  if (!user.isAdmin) throw new NotAllowed('Admin access required');
  if (EMAILMILE_ENABLED && !user.emailVerified) throw new NotAllowed('Admin access required');

  if (sessionAgeHours(req) > ADMIN_SESSION_HOURS) {
    throw new NotAuthenticated('Admin session expired, sign in again');
  }

  const sessionVerified = !ADMIN_REQUIRE_2FA || hasValid2fa(req, user.id);

  if (needs2fa && !sessionVerified) {
    throw new HttpException(403, 'Two-factor verification required', ErrorCode.FORBIDDEN, {
      reason: user.totpEnabledAt ? '2fa_required' : '2fa_setup_required',
    });
  }

  res.locals.admin = {
    id: user.id,
    email: user.email,
    totpEnabled: !!user.totpEnabledAt,
    sessionVerified,
  } satisfies AdminLocals;
}

/** Admin who may not yet have passed 2FA. Only for the 2FA routes themselves. */
export const requireAdminBase = (req: Request, res: Response, next: NextFunction) => {
  load(req, res, {needs2fa: false}).then(() => next(), next);
};

/** Every other /admin route: admin, verified, within session age, 2FA passed. */
export const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  load(req, res, {needs2fa: true}).then(() => next(), next);
};

/** Promote ADMIN_EMAILS on boot. Never demotes: removing an email from the list does not revoke. */
export async function bootstrapAdmins(emails: string[]) {
  if (emails.length === 0) return 0;
  const res = await prisma.user.updateMany({
    where: {email: {in: emails, mode: 'insensitive'}, isAdmin: false},
    data: {isAdmin: true},
  });
  return res.count;
}
