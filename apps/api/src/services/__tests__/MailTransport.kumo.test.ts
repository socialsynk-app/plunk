import http from 'node:http';
import type {AddressInfo} from 'node:net';

import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

const kumo = vi.hoisted(() => ({url: '', status: 200, body: '{"success_count":1,"fail_count":0}'}));

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../app/constants.js')>();
  return {
    ...actual,
    MAIL_TRANSPORT: 'kumo',
    get KUMO_INJECT_URL() {
      return `${kumo.url}/api/inject/v1`;
    },
    get KUMO_ADMIN_URL() {
      return kumo.url;
    },
    KUMO_INJECT_TOKEN: 'inject-token',
    KUMO_INJECT_CA_FILE: '',
    KUMO_INJECT_INSECURE_TLS: false,
    TRACKING_SECRET: 'tracking-secret',
    API_URI: 'https://api.plunk.test',
  };
});

import {
  deliverEmail,
  kumoUnsubscribeMailto,
  PermanentSendError,
  purgeTenantFromMta,
  rfcMessageId,
} from '../MailTransport';
import {verifyTrackingToken, verifyUnsubscribeLocalPart} from '../TrackingService';

interface Captured {
  path: string;
  authorization?: string;
  body: Record<string, unknown>;
}

const requests: Captured[] = [];
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      requests.push({
        path: req.url ?? '',
        authorization: req.headers.authorization,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>,
      });
      res.writeHead(kumo.status, {'Content-Type': 'application/json'});
      res.end(kumo.body);
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  kumo.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

beforeEach(() => {
  requests.length = 0;
  kumo.status = 200;
  kumo.body = '{"success_count":1,"fail_count":0}';
});

function params(overrides: Partial<Parameters<typeof deliverEmail>[0]> = {}) {
  return {
    from: {name: 'Ada', email: 'ada@sender.test'},
    to: ['person@example.com'],
    content: {subject: 'Hello', html: '<html><body><a href="https://example.com/x">x</a></body></html>'},
    tenant: 'project-1',
    campaign: 'transactional' as const,
    plunkEmailId: 'email-1',
    tracking: true,
    ...overrides,
  };
}

describe('deliverEmail over Kumo inject', () => {
  it('sends the bearer, the tenant metadata, and no pool name', async () => {
    const result = await deliverEmail(params());

    expect(result.messageId).toBe('kumo:email-1');
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request!.path).toBe('/api/inject/v1');
    expect(request!.authorization).toBe('Bearer inject-token');
    expect(request!.body.envelope_sender).toMatch(/^bounces@.+\.sender\.test$/);
    const recipients = request!.body.recipients as {email: string; metadata: Record<string, string>}[];
    expect(recipients).toEqual([
      {
        email: 'person@example.com',
        metadata: {tenant: 'project-1', campaign: 'transactional', plunk_email_id: 'email-1'},
      },
    ]);
    expect(JSON.stringify(request!.body)).not.toMatch(/pool/i);
  });

  it('sends the billing plan when there is one', async () => {
    await deliverEmail(params({plan: 'free'}));

    const recipients = requests[0]!.body.recipients as {metadata: Record<string, string>}[];
    expect(recipients[0]!.metadata.plan).toBe('free');
  });

  it('adds Date, Message-ID, and a verifiable X-Plunk-Ref, and tracks links', async () => {
    await deliverEmail(params());
    const mime = String(requests[0]!.body.content);

    expect(mime).toMatch(/\r\nDate: .+ \+0000\r\n/);
    expect(mime).toContain('Message-ID: <email-1@sender.test>');
    const ref = /X-Plunk-Ref: (\S+)/.exec(mime)?.[1];
    expect(ref).toBeDefined();
    expect(verifyTrackingToken('tracking-secret', ref!)).toBe('email-1');
    expect(mime).toContain('https://api.plunk.test/t/c/');
    expect(mime).toContain('https://api.plunk.test/t/o/');
    expect(mime).not.toMatch(/[^\r]\n/);
  });

  it('keeps a caller Message-ID and does not track when tracking is off', async () => {
    await deliverEmail(params({tracking: false, headers: {'message-id': '<mine@sender.test>'}}));
    const mime = String(requests[0]!.body.content);

    expect(mime).toContain('<mine@sender.test>');
    expect(mime).not.toContain('<email-1@sender.test>');
    expect(mime).not.toContain('/t/c/');
  });

  it('treats 400 and 422 as permanent and 5xx and 401 as retryable', async () => {
    kumo.status = 422;
    await expect(deliverEmail(params())).rejects.toBeInstanceOf(PermanentSendError);

    for (const status of [401, 503]) {
      kumo.status = status;
      const error = await deliverEmail(params()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(PermanentSendError);
    }
  });

  it('throws when Kumo accepts no recipient', async () => {
    kumo.body = '{"success_count":0,"fail_count":1,"errors":["nope"]}';
    await expect(deliverEmail(params())).rejects.toThrow(/accepted no recipients: nope/);
  });
});

describe('purgeTenantFromMta', () => {
  it('posts an admin bounce scoped to the tenant and campaign with the bearer', async () => {
    kumo.body = '{"id":"x","bounced":{},"total_bounced":0}';
    await purgeTenantFromMta('project-1', 'campaign c1 cancelled', {campaign: 'marketing', duration: '1s'});

    expect(requests).toHaveLength(1);
    expect(requests[0]!.path).toBe('/api/admin/bounce/v1');
    expect(requests[0]!.authorization).toBe('Bearer inject-token');
    expect(requests[0]!.body).toEqual({
      tenant: 'project-1',
      campaign: 'marketing',
      duration: '1s',
      reason: 'Plunk: campaign c1 cancelled',
    });
  });

  it('omits campaign and duration for a project disable and never throws', async () => {
    kumo.status = 500;
    await expect(purgeTenantFromMta('project-1', 'project disabled')).resolves.toBeUndefined();
    expect(requests[0]!.body).toEqual({tenant: 'project-1', reason: 'Plunk: project disabled'});
  });
});

describe('rfcMessageId', () => {
  it('uses the sender domain and falls back when there is none', () => {
    expect(rfcMessageId('a@b.test', 'id-1')).toBe('<id-1@b.test>');
    expect(rfcMessageId('nodomain', 'id-2')).toBe('<id-2@localhost>');
    expect(rfcMessageId('a@b.test')).toMatch(/^<[0-9a-f-]{36}@b\.test>$/);
  });
});

describe('kumoUnsubscribeMailto', () => {
  const id = '3f2b8c1e-4d5a-4b6c-9e7f-0a1b2c3d4e5f';

  it('signs the email id on the MAIL FROM host, within the 64-octet local part limit', () => {
    const mailto = kumoUnsubscribeMailto('ada@sender.test', id)!;
    const [local, host] = mailto.slice('mailto:'.length).split('@');

    expect(host).toMatch(/^.+\.sender\.test$/);
    expect(local!.length).toBeLessThanOrEqual(64);
    expect(verifyUnsubscribeLocalPart('tracking-secret', local!)).toBe(id);
    expect(verifyUnsubscribeLocalPart('tracking-secret', local!.toUpperCase())).toBe(id);
    expect(verifyUnsubscribeLocalPart('other-secret', local!)).toBeNull();
  });

  it('gives no address for an id that is not a UUID', () => {
    expect(kumoUnsubscribeMailto('ada@sender.test', 'email-1')).toBeUndefined();
  });
});
