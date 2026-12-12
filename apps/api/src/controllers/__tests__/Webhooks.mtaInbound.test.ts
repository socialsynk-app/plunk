import type {Request, Response} from 'express';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {EmailSourceType, EmailStatus} from '@plunk/db';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {unsubscribeLocalPart} from '../../services/TrackingService';
import {Webhooks} from '../Webhooks';

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../app/constants.js')>();
  return {...actual, MTA_AUTH_TOKEN: 'test-mta-token', TRACKING_SECRET: 'test-tracking-secret'};
});

vi.mock('../../services/MeterService.js', () => ({
  MeterService: {recordEmailSent: vi.fn().mockResolvedValue(undefined)},
}));

const RAW = [
  'From: Grace <grace@outside.test>',
  'To: support@inbox.plunk.test',
  'Subject: Need help',
  'Message-ID: <abc@outside.test>',
  'Date: Fri, 20 Nov 2026 08:00:00 +0000',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Hello <script>alert(1)</script>there</p>',
  '',
].join('\r\n');

describe('Webhooks - MTA inbound', () => {
  const prisma = getPrismaClient();
  let projectId: string;

  beforeEach(async () => {
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
    await factories.createDomain({projectId, domain: 'inbox.plunk.test', verified: true});
  });

  async function post(body: Buffer | string, headers: Record<string, string>) {
    const captured: {status: number; body?: unknown} = {status: 200};
    let done: () => void;
    const sent = new Promise<void>(resolve => {
      done = resolve;
    });
    const res = {
      status(code: number) {
        captured.status = code;
        return this;
      },
      json(payload: unknown) {
        captured.body = payload;
        done();
        return this;
      },
    } as unknown as Response;
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const req = {body, headers: lower, header: (name: string) => lower[name.toLowerCase()]} as unknown as Request;
    await new Webhooks().receiveMtaInbound(req, res);
    await sent;
    return captured;
  }

  const auth = {'Authorization': 'Bearer test-mta-token', 'X-Emailmile-Rcpt': 'support@inbox.plunk.test'};

  it('stores the message for the project that owns the recipient domain', async () => {
    const captured = await post(Buffer.from(RAW), {...auth, 'X-Emailmile-Mail-From': 'bounce@outside.test'});
    expect(captured.status).toBe(200);
    expect(captured.body).toEqual({success: true, stored: 1, unsubscribed: 0});

    const email = await prisma.email.findFirstOrThrow({
      where: {projectId, sourceType: EmailSourceType.INBOUND},
      include: {contact: true},
    });
    expect(email.status).toBe(EmailStatus.RECEIVED);
    expect(email.subject).toBe('Need help');
    expect(email.from).toBe('support@inbox.plunk.test');
    expect(email.contact.email).toBe('grace@outside.test');
    expect(email.body).not.toContain('<script>');

    const event = await prisma.event.findFirstOrThrow({where: {emailId: email.id, name: 'email.received'}});
    expect(event.data).toMatchObject({messageId: '<abc@outside.test>', envelopeSender: 'bounce@outside.test'});
  });

  it('stores nothing for a domain no project has verified', async () => {
    const captured = await post(Buffer.from(RAW), {...auth, 'X-Emailmile-Rcpt': 'x@unknown.test'});
    expect(captured.body).toEqual({success: true, stored: 0, unsubscribed: 0});
  });

  it('refuses a wrong bearer, an empty body, and a message with no recipients', async () => {
    expect((await post(Buffer.from(RAW), {...auth, Authorization: 'Bearer wrong'})).status).toBe(401);
    expect((await post(Buffer.alloc(0), auth)).status).toBe(400);
    expect((await post(Buffer.from(RAW), {Authorization: auth.Authorization})).status).toBe(400);
    expect(await prisma.email.count({where: {projectId}})).toBe(0);
  });

  describe('unsubscribe by email', () => {
    async function sentEmail() {
      const contact = await factories.createContact({projectId});
      const email = await factories.createEmail({
        projectId,
        contactId: contact.id,
        sourceType: EmailSourceType.CAMPAIGN,
      });
      return {contact, email, rcpt: `${unsubscribeLocalPart('test-tracking-secret', email.id)}@plunk.inbox.plunk.test`};
    }

    it('unsubscribes the contact of a signed address and stores no inbound mail', async () => {
      const {contact, email, rcpt} = await sentEmail();

      const captured = await post(Buffer.from(RAW), {...auth, 'X-Emailmile-Rcpt': rcpt.toUpperCase()});
      expect(captured.body).toEqual({success: true, stored: 0, unsubscribed: 1});

      expect((await prisma.contact.findUniqueOrThrow({where: {id: contact.id}})).subscribed).toBe(false);
      expect(
        await prisma.event.count({where: {contactId: contact.id, name: 'contact.unsubscribed', emailId: email.id}}),
      ).toBe(1);
      expect(await prisma.email.count({where: {projectId, sourceType: EmailSourceType.INBOUND}})).toBe(0);

      // A second message for the same address changes nothing.
      expect((await post(Buffer.from(RAW), {...auth, 'X-Emailmile-Rcpt': rcpt})).body).toEqual({
        success: true,
        stored: 0,
        unsubscribed: 0,
      });
      expect(await prisma.event.count({where: {contactId: contact.id, name: 'contact.unsubscribed'}})).toBe(1);
    });

    it('drops a forged address without touching the contact or storing it', async () => {
      const {contact, rcpt} = await sentEmail();
      const forged = rcpt.replace(/\.[0-9a-f]{16}@/, '.0000000000000000@');

      const captured = await post(Buffer.from(RAW), {...auth, 'X-Emailmile-Rcpt': forged});
      expect(captured.body).toEqual({success: true, stored: 0, unsubscribed: 0});
      expect((await prisma.contact.findUniqueOrThrow({where: {id: contact.id}})).subscribed).toBe(true);
      expect(await prisma.email.count({where: {projectId, sourceType: EmailSourceType.INBOUND}})).toBe(0);
    });

    it('still stores the message for the other recipients', async () => {
      const {rcpt} = await sentEmail();

      const captured = await post(Buffer.from(RAW), {...auth, 'X-Emailmile-Rcpt': `${rcpt},support@inbox.plunk.test`});
      expect(captured.body).toEqual({success: true, stored: 1, unsubscribed: 1});
    });
  });
});
