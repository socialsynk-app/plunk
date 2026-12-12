import {Server} from '@overnightjs/core';
import cookies from 'cookie-parser';
import {json, type NextFunction, type Request, type Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';
import request from 'supertest';
import {describe, expect, it, vi} from 'vitest';
import {ZodError} from 'zod';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {HttpException} from '../../exceptions/index.js';
import {AdminReputation} from '../AdminReputation.js';

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {...actual, EMAILMILE_ENABLED: false, ADMIN_REQUIRE_2FA: false, MTA_CONTROL_URL: ''};
});

const prisma = getPrismaClient();

class TestServer extends Server {
  public constructor() {
    super();
    this.app.use(json());
    this.app.use(cookies());
    this.addControllers([new AdminReputation()]);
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

async function user(isAdmin: boolean) {
  const u = await factories.createUser();
  await prisma.user.update({where: {id: u.id}, data: {isAdmin, emailVerified: true}});
  return `next_token=${jsonwebtoken.sign({id: u.id}, process.env.JWT_SECRET!, {expiresIn: '1h'})}`;
}

const ROUTES: ['get' | 'post', string][] = [
  ['get', '/admin/reputation'],
  ['get', '/admin/deliverability/matrix'],
  ['get', '/admin/deliverability/explain?code=5.1.1'],
  ['post', '/admin/reputation/check'],
];

describe('admin reputation endpoints', () => {
  it.each(ROUTES)('%s %s is 403 for a non-admin', async (method, path) => {
    const cookie = await user(false);
    expect((await request(app)[method](path).set('Cookie', cookie)).status).toBe(403);
  });

  it('explains a code for an admin', async () => {
    const cookie = await user(true);
    const res = await request(app).get('/admin/deliverability/explain?code=5.7.26&provider=gmail').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.data.matched.title).toMatch(/authentication/i);
  });

  it('builds the matrix from daily stats', async () => {
    const cookie = await user(true);
    const {project} = await factories.createUserWithProject();
    const day = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    const base = {day, dimension: 'project', key: project.id, delivered: 0, hardBounces: 0, injected: 0};
    await prisma.mtaDailyStat.createMany({
      data: [
        {...base, recipientDomain: '', delivered: 150},
        {...base, recipientDomain: 'gmail.com', delivered: 100},
        {...base, recipientDomain: 'yahoo.com', delivered: 50},
      ],
    });
    const res = await request(app).get('/admin/deliverability/matrix?rowDimension=project').set('Cookie', cookie);
    expect(res.status).toBe(200);
    const row = res.body.data.rows.find((r: {key: string}) => r.key === project.id);
    expect(row.label).toBe(project.name);
    expect(row.overall.counts.delivered).toBe(150);
    expect(row.cells.gmail.counts.delivered).toBe(100);
    expect(row.cells.yahoo.counts.delivered).toBe(50);
  });
});
