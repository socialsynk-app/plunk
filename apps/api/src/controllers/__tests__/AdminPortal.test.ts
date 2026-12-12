import {Server} from '@overnightjs/core';
import cookies from 'cookie-parser';
import {json, type NextFunction, type Request, type Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';
import request from 'supertest';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ZodError} from 'zod';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {HttpException} from '../../exceptions/index.js';
import {ADMIN_2FA_COOKIE, signAdmin2fa} from '../../middleware/admin.js';
import {jwt} from '../../middleware/auth.js';
import {QueueService} from '../../services/QueueService.js';
import {encryptSecret, generateTotpSecret, totpAt} from '../../services/admin/totp.js';
import {AdminAuth} from '../AdminAuth.js';
import {AdminCustomers} from '../AdminCustomers.js';
import {AdminSystem} from '../AdminSystem.js';

const flags = vi.hoisted(() => ({plunk: false, twoFactor: false}));

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    get EMAILMILE_ENABLED() {
      return flags.plunk;
    },
    get ADMIN_REQUIRE_2FA() {
      return flags.twoFactor;
    },
  };
});

const prisma = getPrismaClient();

class TestServer extends Server {
  public constructor() {
    super();
    this.app.use(json());
    this.app.use(cookies());
    this.addControllers([new AdminAuth(), new AdminCustomers(), new AdminSystem()]);
    this.app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const status = error instanceof HttpException ? error.code : error instanceof ZodError ? 400 : 500;
      res.status(status).json({success: false, error: {message: (error as Error).message, details: (error as HttpException).details}});
    });
  }
  public get express() {
    return this.app;
  }
}
const app = new TestServer().express;

const session = (userId: string, opts: {withTotp?: boolean; ageHours?: number} = {}) => {
  const iat = Math.floor(Date.now() / 1000) - Math.round((opts.ageHours ?? 0) * 3600);
  const login = jsonwebtoken.sign({id: userId, iat}, process.env.JWT_SECRET!, {expiresIn: '168h'});
  return `next_token=${login}` + (opts.withTotp ? `; ${ADMIN_2FA_COOKIE}=${signAdmin2fa(userId)}` : '');
};

async function makeAdmin(extra: {emailVerified?: boolean; isAdmin?: boolean} = {}) {
  const user = await factories.createUser();
  return prisma.user.update({
    where: {id: user.id},
    data: {isAdmin: extra.isAdmin ?? true, emailVerified: extra.emailVerified ?? true},
  });
}

const ADMIN_ROUTES: [string, string][] = [
  ['get', '/admin/customers'],
  ['get', '/admin/customers/x'],
  ['post', '/admin/customers/x/disable'],
  ['post', '/admin/customers/x/enable'],
  ['post', '/admin/customers/x/plan'],
  ['post', '/admin/customers/x/limits'],
  ['post', '/admin/customers/x/purge-queue'],
  ['post', '/admin/customers/x/suppress'],
  ['get', '/admin/customers/x/timeline'],
  ['get', '/admin/domains'],
  ['post', '/admin/domains/x/disable'],
  ['post', '/admin/domains/x/enable'],
  ['post', '/admin/domains/x/recheck'],
  ['get', '/admin/abuse'],
  ['post', '/admin/abuse/x/resolve'],
  ['get', '/admin/overview'],
  ['get', '/admin/audit'],
  ['get', '/admin/admins'],
  ['post', '/admin/admins'],
  ['delete', '/admin/admins/x'],
  ['get', '/admin/system/health'],
  ['post', '/admin/2fa/setup'],
  ['post', '/admin/2fa/enable'],
  ['post', '/admin/2fa/verify'],
];

const call = (method: string, path: string, cookie?: string) => {
  const r = (request(app) as unknown as Record<string, (p: string) => request.Test>)[method]!(path).send({});
  return cookie ? r.set('Cookie', cookie) : r;
};

