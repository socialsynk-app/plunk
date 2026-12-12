import {Server} from '@overnightjs/core';
import cookies from 'cookie-parser';
import {json, type NextFunction, type Request, type Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';
import request from 'supertest';
import {describe, expect, it, vi} from 'vitest';
import {ZodError} from 'zod';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {HttpException} from '../../exceptions/index.js';
import {AdminReports} from '../AdminReports.js';
import {PublicReports} from '../PublicReports.js';

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {...actual, EMAILMILE_ENABLED: false, ADMIN_REQUIRE_2FA: false};
});

const prisma = getPrismaClient();

class TestServer extends Server {
  public constructor() {
    super();
    this.app.use(json());
    this.app.use(cookies());
    this.addControllers([new AdminReports(), new PublicReports()]);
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

const tokenOf = (url: string) => url.split('/report/')[1]!;

async function seed(projectId: string, delivered: number, domain: string) {
  const day = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const base = {day, injected: delivered, delivered, hardBounces: 2};
  await prisma.mtaDailyStat.create({data: {...base, dimension: 'project', key: projectId, recipientDomain: ''}});
  await prisma.mtaDailyStat.create({data: {...base, dimension: 'project', key: projectId, recipientDomain: 'gmail.com'}});
  await prisma.mtaEvent.create({
    data: {
      id: `ev-${projectId}`,
      occurredAt: new Date(),
      projectId,
      fromDomain: domain,
      recipientDomain: 'gmail.com',
      type: 'Bounce',
      kind: 'HARD',
      enhancedCode: '5.1.1',
      response: '550 5.1.1 secret.person@victim.example does not exist',
      egressPool: 'pool-secret',
      egressSource: 'ip-secret',
    },
  });
}

describe('shared report lifecycle', () => {
  it('creates, serves, counts views, revokes and then 404s identically', async () => {
    const {cookie} = await admin();
    const {project} = await factories.createUserWithProject();

    const created = await request(app).post('/admin/reports').set('Cookie', cookie).send({projectId: project.id, name: 'Weekly', days: 7});
    expect(created.status).toBe(201);
    const url: string = created.body.data.url;
    const token = tokenOf(url);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes base64url

    const first = await request(app).get(`/public/reports/${token}`);
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toContain('no-store');
    expect(first.headers['x-robots-tag']).toContain('noindex');
    await request(app).get(`/public/reports/${token}`);

    const list = await request(app).get(`/admin/reports?projectId=${project.id}`).set('Cookie', cookie);
    expect(list.body.data.rows[0].views).toBe(2);
    expect(list.body.data.rows[0].lastViewedAt).not.toBeNull();

    const id = created.body.data.id;
    expect((await request(app).post(`/admin/reports/${id}/revoke`).set('Cookie', cookie)).status).toBe(200);
    const revoked = await request(app).get(`/public/reports/${token}`);
    const unknown = await request(app).get('/public/reports/not-a-real-token');
    expect(revoked.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(revoked.body).toEqual(unknown.body);

    expect((await request(app).delete(`/admin/reports/${id}`).set('Cookie', cookie)).status).toBe(200);
  });

  it('answers an expired link like an unknown one', async () => {
    const {cookie} = await admin();
    const {project} = await factories.createUserWithProject();
    const created = await request(app).post('/admin/reports').set('Cookie', cookie).send({projectId: project.id, name: 'Short', days: 7, expiresInDays: 1});
    const token = tokenOf(created.body.data.url);
    await prisma.sharedReport.update({where: {id: created.body.data.id}, data: {expiresAt: new Date(Date.now() - 1000)}});
    const res = await request(app).get(`/public/reports/${token}`);
    const unknown = await request(app).get('/public/reports/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual(unknown.body);
  });

  it('requires admin to manage links', async () => {
    expect((await request(app).get('/admin/reports')).status).toBe(401);
    expect((await request(app).post('/admin/reports').send({})).status).toBe(401);
  });

  it('exposes only that project, with none of the forbidden fields', async () => {
    const {cookie} = await admin();
    const a = await factories.createUserWithProject();
    const b = await factories.createUserWithProject();
    await seed(a.project.id, 100, 'a-sender.example');
    await seed(b.project.id, 7, 'b-sender.example');

    const created = await request(app).post('/admin/reports').set('Cookie', cookie).send({projectId: a.project.id, name: 'A report', days: 7});
    const res = await request(app).get(`/public/reports/${tokenOf(created.body.data.url)}`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.projectName).toBe(a.project.name);
    expect(data.totals.counts.delivered).toBe(100);
    expect(data.domains.map((d: {key: string}) => d.key)).toEqual(['a-sender.example']);
    expect(data.topReasons[0]).toMatchObject({code: '5.1.1', count: 1});

    const raw = JSON.stringify(res.body);
    for (const forbidden of ['secret.person', 'victim.example', 'pool-secret', 'ip-secret', 'b-sender.example', b.project.name, b.project.id, a.project.id, a.user.email]) {
      expect(raw).not.toContain(forbidden);
    }
    expect(raw).not.toMatch(/"(body|subject|recipient|email|pool|ip|meta)"/);
  });

  it('never writes the token to the audit trail or logs', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const {cookie} = await admin();
    const {project} = await factories.createUserWithProject();
    const created = await request(app).post('/admin/reports').set('Cookie', cookie).send({projectId: project.id, name: 'Audit', days: 7});
    const token = tokenOf(created.body.data.url);
    await request(app).get(`/public/reports/${token}`);
    await request(app).post(`/admin/reports/${created.body.data.id}/revoke`).set('Cookie', cookie);

    const audits = await prisma.adminAuditLog.findMany({where: {targetType: 'shared_report'}});
    expect(audits.map(a => a.action).sort()).toEqual(['report.create', 'report.revoke']);
    expect(audits.every(a => a.projectId === project.id)).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(token);
    expect(JSON.stringify(spies.map(s => s.mock.calls))).not.toContain(token);
    spies.forEach(s => s.mockRestore());
  });
});
