import type {Request, Response} from 'express';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {EmailStatus} from '@plunk/db';

import {NtfyService} from '../../services/NtfyService';
import {SecurityService} from '../../services/SecurityService';
import {decideMtaRecord} from '../../services/MtaLogService';
import {trackingToken} from '../../services/TrackingService';
import {Webhooks} from '../Webhooks';
import {factories, getPrismaClient} from '../../../../../test/helpers';

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../app/constants.js')>();
  return {...actual, MTA_AUTH_TOKEN: 'test-mta-token', TRACKING_SECRET: 'test-tracking-secret'};
});

const TOKEN = 'test-mta-token';
const TRACKING = 'test-tracking-secret';

describe('decideMtaRecord', () => {
  it('acknowledges operational records and retries a type it does not know', () => {
    expect(decideMtaRecord({type: 'Reception', id: 'r1'})).toEqual({action: 'ack'});
    expect(decideMtaRecord({type: 'Delayed', id: 'd1'})).toEqual({action: 'ack'});
    expect(decideMtaRecord({type: 'SomeFutureRecord', id: 'x'})).toEqual({action: 'retry'});
    expect(decideMtaRecord({type: 'Delivery'})).toEqual({action: 'bad-request'});
    expect(decideMtaRecord(null)).toEqual({action: 'bad-request'});
  });

  it('ignores a delivery that has no Emailmile email id', () => {
    expect(decideMtaRecord({type: 'Delivery', id: 'k1', meta: {}})).toEqual({action: 'ignore'});
  });

  it('does not suppress an auto-reply', () => {
    expect(
      decideMtaRecord({
        type: 'OOB',
        id: 'oob-1',
        bounce_classification: 'AutoReply',
        meta: {emailmile_email_id: 'email-1'},
      }),
    ).toEqual({action: 'ack'});
  });

  it('treats a bounce classified as a transient failure as a terminal failure', () => {
    const decision = decideMtaRecord({
      type: 'Bounce',
      id: 'b1',
      bounce_classification: 'NoAnswerFromHost',
      meta: {emailmile_email_id: 'email-1', tenant: 'project-1'},
      recipient: 'person@example.com',
    });
    expect(decision).toMatchObject({action: 'apply', effect: 'policy-failure'});
  });

  it('maps an out-of-band record by a signed X-Emailmile-Ref and ignores a forged one', () => {
    const signed = decideMtaRecord({
      type: 'OOB',
      id: 'oob-2',
      bounce_classification: 'InvalidRecipient',
      meta: {emailmile_ref: trackingToken(TRACKING, 'email-9')},
    });
    expect(signed).toMatchObject({action: 'apply', effect: 'recipient-bounce', record: {emailId: 'email-9'}});

    const forged = decideMtaRecord({
      type: 'Feedback',
      id: 'fb-1',
      meta: {emailmile_ref: 'email-9.notasignature'},
    });
    expect(forged).toEqual({action: 'ignore'});
  });

  it('keys receipts by type, attempt and time because the MTA reuses one id per message', () => {
    const base = {id: 'same-id', meta: {emailmile_email_id: 'email-1'}};
    const deferral = decideMtaRecord({...base, type: 'TransientFailure', num_attempts: 1, timestamp: 100});
    const retry = decideMtaRecord({...base, type: 'TransientFailure', num_attempts: 2, timestamp: 200});
    const bounce = decideMtaRecord({...base, type: 'AdminBounce', num_attempts: 2, timestamp: 300});
    const again = decideMtaRecord({...base, type: 'AdminBounce', num_attempts: 2, timestamp: 300});

    const ids = [deferral, retry, bounce].map(d => (d as {record: {receiptId: string}}).record.receiptId);
    expect(new Set(ids).size).toBe(3);
    expect((again as {record: {receiptId: string}}).record.receiptId).toBe(ids[2]);
  });

  it('keeps a TransientFailure record as a soft bounce', () => {
    const decision = decideMtaRecord({
      type: 'TransientFailure',
      id: 't1',
      bounce_classification: 'QuotaIssues',
      meta: {emailmile_email_id: 'email-1'},
    });
    expect(decision).toMatchObject({action: 'apply', effect: 'transient'});
  });
});

