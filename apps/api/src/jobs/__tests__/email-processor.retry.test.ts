import {CampaignStatus, EmailSourceType, EmailStatus} from '@plunk/db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {CampaignService} from '../../services/CampaignService.js';
import {deliverEmail, PermanentSendError, purgeTenantFromMta} from '../../services/MailTransport.js';
import {emailQueue, QueueService, transactionalEmailQueue} from '../../services/QueueService.js';
import {processEmailJob} from '../email-processor.js';

const transport = vi.hoisted(() => ({mode: 'ses'}));

vi.mock('../../app/constants.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    get MAIL_TRANSPORT() {
      return transport.mode;
    },
  };
});

vi.mock('../../services/MailTransport.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/MailTransport.js')>();
  return {
    ...actual,
    deliverEmail: vi.fn(async () => ({messageId: `kumo:${Math.random()}`})),
    purgeTenantFromMta: vi.fn(async () => undefined),
  };
});

const prisma = getPrismaClient();
const deliver = vi.mocked(deliverEmail);
const purge = vi.mocked(purgeTenantFromMta);

let projectId: string;
let from: string;

async function pendingEmail(sourceType: EmailSourceType, extra: {campaignId?: string; templateId?: string} = {}) {
  const contact = await factories.createContact({projectId, email: `r-${Math.random()}@acme.test`});
  return prisma.email.create({
    data: {
      projectId,
      contactId: contact.id,
      subject: 'Retry',
      body: '<p>hello</p>',
      from,
      sourceType,
      status: EmailStatus.PENDING,
      ...extra,
    },
  });
}