describe('requireAdmin', () => {
  beforeEach(() => {
    flags.plunk = false;
    flags.twoFactor = false;
  });

  it.each(ADMIN_ROUTES)('%s %s: unauthenticated is 401', async (method, path) => {
    expect((await call(method, path)).status).toBe(401);
  });

  it.each(ADMIN_ROUTES)('%s %s: a signed-in non-admin is 403', async (method, path) => {
    const user = await makeAdmin({isAdmin: false});
    expect((await call(method, path, session(user.id))).status).toBe(403);
  });

  it('admin /me reports isAdmin false for a plain user without 403', async () => {
    const user = await makeAdmin({isAdmin: false});
    const res = await call('get', '/admin/me', session(user.id));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({isAdmin: false, sessionVerified: false});
  });

  it('rejects an unverified admin when platform email is on, allows when off', async () => {
    const admin = await makeAdmin({emailVerified: false});
    flags.plunk = true;
    expect((await call('get', '/admin/customers', session(admin.id))).status).toBe(403);
    flags.plunk = false;
    expect((await call('get', '/admin/customers', session(admin.id))).status).toBe(200);
  });

  it('rejects a session older than ADMIN_SESSION_HOURS with 401', async () => {
    const admin = await makeAdmin();
    expect((await call('get', '/admin/customers', session(admin.id, {ageHours: 9}))).status).toBe(401);
    expect((await call('get', '/admin/customers', session(admin.id, {ageHours: 1}))).status).toBe(200);
  });

  describe('with 2FA required', () => {
    beforeEach(() => {
      flags.twoFactor = true;
    });

    it('is 403 without the 2FA cookie, telling the app to enrol or verify', async () => {
      const admin = await makeAdmin();
      const res = await call('get', '/admin/customers', session(admin.id));
      expect(res.status).toBe(403);
      expect(res.body.error.details.reason).toBe('2fa_setup_required');

      await prisma.user.update({where: {id: admin.id}, data: {totpEnabledAt: new Date()}});
      const again = await call('get', '/admin/customers', session(admin.id));
      expect(again.body.error.details.reason).toBe('2fa_required');
    });

    it('lets the admin through with a valid 2FA cookie, and refuses another user\'s cookie', async () => {
      const admin = await makeAdmin();
      const other = await makeAdmin();
      expect((await call('get', '/admin/customers', session(admin.id, {withTotp: true}))).status).toBe(200);

      const forged = `${session(admin.id)}; ${ADMIN_2FA_COOKIE}=${signAdmin2fa(other.id)}`;
      expect((await call('get', '/admin/customers', forged)).status).toBe(403);
    });

    it('enrols, then trades a code for the session cookie', async () => {
      const admin = await makeAdmin();
      const cookie = session(admin.id);

      const setup = await call('post', '/admin/2fa/setup', cookie);
      expect(setup.status).toBe(200);
      const secret = setup.body.data.secret as string;

      const bad = await request(app).post('/admin/2fa/enable').set('Cookie', cookie).send({code: '000000'});
      expect(bad.status).toBe(400);

      const good = await request(app).post('/admin/2fa/enable').set('Cookie', cookie).send({code: totpAt(secret, Date.now())});
      expect(good.status).toBe(200);
      expect(good.headers['set-cookie']?.join(';')).toContain(ADMIN_2FA_COOKIE);

      const verify = await request(app).post('/admin/2fa/verify').set('Cookie', cookie).send({code: totpAt(secret, Date.now())});
      expect(verify.status).toBe(200);

      const row = await prisma.user.findUniqueOrThrow({where: {id: admin.id}});
      expect(row.totpSecret).not.toContain(secret);
      const audit = await prisma.adminAuditLog.findFirst({where: {actorId: admin.id, action: 'admin.2fa.enable'}});
      expect(audit).not.toBeNull();
    });

    it('audits and rejects a wrong code on verify', async () => {
      const admin = await makeAdmin();
      await prisma.user.update({
        where: {id: admin.id},
        data: {totpSecret: encryptSecret(generateTotpSecret()), totpEnabledAt: new Date()},
      });
      const res = await request(app).post('/admin/2fa/verify').set('Cookie', session(admin.id)).send({code: '123456'});
      // 1 in a million the random secret yields 123456 right now; accept either, never a 5xx.
      expect([200, 400]).toContain(res.status);
      if (res.status === 400) {
        expect(await prisma.adminAuditLog.count({where: {actorId: admin.id, action: 'admin.2fa.failed'}})).toBe(1);
      }
    });
  });
});

