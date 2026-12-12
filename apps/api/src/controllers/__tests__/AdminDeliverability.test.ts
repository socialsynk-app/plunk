import {Server} from '@overnightjs/core';
import cookies from 'cookie-parser';
import {json, type NextFunction, type Request, type Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';
import request from 'supertest';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ZodError} from 'zod';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {HttpException} from '../../exceptions/index.js';
import {MtaService, normaliseState} from '../../services/MtaService.js';
import {AdminDeliverability} from '../AdminDeliverability.js';
import {AdminMta} from '../AdminMta.js';

const flags = vi.hoisted(() => ({url: 'http://mta.invalid:8088'}));

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    EMAILMILE_ENABLED: false,
    ADMIN_REQUIRE_2FA: false,
    get MTA_CONTROL_URL() {
      return flags.url;
    },
    MTA_CONTROL_TOKEN: 'super-secret-token',
  };
});

const prisma = getPrismaClient();

class TestServer extends Server {
  public constructor() {
    super();
    this.app.use(json());
    this.app.use(cookies());
    this.addControllers([new AdminDeliverability(), new AdminMta()]);
    this.app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const status = error instanceof HttpException ? error.code : error instanceof ZodError ? 400 : 500;
      res.status(status).json({success: false, error: {message: (error as Error).message}});
    });
  }
  public get express() {
    return this.app;
  }
}
const app = new TestServer().express;

async function admin() {
  const user = await factories.createUser();
  const u = await prisma.user.update({where: {id: user.id}, data: {isAdmin: true, emailVerified: true}});
  const token = jsonwebtoken.sign({id: u.id}, process.env.JWT_SECRET!, {expiresIn: '1h'});
  return {user: u, cookie: `next_token=${token}`};
}

describe('admin deliverability', () => {
  it('rejects non-admin access', async () => {
    expect((await request(app).get('/admin/deliverability/summary')).status).toBe(401);
  });

  it('pages failures with a cursor and joins the project name', async () => {
    const {cookie} = await admin();
    const {project} = await factories.createUserWithProject();
    for (let i = 0; i < 3; i++) {
      await prisma.mtaEvent.create({
        data: {
          id: `f${i}`,
          occurredAt: new Date(Date.now() - i * 1000),
          projectId: project.id,
          type: 'Bounce',
          kind: 'HARD',
          enhancedCode: '5.1.1',
        },
      });
    }
    await prisma.mtaEvent.create({data: {id: 'ok', occurredAt: new Date(), type: 'Delivery', kind: 'DELIVERED'}});

    const page1 = await request(app).get('/admin/deliverability/failures?limit=2').set('Cookie', cookie);
    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.items[0].projectName).toBe(project.name);
    const page2 = await request(app)
      .get(`/admin/deliverability/failures?limit=2&cursor=${page1.body.data.nextCursor}`)
      .set('Cookie', cookie);
    expect(page2.body.data.items).toHaveLength(1);
    expect(page2.body.data.nextCursor).toBeNull();
  });

  it('groups failure reasons by code', async () => {
    const {cookie} = await admin();
    const base = {occurredAt: new Date(), type: 'Bounce', kind: 'HARD' as const, recipientDomain: 'gmail.com'};
    await prisma.mtaEvent.createMany({
      data: [
        {...base, id: 'r1', enhancedCode: '5.1.1', response: 'no such user'},
        {...base, id: 'r2', enhancedCode: '5.1.1', response: 'no such user'},
        {...base, id: 'r3', enhancedCode: '5.7.1', response: 'blocked'},
      ],
    });
    const res = await request(app).get('/admin/deliverability/reasons').set('Cookie', cookie);
    expect(res.body.data.rows[0]).toMatchObject({code: '5.1.1', count: 2, providers: ['gmail.com']});
  });

  it('creates, lists and deletes reputation notes, auditing both writes', async () => {
    const {cookie, user} = await admin();
    const created = await request(app)
      .post('/admin/deliverability/reputation')
      .set('Cookie', cookie)
      .send({subjectType: 'domain', subject: 'a.test', source: 'postmaster', rating: 'HIGH', observedOn: '2026-03-01'});
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({subject: 'a.test', observedOn: '2026-03-01'});
    expect((await prisma.reputationNote.findFirst())?.createdById).toBe(user.id);

    const list = await request(app).get('/admin/deliverability/reputation?subject=a.test').set('Cookie', cookie);
    expect(list.body.data).toHaveLength(1);

    const bad = await request(app).post('/admin/deliverability/reputation').set('Cookie', cookie).send({subject: ''});
    expect(bad.status).toBe(400);

    expect((await request(app).delete(`/admin/deliverability/reputation/${created.body.data.id}`).set('Cookie', cookie)).status).toBe(200);
    expect((await request(app).delete(`/admin/deliverability/reputation/${created.body.data.id}`).set('Cookie', cookie)).status).toBe(404);

    const actions = (await prisma.adminAuditLog.findMany({orderBy: {createdAt: 'asc'}})).map(a => a.action);
    expect(actions).toEqual(['reputation.note.create', 'reputation.note.delete']);
  });
});

describe('admin MTA proxy', () => {
  beforeEach(() => {
    flags.url = 'http://mta.invalid:8088';
  });
  afterEach(() => vi.restoreAllMocks());

  it('returns reachable:false, not a 500, when the MTA is down, without leaking the token or URL', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new TypeError('fetch failed'), {cause: {code: 'ECONNREFUSED'}}));
    const {cookie} = await admin();
    const res = await request(app).get('/admin/mta/state').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({reachable: false, ips: []});
    expect(JSON.stringify(res.body)).not.toMatch(/super-secret-token|mta\.invalid/);
  });

  it('is reachable:false when not configured, and writes are 503', async () => {
    flags.url = '';
    const {cookie} = await admin();
    expect((await request(app).get('/admin/mta/state').set('Cookie', cookie)).body.data.reachable).toBe(false);
    const res = await request(app).post('/admin/mta/ips/ip-1/resume').set('Cookie', cookie).send({note: 'back'});
    expect(res.status).toBe(503);
  });

  it('sends the bearer, and a write to an unknown IP is 404 and unaudited', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({desired: {ips: [{name: 'ip-1', pool: 'p1', status: 'active'}]}, mta: {}}), {status: 200}),
    );
    const {cookie} = await admin();
    const res = await request(app).post('/admin/mta/ips/nope/status').set('Cookie', cookie).send({status: 'paused', note: 'test'});
    expect(res.status).toBe(404);
    const init = fetchSpy.mock.calls[0]![1] as {headers: Record<string, string>};
    expect(init.headers.Authorization).toBe('Bearer super-secret-token');
    expect(await prisma.adminAuditLog.count()).toBe(0);
  });

  it('normalises the dashboard state', () => {
    const state = normaliseState({
      desired: {ips: [{name: 'ip-1', pool: 'p1', status: 'active', warmup_day: 3, cap: 500, sent: 10}]},
      mta: {
        ready_q_suspensions: {ok: true, data: [{id: 's1', name: 'ip-1->gmail.com@smtp_client', reason: 'x'}]},
        metrics: {queued_count_by_provider_and_pool: [{provider: 'gmail.com', pool: 'p1', '@': 4}]},
      },
    });
    expect(state.reachable).toBe(true);
    expect(state.ips[0]).toMatchObject({name: 'ip-1', warmupDay: 3, dailyCap: 500, sentToday: 10, suspended: true});
    expect(state.queues).toEqual([{provider: 'gmail.com', queued: 4, deferred: 0}]);
    expect(MtaService.configured).toBe(true);
  });
});