describe('email processor with the Kumo transport', () => {
  beforeEach(async () => {
    transport.mode = 'kumo';
    deliver.mockClear();
    purge.mockClear();
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
    const domain = `p${project.id.slice(0, 8)}.plunk.test`;
    await factories.createDomain({projectId, domain});
    from = `hello@${domain}`;
  });

  afterEach(() => {
    transport.mode = 'ses';
  });

  describe('retry', () => {
    it('puts a failed attempt back to PENDING and rethrows so BullMQ retries', async () => {
      deliver.mockRejectedValueOnce(new Error('Kumo inject failed (503): busy'));
      const email = await pendingEmail(EmailSourceType.TRANSACTIONAL);

      await expect(processEmailJob(email.id, {attempt: 1, maxAttempts: 8})).rejects.toThrow('503');

      const row = await prisma.email.findUniqueOrThrow({where: {id: email.id}});
      expect(row.status).toBe(EmailStatus.PENDING);
      expect(row.error).toContain('503');
      expect(row.sentAt).toBeNull();
    });

    it('sends on a later attempt after an earlier one failed', async () => {
      deliver.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
      const email = await pendingEmail(EmailSourceType.TRANSACTIONAL);

      await expect(processEmailJob(email.id, {attempt: 1, maxAttempts: 8})).rejects.toThrow();
      await processEmailJob(email.id, {attempt: 2, maxAttempts: 8});

      const row = await prisma.email.findUniqueOrThrow({where: {id: email.id}});
      expect(row.status).toBe(EmailStatus.SENT);
      expect(row.sentAt).not.toBeNull();
    });

    it('marks the email FAILED on the last attempt', async () => {
      deliver.mockRejectedValueOnce(new Error('Kumo inject failed (503): busy'));
      const email = await pendingEmail(EmailSourceType.TRANSACTIONAL);

      await expect(processEmailJob(email.id, {attempt: 8, maxAttempts: 8})).rejects.toThrow();

      const row = await prisma.email.findUniqueOrThrow({where: {id: email.id}});
      expect(row.status).toBe(EmailStatus.FAILED);
    });

    it('fails a permanent rejection on the first attempt without rethrowing', async () => {
      deliver.mockRejectedValueOnce(new PermanentSendError('Kumo inject failed (422): bad message'));
      const email = await pendingEmail(EmailSourceType.TRANSACTIONAL);

      await expect(processEmailJob(email.id, {attempt: 1, maxAttempts: 8})).resolves.toBeUndefined();

      const row = await prisma.email.findUniqueOrThrow({where: {id: email.id}});
      expect(row.status).toBe(EmailStatus.FAILED);
      expect(row.error).toContain('422');
    });
  });

  describe('stream metadata', () => {
    it('tags transactional mail as the transactional stream', async () => {
      const email = await pendingEmail(EmailSourceType.TRANSACTIONAL);
      await processEmailJob(email.id);
      expect(deliver).toHaveBeenCalledWith(
        expect.objectContaining({tenant: projectId, campaign: 'transactional', plunkEmailId: email.id}),
      );
    });

    it('tags campaign mail as the marketing stream', async () => {
      const campaign = await factories.createCampaign({projectId, from, status: CampaignStatus.SENDING});
      const email = await pendingEmail(EmailSourceType.CAMPAIGN, {campaignId: campaign.id});
      await processEmailJob(email.id);
      expect(deliver).toHaveBeenCalledWith(expect.objectContaining({campaign: 'marketing'}));
    });
  });

  describe('queue routing', () => {
    it('puts transactional mail on its own queue and campaign mail on the shared one', async () => {
      const txn = await pendingEmail(EmailSourceType.TRANSACTIONAL);
      const campaign = await factories.createCampaign({projectId, from, status: CampaignStatus.SENDING});
      const mkt = await pendingEmail(EmailSourceType.CAMPAIGN, {campaignId: campaign.id});

      // Spied, not read back from Redis: a local worker on the same Redis can take the job first.
      const txnAdd = vi.spyOn(transactionalEmailQueue, 'add').mockResolvedValue({} as never);
      const mktAdd = vi.spyOn(emailQueue, 'add').mockResolvedValue({} as never);
      try {
        await QueueService.queueEmail(txn.id, EmailSourceType.TRANSACTIONAL);
        await QueueService.queueEmail(mkt.id, EmailSourceType.CAMPAIGN);

        expect(txnAdd).toHaveBeenCalledTimes(1);
        expect(mktAdd).toHaveBeenCalledTimes(1);
        const [, txnData, txnOpts] = txnAdd.mock.calls[0]!;
        const [, mktData, mktOpts] = mktAdd.mock.calls[0]!;
        expect(txnData).toEqual({emailId: txn.id});
        expect(mktData).toEqual({emailId: mkt.id});
        expect(txnOpts!.priority).toBeLessThan(mktOpts!.priority!);
      } finally {
        txnAdd.mockRestore();
        mktAdd.mockRestore();
      }
    });
  });

  describe('cancel after SENT', () => {
    it('cancels a SENT campaign whose mail the MTA still holds and purges the marketing stream', async () => {
      const campaign = await factories.createCampaign({projectId, from, status: CampaignStatus.SENT});
      const held = await pendingEmail(EmailSourceType.CAMPAIGN, {campaignId: campaign.id});
      await prisma.email.update({where: {id: held.id}, data: {status: EmailStatus.SENT, sentAt: new Date()}});

      const {campaign: result} = await CampaignService.cancel(projectId, campaign.id);

      expect(result.status).toBe(CampaignStatus.CANCELLED);
      expect(purge).toHaveBeenCalledWith(projectId, expect.stringContaining(campaign.id), {
        campaign: 'marketing',
        duration: '1s',
      });
    });

    it('still refuses a SENT campaign once every email has an outcome', async () => {
      const campaign = await factories.createCampaign({projectId, from, status: CampaignStatus.SENT});
      const done = await pendingEmail(EmailSourceType.CAMPAIGN, {campaignId: campaign.id});
      await prisma.email.update({
        where: {id: done.id},
        data: {status: EmailStatus.DELIVERED, sentAt: new Date(), deliveredAt: new Date()},
      });

      await expect(CampaignService.cancel(projectId, campaign.id)).rejects.toThrow(/Can only cancel/);
      expect(purge).not.toHaveBeenCalled();
    });

    it('refuses a SENT campaign under SES, which has no MTA queue to stop', async () => {
      transport.mode = 'ses';
      const campaign = await factories.createCampaign({projectId, from, status: CampaignStatus.SENT});
      const held = await pendingEmail(EmailSourceType.CAMPAIGN, {campaignId: campaign.id});
      await prisma.email.update({where: {id: held.id}, data: {status: EmailStatus.SENT, sentAt: new Date()}});

      await expect(CampaignService.cancel(projectId, campaign.id)).rejects.toThrow(/Can only cancel/);
    });
  });
});
