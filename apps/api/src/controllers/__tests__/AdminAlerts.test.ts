import {Server} from '@overnightjs/core';
import cookies from 'cookie-parser';
import {json, type NextFunction, type Request, type Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';
import request from 'supertest';
import {describe, expect, it, vi} from 'vitest';
import {ZodError} from 'zod';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {HttpException} from '../../exceptions/index.js';
import {AdminAlerts} from '../AdminAlerts.js';

vi.mock('../../app/constants.js', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  EMAILMILE_ENABLED: false,
  ADMIN_REQUIRE_2FA: false,
}));

const prisma = getPrismaClient();

class TestServer extends Server {
  public constructor() {
    super();
    this.app.use(json());
    this.app.use(cookies());
    this.addControllers([new AdminAlerts()]);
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

async function login(isAdmin: boolean) {
  const user = await factories.createUser();
  const u = await prisma.user.update({where: {id: user.id}, data: {isAdmin, emailVerified: true}});
  return `next_token=${jsonwebtoken.sign({id: u.id}, process.env.JWT_SECRET!, {expiresIn: '1h'})}`;
}

describe('admin alerts API', () => {
  it('rejects anonymous and non-admin users', async () => {
    expect((await request(app).get('/admin/alerts/rules')).status).toBe(401);
    const cookie = await login(false);
    expect((await request(app).get('/admin/alerts/rules').set('Cookie', cookie)).status).toBe(403);
    expect((await request(app).post('/admin/alerts/evaluate').set('Cookie', cookie)).status).toBe(403);
  });

  it('lists seeded rules and protects built-ins', async () => {
    const cookie = await login(true);
    const list = await request(app).get('/admin/alerts/rules').set('Cookie', cookie);
    expect(list.status).toBe(200);
    const builtIn = list.body.data.find((r: {builtIn: boolean}) => r.builtIn);
    expect(builtIn).toBeTruthy();

    const tune = await request(app).patch(`/admin/alerts/rules/${builtIn.id}`).set('Cookie', cookie).send({threshold: 3});
    expect(tune.status).toBe(200);
    expect(tune.body.data.threshold).toBe(3);
    expect((await request(app).patch(`/admin/alerts/rules/${builtIn.id}`).set('Cookie', cookie).send({name: 'renamed'})).status).toBe(400);
    expect((await request(app).delete(`/admin/alerts/rules/${builtIn.id}`).set('Cookie', cookie)).status).toBe(400);
  });

  it('creates a custom rule, rejects a bad blocklist scope, and audits writes', async () => {
    const cookie = await login(true);
    const bad = await request(app)
      .post('/admin/alerts/rules')
      .set('Cookie', cookie)
      .send({name: 'bad', scope: 'project', metric: 'blocklisted', threshold: 0});
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .post('/admin/alerts/rules')
      .set('Cookie', cookie)
      .send({name: 'Custom bounce', scope: 'domain', metric: 'bounce_rate', threshold: 5});
    expect(ok.status).toBe(201);
    expect(await prisma.adminAuditLog.count({where: {action: 'alert_rule.create', targetId: ok.body.data.id}})).toBe(1);
    expect((await request(app).delete(`/admin/alerts/rules/${ok.body.data.id}`).set('Cookie', cookie)).status).toBe(200);
  });

  it('masks channel targets and refuses unsafe webhooks', async () => {
    const cookie = await login(true);
    const secret = 'https://hooks.slack.com/services/T000/B000/TOPSECRETTOKEN';
    const created = await request(app).post('/admin/alerts/channels').set('Cookie', cookie).send({type: 'SLACK', name: 's', target: secret});
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain('TOPSECRETTOKEN');

    const list = await request(app).get('/admin/alerts/channels').set('Cookie', cookie);
    expect(JSON.stringify(list.body)).not.toContain('TOPSECRETTOKEN');

    const unsafe = await request(app)
      .post('/admin/alerts/channels')
      .set('Cookie', cookie)
      .send({type: 'WEBHOOK', name: 'w', target: 'https://169.254.169.254/latest'});
    expect(unsafe.status).toBe(400);

    const audit = await prisma.adminAuditLog.findMany({where: {action: 'alert_channel.create'}});
    expect(JSON.stringify(audit)).not.toContain('TOPSECRETTOKEN');
  });

  it('acks, mutes and unmutes an event, and pages events', async () => {
    const cookie = await login(true);
    const rule = await prisma.alertRule.create({data: {name: 'tmp', scope: 'global', metric: 'bounce_rate', threshold: 1}});
    const ev = await prisma.alertEvent.create({
      data: {ruleId: rule.id, status: 'FIRING', severity: 'WARNING', subjectType: 'global', subjectKey: 'all', subjectLabel: 'All mail', metricValue: 3, threshold: 1, message: 'm'},
    });
    expect((await request(app).post(`/admin/alerts/events/${ev.id}/ack`).set('Cookie', cookie)).status).toBe(200);
    const mute = await request(app).post(`/admin/alerts/events/${ev.id}/mute`).set('Cookie', cookie).send({minutes: 30});
    expect(mute.status).toBe(200);
    expect((await request(app).post(`/admin/alerts/events/${ev.id}/unmute`).set('Cookie', cookie)).status).toBe(200);
    expect((await prisma.alertEvent.findUniqueOrThrow({where: {id: ev.id}})).mutedUntil).toBeNull();

    const page = await request(app).get('/admin/alerts/events?limit=1').set('Cookie', cookie);
    expect(page.status).toBe(200);
    expect(page.body.data.items).toHaveLength(1);
    const summary = await request(app).get('/admin/alerts/summary').set('Cookie', cookie);
    expect(summary.body.data.firing).toBeGreaterThanOrEqual(1);
  });
});