describe('Webhooks - MTA log records', () => {
  const prisma = getPrismaClient();
  let projectId: string;
  let contactId: string;

  beforeEach(async () => {
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
    const contact = await factories.createContact({projectId, subscribed: true});
    contactId = contact.id;
    vi.spyOn(SecurityService, 'checkAndEnforceSecurityLimits').mockResolvedValue();
    vi.spyOn(NtfyService, 'notifyEmailBounce').mockResolvedValue(undefined);
    vi.spyOn(NtfyService, 'notifyEmailComplaint').mockResolvedValue(undefined);
  });

  function mockResponse() {
    const captured = {status: 200, body: undefined as unknown};
    let markSent: () => void;
    const sent = new Promise<void>(resolve => {
      markSent = resolve;
    });
    const res = {
      status(code: number) {
        captured.status = code;
        return this;
      },
      json(body: unknown) {
        captured.body = body;
        markSent();
        return this;
      },
    } as unknown as Response;
    return {res, captured, sent};
  }

  async function post(record: Record<string, unknown>, authorization = `Bearer ${TOKEN}`) {
    const {res, captured, sent} = mockResponse();
    const req = {
      body: record,
      header: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
      headers: {},
    } as unknown as Request;
    await new Webhooks().receiveMtaWebhook(req, res);
    await sent;
    return captured;
  }

  function record(type: string, emailId: string, extra: Record<string, unknown> = {}) {
    return {
      type,
      id: `${type}-${emailId}`,
      recipient: 'person@example.com',
      bounce_classification: 'Uncategorized',
      egress_pool: 'shared-mkt-new',
      egress_source: 'mkt-new-1',
      response: {code: 250, content: 'ok'},
      meta: {emailmile_email_id: emailId, tenant: projectId},
      ...extra,
    };
  }

  async function sentEmail(status: EmailStatus = EmailStatus.SENT) {
    return prisma.email.create({
      data: {
        projectId,
        contactId,
        subject: 'Product update',
        body: '<p>news</p>',
        from: 'hello@plunk.test',
        sourceType: 'TRANSACTIONAL',
        status,
        sentAt: new Date(),
        messageId: `mta:${status}`,
      },
    });
  }

  it('rejects a missing or wrong bearer and a missing token configuration is not this case', async () => {
    const captured = await post(record('Delivery', 'missing'), 'Bearer wrong');
    expect(captured.status).toBe(401);
  });

  it('stamps a delivery and ignores the same record id the second time', async () => {
    const email = await sentEmail();
    const body = record('Delivery', email.id);

    const first = await post(body);
    expect(first.status).toBe(200);

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.DELIVERED);
    expect(updated?.deliveredAt).not.toBeNull();

    const second = await post(body);
    expect(second.status).toBe(200);
    expect((second.body as {duplicate?: boolean}).duplicate).toBe(true);

    const events = await prisma.event.count({where: {emailId: email.id, name: 'email.delivery'}});
    expect(events).toBe(1);
  });

  it('unsubscribes on a recipient bounce and counts it', async () => {
    const email = await sentEmail();
    const captured = await post(
      record('Bounce', email.id, {bounce_classification: 'InvalidRecipient', response: {code: 550, content: 'no such user'}}),
    );
    expect(captured.status).toBe(200);

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.BOUNCED);
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(false);
    expect(contact?.snoozedUntil).toBeNull();
    expect(SecurityService.checkAndEnforceSecurityLimits).toHaveBeenCalledWith(projectId, 'bounce');

    const event = await prisma.event.findFirst({where: {emailId: email.id, name: 'email.bounce'}});
    expect((event?.data as {transientBounce?: boolean} | null)?.transientBounce).toBeUndefined();
  });

  it('suppresses an unclassified bounce without counting the rate', async () => {
    const email = await sentEmail();
    await post(record('Bounce', email.id, {bounce_classification: 'Uncategorized'}));

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.BOUNCED);
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(false);
    expect(SecurityService.checkAndEnforceSecurityLimits).not.toHaveBeenCalled();
  });

  it('records a policy bounce as failed and leaves the contact subscribed', async () => {
    const email = await sentEmail();
    await post(record('Bounce', email.id, {bounce_classification: 'SpamBlock', response: {code: 550, content: 'blocked'}}));

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.FAILED);
    expect(updated?.error).toContain('SpamBlock');
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(true);
    expect(SecurityService.checkAndEnforceSecurityLimits).not.toHaveBeenCalled();

    const bounce = await prisma.event.findFirst({where: {emailId: email.id, name: 'email.bounce'}});
    const failed = await prisma.event.findFirst({where: {emailId: email.id, name: 'email.failed'}});
    expect(bounce).toBeNull();
    expect(failed).not.toBeNull();
  });

  it('does not walk an open back to failed', async () => {
    const email = await sentEmail(EmailStatus.OPENED);
    await post(record('Bounce', email.id, {bounce_classification: 'SpamBlock'}));

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.OPENED);
    expect(updated?.error).toBeNull();
  });

  it('records a transient failure without changing status', async () => {
    const email = await sentEmail();
    await post(record('TransientFailure', email.id, {bounce_classification: 'TransientFailure'}));

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.SENT);
    expect(updated?.bouncedAt).toBeNull();
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(true);

    const event = await prisma.event.findFirst({where: {emailId: email.id, name: 'email.bounce'}});
    expect((event?.data as {transientBounce?: boolean} | null)?.transientBounce).toBe(true);
  });

  it('complains, unsubscribes, and counts the complaint', async () => {
    const email = await sentEmail();
    await post(record('Feedback', email.id, {bounce_classification: 'SpamContent'}));

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.COMPLAINED);
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(false);
    expect(SecurityService.checkAndEnforceSecurityLimits).toHaveBeenCalledWith(projectId, 'complaint');
  });

  it('retries when the email row does not exist yet', async () => {
    const captured = await post(record('Delivery', 'missing-email-id'));
    expect(captured.status).toBe(500);
    const receipts = await prisma.mtaLogReceipt.count();
    expect(receipts).toBe(0);
  });

  it('asks the MTA to retry an unhandled type and does not retry a malformed record', async () => {
    expect((await post({type: 'NotARealType', id: 'n1'})).status).toBe(500);
    expect((await post({type: 'Delivery'})).status).toBe(400);
    expect((await post({type: 'Reception', id: 'r1'})).status).toBe(200);
  });

  it('applies an AdminBounce that follows a deferral of the same message', async () => {
    const email = await sentEmail();
    const deferral = record('TransientFailure', email.id, {id: 'mta-1', num_attempts: 1, timestamp: 1000});
    const purged = record('AdminBounce', email.id, {
      id: 'mta-1',
      num_attempts: 1,
      timestamp: 2000,
      bounce_classification: 'Uncategorized',
      response: {code: 551, content: 'Emailmile: campaign cancelled'},
    });

    expect((await post(deferral)).status).toBe(200);
    const second = await post(purged);
    expect(second.status).toBe(200);
    expect((second.body as {duplicate?: boolean}).duplicate).toBeUndefined();

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.FAILED);
    expect(updated?.error).toContain('campaign cancelled');
  });

  it('bounces the original email from an out-of-band DSN that quotes X-Emailmile-Ref', async () => {
    const email = await sentEmail(EmailStatus.DELIVERED);
    const captured = await post({
      type: 'OOB',
      id: 'oob-dsn-1',
      recipient: 'bounces@plunk.sender.test',
      bounce_classification: 'InvalidRecipient',
      response: {code: 550, content: 'user unknown'},
      meta: {emailmile_ref: trackingToken(TRACKING, email.id)},
    });
    expect(captured.status).toBe(200);

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.BOUNCED);
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(false);
  });

  it('still unsubscribes simulator mail and skips enforcement', async () => {
    const email = await sentEmail();
    await post(
      record('Bounce', email.id, {
        bounce_classification: 'InvalidRecipient',
        recipient: 'bounce@simulator.mta.invalid',
      }),
    );

    const updated = await prisma.email.findUnique({where: {id: email.id}});
    expect(updated?.status).toBe(EmailStatus.BOUNCED);
    expect(updated?.simulated).toBe(true);
    const contact = await prisma.contact.findUnique({where: {id: contactId}});
    expect(contact?.subscribed).toBe(false);
    expect(SecurityService.checkAndEnforceSecurityLimits).not.toHaveBeenCalled();
    expect(NtfyService.notifyEmailBounce).not.toHaveBeenCalled();
  });
});
