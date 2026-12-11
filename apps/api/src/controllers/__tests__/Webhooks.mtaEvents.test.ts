import type {Request, Response} from 'express';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {NtfyService} from '../../services/NtfyService';
import {SecurityService} from '../../services/SecurityService';
import {mtaEventKind} from '../../services/KumoLogService';
import {Webhooks} from '../Webhooks';
import {factories, getPrismaClient} from '../../../../../test/helpers';

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../app/constants.js')>();
  return {...actual, KUMO_AUTH_TOKEN: 'test-kumo-token', TRACKING_SECRET: 'test-tracking-secret'};
});

const TOKEN = 'test-kumo-token';

describe('mtaEventKind', () => {
  it('maps each effect and classification to one deliverability kind', () => {
    expect(mtaEventKind('Delivery', 'Uncategorized', 'delivery')).toBe('DELIVERED');
    expect(mtaEventKind('Bounce', 'InvalidRecipient', 'recipient-bounce')).toBe('HARD');
    expect(mtaEventKind('Bounce', 'Uncategorized', 'unknown-bounce')).toBe('HARD');
    expect(mtaEventKind('TransientFailure', 'TransientFailure', 'transient')).toBe('SOFT');
    expect(mtaEventKind('Bounce', 'NoAnswerFromHost', 'policy-failure')).toBe('SOFT');
    expect(mtaEventKind('Bounce', 'SpamBlock', 'policy-failure')).toBe('POLICY');
    expect(mtaEventKind('Bounce', 'QuotaIssues', 'policy-failure')).toBe('QUOTA');
    expect(mtaEventKind('Expiration', 'Uncategorized', 'policy-failure')).toBe('QUOTA');
    expect(mtaEventKind('Feedback', 'Uncategorized', 'complaint')).toBe('COMPLAINT');
    expect(mtaEventKind('AdminBounce', 'Uncategorized', 'policy-failure')).toBe('OTHER');
  });
});

describe('Webhooks - MtaEvent per Kumo record', () => {
  const prisma = getPrismaClient();
  let projectId: string;
  let contactId: string;

  beforeEach(async () => {
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
    contactId = (await factories.createContact({projectId, subscribed: true})).id;
    vi.spyOn(SecurityService, 'checkAndEnforceSecurityLimits').mockResolvedValue();
    vi.spyOn(NtfyService, 'notifyEmailBounce').mockResolvedValue(undefined);
    vi.spyOn(NtfyService, 'notifyEmailComplaint').mockResolvedValue(undefined);
  });

  async function post(record: Record<string, unknown>) {
    const captured = {status: 200, body: undefined as unknown};
    let done!: () => void;
    const sent = new Promise<void>(r => (done = r));
    const res = {
      status(code: number) {
        captured.status = code;
        return this;
      },
      json(body: unknown) {
        captured.body = body;
        done();
        return this;
      },
    } as unknown as Response;
    const req = {
      body: record,
      header: (n: string) => (n.toLowerCase() === 'authorization' ? `Bearer ${TOKEN}` : undefined),
      headers: {},
    } as unknown as Request;
    await new Webhooks().receiveKumoWebhook(req, res);
    await sent;
    return captured;
  }

  const email = () =>
    prisma.email.create({
      data: {
        projectId,
        contactId,
        subject: 's',
        body: '<p>x</p>',
        from: 'Hello <hello@Sender.test>',
        sourceType: 'CAMPAIGN',
        status: 'SENT',
        sentAt: new Date(),
        messageId: `kumo:${Math.random()}`,
      },
    });

  const rec = (type: string, emailId: string, extra: Record<string, unknown> = {}) => ({
    type,
    id: `${type}-${emailId}`,
    recipient: 'person@gmail.com',
    bounce_classification: 'Uncategorized',
    egress_pool: 'shared-mkt',
    egress_source: 'mkt-1',
    response: {code: 250, content: 'ok'},
    meta: {plunk_email_id: emailId, tenant: projectId},
    ...extra,
  });

  const onlyEvent = async (emailId: string) => {
    const events = await prisma.mtaEvent.findMany({where: {emailId}});
    expect(events).toHaveLength(1);
    return events[0]!;
  };

  it('writes a DELIVERED event with egress and domains, and stamps the email', async () => {
    const e = await email();
    expect((await post(rec('Delivery', e.id))).status).toBe(200);
    const ev = await onlyEvent(e.id);
    expect(ev).toMatchObject({
      kind: 'DELIVERED',
      type: 'Delivery',
      projectId,
      egressPool: 'shared-mkt',
      egressSource: 'mkt-1',
      recipientDomain: 'gmail.com',
      fromDomain: 'sender.test',
      sourceType: 'CAMPAIGN',
      simulated: false,
    });
    const stamped = await prisma.email.findUnique({where: {id: e.id}});
    expect(stamped).toMatchObject({egressPool: 'shared-mkt', egressSource: 'mkt-1'});
  });

  it.each([
    ['hard', 'Bounce', 'InvalidRecipient', 550, 'HARD'],
    ['policy', 'Bounce', 'SpamBlock', 550, 'POLICY'],
    ['quota', 'Bounce', 'QuotaIssues', 552, 'QUOTA'],
    ['transient', 'TransientFailure', 'TransientFailure', 451, 'SOFT'],
  ])('maps a %s record', async (_label, type, classification, code, kind) => {
    const e = await email();
    await post(rec(type as string, e.id, {bounce_classification: classification, response: {code, content: 'remote text', enhanced_status_code: {class: code >= 500 ? 5 : 4, subject: 1, detail: 1}}}));
    const ev = await onlyEvent(e.id);
    expect(ev.kind).toBe(kind);
    expect(ev.smtpCode).toBe(code);
    expect(ev.classification).toBe(classification);
    expect(ev.response).toBe('remote text');
  });

  it('maps feedback and out-of-band records', async () => {
    const complained = await email();
    await post(rec('Feedback', complained.id));
    expect((await onlyEvent(complained.id)).kind).toBe('COMPLAINT');

    const oob = await email();
    await post(rec('OOB', oob.id, {bounce_classification: 'InvalidRecipient'}));
    expect((await onlyEvent(oob.id)).kind).toBe('HARD');
  });

  it('does not double count a redelivered record', async () => {
    const e = await email();
    const body = rec('Bounce', e.id, {bounce_classification: 'InvalidRecipient'});
    await post(body);
    const again = await post(body);
    expect((again.body as {duplicate?: boolean}).duplicate).toBe(true);
    await onlyEvent(e.id);
    expect(await prisma.kumoLogReceipt.count()).toBe(1);
  });

  it('writes no event for an unknown email', async () => {
    const captured = await post(rec('Delivery', 'does-not-exist'));
    expect(captured.status).toBe(500);
    expect(await prisma.mtaEvent.count()).toBe(0);
    expect(await prisma.kumoLogReceipt.count()).toBe(0);
  });
});