describe('customer actions', () => {
  let cookie: string;
  let adminId: string;
  let projectId: string;
  const cancel = vi.spyOn(QueueService, 'cancelAllProjectJobs');

  beforeEach(async () => {
    flags.plunk = false;
    flags.twoFactor = false;
    cancel.mockReset().mockResolvedValue(undefined);
    const admin = await makeAdmin();
    adminId = admin.id;
    cookie = session(admin.id);
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
  });

  afterEach(() => vi.clearAllMocks());

  const audit = (action: string) => prisma.adminAuditLog.findMany({where: {projectId, action}});

  it('disable flags the project, cancels queued work, and writes an audit row with the note', async () => {
    const res = await request(app)
      .post(`/admin/customers/${projectId}/disable`)
      .set('Cookie', cookie)
      .send({reason: 'MANUAL', note: 'Spam run reported by Gmail'});
    expect(res.status).toBe(200);

    const project = await prisma.project.findUniqueOrThrow({where: {id: projectId}});
    expect(project).toMatchObject({disabled: true, disabledReason: 'MANUAL'});
    expect(cancel).toHaveBeenCalledWith(projectId);

    const [row] = await audit('project.disable');
    expect(row).toMatchObject({
      actorType: 'USER',
      actorId: adminId,
      targetType: 'project',
      targetId: projectId,
      reason: 'Spam run reported by Gmail',
    });
    expect(row!.before).toMatchObject({disabled: false});
    expect(row!.after).toMatchObject({disabled: true, disabledReason: 'MANUAL'});
  });

  it('refuses to disable twice, and requires a note', async () => {
    await request(app).post(`/admin/customers/${projectId}/disable`).set('Cookie', cookie).send({note: 'first one'});
    const again = await request(app).post(`/admin/customers/${projectId}/disable`).set('Cookie', cookie).send({note: 'second'});
    expect(again.status).toBe(409);
    const noNote = await request(app).post(`/admin/customers/${projectId}/disable`).set('Cookie', cookie).send({});
    expect(noNote.status).toBe(400);
    expect(await audit('project.disable')).toHaveLength(1);
  });

  it('enable reverses a disable and records the previous reason', async () => {
    await prisma.project.update({where: {id: projectId}, data: {disabled: true, disabledReason: 'EMAIL_REPUTATION'}});
    const res = await request(app).post(`/admin/customers/${projectId}/enable`).set('Cookie', cookie).send({note: 'Reviewed, clean list'});
    expect(res.status).toBe(200);

    const project = await prisma.project.findUniqueOrThrow({where: {id: projectId}});
    expect(project).toMatchObject({disabled: false, disabledReason: null});
    const [row] = await audit('project.enable');
    expect(row!.before).toMatchObject({disabledReason: 'EMAIL_REPUTATION'});

    const notDisabled = await request(app).post(`/admin/customers/${projectId}/enable`).set('Cookie', cookie).send({note: 'again'});
    expect(notDisabled.status).toBe(409);
  });

  it('plan switches FREE and PAID and audits before/after', async () => {
    const res = await request(app).post(`/admin/customers/${projectId}/plan`).set('Cookie', cookie).send({plan: 'PAID', note: 'Paid by bank transfer'});
    expect(res.status).toBe(200);
    expect((await prisma.project.findUniqueOrThrow({where: {id: projectId}})).plan).toBe('PAID');
    const [row] = await audit('project.plan');
    expect(row).toMatchObject({before: {plan: 'FREE'}, after: {plan: 'PAID'}});
    expect((await request(app).post(`/admin/customers/${projectId}/plan`).set('Cookie', cookie).send({plan: 'PAID', note: 'x again'})).status).toBe(409);
  });

  it('limits updates only the fields given', async () => {
    await prisma.project.update({where: {id: projectId}, data: {billingLimitCampaigns: 500}});
    const res = await request(app)
      .post(`/admin/customers/${projectId}/limits`)
      .set('Cookie', cookie)
      .send({transactional: 1000, note: 'Raised for launch'});
    expect(res.status).toBe(200);
    const p = await prisma.project.findUniqueOrThrow({where: {id: projectId}});
    expect(p.billingLimitTransactional).toBe(1000);
    expect(p.billingLimitCampaigns).toBe(500);
  });

  it('suppress and unsuppress flip subscribed and clear a snooze', async () => {
    const contact = await factories.createContact({projectId, email: 'Someone@Acme.test'});
    const off = await request(app).post(`/admin/customers/${projectId}/suppress`).set('Cookie', cookie).send({email: 'someone@acme.test', suppress: true, note: 'Complaint by phone'});
    expect(off.status).toBe(200);
    expect((await prisma.contact.findUniqueOrThrow({where: {id: contact.id}})).subscribed).toBe(false);
    await request(app).post(`/admin/customers/${projectId}/suppress`).set('Cookie', cookie).send({email: 'someone@acme.test', suppress: false, note: 'Asked to resubscribe'});
    expect((await prisma.contact.findUniqueOrThrow({where: {id: contact.id}})).subscribed).toBe(true);
    expect(await audit('contact.suppress')).toHaveLength(1);
    expect(await audit('contact.unsuppress')).toHaveLength(1);
  });

  it('detail and list expose usage and rollup rates, never an email body', async () => {
    await factories.createDomain({projectId, domain: `d${projectId.slice(0, 8)}.acme.test`});
    const contact = await factories.createContact({projectId});
    await factories.createEmail({projectId, contactId: contact.id, body: 'SECRET-BODY-CONTENT', status: 'SENT'});
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    await prisma.mtaDailyStat.create({
      data: {day: today, dimension: 'project', key: projectId, delivered: 900, hardBounces: 60, policyBlocks: 40},
    });

    const detail = await request(app).get(`/admin/customers/${projectId}`).set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).not.toContain('SECRET-BODY-CONTENT');
    expect(detail.body.data.usage.thisMonth.total).toBe(1);
    expect(detail.body.data.usage.freeLimit).toBe(3000);
    expect(detail.body.data.rates.last7d.health).toBe('critical');
    expect(detail.body.data.domains).toHaveLength(1);

    const flagged = await request(app).get('/admin/customers?flagged=true&limit=200').set('Cookie', cookie);
    expect(flagged.body.data.items.map((i: {id: string}) => i.id)).toContain(projectId);

    const found = await request(app).get(`/admin/customers?q=${projectId}`).set('Cookie', cookie);
    expect(found.body.data.items).toHaveLength(1);
  });

  it('pages customers by cursor without repeats', async () => {
    await factories.createUserWithProject();
    await factories.createUserWithProject();
    const first = await request(app).get('/admin/customers?limit=2').set('Cookie', cookie);
    expect(first.body.data.items).toHaveLength(2);
    expect(first.body.data.nextCursor).toBeTruthy();
    const second = await request(app).get(`/admin/customers?limit=2&cursor=${first.body.data.nextCursor}`).set('Cookie', cookie);
    const ids = [...first.body.data.items, ...second.body.data.items].map((i: {id: string}) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('disables and re-enables a domain with audit rows', async () => {
    const domain = await factories.createDomain({projectId, domain: `x${projectId.slice(0, 8)}.acme.test`});
    const off = await request(app).post(`/admin/domains/${domain.id}/disable`).set('Cookie', cookie).send({note: 'Phishing look-alike'});
    expect(off.status).toBe(200);
    expect(await prisma.domain.findUniqueOrThrow({where: {id: domain.id}})).toMatchObject({disabled: true, disabledReason: 'Phishing look-alike'});
    const on = await request(app).post(`/admin/domains/${domain.id}/enable`).set('Cookie', cookie).send({note: 'False positive'});
    expect(on.status).toBe(200);
    expect(await audit('domain.disable')).toHaveLength(1);
    expect(await audit('domain.enable')).toHaveLength(1);
  });

  it('abuse queue lists projects the platform disabled, and resolve re-enables with audit', async () => {
    await prisma.project.update({where: {id: projectId}, data: {disabled: true, disabledReason: 'PHISHING_DETECTED'}});
    const queue = await request(app).get('/admin/abuse').set('Cookie', cookie);
    expect(queue.body.data.disabled.map((i: {project: {id: string}}) => i.project.id)).toContain(projectId);

    const keep = await request(app).post(`/admin/abuse/${projectId}/resolve`).set('Cookie', cookie).send({action: 'keep_disabled', note: 'Confirmed phishing'});
    expect(keep.status).toBe(200);
    expect((await prisma.project.findUniqueOrThrow({where: {id: projectId}})).disabled).toBe(true);

    await request(app).post(`/admin/abuse/${projectId}/resolve`).set('Cookie', cookie).send({action: 're_enable', note: 'Reviewed content'});
    expect((await prisma.project.findUniqueOrThrow({where: {id: projectId}})).disabled).toBe(false);
    expect(await audit('abuse.keep_disabled')).toHaveLength(1);
    expect(await audit('abuse.re_enable')).toHaveLength(1);
  });

  it('timeline returns the project\'s audit trail newest first', async () => {
    await request(app).post(`/admin/customers/${projectId}/plan`).set('Cookie', cookie).send({plan: 'PAID', note: 'first change'});
    await request(app).post(`/admin/customers/${projectId}/plan`).set('Cookie', cookie).send({plan: 'FREE', note: 'second change'});
    const res = await request(app).get(`/admin/customers/${projectId}/timeline`).set('Cookie', cookie);
    expect(res.body.data.items.map((i: {reason: string}) => i.reason)).toEqual(['second change', 'first change']);
  });
});

describe('admins and overview', () => {
  beforeEach(() => {
    flags.plunk = false;
    flags.twoFactor = false;
  });

  it('adds and removes an admin, but never yourself or the last one', async () => {
    const me = await makeAdmin();
    const cookie = session(me.id);
    const target = await makeAdmin({isAdmin: false});

    const add = await request(app).post('/admin/admins').set('Cookie', cookie).send({email: target.email.toUpperCase()});
    expect(add.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({where: {id: target.id}})).isAdmin).toBe(true);
    expect((await request(app).post('/admin/admins').set('Cookie', cookie).send({email: target.email})).status).toBe(409);
    expect((await request(app).post('/admin/admins').set('Cookie', cookie).send({email: 'nobody@nowhere.test'})).status).toBe(404);

    expect((await request(app).delete(`/admin/admins/${me.id}`).set('Cookie', cookie)).status).toBe(400);
    expect((await request(app).delete(`/admin/admins/${target.id}`).set('Cookie', cookie)).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({where: {id: target.id}})).isAdmin).toBe(false);

    expect(await prisma.adminAuditLog.count({where: {actorId: me.id, action: {in: ['admin.add', 'admin.remove']}}})).toBe(2);
  });

  it('overview and audit respond with the contract shape', async () => {
    const admin = await makeAdmin();
    const cookie = session(admin.id);
    const overview = await request(app).get('/admin/overview').set('Cookie', cookie);
    expect(overview.status).toBe(200);
    expect(overview.body.data).toMatchObject({
      counts: expect.objectContaining({projects: expect.any(Number), invoicesDraft: expect.any(Number)}),
      last24h: {health: expect.any(String)},
      flagged: expect.any(Array),
    });

    const audit = await request(app).get('/admin/audit?actor=SYSTEM&limit=5').set('Cookie', cookie);
    expect(audit.status).toBe(200);
    expect(audit.body.data.items.every((i: {actorType: string}) => i.actorType === 'SYSTEM')).toBe(true);
  });

  it('health reports database, redis and queues', async () => {
    const admin = await makeAdmin();
    const res = await request(app).get('/admin/system/health').set('Cookie', session(admin.id));
    expect(res.status).toBe(200);
    expect(res.body.data.database.ok).toBe(true);
    expect(res.body.data.redis.ok).toBe(true);
    expect(res.body.data.queues.length).toBeGreaterThan(3);
    expect(res.body.data.mta.reachable).toBe(false);
  });
});

// Keep the contract honest: a login cookie signed with the production helper still works.
describe('session cookie helper', () => {
  it('jwt.sign produces a cookie requireAdmin accepts', async () => {
    flags.twoFactor = false;
    const admin = await makeAdmin();
    const res = await request(app).get('/admin/customers').set('Cookie', `next_token=${jwt.sign(admin.id)}`);
    expect(res.status).toBe(200);
  });
});
