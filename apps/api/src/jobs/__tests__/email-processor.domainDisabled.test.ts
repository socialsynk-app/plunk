import {EmailSourceType, EmailStatus} from '@plunk/db';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {factories, getPrismaClient} from '../../../../../test/helpers';
import {deliverEmail} from '../../services/MailTransport.js';
import {DomainService} from '../../services/DomainService.js';
import {processEmailJob} from '../email-processor.js';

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

describe('disabled sending domain', () => {
  let projectId: string;
  let domainId: string;
  let domain: string;

  beforeEach(async () => {
    deliver.mockClear();
    const {project} = await factories.createUserWithProject();
    projectId = project.id;
    domain = `dd${project.id.slice(0, 8)}.plunk.test`;
    domainId = (await factories.createDomain({projectId, domain})).id;
  });

  const pending = async (from: string) => {
    const contact = await factories.createContact({projectId, email: `r-${Math.random()}@acme.test`});
    return prisma.email.create({
      data: {projectId, contactId: contact.id, subject: 'Hi', body: '<p>x</p>', from, sourceType: EmailSourceType.TRANSACTIONAL, status: EmailStatus.PENDING},
    });
  };

  it('fails the email without handing it to the transport', async () => {
    await prisma.domain.update({where: {id: domainId}, data: {disabled: true, disabledReason: 'abuse'}});
    const email = await pending(`Hello@${domain.toUpperCase()}`);

    await processEmailJob(email.id, {attempt: 1, maxAttempts: 8});

    const row = await prisma.email.findUniqueOrThrow({where: {id: email.id}});
    expect(row.status).toBe(EmailStatus.FAILED);
    expect(row.error).toBe('Sending domain is disabled');
    expect(deliver).not.toHaveBeenCalled();
  });

  it('still sends from a domain that is not disabled', async () => {
    const email = await pending(`hello@${domain}`);
    await processEmailJob(email.id, {attempt: 1, maxAttempts: 8});
    expect((await prisma.email.findUniqueOrThrow({where: {id: email.id}})).status).not.toBe(EmailStatus.FAILED);
  });

  it('rejects the from-address at the API with 403', async () => {
    await prisma.domain.update({where: {id: domainId}, data: {disabled: true}});
    await expect(DomainService.verifyEmailDomain(`hello@${domain}`, projectId)).rejects.toMatchObject({code: 403});
  });
});
