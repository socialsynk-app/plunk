import {Server} from '@overnightjs/core';
import cookies from 'cookie-parser';
import {json, type NextFunction, type Request, type Response} from 'express';
import jsonwebtoken from 'jsonwebtoken';
import request from 'supertest';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {ZodError} from 'zod';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {HttpException} from '../../exceptions/index.js';
import {ASK_MAX_ROUNDS, AskService, scrub} from '../../services/AskService.js';
import {AdminAsk} from '../AdminAsk.js';

const flags = vi.hoisted(() => ({key: ''}));

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    EMAILMILE_ENABLED: false,
    ADMIN_REQUIRE_2FA: false,
    get ANTHROPIC_API_KEY() {
      return flags.key;
    },
  };
});

const prisma = getPrismaClient();

class TestServer extends Server {
  public constructor() {
    super();
    this.app.use(json());
    this.app.use(cookies());
    this.addControllers([new AdminAsk()]);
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
  return `next_token=${jsonwebtoken.sign({id: u.id}, process.env.JWT_SECRET!, {expiresIn: '1h'})}`;
}

const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), {status: 200}));
const toolUse = (id: string, name: string, input: Record<string, unknown>) =>
  reply({stop_reason: 'tool_use', content: [{type: 'tool_use', id, name, input}]});
const text = (t: string) => reply({stop_reason: 'end_turn', content: [{type: 'text', text: t}]});

afterEach(() => {
  flags.key = '';
  vi.unstubAllGlobals();
});

describe('admin ask', () => {
  it('answers 503 without a key and 401 without admin', async () => {
    expect((await request(app).post('/admin/ask').send({question: 'how are we?'})).status).toBe(401);
    const res = await request(app).post('/admin/ask').set('Cookie', await admin()).send({question: 'how are we doing?'});
    expect(res.status).toBe(503);
    expect(res.body.error.message).toContain('ANTHROPIC_API_KEY');
  });

  it('dispatches tools, feeds results back and returns sources', async () => {
    flags.key = 'test-key';
    const {project} = await factories.createUserWithProject();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => toolUse('t1', 'project_lookup', {query: project.name}))
      .mockImplementationOnce(() => text('Found it.'));
    vi.stubGlobal('fetch', fetchMock);

    const res = await request(app).post('/admin/ask').set('Cookie', await admin()).send({question: 'find my project please'});
    expect(res.status).toBe(200);
    expect(res.body.data.answer).toBe('Found it.');
    expect(res.body.data.sources).toEqual([{tool: 'project_lookup', input: {query: project.name}}]);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe('test-key');
    const second = JSON.parse(fetchMock.mock.calls[1]![1].body);
    const toolResult = second.messages.at(-1).content[0];
    expect(toolResult.type).toBe('tool_result');
    expect(toolResult.content).toContain(project.id);
  });

  it('caps tool rounds', async () => {
    const fetchMock = vi.fn().mockImplementation(() => toolUse('t', 'recent_alerts', {}));
    vi.stubGlobal('fetch', fetchMock);
    const out = await AskService.ask('loop forever', {apiKey: 'k'});
    expect(fetchMock).toHaveBeenCalledTimes(ASK_MAX_ROUNDS);
    expect(out.sources).toHaveLength(ASK_MAX_ROUNDS);
    expect(out.answer).toContain('tool rounds');
  });

  it('reports unknown tools and bad input to the model instead of throwing', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => toolUse('a', 'drop_tables', {}))
      .mockImplementationOnce(() => text('ok'));
    vi.stubGlobal('fetch', fetchMock);
    await AskService.ask('hello there', {apiKey: 'k'});
    const result = JSON.parse(fetchMock.mock.calls[1]![1].body).messages.at(-1).content[0];
    expect(result.is_error).toBe(true);
  });

  it('only ever gives the model aggregates', async () => {
    const {project} = await factories.createUserWithProject();
    await prisma.mtaEvent.create({
      data: {
        id: 'ask-ev',
        occurredAt: new Date(),
        projectId: project.id,
        type: 'Bounce',
        kind: 'HARD',
        enhancedCode: '5.1.1',
        response: '550 nobody@victim.example unknown',
      },
    });
    const today = new Date().toISOString().slice(0, 10);
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => toolUse('a', 'top_failure_reasons', {from: today, to: today, projectId: project.id}))
      .mockImplementationOnce(() => text('done'));
    vi.stubGlobal('fetch', fetchMock);
    await AskService.ask('why bounces?', {apiKey: 'k'});
    const sent = JSON.stringify(fetchMock.mock.calls.map(c => c[1].body));
    expect(sent).toContain('5.1.1');
    expect(sent).not.toContain('victim.example');
    expect(sent).not.toContain('nobody');
  });

  it('scrub drops recipient-like keys and masks addresses', () => {
    expect(scrub({email: 'a@b.com', subject: 's', body: 'b', n: 1, msg: 'mail a@b.com now', nested: [{to: 'x'}]})).toEqual({
      n: 1,
      msg: 'mail [redacted] now',
      nested: [{}],
    });
  });
});
